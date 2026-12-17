import { countBigramCombinations } from '#interpretation/bigram-combinations.ts';
import type { AggregatedAnalysisResult } from '#interpretation/structure/aggregate.ts';
import { analyzeHandRhythm, type HandRhythmAggregate } from '#interpretation/structure/hand-rhythm.ts';
import {
  adjacentMeanStdDev,
  computeTraceScalars,
  rightHandPressShare,
  rightHandShare,
  sameFingerRate,
  type Metrics,
  type MetricConditions,
} from '#interpretation/metrics.ts';
import { computeTriggerParticipation, type TriggerParticipation } from '#interpretation/trigger-participation.ts';
import type { Trace } from '#trace/generate.ts';
import type { ComparisonColumnId } from './comparison-column-text.ts';

/**
 * 比較表の列の値。比較表（`comparison/`）と、同じ列を軸に取る散布図（`scatter/`）が読む。
 * Analyzerどうしは互いをimportできないので、`analyzers/`直下に置く。
 * `Metrics`と`Trace`から読み出すだけの写像で、独自の派生指標・合成スコアは作らない。
 */

/** 1行（1 Setup）ぶんの、全列の生値。値が無い列（連続が0件の平均と最長の長さ、分母が0の時の文字数に関わる5つの比、切り替えのキーを使ったアクションが無い時の切り替えのキーの2列）は`NaN`。 */
export type ComparisonRowValues = Readonly<Record<ComparisonColumnId, number>>;

/** 両手のアクションを含む組の割合（%）。分母はどちらも押下を持つ隣り合う組（手の切り替え + 同じ手の継続）で、押す手が無いアクションを含む組は入れない。分母が0なら0。 */
function bothHandPairShare(handRhythm: HandRhythmAggregate): number {
  const pairs = handRhythm.switches + handRhythm.continuations;
  return pairs === 0 ? 0 : (handRhythm.bothHandPairs / pairs) * 100;
}

/** 右手が加わったアクションの割合（%）。分母は左右の手が加わった延べの回数で、両手のアクションは左右の両方に数える。分母が0なら0。 */
function rightHandActionShare(handRhythm: HandRhythmAggregate): number {
  const { left, right } = handRhythm.strokesByHand;
  return left + right === 0 ? 0 : (right / (left + right)) * 100;
}

/** 切り替えのキーを使ったアクションの割合（%）。使ったアクションが無い時は値が無い。 */
function triggerParticipationRate({ all, strokes }: TriggerParticipation): number {
  return all.participated === 0 ? NaN : (all.participated / strokes) * 100;
}

/** 切り替えのキーを使ったアクションのうち、切り替えのキーと出力が同じ手のアクションの割合（%）。使ったアクションが無い時は値が無い。 */
function triggerSameHandRate({ all }: TriggerParticipation): number {
  return all.participated === 0 ? NaN : (all.sameHand / all.participated) * 100;
}

/**
 * `Metrics`と`Trace`と構造解析の集計から全列を読み出す純関数。Bigramの組の種類数の2列と右手キー率と切り替えのキーの2列とHand Rhythmの10列だけ`Trace`から数え、
 * 打鍵の構造の3列はengineが同じ`Trace`に当てた構造解析の集計を写し、他の列は`Metrics`を写す。
 */
export function computeComparisonRowValues(metrics: Metrics, trace: Trace, analysis: Pick<AggregatedAnalysisResult, 'aggregate'>): ComparisonRowValues {
  const bigrams = countBigramCombinations(trace);
  // Hand Rhythmの値は`Trace`だけで決まる。集計が持つ条件のスナップショットには、`Trace`を生成したTrigger realizationとAction realizationのPolicyを渡す。
  const handRhythm = analyzeHandRhythm(trace.strokes, metrics.conditions.triggerRealizationPolicy, metrics.conditions.actionRealizationPolicy).aggregate;
  const structure = analysis.aggregate;
  const trigger = computeTriggerParticipation(trace);
  const { mean: adjacentMean, stdDev: adjacentStdDev } = adjacentMeanStdDev(metrics.adjacent);
  return {
    actions: metrics.actions,
    totalUnits: metrics.totalUnits,
    meanPerStroke: metrics.meanPerStroke,
    perCharUnits: metrics.perCharUnits,
    perCharSteps: metrics.perCharSteps,
    perCharPresses: metrics.perCharPresses,
    perActionPresses: metrics.perActionPresses,
    perPressUnits: metrics.perPressUnits,
    singleTapLayerRate: metrics.singleTapLayerRate,
    singleTapRate: metrics.singleTapRate,
    singleKeyRate: metrics.singleKeyRate,
    sameFinger: metrics.sameFinger,
    sameFingerRate: sameFingerRate(metrics.sameFinger, metrics.strokes),
    adjacentMean,
    adjacentStdDev,
    rightHandDistanceShare: rightHandShare(metrics.perFinger),
    rightHandPressShare: rightHandPressShare(trace),
    rightHandActionShare: rightHandActionShare(handRhythm),
    movedPressShare: metrics.movedPressShare,
    perMovedPressUnits: metrics.perMovedPressUnits,
    // 分母が0の時は比が定まらない。0を当てはめず、表では「—」、散布図では点を描かない。
    textCharsPerAction: metrics.textCharsPerAction ?? NaN,
    actionsPerTextChar: metrics.actionsPerTextChar ?? NaN,
    actionsPerUnit: metrics.actionsPerUnit ?? NaN,
    textCharsPerUnit: metrics.textCharsPerUnit ?? NaN,
    unitsPerTextChar: metrics.unitsPerTextChar ?? NaN,
    physicalBigramCombinations: bigrams.physical,
    logicalBigramCombinations: bigrams.withTriggers,
    comboDefinitions: metrics.combos.definitions,
    comboMatched: metrics.combos.matched,
    comboHits: metrics.combos.hits,
    // 切り替えのキーを使ったアクションが無い配列に0%を出すと、使ったが割合が小さい配列と区別できない。表では「—」、散布図では点を描かない。
    triggerParticipationRate: triggerParticipationRate(trigger),
    triggerSameHandRate: triggerSameHandRate(trigger),
    alternationCoverage: handRhythm.alternation.coverage.rate * 100,
    sameHandContinuationRate: handRhythm.continuationRate * 100,
    handSwitches: handRhythm.switches,
    handContinuations: handRhythm.continuations,
    bothHandPairShare: bothHandPairShare(handRhythm),
    bothHandStrokes: handRhythm.bothHandStrokes.simultaneous + handRhythm.bothHandStrokes.mixed,
    alternationRuns: handRhythm.alternation.runs,
    // 連続が0件の時は平均も最長も値が無い。0を当てはめず、表では「—」、並び替えでは末尾に置く。
    alternationMeanLength: handRhythm.alternation.runs === 0 ? NaN : handRhythm.alternation.meanLength,
    alternationMaxLength: handRhythm.alternation.runs === 0 ? NaN : handRhythm.alternation.maxLength,
    rollActionShare: structure.roll.anyRoll.rate * 100,
    arpeggioActionShare: structure.arpeggio.coverage.rate * 100,
    redirectPivotShare: structure.redirect.pivots.rate * 100,
  };
}

/**
 * 対照テキストとの比較（`control-texts/`）が並べる列。`Trace`だけから求まる列のうち、並び（連接）と頻度の両方を読める5つ。
 * 1かな換算の移動距離（`perCharUnits`）は必ず含める。
 */
export const CONTROL_COLUMN_IDS = [
  'perCharUnits',
  'perCharPresses',
  'sameFingerRate',
  'sameHandContinuationRate',
  'rightHandDistanceShare',
] as const satisfies readonly ComparisonColumnId[];

export type ControlColumnId = (typeof CONTROL_COLUMN_IDS)[number];

export type ControlColumnValues = Readonly<Record<ControlColumnId, number>>;

/**
 * `Trace`から`CONTROL_COLUMN_IDS`の列の値を求める。`Metrics`を作り直さずに、任意のテキストのTraceで測れる。
 * 求め方は`computeComparisonRowValues`と同じ関数（`computeTraceScalars`・`analyzeHandRhythm`）で、同じTraceからは同じ値になる。
 * 条件は、そのTraceを生成した条件のスナップショット（`Metrics.conditions`）を渡す。
 */
export function computeControlColumnValues(
  trace: Trace,
  conditions: Pick<MetricConditions, 'triggerRealizationPolicy' | 'actionRealizationPolicy'>,
): ControlColumnValues {
  const scalars = computeTraceScalars(trace);
  const handRhythm = analyzeHandRhythm(trace.strokes, conditions.triggerRealizationPolicy, conditions.actionRealizationPolicy).aggregate;
  return {
    perCharUnits: scalars.perCharUnits,
    perCharPresses: scalars.perCharPresses,
    sameFingerRate: scalars.sameFingerRate,
    sameHandContinuationRate: handRhythm.continuationRate * 100,
    rightHandDistanceShare: scalars.rightHandDistanceShare,
  };
}
