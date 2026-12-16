import {
  defineSetAnalyzer,
  type AnalyzerSetMember,
  type AnalyzerSetMemberFailure,
  type SetAnalyzerDefinition,
  type SetAnalyzerExtractContext,
  type SetAnalyzerWarmup,
} from '#analyzers/contract.ts';
import { analysisTargetKey } from '#input/setup/index.ts';
import { BUILTIN_TEXTS, type BuiltinText } from '#input/text/builtin.ts';
import { CORPUS_ENTRIES } from '#input/text/samples.ts';
import { DEFAULT_METRIC_CONDITIONS } from '#interpretation/metrics.ts';
import { readyTextSetEntry, textSetKey, type TextSetEntry } from '#interpretation/text-set.ts';
import { generateTrace } from '#trace/generate.ts';
import { computeControlColumnValues, type ControlColumnValues } from '../comparison-column-values.ts';
import { DISCIPLINE_TARGET_A, disciplineMember, disciplineSetContext, generateDisciplineTrace } from '../set-discipline-material.ts';
import { ALTERNATE_TEXT_COMPARISON_OPTIONS, DEFAULT_TEXT_COMPARISON_OPTIONS, textComparisonOptions, type TextComparisonOptions } from './options.ts';

/**
 * テキスト別の比較の抽出。
 *
 * 距離モデルは変えない。同梱の日本語のテキストのうち、分野ごとの13本を1本ずつ、メンバー自身の入力（配列・物理配列・指の割り当て・条件）のまま打ち、
 * 比較表と同じ関数（`computeControlColumnValues`）で測る。テキストは器が読みに直して`ExtractionAssets.textSet`で渡し、
 * 前処理は評価に渡すテキストと同じ関数（`AnalyzerSetMember.prepareText`）で通す。
 * 追加のTraceは`TraceRequester`で頼み、キャッシュに積まない。追加のTraceは、テキストの数 × メンバーの数になる。
 */

/**
 * 並べるテキスト。組み込みのうち、選んだ時に本文を読み込むテキストから、他のテキストを混ぜた「混合」を除いた13本。
 * 並びは組み込みの一覧と同じ順で、横軸の並びになる。
 */
export const TEXT_COMPARISON_TEXTS: readonly BuiltinText[] = CORPUS_ENTRIES.filter((entry) => entry.language === 'ja' && entry.sampleId !== 'mixed').map(
  (entry) => {
    const text = BUILTIN_TEXTS.find((builtin) => builtin.lazyBody?.sampleId === entry.sampleId);
    if (text === undefined) throw new Error(`組み込みのテキストに ${entry.sampleId} が無い`);
    return text;
  },
);

export const TEXT_COMPARISON_TEXT_IDS: readonly string[] = TEXT_COMPARISON_TEXTS.map((text) => text.id);

/** テキスト1本（列）の状態。`failure`は本文を取得できなかった（`body`）か、読みに直せなかった（`reading`）テキスト。 */
export interface TextComparisonColumn {
  readonly id: string;
  readonly failure: 'body' | 'reading' | undefined;
}

/** 1配列・1テキストの値。前処理の後のテキストが長すぎて計算を始められない時は失敗の文を持つ。 */
export type TextComparisonCell = { readonly kind: 'ok'; readonly values: ControlColumnValues } | { readonly kind: 'failed'; readonly message: string };

export interface TextComparisonOkRow {
  readonly kind: 'ok';
  readonly targetKey: string;
  /** 列と同じ並び。失敗した列は`undefined` */
  readonly cells: readonly (TextComparisonCell | undefined)[];
}

export interface TextComparisonFailedRow {
  readonly kind: 'failed';
  readonly targetKey: string;
  readonly failureKind: AnalyzerSetMemberFailure['kind'];
  readonly message: string;
}

export type TextComparisonRow = TextComparisonOkRow | TextComparisonFailedRow;

export interface TextComparisonExtracted {
  /** テキストの並び。器が渡した組の順 */
  readonly columns: readonly TextComparisonColumn[];
  /** 集合の各枠（配列かSetup）ぶんの行。並び順に表示上の意味は無い */
  readonly rows: readonly TextComparisonRow[];
}

function textSetOf(member: AnalyzerSetMember): readonly TextSetEntry[] {
  const textSet = member.assets?.textSet;
  if (textSet === undefined) throw new Error('テキスト別の比較の抽出に、テキストの組が渡されていない');
  return textSet;
}

/** テキスト1本を測った値。メンバーに覚えさせ、先に`textComparisonWarmup`で求めてあれば作り直さない。 */
function cellOf(member: AnalyzerSetMember, entry: Extract<TextSetEntry, { status: 'ready' }>): TextComparisonCell {
  return member.remember(`text:${entry.id}:${entry.contentKey}`, (): TextComparisonCell => {
    if (member.prepareText === undefined) throw new Error('テキスト別の比較の抽出に、テキストを評価に渡す形にする関数が渡されていない');
    const prepared = member.prepareText(entry.source);
    if (!prepared.ok) return { kind: 'failed', message: prepared.message };
    const trace = member.requestTrace.requestTrace(prepared.input);
    return { kind: 'ok', values: computeControlColumnValues(trace, member.metrics.conditions) };
  });
}

/** 1行ぶんの値。 */
export function computeTextComparisonRow(member: AnalyzerSetMember): TextComparisonOkRow {
  return {
    kind: 'ok',
    targetKey: analysisTargetKey(member.target),
    cells: textSetOf(member).map((entry) => (entry.status === 'ready' ? cellOf(member, entry) : undefined)),
  };
}

/**
 * テキストのTraceを1本ずつの段に分けて先に求める。1段はテキスト1本の前処理とTraceの計算で、
 * 抽出全体（配列の数 × 13本）をひと息に計算しないための分け目になる。
 */
export const textComparisonWarmup: SetAnalyzerWarmup = {
  steps: TEXT_COMPARISON_TEXTS.length,
  run(member, step) {
    const entry = textSetOf(member)[step];
    if (entry?.status === 'ready') cellOf(member, entry);
  },
};

export function computeTextComparisonExtraction(
  members: readonly AnalyzerSetMember[],
  failures: readonly AnalyzerSetMemberFailure[],
): TextComparisonExtracted {
  const first = members[0];
  const columns: TextComparisonColumn[] =
    first === undefined ? [] : textSetOf(first).map((entry) => ({ id: entry.id, failure: entry.status === 'failed' ? entry.stage : undefined }));
  const rows: TextComparisonRow[] = members.map(computeTextComparisonRow);
  for (const failure of failures) {
    rows.push({ kind: 'failed', targetKey: analysisTargetKey(failure.target), failureKind: failure.kind, message: failure.message });
  }
  return { columns, rows };
}

// ---------------------------------------------------------------------------
// 入れ忘れ防止テストの材料
// ---------------------------------------------------------------------------

const FIXTURE_TEXTS = ['たちつてとなにぬねの', 'はひふへほまみむめも'];

function fixtureMembers(): readonly AnalyzerSetMember[] {
  const { layout, geometry, policy, trace } = generateDisciplineTrace(FIXTURE_TEXTS[0] ?? '');
  const textSet: TextSetEntry[] = [
    ...FIXTURE_TEXTS.map((text, index) => readyTextSetEntry(`fixture-${index}`, { text })),
    { id: 'fixture-failed', status: 'failed', stage: 'body' },
  ];
  return [
    disciplineMember(DISCIPLINE_TARGET_A, {
      trace,
      // この抽出が読まない値は材料に含めない
      analysis: undefined as never,
      metrics: { conditions: DEFAULT_METRIC_CONDITIONS } as never,
      assets: { textSet } as never,
      prepareText: (source) => ({ ok: true, input: { text: source.text, comboBarriers: [], notationWords: [] } }),
      requestTrace: { requestTrace: (request) => generateTrace(request.text ?? '', layout, geometry, policy) },
    }),
  ];
}

/** engine（`engine/cache.ts`の`getSetExtraction`）が呼ぶ、Analyzer契約の実体。 */
export const textComparisonDefinition: SetAnalyzerDefinition<TextComparisonOptions, TextComparisonExtracted> = defineSetAnalyzer({
  id: 'text-comparison',
  options: textComparisonOptions,
  extract(context: SetAnalyzerExtractContext<TextComparisonOptions>): TextComparisonExtracted {
    return computeTextComparisonExtraction(context.members, context.failures);
  },
  // テキストの組の中身が変わった時だけ抽出を作り直す。組を読まない他のAnalyzerには関わらない
  assetsKeyOf: (_options, assets) => (assets.textSet === undefined ? null : textSetKey(assets.textSet)),
  warmup: textComparisonWarmup,
  optionsDiscipline: {
    sample: DEFAULT_TEXT_COMPARISON_OPTIONS,
    alternates: ALTERNATE_TEXT_COMPARISON_OPTIONS,
    context: () => disciplineSetContext(fixtureMembers()),
  },
});
