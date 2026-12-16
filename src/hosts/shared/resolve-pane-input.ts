import { requestKanjiDirectLayout } from '#input/layouts/kanji-direct-tables.ts';
import { resolveEngineInput, type ResolvedInputResult } from '#engine/resolved-input.ts';
import type { SettingsCascadeOverrides } from '#engine/settings-items.ts';
import type { AnalysisTarget, Setup, SetupCatalog } from '#input/setup/index.ts';
import type { UserLayout } from '#input/layouts/user-layouts.ts';
import type { FingerAssignment } from '#input/shapes/geometry.ts';
import type { ComboSet } from '#input/combo-set/combo-set.ts';
import type { UserRomajiRule } from '#input/romaji/rules.ts';
import type { PlaybackCalibration } from '#interpretation/timing/calibration.ts';
import type { SegmentationInput } from '#input/text/segmentation.ts';
import type { KeystrokeRecord } from '#interpretation/record/keystroke-record.ts';
import type { NgramTableAsset } from '#interpretation/ngram-table-asset.ts';
import type { TextSetEntry } from '#interpretation/text-set.ts';
import { DEFAULT_BUILTIN_TEXT_ID } from '#input/text/builtin.ts';
import { NO_READING_CORRECTIONS } from '#input/text/reading.ts';
import { NO_WORD_READING_CORRECTIONS } from '#input/text/word-reading.ts';
import type { PaneText } from './reading-evaluation.ts';
import type { ConditionValueNames } from './condition-summary.ts';

/**
 * 単体ページが`resolveEngineInput`を呼ぶのに要る、Setup以外のカタログ一式。
 * `app`が組み立て（組み込み+自作の配列・物理配列・ローマ字規則・指割当）、hostへ注入する
 * （`docs/architecture.md`「保存が要る層は、appが組み立てたアダプタを注入して使う」と
 * 同じ形。ここに入るのはカタログ＝読み取り専用の参照なので、storageそのものではないが
 * 「appが組み立てる」という点は揃える）。
 */
export interface PaneCatalog {
  /** 配列・物理配列の実体に、条件の要約が規則の名前を引くための自作のローマ字規則を添えたもの。 */
  readonly setupCatalog: SetupCatalog & Pick<ConditionValueNames, 'romajiRules' | 'fingerAssignments'>;
  readonly userLayouts: ReadonlyMap<string, UserLayout>;
  readonly customRomajiRules?: readonly UserRomajiRule[];
  readonly customFingerAssignments?: ReadonlyMap<string, FingerAssignment>;
  /** コンボの組。Setupが選んだ組をSetupの配列へ重ねる。 */
  readonly comboSets?: ReadonlyMap<string, ComboSet>;
  /**
   * 個人速度の画面の保存値（資産`personalSpeed`）。無ければ保存値は無い。個人速度を適用する設定の打鍵再生の抽出の入力とキーに入るので、
   * 保存値が変わった時（個人速度の画面で測り直した時・他のタブで変えた時）にペインの計算を作り直す。
   */
  readonly personalSpeed?: PlaybackCalibration;
  /**
   * 打鍵の記録の手持ち。記録の間隔を出すペインが、選んだ記録を引くのと、選べる記録の一覧に使う。
   * 手持ちが変わった時（記録を保存・削除した時）にペインの計算を作り直す。
   */
  readonly keystrokeRecords?: readonly KeystrokeRecord[];
}

/**
 * 評価に渡すテキストを読まない解析（表を入力にする解析・テキストの組を測る解析）が、対象（配列・Setup）を解決する時に使うテキスト。
 * 対象の解決（打ち方の選択・条件の要約）に要る最小の日本語のテキストで、利用者が選んだテキストの長さや言語で、
 * 解決が失敗したり、使わないTraceの計算が重くなったりしない。
 */
export const MINIMAL_PANE_TEXT: PaneText = {
  ref: { kind: 'builtin', id: DEFAULT_BUILTIN_TEXT_ID },
  name: '日本語の最小のテキスト',
  text: 'あ',
  language: 'ja',
  languageOverride: undefined,
  isBuiltin: true,
  readingCorrections: NO_READING_CORRECTIONS,
  wordReadingCorrections: NO_WORD_READING_CORRECTIONS,
};

/**
 * 単体ページの入力解決。
 * 呼び出し側（`hosts/standalone`の各ページ）が`resolveTextSelection`
 * （`input/text/resolve.ts`）で既に決めた「今使っているテキスト」（本文と実効言語。
 * 手動上書きがあればそちらを優先済み）を`resolveEngineInput`へ渡すだけの、
 * テキストの言語判定とengineの接続点。
 *
 * `setups`はSetup対象の解決に要る手持ち（`assets.setupLibrary.setups`をidで引ける形にした
 * もの）。配列対象では参照しない（`resolveTargetForText`参照）。
 */
export function resolvePaneInput(
  target: AnalysisTarget,
  setups: ReadonlyMap<string, Setup>,
  catalog: PaneCatalog,
  overrides: SettingsCascadeOverrides,
  resolvedText: PaneText,
  segmentation?: SegmentationInput,
  keystrokeRecord?: KeystrokeRecord,
  ngramTable?: NgramTableAsset,
  textSet?: readonly TextSetEntry[],
): ResolvedInputResult {
  const resolution = resolveEngineInput({
    target,
    setups,
    catalog: catalog.setupCatalog,
    userLayouts: catalog.userLayouts,
    customRomajiRules: catalog.customRomajiRules,
    customFingerAssignments: catalog.customFingerAssignments,
    comboSets: catalog.comboSets,
    personalSpeed: catalog.personalSpeed,
    overrides,
    text: resolvedText.text,
    language: resolvedText.language,
    reading: resolvedText.reading,
    notationExcess: resolvedText.notationExcess,
    comboBarriers: resolvedText.comboBarriers,
    notationWords: resolvedText.notationWords,
    segmentation,
    keystrokeRecord,
    ngramTable,
    textSet,
  });
  // 組み込みの漢直の配列の表は、配列が計算に使われる時に取得する。取得が済むとカタログが作り直され、ペインが解決し直す
  if (!resolution.ok && resolution.error.kind === 'layout-table' && resolution.error.status === 'loading') {
    void requestKanjiDirectLayout(resolution.error.layout.id);
  }
  return resolution;
}
