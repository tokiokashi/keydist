import type { CodecDiagnostic } from '#input/codec/index.ts';
import type { Geometry } from '#input/shapes/geometry.ts';
import type { Layout } from '#input/layouts/types.ts';
import type { AnalysisTarget } from '#input/setup/index.ts';
import type { Trace, TracePolicy } from '#trace/generate.ts';
import type { AggregatedAnalysisResult } from '#interpretation/structure/aggregate.ts';
import type { KeyDetails } from '#interpretation/key-detail.ts';
import type { Metrics } from '#interpretation/metrics.ts';
import type { TextLanguage } from '#input/text/language.ts';
import type { NotationWord } from '#input/text/notation-words.ts';
import type { SegmentationAssets } from '#input/text/segmentation.ts';
import type { PlaybackCalibration } from '#interpretation/timing/calibration.ts';
import type { KeystrokeRecord } from '#interpretation/record/keystroke-record.ts';
import type { NgramTableAsset } from '#interpretation/ngram-table-asset.ts';
import type { TableAnalysisSetup } from '#interpretation/ngram-table-analysis.ts';
import type { RecordCheck } from '#interpretation/record/keystroke-gaps.ts';
import type { SourceText, TextSetEntry } from '#interpretation/text-set.ts';
import type { OptionsDefinition, OptionsDisciplineCheck, OptionsDisciplineFixture, OptionsRegistry, OptionsValueMap } from './options.ts';

// `OptionsRegistry`はこのファイルの型なので再exportして、横断テスト
// （`test/analyzer-options-discipline.test.ts`）が`optionsItems`の型を書けるようにする。
export type { OptionsRegistry } from './options.ts';

/**
 * Analyzerの契約のうち純粋な部分（docs/architecture.md）。
 *
 * ここに置くのは「抽出（extract）・解析設定（Options）・Traceを依頼する窓口の型」だけ。
 * 可視化のcomponentとの結び付けは各Analyzerの `definition.tsx` が行う（このファイルは
 * Reactを一切知らない。`import type` も含めて禁止 — 純粋さは推移的に守る。
 * docs/architecture.md「純粋さは推移的に守る」）。
 *
 * engineはこの契約（`analyzers/` 直下）だけを知り、個別のAnalyzer（`analyzers/<name>/`）を
 * importしない（依存の規則）。逆にこのファイルも個別のAnalyzerへは向かない。
 */

// ---------------------------------------------------------------------------
// 抽出の入力
// ---------------------------------------------------------------------------

/**
 * Traceを依頼する引数。`engine/resolved-input.ts` の `ResolvedInput` を丸ごと渡さない。
 * `ResolvedInput` は engine 層の型で、analyzers はengineをimportできない（依存の規則）ため、
 * Trace生成に実際に要る5フィールドだけをここで複製する（`engine/keys.ts`の`traceKeyOf`が
 * キーに使うフィールドと同じ）。
 *
 * 全フィールド省略可（`tracePolicy`の中身も省略可）: 依頼元（Analyzerの抽出）は
 * 「その依頼元自身のTraceを生成した元の入力」を土台に、変えたいフィールドだけを渡す
 * （実装は`engine/trace-requester.ts`の`createTraceRequesterFor`）。N感度のように
 * `windowSize`だけを振りたい場合、`{ tracePolicy: { windowSize: n } }`だけを渡せば済み、
 * `text`/`layout`/`geometry`や`tracePolicy`の他フィールドを自前で複製し直さずに済む
 * （`AnalyzerSetMember.requestTrace`のコメント参照）。
 */
export interface TraceRequestInput {
  readonly text?: string;
  readonly layout?: Layout;
  readonly geometry?: Geometry;
  readonly tracePolicy?: Partial<TracePolicy>;
  /** コンボを止める境（`ResolvedInput.comboBarriers`）。`text`を差し替えて境を渡さない時は、境は無い。 */
  readonly comboBarriers?: readonly number[];
  /** 表記のまま打つ語の候補（`ResolvedInput.notationWords`）。`text`を差し替えて渡さない時は、語は無い。 */
  readonly notationWords?: readonly NotationWord[];
}

/**
 * 「Traceを依頼する窓口」（集合対象とN感度向け）。
 *
 * N感度のように、1つの抽出がNを振った複数本のTraceを必要とする場合、抽出は
 * このAPIを通じて追加のTraceを依頼する。実装（キャッシュ経由で共有する・
 * 同期で返す）はengine側が持つ（`engine/trace-requester.ts`）。契約はここでは
 * 「同期でTraceが返る窓口」という形だけを決める。
 *
 * 依存の向きは一方向のまま: 抽出がengineを呼び返すのではなく、engineが抽出へ
 * この窓口を渡す（依存性の注入）。
 */
export interface TraceRequester {
  requestTrace(input: TraceRequestInput): Trace;
}

/**
 * 抽出が解析設定のほかに読む、利用者の資産の値。Traceと構造解析の結果を変えないので、
 * 読むAnalyzerの抽出だけが影響を受ける。どの値を抽出のキーに入れるかは、各Analyzerが
 * `assetsKeyOf`で決める（読まないAnalyzerの抽出は、資産が変わっても作り直さない）。
 * 新しい資産を足す時は、この型・`DEFAULT_EXTRACTION_ASSETS`・`engine/resolved-input.ts` の組み立ての3か所に足す。
 */
export interface ExtractionAssets {
  /** 個人速度の画面の保存値。保存値が無ければ`undefined` */
  readonly personalSpeed: PlaybackCalibration | undefined;
  /** 計算に使ったテキストの言語。テキストを同じに保ったまま言語の指定だけが変わる場合があるので、Traceのキーとは別に持つ */
  readonly textLanguage: TextLanguage;
  /** 文節の区切り（評価に渡すテキストの文字位置）。区切りを使うペインだけが器から受け取る。無ければ`undefined` */
  readonly segmentation: SegmentationAssets | undefined;
  /** ペインが選んだ打鍵の記録（`spec/keystroke-record.md`）。選んでいない、または手元に無ければ`undefined` */
  readonly keystrokeRecord: KeystrokeRecord | undefined;
  /**
   * 表を入力にする解析（`spec/distance-model.md` §13）が読む、文節の読みの表の1つの次数。表を使うペインだけが器から受け取る。無ければ`undefined`。
   * 評価に渡すテキストとは独立に決まる値で、Traceと構造解析の結果を変えない。
   */
  readonly ngramTable: NgramTableAsset | undefined;
  /**
   * 評価に渡すテキストとは別に測るテキストの組（テキスト別の比較）。組を使うペインだけが器から受け取る。無ければ`undefined`。
   * どれも読みに直した後・前処理の前の値で、抽出が`AnalyzerSetMember.prepareText`でメンバーの条件の前処理を通してから打つ。
   */
  readonly textSet: readonly TextSetEntry[] | undefined;
}

export const DEFAULT_EXTRACTION_ASSETS: ExtractionAssets = {
  personalSpeed: undefined,
  textLanguage: 'ja',
  segmentation: undefined,
  keystrokeRecord: undefined,
  ngramTable: undefined,
  textSet: undefined,
};

/** `AnalyzerSetMember.prepareText`の結果。成功した時の`input`は、そのまま`TraceRequester.requestTrace`に渡せる。 */
export type PreparedText =
  | {
      readonly ok: true;
      readonly input: { readonly text: string; readonly comboBarriers: readonly number[]; readonly notationWords: readonly NotationWord[] };
    }
  | { readonly ok: false; readonly message: string };

/** 単一Setup対象の抽出に渡す値。 */
export interface SingleAnalyzerExtractContext<Options> {
  readonly trace: Trace;
  /** Traceを生成した、評価に渡すテキスト（前処理の後）。打てずに読み飛ばした文字の位置を知るために読む */
  readonly text: string;
  readonly analysis: AggregatedAnalysisResult;
  readonly metrics: Metrics;
  readonly options: Options;
  /** このTraceを打つ物理配列と指の割り当て（Traceのキーに入っている） */
  readonly geometry: Geometry;
  /** 抽出が読む資産の値 */
  readonly assets: ExtractionAssets;
  /**
   * Traceと構造解析の入力が同じなら同じ値、違えば別の値になる短い識別子。`options` と `assets` を変えても変わらない。
   * 抽出の結果を作り直した時に、元の入力が同じかどうかを結果の側から見分けるために使う。
   */
  readonly basisId: string;
  /** N感度など、追加のTraceが要る抽出だけが使う。多くの抽出は無視してよい。 */
  readonly requestTrace: TraceRequester;
  /**
   * このTraceのキーの詳細（仕様 §11.11）。呼んだ時に初めて計算し、同じTrace（と物理配列）を見る
   * 抽出どうしでは1回の計算を共有する。キーの詳細を使わない抽出は呼ばなければ計算しない。
   */
  readonly keyDetails: () => KeyDetails;
}

/** 集合対象の抽出が受け取る、集合の1メンバー分のTrace結果・解釈結果。 */
export interface AnalyzerSetMember {
  readonly target: AnalysisTarget;
  /** Traceを生成した、評価に渡すテキスト（前処理の後）。engineが組み立てる時は必ず持ち、文字の列を読む抽出が使う。テストの材料は、読まない抽出に対しては省略できる。 */
  readonly text?: string;
  readonly trace: Trace;
  readonly analysis: AggregatedAnalysisResult;
  readonly metrics: Metrics;
  /**
   * このメンバーの配列・物理配列・Trace方針。Traceを読まず、項目を自分で打鍵して集計する抽出（表を入力にする解析）が使う。
   * engineが組み立てる時は必ず持ち、テストの材料は、読まない抽出に対しては省略できる。
   */
  readonly setup?: TableAnalysisSetup;
  /**
   * このメンバー（Setup）自身の解決済み入力を土台にした`TraceRequester`。
   *
   * 集合レベルに1つの窓口（`members`の先頭を土台にする）は置かず、メンバーごとに持たせる。
   * N感度は集合の各メンバーごとに独立したNの掃引が要り、先頭だけを土台にする窓口では
   * 他メンバーの`text`/`layout`/`geometry`を再現できないため
   * （engine側の実装は`engine/cache.ts`の`getSetExtraction`が
   * 解決できたメンバーそれぞれに対して`createTraceRequesterFor`を呼ぶ）。
   */
  readonly requestTrace: TraceRequester;
  /** このメンバーの入力が持つ、抽出が読む資産の値。engineが組み立てる時は必ず持ち、テストの材料は省略できる（省略は`DEFAULT_EXTRACTION_ASSETS`と同じ）。 */
  readonly assets?: ExtractionAssets;
  /**
   * `assets.keystrokeRecord`を、このメンバーの今の入力と照らした結果（`spec/keystroke-record.md` §4.1）。
   * 記録が無い、または記録の対象がこのメンバーでない時は`undefined`。呼んだ時に初めて計算する。
   * 打鍵の列を作り直す計算なので、engineが持つ。テストの材料は省略できる。
   */
  readonly recordCheck?: () => RecordCheck | undefined;
  /**
   * 器が別に用意したテキスト（`ExtractionAssets.textSet`の1本。読みに直した後・前処理の前）を、このメンバーの条件で評価に渡す形にする。
   * 前処理は、評価に渡すテキストと同じ関数（`engine/resolved-input.ts`の`evaluationInputOf`）で行うので、同じテキストを選んで測った値と一致する。
   * 前処理の後のテキストが計算を始められる長さを超える時は、失敗の文を返す。engineが組み立てる時は必ず持ち、テストの材料は省略できる。
   */
  readonly prepareText?: (source: SourceText) => PreparedText;
  /**
   * このメンバーに対する部分結果を、`key`で覚えて使い回す。覚えていれば`compute`を呼ばずにその値を返し、
   * 無ければ`compute`の値を覚えて返す。`key`はメンバーの中身（テキスト・配列・物理配列・Trace方針・解釈）と
   * Analyzerの組ごとに別の入れ物になるので、Analyzer内で部分結果を区別できればよい。
   * 値は覚えた後に書き換えない。`compute`の結果は入力だけで決まる（同じ`key`なら同じ値）こと。
   * 集合の抽出が、`SetAnalyzerWarmup`で先に求めた部分結果を読むのに使う。
   */
  readonly remember: <T>(key: string, compute: () => T) => T;
}

/** 何も覚えずに毎回`compute`を呼ぶ`AnalyzerSetMember.remember`。テストの材料と、覚える入れ物を持たない呼び出しが使う。 */
export function noRemember<T>(_key: string, compute: () => T): T {
  return compute();
}

/**
 * 集合の抽出のうち、メンバーごと・段ごとに分けて先に求めておける部分。
 * 呼び出し側（Worker越しの依頼）は、抽出を頼む前に`steps`個の段を1段ずつ小さい依頼として送る。
 * ほかの依頼が間に入れるので、1回の抽出が長い間ほかのペインの計算を止めない。
 * `run`は求めた値を`AnalyzerSetMember.remember`に覚えさせ、抽出が同じ`key`でそれを読む。
 * 先に`run`を呼ばなくても抽出の値は変わらない（覚えていなければ抽出が自分で求める）。
 */
export interface SetAnalyzerWarmup {
  /** メンバー1件あたりの段の数。 */
  readonly steps: number;
  run(member: AnalyzerSetMember, step: number): void;
}

/**
 * 集合の1メンバーの解決が失敗した時の値。
 *
 * 集合対象では、メンバーの一部が失敗（Setup参照切れ・このテキストに使えない配列・
 * 物理配列を組み立てられない）しても集合全体を`failed`にしない。失敗したメンバーは
 * `members`からは外し、代わりにこの値として`failures`へ積む。`kind`は`engine/resolved-input.ts`の`ResolvedInputError.kind`と
 * 同じ語彙にするが、`analyzers/contract.ts`（契約側）は`engine`をimportできない
 * （依存の規則）ため、ここでは文字列リテラルとして複製する。表示用の文言
 * （`message`）はengine側（`resolveEngineInput`を呼ぶ側）が組み立てて渡す。
 */
export interface AnalyzerSetMemberFailure {
  readonly target: AnalysisTarget;
  readonly kind: 'reference' | 'incompatible-text' | 'geometry' | 'keys-missing' | 'text-too-long' | 'target-missing' | 'layout-table';
  readonly message: string;
}

/**
 * 集合対象の抽出に渡す値。
 *
 * 集合レベルの`requestTrace`は持たない。
 * 追加のTraceが要る抽出（N感度等）は`members[i].requestTrace`（メンバーごとの窓口）を使う。
 * 「集合のどのメンバーを基準にするか一意に決まらない」問題は、窓口をメンバーへ分配する
 * ことで解消する（1つの集合レベル窓口が先頭メンバーだけを土台にすると、
 * メンバーごとに異なる`text`/`layout`/`geometry`を再現できない）。
 */
export interface SetAnalyzerExtractContext<Options> {
  readonly members: readonly AnalyzerSetMember[];
  /** 解決に失敗したメンバー。空配列なら全メンバーが解決できている。 */
  readonly failures: readonly AnalyzerSetMemberFailure[];
  readonly options: Options;
}

/** 入れ忘れ防止テストの材料（`options`以外の`extract`の引数 + 基準のOptions値）。 */
export type SingleOptionsDisciplineFixture<Options> = OptionsDisciplineFixture<Options, Omit<SingleAnalyzerExtractContext<Options>, 'options'>>;
export type SetOptionsDisciplineFixture<Options> = OptionsDisciplineFixture<Options, Omit<SetAnalyzerExtractContext<Options>, 'options'>>;

// ---------------------------------------------------------------------------
// AnalyzerDefinition
// ---------------------------------------------------------------------------

/**
 * `SingleAnalyzerDefinition`/`SetAnalyzerDefinition`の“証”。
 *
 * この`unique symbol`はこのモジュールの外へexportしないので、外のコードはこのキーを
 * 持つオブジェクトリテラルを書けない。結果として、この2つの型はオブジェクトリテラルを
 * 手組みして満たすことができず、`defineSingleAnalyzer`/`defineSetAnalyzer`（このファイルの
 * 中でだけこのsymbolを使える）を経由してしか作れなくなる。狙いは`defaultOptions`/
 * `decodeOptions`/`extractKeyOf`を宣言（`options.ts`）からしか得られない状態を
 * 型検査でも強制すること: 手組みで3つを個別に書ける経路が残っていると、
 * 「抽出に効く設定をextractKeyOfへ入れ忘れる」事故がAnalyzerを足すたびに再発しうる。
 */
const ANALYZER_DEFINITION_BRAND: unique symbol = Symbol('AnalyzerDefinition');

/**
 * `AnalyzerDefinition` を対象の種類で2つに分ける（Analyzerの対象はSetup 1つかSetupの集合）。1つの型に両方の形を詰め込むと、`cardinality` によって `extract` の引数の
 * 形が変わることをTypeScriptの型で表現しづらくなる（呼び出し側で毎回絞り込みが要る）ため、
 * 判別可能なUnionの片側ずつを別の型として定義し、`AnalyzerDefinition` はその合併にする。
 */
export interface SingleAnalyzerDefinition<Options = unknown, Extracted = unknown> {
  readonly [ANALYZER_DEFINITION_BRAND]: 'single';
  readonly id: string;
  readonly cardinality: 'single';
  readonly defaultOptions: Options;
  /**
   * 保存された解析設定をdecodeする（`#input/codec` の `decodeField` 等と同じ作法。
   * 未知・壊れた値は診断を積んで既定値へ戻す。例外を投げない）。
   */
  decodeOptions(raw: unknown, diagnostics: CodecDiagnostic[]): Options;
  /**
   * 解析設定のうち抽出に効く部分だけを取り出す（解析設定は「抽出に効くもの」と
   * 「見た目だけのもの」をAnalyzerごとに宣言する）。ここで返した値がそのまま抽出の
   * キャッシュキーへ畳み込まれる（`engine/keys.ts` の `analyzerExtractionKeyOf`）ので、
   * 見た目だけの項目（色・並び順の表示切替等）はここで返り値から外す。
   * それだけで「見た目だけの設定変更では抽出を走らせない」が実現する
   * （engine側で二重に判定しない）。
   */
  extractKeyOf(options: Options): unknown;
  /**
   * 抽出が読む資産のうち、解析設定に照らして実際に結果へ入る分だけを返す。ここで返した値が抽出のキーに畳み込まれる
   * ので、資産を読まない設定の時は資産が変わっても抽出を作り直さない。資産を読まないAnalyzerは常に`null`を返す。
   */
  assetsKeyOf(options: Options, assets: ExtractionAssets): unknown;
  /** 抽出の純関数。Trace・解釈・options・資産以外の外部状態を参照しない。 */
  extract(context: SingleAnalyzerExtractContext<Options>): Extracted;
  /**
   * 入れ忘れ防止テストの材料。`defineSingleAnalyzer`が必須で
   * 要求するので、宣言（items）だけ書いてテストの材料を用意し忘れる、という状態を
   * 型検査の時点で作れない。`extract`は、この定義の`extract`を材料の文脈とOptionsから
   * 組んだ引数で呼ぶ。横断テスト（`test/analyzer-options-discipline.test.ts`）が
   * これを使って全Analyzerへ`checkOptionsDiscipline`（`options.ts`）を回す。
   */
  readonly optionsDiscipline: OptionsDisciplineCheck<Options, Extracted>;
  /**
   * 宣言（`options.ts`の`items`）そのもの。ジェネリックを`OptionsRegistry`まで消した形
   * （`OptionsValueMap<R>`が`Options`と一致する保証をこの型だけでは表現できないため）。
   * `test/analyzer-options-discipline.test.ts`が個別のAnalyzerユニットをimportできない
   * 場所（analyzers/直下・engineから）から動的に読み込んだ定義を検査するために使う
   * （`items`の`affects`宣言が要る。`extractKeyOf`は上の`extractKeyOf`をそのまま使う）。
   */
  readonly optionsItems: OptionsRegistry;
}

export interface SetAnalyzerDefinition<Options = unknown, Extracted = unknown> {
  readonly [ANALYZER_DEFINITION_BRAND]: 'set';
  readonly id: string;
  readonly cardinality: 'set';
  readonly defaultOptions: Options;
  decodeOptions(raw: unknown, diagnostics: CodecDiagnostic[]): Options;
  extractKeyOf(options: Options): unknown;
  /** `SingleAnalyzerDefinition.assetsKeyOf` と同じ。メンバーごとに呼び、抽出のキーに畳み込む。資産を読まなければ常に`null`。 */
  assetsKeyOf(options: Options, assets: ExtractionAssets): unknown;
  extract(context: SetAnalyzerExtractContext<Options>): Extracted;
  /** 抽出を小さい段に分けて先に求められるAnalyzerだけが持つ。 */
  readonly warmup?: SetAnalyzerWarmup;
  readonly optionsDiscipline: OptionsDisciplineCheck<Options, Extracted>;
  readonly optionsItems: OptionsRegistry;
}

export type AnalyzerDefinition<Options = unknown, Extracted = unknown> =
  | SingleAnalyzerDefinition<Options, Extracted>
  | SetAnalyzerDefinition<Options, Extracted>;

// ---------------------------------------------------------------------------
// 宣言（options.ts）からAnalyzerDefinitionを組み立てる
// ---------------------------------------------------------------------------

/**
 * `defaultOptions` / `decodeOptions` / `extractKeyOf`を`OptionsDefinition`（`options.ts`。
 * 項目ごとの宣言）から導いて`SingleAnalyzerDefinition`を組み立てる。
 * Analyzerが手書きで上書きできる口は作らない: この3つを個別に上書きする引数は
 * 存在しない。Analyzer実装が書くのは`id`・`options`（宣言）・`extract`・
 * `optionsDiscipline`（入れ忘れ防止テストの材料）だけ。
 * `optionsDiscipline`は省略できない必須のconfigフィールドなので、宣言（items）は
 * 書いたがテストの材料を用意し忘れる、という状態を型検査で防ぐ。
 */
export function defineSingleAnalyzer<R extends OptionsRegistry, Extracted>(config: {
  readonly id: string;
  readonly options: OptionsDefinition<R>;
  readonly extract: (context: SingleAnalyzerExtractContext<OptionsValueMap<R>>) => Extracted;
  /** 抽出が資産を読むAnalyzerだけが渡す。省略すると資産はキーに入れない。 */
  readonly assetsKeyOf?: (options: OptionsValueMap<R>, assets: ExtractionAssets) => unknown;
  readonly optionsDiscipline: SingleOptionsDisciplineFixture<OptionsValueMap<R>>;
}): SingleAnalyzerDefinition<OptionsValueMap<R>, Extracted> {
  return {
    [ANALYZER_DEFINITION_BRAND]: 'single',
    id: config.id,
    cardinality: 'single',
    defaultOptions: config.options.defaultOptions,
    decodeOptions: config.options.decodeOptions,
    extractKeyOf: config.options.extractKeyOf,
    assetsKeyOf: config.assetsKeyOf ?? (() => null),
    extract: config.extract,
    optionsDiscipline: {
      sample: config.optionsDiscipline.sample,
      alternates: config.optionsDiscipline.alternates,
      extract: (options) => config.extract({ ...config.optionsDiscipline.context(), options }),
    },
    optionsItems: config.options.items,
  };
}

/** `defineSingleAnalyzer`の集合対象版。 */
export function defineSetAnalyzer<R extends OptionsRegistry, Extracted>(config: {
  readonly id: string;
  readonly options: OptionsDefinition<R>;
  readonly extract: (context: SetAnalyzerExtractContext<OptionsValueMap<R>>) => Extracted;
  /** 抽出が資産を読むAnalyzerだけが渡す。省略すると資産はキーに入れない。 */
  readonly assetsKeyOf?: (options: OptionsValueMap<R>, assets: ExtractionAssets) => unknown;
  /** 抽出を小さい段に分けて先に求められるAnalyzerだけが渡す。 */
  readonly warmup?: SetAnalyzerWarmup;
  readonly optionsDiscipline: SetOptionsDisciplineFixture<OptionsValueMap<R>>;
}): SetAnalyzerDefinition<OptionsValueMap<R>, Extracted> {
  return {
    [ANALYZER_DEFINITION_BRAND]: 'set',
    id: config.id,
    cardinality: 'set',
    defaultOptions: config.options.defaultOptions,
    decodeOptions: config.options.decodeOptions,
    extractKeyOf: config.options.extractKeyOf,
    assetsKeyOf: config.assetsKeyOf ?? (() => null),
    extract: config.extract,
    ...(config.warmup === undefined ? {} : { warmup: config.warmup }),
    optionsDiscipline: {
      sample: config.optionsDiscipline.sample,
      alternates: config.optionsDiscipline.alternates,
      extract: (options) => config.extract({ ...config.optionsDiscipline.context(), options }),
    },
    optionsItems: config.options.items,
  };
}

// ---------------------------------------------------------------------------
// AnalyzerInstance
// ---------------------------------------------------------------------------

/**
 * ペインに置かれた1個のAnalyzerが見る対象。
 *
 * 対象そのものの形（配列かSetupか）は`AnalysisTarget`（`input/setup/target.ts`）が持つ。ここはその1個か集合かだけを表す最小形: 単一対象Analyzer
 * （`SingleAnalyzerDefinition`）は`single`、集合対象Analyzer（`SetAnalyzerDefinition`）は
 * `set`を使う。
 * Workspaceの「Workspaceに従う / 固定」はまだここに無い
 * （host/Workspace未着手のため、今は持たない）。
 * 将来足す時は `kind` を増やす形を想定する（例: `{ kind: 'follows-workspace' }`）。
 */
export type AnalyzerTarget =
  | { readonly kind: 'single'; readonly target: AnalysisTarget }
  | { readonly kind: 'set'; readonly targets: readonly AnalysisTarget[] };

/** ペインに置かれた1個のAnalyzer。 */
export interface AnalyzerInstance<Options = unknown> {
  readonly id: string;
  readonly definitionId: string;
  readonly options: Options;
  readonly target: AnalyzerTarget;
}
