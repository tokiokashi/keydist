import type { ComponentType, ReactNode } from 'react';
import type { Geometry } from '#input/shapes/geometry.ts';
import type { LayoutCategory } from '#input/layouts/layout-category.ts';
import type { Layout } from '#input/layouts/types.ts';
import type { KeyDetails } from '#interpretation/key-detail.ts';
import type { TraceSummary } from '#trace/generate.ts';
import type { NgramTableAsset } from '#interpretation/ngram-table-asset.ts';
import type { BuiltinText } from '#input/text/builtin.ts';
import type { PaneHelp } from './pane-help.tsx';
import type { TargetMark } from '#ui/theme/target-marks.ts';
import type { SetAnalyzerDefinition, SingleAnalyzerDefinition } from './contract.ts';
import type { UrlOptionsCodec } from './options.ts';
import type { CurrentAnalysisExtracted, CurrentAnalysisState } from './current-analysis.ts';

/**
 * Analyzerがペインに渡すもの（docs/architecture.md「Analyzerがペインに渡すもの」）。
 *
 * 各Analyzerの`definition.tsx`がこの形のオブジェクトを1つexportし、ホスト（`hosts/`）と
 * 名前を出す場所（ペインの見出し・個別画面のh1・routeの`<title>`）はここから読む。
 * 名前を各所に直書きすると、名前を変えた時にサイドバーと見出しで食い違うため。
 *
 * `contract.ts`（純粋）に置かないのは、componentの型がReactに依存するから。engineは
 * `definition`（純粋な部分）しか知らない（docs/architecture.md「依存の規則」）。
 *
 * 本体（`Body`）のpropsはAnalyzerごとに違う（単一対象はTraceとレイアウト、集合は
 * 行ごとの表示名と色）ので型引数で受ける。解析設定（`Settings`）は全Analyzerで同じ形に揃え、
 * 小窓に置くホストの処理をAnalyzerごとに分けずに済むようにする。
 */
export interface AnalyzerSettingsProps<Options> {
  readonly options: Options;
  readonly onOptionsChange: (next: Options) => void;
}

/** 対象の選択に差し込む項目に渡す、集合のメンバー1つぶん。表示名はホストが集合に対して計算したもの。 */
export interface AnalyzerTargetCandidate {
  readonly key: string;
  readonly label: string;
  readonly fullName: string;
}

export interface AnalyzerTargetItemProps<Value> {
  readonly value: Value;
  readonly candidates: readonly AnalyzerTargetCandidate[];
  readonly onChange: (next: Value) => void;
}

/**
 * 見ている配列と定義を比べる相手の配列。`SingleAnalyzerPaneParts.comparesLayout` を宣言したAnalyzerにだけ渡す。
 * 相手の配列は、見ている配列と同じテキスト・条件で解決したもの。
 */
export interface LayoutComparison {
  /** 相手の配列を選ぶ操作（ホストが解析設定の値と結んだもの）。 */
  readonly picker: ReactNode;
  /** 相手を選んでいない状態に戻す。選んでいない時は `undefined`。 */
  readonly clear: (() => void) | undefined;
  readonly state:
    | { readonly status: 'none' }
    | { readonly status: 'ready'; readonly name: string; readonly layout: Layout }
    /** 選んだ配列が手持ちから消えた */
    | { readonly status: 'missing' }
    /** `message`は画面にそのまま出せる文（このテキストで使えない配列など）。 */
    | { readonly status: 'failed'; readonly message: string };
}

export interface AnalyzerPaneParts<Definition, Options, BodyProps, TargetItemValue = never> {
  /** engineが扱う純粋な部分（`contract.ts`の`defineSingleAnalyzer`/`defineSetAnalyzer`の結果）。 */
  readonly definition: Definition;
  /** 画面に出すAnalyzer名。 */
  readonly name: string;
  /** 何を描くかを1〜2文で。見出しのⓘで出す。操作の説明や経緯は書かない。 */
  readonly description: string;
  /** 短い説明に収まらない説明。あれば見出しのⓘは小窓ではなくモーダルを開く。 */
  readonly help?: PaneHelp | undefined;
  /** 本体の推奨幅 [rem]。省略すると既定（`recommended-width.ts`）。 */
  readonly recommendedWidthRem?: number;
  readonly Body: ComponentType<BodyProps>;
  /** 解析設定の項目が無いAnalyzerは省く。省くと、ペインに解析設定のボタンが出ない。 */
  readonly Settings?: ComponentType<AnalyzerSettingsProps<Options>>;
  /** 解析設定の各項目の「既定値へ戻す」と、解析設定のヘッダーの「すべて初期化」（Workspaceは⋯の「解析設定を初期化」）の戻す先。 */
  readonly defaultOptions: Options;
  /** 対象の集合に属する、このAnalyzerだけの項目（比較表の基準）。 */
  readonly TargetItem?: ComponentType<AnalyzerTargetItemProps<TargetItemValue>>;
}

/**
 * 図のキーの選択（物理キーの単位）。選んだキーは、同じペインの図どうしと、同じ対象を映す別のペインでまとめて強調する。
 * ホストが持ち主で、本体は強調する側と、押された時に知らせる側だけを受け持つ。
 */
export interface KeySelectionProps {
  /** 選んでいる物理キー。無ければ `undefined` */
  readonly selectedKeyId: string | undefined;
  /** 図のキーを押した。`anchor` は押したキーの要素で、小窓を寄せる基準になる */
  readonly onKeyPress: (keyId: string, anchor: Element) => void;
  /** 選択を解除（キーにフォーカスがある間のEscape） */
  readonly onClear: () => void;
}

/**
 * 単体の画面でSingleの対象の図の下に並べる、Multiの集合の対象1つぶん。計算は、その対象をSingleで選んだ時と
 * 同じ経路（解決→抽出）を対象ごとに通した結果。表示名と色はホストが画面に並ぶ集合に対して決めたもの。
 */
export interface SetTargetFigure<Extracted> {
  readonly key: string;
  readonly label: string;
  /** 集合によらない完全な名前。 */
  readonly fullName: string;
  /** Singleの対象と違う物理配列・条件を、名前の近くに出す短い断片。違いが無ければ空。 */
  readonly differences: readonly string[];
  /** 集合が配った色。まだ配られていない間は`undefined`。 */
  readonly color: string | undefined;
  readonly mark: TargetMark | undefined;
  readonly state:
    | { readonly status: 'ready'; readonly layout: Layout; readonly geometry: Geometry; readonly extracted: Extracted }
    | { readonly status: 'computing' }
    /** `message`は画面にそのまま出せる文（このテキストで使えない配列など）。 */
    | { readonly status: 'failed'; readonly message: string };
}

/**
 * 対象を1つ見るAnalyzer（Single）の本体に、ホストが渡すprops。どのSingleにも同じ形で渡し、
 * 使わないものは本体が受け取らなければよい。Singleのペインの組み立てはAnalyzerごとに分けず、
 * これを受ける`Body`だけが違う。
 */
export interface SingleBodyProps<Extracted, Options> {
  /**
   * 図のキーを選ぶ操作と、選んだキー。キーの詳細（`SingleAnalyzerPaneParts.keyDetailsOf`）を持つAnalyzerにだけ渡す。
   * 選択の持ち主と、クリックで開く小窓はホストが持つ。
   */
  readonly keySelection?: KeySelectionProps;
  /**
   * Singleの対象の図の下に並べる、Multiの集合の対象（Singleの対象は除く）。単体の画面で、
   * `SingleAnalyzerPaneParts.standaloneSetTargets`を宣言したAnalyzerにだけ渡す。Workspaceのペインは渡さない。
   * 集合に並べる対象が無い時は渡さない。
   */
  readonly setTargets?: readonly SetTargetFigure<Extracted>[];
  /**
   * Multiの集合を選ぶ操作（ホストが値と結んだもの）。Singleの対象の図と`setTargets`の格子の間に置く。
   * `standaloneSetTargets`を宣言したAnalyzerの単体の画面で、ホストが集合への書き込み口を持つ時だけ渡す。
   * 集合に並べる対象が無い時も渡す。
   */
  readonly setTargetPicker?: ReactNode;
  /** 定義を比べる相手の配列。`SingleAnalyzerPaneParts.comparesLayout` を宣言したAnalyzerにだけ渡す。 */
  readonly comparison?: LayoutComparison;
  readonly layout: Layout;
  readonly geometry: Geometry;
  /** Traceのうち打鍵の列を除いた部分。打鍵の列が要る本体は、抽出の結果に載せて読む（長いテキストでメインスレッドに抱えないため） */
  readonly trace: TraceSummary;
  readonly extracted: Extracted;
  readonly options: Options;
  /** 文節の区切りを使う設定の時の、区切りの用意の状態。`SingleAnalyzerPaneParts.usesSegmentation` を宣言したAnalyzerにだけ渡す。 */
  readonly segmentation?: SegmentationStatus;
  /** 図のそばで開く表示の調整の書き込み先。解析設定と同じ1つの値を書き換える。 */
  readonly onOptionsChange: (next: Options) => void;
  /**
   * 別のペインの図で押された文字位置へ移る操作（Workspace）。`SingleAnalyzerPaneParts.acceptsPlaybackSeek` を宣言したAnalyzerにだけ渡す。
   * 操作のたびに`revision`が増え、このペインが宛先の時だけ`charPosition`がある。
   */
  readonly playbackSeek?: PlaybackSeekDelivery;
  /**
   * 開いた時の最初の文字位置（個別画面。別の画面の図から開いた時）。`acceptsPlaybackSeek` を宣言したAnalyzerにだけ渡す。
   * 本体を最初に描く時にだけ読む。
   */
  readonly initialCharPosition?: number;
}

/**
 * Singleのホスト（単体ページ・Workspaceのペイン・ペイン本体）が引数に取る形。
 * 各Singleの`definition.tsx`がこの形のオブジェクトを1つexportし、ホストへ渡すだけで
 * 単体ページとWorkspaceのペインに載る。
 */
export interface SingleAnalyzerPaneParts<Options, Extracted>
  extends AnalyzerPaneParts<SingleAnalyzerDefinition<Options, Extracted>, Options, SingleBodyProps<Extracted, Options>> {
  /** 解析設定の共有リンクでの読み書き。`options.ts`の`defineOptions`の結果をそのまま渡す。 */
  readonly urlOptions: UrlOptionsCodec<Options>;
  /**
   * 抽出の結果から、キーの詳細（仕様 §11.11）を取り出す。持つAnalyzerだけが渡す。
   * 渡すと、ホストが図のキーの選択を本体へ渡し、キーを押した時の小窓を出す。
   */
  readonly keyDetailsOf?: (extracted: Extracted) => KeyDetails;
  /**
   * 単体の画面で、Singleの対象の図の下にMultiの集合の対象を並べることの宣言。持つAnalyzerだけが渡す。
   * 渡すと、単体の画面のホストが集合の対象を追加で計算して本体へ`setTargets`で渡し、
   * 並べる対象がある間だけペインの幅の上限を`recommendedWidthRem`に広げる。
   * 単体の画面のホストが集合への書き込み口を渡す時は、格子の上に集合を選ぶ操作も出す（`setTargetPicker`）。
   * Multiの集合は書き換えられる。Singleの値には書かない。
   */
  readonly standaloneSetTargets?: {
    /** 集合の対象を並べる間の、ペインの推奨幅 [rem]。 */
    readonly recommendedWidthRem: number;
  };
  /**
   * 条件の要約（閉じた1行・対象名の併記）に、基本の項目へ足して数える項目のid。このAnalyzerが読む条件だけを挙げる
   * （打鍵再生ならチェーン・アルペジオ）。挙げない項目は、モーダルの行としては編集できるが、
   * 読まない条件で測ったように読めないよう、要約には数えない。
   */
  readonly conditionExtraIds?: readonly string[];
  /**
   * 別の画面の図（Run Chart）で押された文字位置へ移れることの宣言。持つAnalyzerだけが立てる。
   * 立てると、Workspaceではホストが同じ対象を映すペインとして受け手に登録し、宛てられた操作を本体へ`playbackSeek`で渡す。
   * 個別画面では、開いた時の最初の文字位置（URLの `position`）を本体へ`initialCharPosition`で渡す。
   */
  readonly acceptsPlaybackSeek?: boolean;
  /**
   * 解析設定が文節の区切りを求めているか。持つAnalyzerだけが宣言する。
   * 求めている間だけ、ホストが分割器を読み込み、区切りを入力へ載せる（求めない設定では分割器に触れない）。
   */
  readonly usesSegmentation?: (options: Options) => boolean;
  /**
   * 見ている配列と定義を比べる相手の配列を、解析設定で選ぶことの宣言。持つAnalyzerだけが渡す。
   * 渡すと、ホストが相手の配列を見ている配列と同じテキスト・条件で解決し、選ぶ操作と一緒に本体へ`comparison`で渡す。
   */
  readonly comparesLayout?: {
    readonly layoutIdOf: (options: Options) => string | undefined;
    readonly withLayoutId: (options: Options, layoutId: string | undefined) => Options;
  };
}

/**
 * 集合を見るAnalyzer（Set）の本体に、ホストが渡すprops。どのSetにも同じ形で渡し、使わないものは
 * 本体が受け取らなければよい。`RowContext`は行ごとの表示に使う値で、Analyzerごとに
 * `SetAnalyzerPaneParts.rowContext`が作る。
 */
export interface SetBodyProps<Extracted, Options, RowContext> {
  readonly extracted: Extracted;
  /** 表示順（対象keyの列）。ホストが持つ集合の並び順。 */
  readonly order: readonly string[];
  readonly rowContext: ReadonlyMap<string, RowContext>;
  /** 集合の基準にする対象key。`undefined`は「基準なし」。基準を使わない本体は読まない。 */
  readonly baselineTargetKey: string | undefined;
  readonly options: Options;
  /** 本体の中で開く表示の調整の書き込み先。解析設定と同じ1つの値を書き換える。 */
  readonly onOptionsChange: (next: Options) => void;
  /** 図で押した点の位置から打鍵再生へ移る手段。`SetAnalyzerPaneParts.jumpsToPlayback` を宣言したAnalyzerにだけ渡す。 */
  readonly playbackJump?: PlaybackJump;
  /** 文節の区切りを使う設定の時の、区切りの用意の状態。`SetAnalyzerPaneParts.usesSegmentation` を宣言したAnalyzerにだけ渡す。 */
  readonly segmentation?: SegmentationStatus;
  /** 表を入力にする解析の、表の用意の状態。`SetAnalyzerPaneParts.ngramTable` を宣言したAnalyzerにだけ渡す。 */
  readonly ngramTable?: NgramTableStatus;
  /**
   * 表の元のテキストと同じテキストを今の解析で測った値の状態。`SetAnalyzerPaneParts.ngramTable.currentAnalysis` を宣言したAnalyzerに、
   * 表の元が選んだテキストの時だけ渡す（標準のコーパスの時は渡さない）。
   */
  readonly currentAnalysis?: CurrentAnalysisState;
  /** ペインで選べる打鍵の記録。`SetAnalyzerPaneParts.selectedRecordId` を宣言したAnalyzerにだけ渡す。 */
  readonly keystrokeRecords?: readonly KeystrokeRecordChoice[];
  /** 選んでいる打鍵の記録の、物理配列・指の割り当て・条件の名前。選んでいない時は渡さない。 */
  readonly keystrokeRecordTexts?: KeystrokeRecordTexts;
  /**
   * 図を画像にして書き出す手段（ホストが渡す）。結果は、できたら`true`、できなかったら`false`。
   * 書き出し先と、要素を画像にする処理はホストが持つ。
   */
  readonly copyFigureImage?: (source: FigureImageSource) => Promise<boolean>;
}

/** 選んだ打鍵の記録を取った時の値の名前（ホストが手持ちから引く）。 */
export interface KeystrokeRecordTexts {
  /** 項目名と値。 */
  readonly rows: readonly { readonly label: string; readonly value: string }[];
  /** 条件の項目の名前（`RecordConditions`の項目名）を、条件の要約と同じ名前にする。 */
  readonly conditionLabel: (key: string) => string;
}

/**
 * ペインで選べる打鍵の記録1件。評価に渡した本文の照合値が今のテキストと同じで、対象がペインの対象のどれかであるもの
 * （`spec/keystroke-record.md`）。
 */
export interface KeystrokeRecordChoice {
  readonly id: string;
  /** 記録の対象の表示名（集合に対して計算した名前）。 */
  readonly targetLabel: string;
  /** 記録の範囲（評価に渡した本文の文字位置の半開区間）。 */
  readonly rangeStart: number;
  readonly rangeEnd: number;
  /** 記録した日時（ISO 8601、UTC）。 */
  readonly recordedAt: string;
}

/**
 * 画像にする図。キャプションは`svg`の下に、`svg`の外の文字として描く。
 * 操作中の印（ポインターを重ねた・フォーカスした要素に付く`data-active`属性）は画像に含めない。
 */
export interface FigureImageSource {
  readonly svg: SVGSVGElement;
  readonly caption: Element;
  /** 画像に含める点の読み取りの行。無ければ`undefined`。 */
  readonly readout?: FigureImageReadout | undefined;
}

/** 読み取りの行の、頭の印と文。画面の見た目（色・大きさ・間隔）はこれらの要素から読む。 */
export interface FigureImageReadout {
  readonly row: Element;
  readonly mark: Element | null;
  readonly text: Element;
}

/**
 * 文節の区切りの用意の状態。`unsupported` は日本語以外のテキスト（分割器は日本語のモデルだけを使う）、
 * `failed` は分割器を読み込めなかった時。どちらも区切りを使わずに計算する。
 */
export type SegmentationStatus = 'ready' | 'unsupported' | 'failed';

/**
 * 表を入力にする解析の、表の用意の状態。`failed` は表を読み込めなかった・作れなかった時、
 * `unsupported` は表の元のテキストが日本語でない時、`empty` は表の元のテキストに数えられる文節が無い時で、どれも値を出さない。
 */
export type NgramTableStatus = 'ready' | 'failed' | 'unsupported' | 'empty';

/** 別のペインの図で押された文字位置への移動を、打鍵再生のペインに伝える形。宛先でなければ `charPosition` は `undefined`（番号だけ進む）。 */
export interface PlaybackSeekDelivery {
  /** 操作のたびに増える。本体は、当てた番号と比べて新しい操作だけを当てる */
  readonly revision: number;
  readonly charPosition: number | undefined;
}

/**
 * 図で押した点の文字位置から、打鍵再生へ移る手段（ホストが渡す）。
 * 移り方は画面で違う。Workspaceは、同じ対象を映す打鍵再生のペインを動かす（`destination: 'pane'`）。
 * 個別画面は、その対象の打鍵再生の画面を、文字位置を最初の再生位置にして開く（`destination: 'page'`）。
 */
export interface PlaybackJump {
  readonly destination: 'pane' | 'page';
  /** 対象（`targetKey`）の打鍵再生へ移れるか。個別画面は常に移れる。Workspaceは、同じ対象を映す打鍵再生のペインがある時だけ。 */
  readonly available: (targetKey: string) => boolean;
  /** 対象の打鍵再生の、文字位置（計算に使ったテキストの文字位置。先頭が0）へ移る。 */
  readonly jump: (targetKey: string, charPosition: number) => void;
}

/** 行の文脈を作る時の、解決した配列・物理配列・指割当の名前。対象を解決できなかった行には無い。 */
export interface SetRowHeader {
  readonly layoutName: string;
  /** 配列の分類（かな配列・ローマ字配列・漢直）。 */
  readonly layoutCategory: LayoutCategory;
  readonly shapeName: string;
  readonly fingerAssignmentName: string;
}

/** `SetAnalyzerPaneParts.rowContext`に渡す、集合のメンバー1つぶん。表示名や色はホストが集合に対して決めたもの。 */
export interface SetRowSource {
  readonly targetKey: string;
  readonly label: string;
  /** 集合によらない完全な名前。 */
  readonly fullName: string;
  /** 解決できた時だけある。 */
  readonly header: SetRowHeader | undefined;
  /** 集合が配った色。まだ配られていない間は`undefined`。 */
  readonly color: string | undefined;
  readonly mark: TargetMark | undefined;
}

/** 表を入力にするAnalyzerが、解析設定と表から決める値。 */
export interface NgramTableDeclaration<Options> {
  /** 解析設定が選ぶ表の次数。選べない次数なら、ホストが選べる次数の最大に直す。 */
  readonly orderOf: (options: Options) => number;
  /** 解析設定が、アプリで選んだテキストから表を作る設定か。そうなら、ホストがテキストの選択を出し、テキストから表を作る。 */
  readonly usesText: (options: Options) => boolean;
  /** 条件の要約に添える出どころ（表の元のテキスト・次数・先読み・区切り・読みの変換・表の規模）。表を読み込む前は`undefined`が渡る。 */
  readonly provenance: (asset: NgramTableAsset | undefined, options: Options) => readonly { readonly label: string; readonly value: string }[];
  /**
   * 表の元のテキストと同じテキストを今の解析（評価に渡すテキストを頭から打鍵する解析）で測って、表による解析の値と並べる抽出。
   * `usesText`の設定の時だけ、ホストが評価に渡すテキストで対象を解決して依頼し、結果を本体へ`currentAnalysis`で渡す。
   * 表による解析の対象の解決（固定の最小のテキスト）とは別の依頼で、解析設定を持たない。
   */
  readonly currentAnalysis?: SetAnalyzerDefinition<Record<string, never>, CurrentAnalysisExtracted>;
}

/**
 * Setのホスト（単体ページ・Workspaceのペイン・ペイン本体）が引数に取る形。
 * 各Setの`definition.tsx`がこの形のオブジェクトを1つexportし、ホストへ渡すだけで
 * 単体ページとWorkspaceのペインに載る。
 */
export interface SetAnalyzerPaneParts<Options, Extracted, RowContext>
  extends AnalyzerPaneParts<SetAnalyzerDefinition<Options, Extracted>, Options, SetBodyProps<Extracted, Options, RowContext>, string | undefined> {
  /** 解析設定の共有リンクでの読み書き。`options.ts`の`defineOptions`の結果をそのまま渡す。 */
  readonly urlOptions: UrlOptionsCodec<Options>;
  /** 本体が行ごとに使う文脈を作る。`undefined`を返した行は本体へ渡さない。 */
  readonly rowContext: (source: SetRowSource) => RowContext | undefined;
  /**
   * 条件の要約・条件の編集・表示名の作り分けから除く項目のid。このAnalyzerが自分で振る軸など、
   * 全員に共通の軸として別に見せる項目を挙げる。
   */
  readonly conditionExcludeIds?: readonly string[] | ((options: Options) => readonly string[]);
  /**
   * Workspaceのペインで、画面に入るまで計算を始めない。計算が長く、いつも見ているとは限らないAnalyzerだけが立てる。
   * 個別画面は開いた時に計算する。
   */
  readonly computeOnlyWhenOnScreen?: boolean;
  /**
   * 図で押した点の位置から打鍵再生へ移ることの宣言。持つAnalyzerだけが立てる。
   * 立てると、ホストが移る手段を本体へ`playbackJump`で渡す。
   */
  readonly jumpsToPlayback?: boolean;
  /**
   * 解析設定が文節の区切りを求めているか。持つAnalyzerだけが宣言する。
   * 求めている間だけ、ホストが分割器を読み込み、区切りを入力へ載せる（求めない設定では分割器に触れない）。
   */
  readonly usesSegmentation?: (options: Options) => boolean;
  /**
   * 表を入力にする解析（`spec/distance-model.md` §13）の宣言。持つAnalyzerだけが渡す。
   * 宣言すると、ホストが表（同梱の標準のコーパスの表、またはアプリで選んだテキストから作った表）を用意し、
   * 評価に渡すテキストの代わりに日本語の最小のテキストで対象を解決し（選んだテキストは対象の解決を変えず、表を作る入力にだけ使う）、
   * 解析設定が選ぶ次数の表を入力へ載せる。選べる次数は`useNgramTableChoices`で入力部品へ渡す。
   */
  readonly ngramTable?: NgramTableDeclaration<Options>;
  /**
   * 評価に渡すテキストの代わりに測る、組み込みのテキストの組（並びは図と表の列の並び）。持つAnalyzerだけが宣言する。
   * 宣言すると、ホストが本文を取得して読みに直し（利用者の読みの修正を当てる）、`ExtractionAssets.textSet`に載せる。
   * 対象は日本語の最小のテキストで解決し、文脈バーのテキストは読まない。組の用意が済むまで依頼を出さない。
   */
  readonly textSet?: readonly BuiltinText[];
  /**
   * 解析設定が選んでいる打鍵の記録の`id`（選んでいなければ空）。持つAnalyzerだけが宣言する。
   * 宣言すると、ホストが手元の記録から選んだ記録を引いて入力へ載せ、選べる記録の一覧を本体へ`keystrokeRecords`で渡す。
   */
  readonly selectedRecordId?: (options: Options) => string;
  /**
   * ペインの見出しの行に、対象の欄の隣へ足す部品。解析設定のうち、小窓を開かずに変えたい項目だけを置く。
   * 値の持ち主は解析設定のままで、`Settings` と同じ値と通知を受け取る。持たないAnalyzerは何も足さない。
   */
  readonly HeaderControl?: ComponentType<AnalyzerSettingsProps<Options>>;
}
