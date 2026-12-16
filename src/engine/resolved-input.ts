import { assignmentWithHomeKeys, buildGeometry, type FingerAssignment, type Geometry } from '#input/shapes/geometry.ts';
import { describeShapeFallback } from '#input/setup/index.ts';
import type { Layout } from '#input/layouts/types.ts';
import type { ExtractionAssets } from '#analyzers/contract.ts';
import { withoutRomajiOnlyInputs, withRomaji } from '#input/layouts/types.ts';
import { physicalKeysUsedByLayout } from '#input/layouts/physical-keys.ts';
import type { UserLayout } from '#input/layouts/user-layouts.ts';
import type { TextLanguage } from '#input/text/language.ts';
import type { NotationWord } from '#input/text/notation-words.ts';
import { notationExcessFor, type NotationExcess, type ReadingConditions } from '#input/text/reading.ts';
import type { SegmentationInput } from '#input/text/segmentation.ts';
import type { KeystrokeRecord } from '#interpretation/record/keystroke-record.ts';
import type { NgramTableAsset } from '#interpretation/ngram-table-asset.ts';
import type { SourceText, TextSetEntry } from '#interpretation/text-set.ts';
import type { AnalysisTarget, Setup, SetupCatalog, SetupReferenceError } from '#input/setup/index.ts';
import { isBuiltin, ROMAJI_RULES, tableForRule, type UserRomajiRule } from '#input/romaji/rules.ts';
import { uncoveredTextPositions, type TracePolicy } from '#trace/generate.ts';
import type { ComboSetConditions } from '#interpretation/metrics.ts';
import type { ChainInterpretation } from '#interpretation/structure/chain.ts';
import type { ArpeggioInterpretation } from '#interpretation/structure/arpeggio.ts';
import type { PlaybackCalibration } from '#interpretation/timing/calibration.ts';
import { defaultFingerAssignmentId, resolveFingerAssignment } from './finger-assignment.ts';
import { resolveSettings, type ResolvedSettingsCascade, type SettingsCascadeOverrides } from './settings-items.ts';
import { evaluationBoundaries, evaluationNotationWords, prepareEvaluationText } from '#input/text/evaluation-text.ts';
import { resolveTargetForText } from './target-resolution.ts';
import { appliedCombos, overlaySetupComboSet } from './setup-combo-set.ts';
import { isKanjiDirectLayout } from '#input/layouts/kanji-direct.ts';
import { kanjiDirectStatus } from '#input/layouts/kanji-direct-tables.ts';
import { layoutKind } from '#input/layouts/kind.ts';
import type { ComboSet } from '#input/combo-set/combo-set.ts';

/**
 * 解決済み入力。Setup + Setupの手持ち（上書き含む）+ テキスト + カタログから、
 * Trace生成・解釈に要るものを全部決めた値。中身だけを持ち、Setupのid・ラベル・色は持たない
 * （中身をキーにしたキャッシュのキーからそれらを自然に除外するため。`keys.ts`参照）。
 */
export interface ResolvedInput {
  /**
   * 打つ文章。前処理（漢字を読みに直す段・半角の `,` `.` の書き換え・評価対象の記号の範囲・片仮名をひらがなに書き換える段。仕様 §4.6）を通した後の値。ローマ字展開はTrace生成時に行う。
   */
  readonly text: string;
  /** ローマ字入力なら、実効ローマ字規則で組み直した表を持つ最終形。持たなければ配列側のまま。 */
  readonly layout: Layout;
  readonly geometry: Geometry;
  readonly tracePolicy: TracePolicy;
  /** 解釈（Traceの読み方）。全体からWorkspaceまで置ける（配列・Setupのレベルには置かない）。 */
  readonly chainInterpretation: ChainInterpretation;
  readonly arpeggioInterpretation: ArpeggioInterpretation;
  /** 日本語のテキストで、かなと `、` `。` 以外の記号も評価に渡したか。`text` は既にこの値で前処理済み。 */
  readonly keepSymbols: boolean;
  /** 日本語のテキストで、英字と数字も評価に渡したか。`text`は既にこの値で前処理済み。 */
  readonly keepAlphanumerics: boolean;
  /** `text` を作った読みの変換の条件。数値の出どころとして運ぶ（仕様 §12.3）。直す対象でないテキストはnull。 */
  readonly reading: ReadingConditions | null;
  /**
   * `text`を作る時に読みに置き換えた語の、表記の字数から読みの字数を引いた数の合計（記号と英数字の範囲`keepSymbols`・`keepAlphanumerics`の条件に合う値）。
   * 文字数 `W` = 入力かな数 + この値（仕様 §11.5）。`text` は読みに直した後なので、`text` だけからは求まらない。
   * 読みに直していなければ0。
   */
  readonly notationExcess: number;
  /**
   * コンボを止める境（仕様 §4.3）。評価に渡すテキストのかなの位置（コードポイント。境は位置の直前。昇順で0と末尾を含まない）。
   * 同じ`text`でも境が違えばTraceが変わるので、Traceのキーに入れる。境が無ければ空。
   */
  readonly comboBarriers: readonly number[];
  /**
   * 表記のまま打つ語の候補（仕様 §4.3）。漢直の配列（ローマ字を経ない打ち方）の評価だけが持ち、他は空。
   * 範囲は評価に渡すテキストのかなの位置で、表記は前処理（記号と英数字の範囲）の後の字列。表記を見出しに切り分けられるかは、Trace生成が判定する。
   * 同じ`text`でも語が違えばTraceが変わるので、Traceのキーに入れる。
   */
  readonly notationWords: readonly NotationWord[];
  /**
   * 抽出が読む資産の値。Traceと解釈のキーには入れず、抽出のキーにだけ、各Analyzerが決めた分を入れる
   * （`keys.ts`の`singleExtractionKeyOf`）。
   */
  readonly extractionAssets: ExtractionAssets;
  /** ローマ字入力でなければnull（かな直接・英字直接）。 */
  readonly romajiRuleId: string | null;
  /** Setupが選んで計算に入れたコンボの組。入れていなければ持たない。 */
  readonly comboSet?: ComboSetConditions;
  /**
   * カスケードの実効値・出どころ・診断。
   * 表示専用で、キャッシュキーには使わない（`keys.ts`のコメント参照）。
   */
  readonly cascade: ResolvedSettingsCascade;
}

export type ResolvedInputError =
  | { readonly kind: 'reference'; readonly errors: readonly SetupReferenceError[] }
  | { readonly kind: 'incompatible-text'; readonly layout: Layout; readonly language: TextLanguage }
  /** `buildGeometry`が投げた例外を値へ変換したもの（例: 自作物理配列の行数と指の割り当てが噛み合わない）。 */
  | { readonly kind: 'geometry'; readonly message: string }
  /**
   * 配列が打鍵に使うキーを、物理配列が全部は持たない（例: JISかな配列をJISのキーが無い物理配列で測る）。
   * 黙って差し替えず、計算をしない。
   */
  | { readonly kind: 'keys-missing'; readonly layout: Layout }
  /**
   * 評価に渡すテキストが、計算を始められる長さ（`MAX_EVALUATION_TEXT_LENGTH`）を超えている。
   * 打鍵の列とその解釈は文字数に比例してメモリを使い、超えるとページがメモリ不足で落ちるので、計算を始めない。
   */
  | { readonly kind: 'text-too-long'; readonly length: number; readonly limit: number }
  /**
   * 対象そのものの実体が手持ちから消えている（`setup-missing`を一般化）。Setup対象ならそのidが`SetupLibrary.setups`に
   * 無い、配列対象ならそのidが`SetupCatalog.layouts`に無い、のどちらか。`reference`
   * （対象自体は見つかるが、参照先の配列・物理配列が無い）とは別のケース:
   * `resolveTargetForText`（`target-resolution.ts`）がこのモジュールを呼ぶ前に判定して返す。
   */
  | { readonly kind: 'target-missing'; readonly target: AnalysisTarget }
  /**
   * 組み込みの漢直の配列の表を、まだ使えない。`loading` は取得中、`failed` は取得に失敗して試し直していない。
   * 表が使えるようになるまで、計算をしない（表が空のまま数値を出さない）。
   */
  | { readonly kind: 'layout-table'; readonly layout: Layout; readonly status: 'loading' | 'failed' };

export type ResolvedInputResult = { readonly ok: true; readonly input: ResolvedInput } | { readonly ok: false; readonly error: ResolvedInputError };

export interface ResolveEngineInputOptions {
  readonly target: AnalysisTarget;
  /** Setup対象の解決に要る手持ち（`SetupLibrary.setups`をidで引けるようにしたもの）。 */
  readonly setups: ReadonlyMap<string, Setup>;
  readonly catalog: SetupCatalog;
  readonly userLayouts: ReadonlyMap<string, UserLayout>;
  readonly customRomajiRules?: readonly UserRomajiRule[] | undefined;
  /**
   * 自作の指の割り当ての手持ち（`input/shapes/user-finger-assignments.ts`）。id →実体。
   * `customRomajiRules`と同じ理由（SetupCatalogのような固定カタログを持たず、
   * 呼び出し側がその時点の手持ちを都度渡す）で省略可能にし、既定は空。
   */
  readonly customFingerAssignments?: ReadonlyMap<string, FingerAssignment> | undefined;
  /**
   * コンボの組の手持ち。id → 実体。Setup対象が選んだ組（`Setup.comboSetId`）をSetupの配列へ重ねる（仕様 §4.3）。
   * 配列対象には重ねない。省略した時は、どのSetupも組を重ねない。
   */
  readonly comboSets?: ReadonlyMap<string, ComboSet> | undefined;
  readonly overrides: SettingsCascadeOverrides;
  /**
   * 個人速度の画面の保存値（資産`personalSpeed`）。条件のカスケードの外にある値なので、ここで受ける。
   * 無ければ個人速度の保存値は無い。読むAnalyzerが適用する設定の時だけ、抽出のキーに入る。
   */
  readonly personalSpeed?: PlaybackCalibration | undefined;
  /**
   * 打つ文章。漢字を読みに直す段（仕様 §4.6の1段目）を通した後の値を渡す。直す対象でないテキストは原文のまま。
   * 辞書の読み込みを待つ段は計算部より前に置くので、計算部は読みに直した後のテキストを同期で受け取る。
   */
  readonly text: string;
  readonly language: TextLanguage;
  /**
   * `text` を作った読みの変換の条件。漢字を読みに直した、または辞書を読み込めず直さずに評価した時に渡す。
   * 読みに直す対象でない（漢字を含まない・英語の）テキストは渡さない。
   */
  readonly reading?: ReadingConditions | null | undefined;
  /** `text` を作った時に読みに置き換えた語の、表記の字数と読みの字数の差。読みに直した時だけ渡す。無ければ差は0。 */
  readonly notationExcess?: NotationExcess | undefined;
  /**
   * コンボを止める境（仕様 §4.3）。`text`を作った語の列から求めた、読みのテキストの位置（`comboBarriersInReading`）。
   * 評価に渡すテキストの位置へは、この対象の記号と英数字の範囲で写し直して`ResolvedInput.comboBarriers`に載せる。無ければ境は無い。
   */
  readonly comboBarriers?: readonly number[] | undefined;
  /**
   * `text`を作った時に読みに置き換えた語の、読みのテキストの範囲と原文の表記（`notationWordsInReading`）。
   * 漢直の配列で表記のまま打つ語の候補になり、評価に渡すテキストの位置と前処理の後の表記へは、この対象の条件で写し直して`ResolvedInput.notationWords`に載せる。
   * 漢直でない配列と、ローマ字を経る打ち方では使わない。
   */
  readonly notationWords?: readonly NotationWord[] | undefined;
  /**
   * 文節の区切り（読みのテキストの位置）。区切りを使うペインだけが渡す。評価に渡すテキストの位置へは、
   * この対象の記号と英数字の範囲（`keepSymbols`・`keepAlphanumerics`）で写し直して`extractionAssets.segmentation`に載せる。
   */
  readonly segmentation?: SegmentationInput | undefined;
  /**
   * ペインが選んだ打鍵の記録（`spec/keystroke-record.md`）。記録の間隔を出すペインだけが渡す。
   * 抽出が記録を今の入力と照らして使う（`extractionAssets.keystrokeRecord`）。
   */
  readonly keystrokeRecord?: KeystrokeRecord | undefined;
  /**
   * 解析が読む文節の読みの表（1つの次数）。表を入力にする解析のペインだけが渡す（`extractionAssets.ngramTable`）。
   * テキストとは独立に決まる値なので、評価に渡すテキストの前処理は通さない。
   */
  readonly ngramTable?: NgramTableAsset | undefined;
  /**
   * 評価に渡すテキストとは別に測るテキストの組（`extractionAssets.textSet`）。組を使うペインだけが渡す。
   * 読みに直した後・前処理の前の値のまま運び、抽出がメンバーごとに`evaluationInputOf`を通す。
   */
  readonly textSet?: readonly TextSetEntry[] | undefined;
  /**
   * 前処理を通さず、`text` をそのまま評価に渡す。画面に出した文を利用者がそのまま打つ場面（個人速度の示す文）が使う。
   */
  readonly verbatimText?: boolean;
}

/**
 * Layoutからromaji表を外す。組み込みのJA向け実体（`LAYOUT_BY_ID`が保持する方）は
 * 英字配列でもromajiTableが静的に焼き込まれていることがある（`#input/layouts/kind.ts`の
 * コメント参照: 「同じidの配列がLAYOUTSとLAYOUTS_JAの両方に存在し、LAYOUT_BY_IDは
 * 後勝ちでJA側の実体を保持する」）。打ち方がromajiでない場合にその静的な値をそのまま
 * 使うと、SetupCatalogがどちらの実体を持つかでTraceが変わってしまう。
 * romajiRuleIdの適用可否（=打ち方）だけを一次情報として扱い、Layoutの静的な状態には
 * 頼らない（settings-items.tsのromajiRuleIdコメントと同じ判断）。
 */
function withoutRomaji(layout: Layout): Layout {
  // 外すものが無ければ同じ配列を返す。表から作った配列の識別子（`table-identity.ts`）を、コピーで失わないため。
  if (layout.romajiTable === undefined) return layout;
  const { romajiTable: _romajiTable, ...rest } = layout;
  return rest;
}

/**
 * Setup + カスケードの上書き + テキストから、Trace生成・解釈に要る値を全部決める。
 * 失敗は例外にせず値で返す。
 */
/**
 * 計算を始められる、評価に渡すテキスト（前処理の後）の最大の長さ（UTF-16の符号単位の数）。
 * 既定のWorkspace（10ペイン・7配列）で、日本語の約39万字（読みに直した後）までは落ちずに数値が出る。
 * 約58万字では、ページがメモリ不足で落ちる。この間に余裕を残した値にしてある。
 */
export const MAX_EVALUATION_TEXT_LENGTH = 400_000;

const NO_NOTATION_WORDS: readonly NotationWord[] = Object.freeze([]);
const NO_COMBO_BARRIERS: readonly number[] = Object.freeze([]);

/** 評価に渡すテキストの形を決める、対象を解決した値。 */
export interface EvaluationTextConditions {
  readonly language: TextLanguage;
  readonly keepSymbols: boolean;
  readonly keepAlphanumerics: boolean;
  /** ローマ字の表を組み直した後の、Traceを打つ配列 */
  readonly layout: Layout;
  /** 前処理を通さず、テキストをそのまま評価に渡す（`ResolveEngineInputOptions.verbatimText`） */
  readonly verbatim?: boolean;
}

/** 評価に渡すテキストと、そのテキストの位置へ写した境と語。`ResolvedInput`の同じ名前の項目になる。 */
export type EvaluationInputResult =
  | {
      readonly ok: true;
      readonly input: { readonly text: string; readonly comboBarriers: readonly number[]; readonly notationWords: readonly NotationWord[] };
    }
  | { readonly ok: false; readonly error: Extract<ResolvedInputError, { kind: 'text-too-long' }> };

/**
 * 読みに直した後のテキストを、対象の条件で評価に渡す形にする（仕様 §4.6の2段目以降の前処理と、コンボを止める境・表記で打つ語の写し）。
 * 評価に渡すテキスト（`resolveEngineInput`）と、器が別に用意したテキストの組（`AnalyzerSetMember.prepareText`）が、同じこの関数を通る。
 */
export function evaluationInputOf(source: SourceText, conditions: EvaluationTextConditions): EvaluationInputResult {
  const { language, keepSymbols, keepAlphanumerics, layout, verbatim = false } = conditions;
  const layoutHasChar = (char: string): boolean => layout.canonicalInputs.has(char);
  // 表記のまま打つ語の候補。漢直の配列をローマ字を経ずに評価する時だけ、評価に渡すテキストの位置と前処理の後の表記へ写す
  const notationWords =
    !verbatim && source.notationWords !== undefined && layout.romajiTable === undefined && isKanjiDirectLayout(layout)
      ? evaluationNotationWords(source.text, source.notationWords, { language, keepSymbols, keepAlphanumerics, layoutHasChar })
      : NO_NOTATION_WORDS;
  const text = verbatim
    ? source.text
    : prepareEvaluationText(source.text, {
        language,
        keepSymbols,
        keepAlphanumerics,
        layoutHasChar,
        uncoveredPositions: (prepared) => uncoveredTextPositions(prepared, layout, notationWords),
      });
  if (text.length > MAX_EVALUATION_TEXT_LENGTH) {
    return { ok: false, error: { kind: 'text-too-long', length: text.length, limit: MAX_EVALUATION_TEXT_LENGTH } };
  }
  const comboBarriers =
    verbatim || source.comboBarriers === undefined
      ? NO_COMBO_BARRIERS
      : evaluationBoundaries(source.text, source.comboBarriers, { language, keepSymbols, keepAlphanumerics });
  return { ok: true, input: { text, comboBarriers, notationWords } };
}

export function resolveEngineInput(options: ResolveEngineInputOptions): ResolvedInputResult {
  const textResolution = resolveTargetForText(options.target, options.setups, options.catalog, options.userLayouts, options.overrides, options.language);
  if (!textResolution.ok) {
    if (textResolution.kind === 'target-missing') {
      return { ok: false, error: { kind: 'target-missing', target: textResolution.target } };
    }
    return textResolution.kind === 'reference'
      ? { ok: false, error: { kind: 'reference', errors: textResolution.errors } }
      : {
          ok: false,
          error: { kind: 'incompatible-text', layout: textResolution.layout, language: textResolution.language },
        };
  }

  if (textResolution.layout.pendingTable !== undefined) {
    const status = kanjiDirectStatus(textResolution.layout.id);
    return { ok: false, error: { kind: 'layout-table', layout: textResolution.layout, status: status === 'failed' ? 'failed' : 'loading' } };
  }

  const cascade = resolveSettings(options.overrides, textResolution.context);

  const romajiItem = cascade.romajiRuleId;
  const romajiRuleId = romajiItem.applicable ? romajiItem.value : null;
  // Setupが選んだコンボの組を、ローマ字の表を外す前の配列へ重ねる。重ねたコンボは`romajiOnly`なので、
  // ローマ字を経ない打ち方では下の`withoutRomajiOnlyInputs`が外す
  const setupForCombos = options.target.kind === 'setup' ? options.setups.get(options.target.setupId) : undefined;
  const comboOverlay = overlaySetupComboSet(
    setupForCombos,
    textResolution.layout,
    layoutKind(textResolution.layout, options.userLayouts),
    options.comboSets,
  );
  const baseLayout = withoutRomaji(comboOverlay.layout);
  // ローマ字を経ない打ち方では、romajiOnlyのコンボ（仕様 §4.3）と、romajiOnlyOutputsの出力・刻印を外した配列を渡す。
  // Trace生成も同じ規則で外すが、ResolvedInput.layoutは表示側も読むので、ここで揃えておく。
  const layout =
    romajiRuleId !== null
      ? withRomaji(baseLayout, tableForRule(romajiRuleId, options.customRomajiRules ? [...options.customRomajiRules] : undefined))
      : withoutRomajiOnlyInputs(baseLayout);

  // 未知のidが渡ってきた時のfallback先は「その物理配列の既定」（defaultFingerAssignmentId）に揃える。
  // 上書きが無い時の既定値（settings-items.tsのdefaultValue）と同じ規則にすることで、
  // 「壊れた上書きを消したら何が起きるか」が「最初から上書きが無かった状態」と一致する。
  const fallbackAssignment = resolveFingerAssignment(defaultFingerAssignmentId(textResolution.shape)).assignment;
  const { assignment, diagnostic: assignmentDiagnostic } = resolveFingerAssignment(
    cascade.fingerAssignmentId.value,
    options.customFingerAssignments,
    fallbackAssignment,
  );
  // カスケードの実効値・診断へ合流させる（resolve.tsの`invalid-fallback`と同じ形）。
  // customFingerAssignmentsはcontext非依存の別カタログなので、resolveCascade自体には
  // 組み込めない（validateはCascadeContextしか見られない）。ここで後から合成する。
  // どのレベルの値でも、ローマ字規則が解決できない時は、表は既定（訓令式）で打つ。値は変えず、診断だけを足す。
  const romajiDiagnostic =
    romajiRuleId !== null && !isBuiltin(romajiRuleId) && !(options.customRomajiRules ?? []).some((rule) => rule.id === romajiRuleId)
      ? {
          kind: 'invalid-fallback' as const,
          message: `選んでいたローマ字規則が見つからないため、既定の「${ROMAJI_RULES.kunrei.name}」で測りました`,
        }
      : undefined;
  // JISの物理配列が要る配列の既定の物理配列は、値を入力にして物理配列を導くので、`validate`は食い違いを見ない。
  // 値が手持ちに無い物理配列を指す時の診断は、手持ち（catalog）を持つここで、他の配列と同じ文で足す。
  const shapeValue = cascade.defaultShapeId.value;
  const shapeDiagnostic =
    textResolution.context.targetKind === 'layout' && layout.requiresJisShape === true && !options.catalog.shapes.has(shapeValue)
      ? {
          kind: 'invalid-fallback' as const,
          message: describeShapeFallback(textResolution.shape.name),
        }
      : undefined;
  const resolvedCascade =
    assignmentDiagnostic === undefined && romajiDiagnostic === undefined && shapeDiagnostic === undefined
      ? cascade
      : {
          ...cascade,
          ...(shapeDiagnostic === undefined
            ? {}
            : {
                defaultShapeId: {
                  ...cascade.defaultShapeId,
                  diagnostics: [...cascade.defaultShapeId.diagnostics, shapeDiagnostic],
                },
              }),
          ...(assignmentDiagnostic === undefined
            ? {}
            : {
                fingerAssignmentId: {
                  ...cascade.fingerAssignmentId,
                  value: assignment.id,
                  diagnostics: [...cascade.fingerAssignmentId.diagnostics, assignmentDiagnostic],
                },
              }),
          ...(romajiDiagnostic === undefined
            ? {}
            : {
                romajiRuleId: {
                  ...cascade.romajiRuleId,
                  diagnostics: [...cascade.romajiRuleId.diagnostics, romajiDiagnostic],
                },
              }),
        };

  let geometry: Geometry;
  try {
    geometry = buildGeometry(textResolution.shape, assignmentWithHomeKeys(assignment, layout.homeKeys));
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    return { ok: false, error: { kind: 'geometry', message } };
  }

  // 配列が使うキーを物理配列が持たなければ、打てない文字が出るので計算をしない。
  const geometryKeys = geometry.keys;
  for (const key of physicalKeysUsedByLayout(layout)) {
    if (!geometryKeys.has(key)) return { ok: false, error: { kind: 'keys-missing', layout } };
  }

  const evaluation = evaluationInputOf(options, {
    language: options.language,
    keepSymbols: cascade.keepSymbols.value,
    keepAlphanumerics: cascade.keepAlphanumerics.value,
    layout,
    verbatim: options.verbatimText === true,
  });
  if (!evaluation.ok) return evaluation;

  const tracePolicy: TracePolicy = {
    windowSize: cascade.windowSize.value,
    sfbHomeCost: cascade.sfbHomeCost.value,
    centerShiftThumb: cascade.centerShiftThumb.value,
    spaceThumb: cascade.spaceThumb.value,
    triggerRealizationPolicy: cascade.triggerRealizationPolicy.value,
    actionRealizationPolicy: cascade.actionRealizationPolicy.value,
  };

  return {
    ok: true,
    input: {
      text: evaluation.input.text,
      layout,
      geometry,
      tracePolicy,
      chainInterpretation: cascade.chainInterpretation.value,
      arpeggioInterpretation: cascade.arpeggioInterpretation.value,
      keepSymbols: cascade.keepSymbols.value,
      keepAlphanumerics: cascade.keepAlphanumerics.value,
      reading: options.verbatimText === true ? null : (options.reading ?? null),
      notationExcess:
        options.verbatimText === true || options.notationExcess === undefined
          ? 0
          : notationExcessFor(options.notationExcess, {
              keepSymbols: cascade.keepSymbols.value,
              keepAlphanumerics: cascade.keepAlphanumerics.value,
            }),
      comboBarriers: evaluation.input.comboBarriers,
      notationWords: evaluation.input.notationWords,
      extractionAssets: {
        personalSpeed: options.personalSpeed,
        keystrokeRecord: options.keystrokeRecord,
        ngramTable: options.ngramTable,
        textSet: options.textSet,
        textLanguage: options.language,
        segmentation:
          options.segmentation === undefined || options.verbatimText === true
            ? undefined
            : {
                boundaries: evaluationBoundaries(options.text, options.segmentation.boundaries, {
                  language: options.language,
                  keepSymbols: cascade.keepSymbols.value,
                  keepAlphanumerics: cascade.keepAlphanumerics.value,
                }),
                origin: options.segmentation.origin,
                splitter: options.segmentation.splitter,
              },
      },
      romajiRuleId,
      // ローマ字を経ない打ち方（英文など）では組のコンボが成立しないので、組を使って測ったとは記録しない
      ...(romajiRuleId !== null && comboOverlay.status.kind === 'applied'
        ? {
            comboSet: {
              name: comboOverlay.status.comboSet.name,
              romajiRuleId: comboOverlay.status.comboSet.romajiRuleId,
              combos: appliedCombos(comboOverlay.status),
              dropped: comboOverlay.status.dropped.length,
            },
          }
        : {}),
      cascade: resolvedCascade,
    },
  };
}
