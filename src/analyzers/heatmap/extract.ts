import { defineSingleAnalyzer, type SingleAnalyzerDefinition, type SingleAnalyzerExtractContext } from '#analyzers/contract.ts';
import { plainDisciplineContext } from '#analyzers/discipline-material.ts';
import type { KeyDetails } from '#interpretation/key-detail.ts';
import type { Metrics } from '#interpretation/metrics.ts';
import type { Trace } from '#trace/generate.ts';
import type { BigramSource } from '../bigram-vectors.ts';
import { keyboardFlowLines, type KeyboardFlowLines } from '../keyboard-flow-lines.ts';
import { DEFAULT_HEATMAP_OPTIONS, heatmapOptions, type HeatmapOptions } from './options.ts';

/**
 * ヒートマップの抽出（仕様 §11.10のキーごとの押下数）。
 *
 * 全部のレイヤーとコンボの押下を物理キーで合算した値で、`computeMetrics` の `keyCounts` をそのまま持つ。
 * 押下をレイヤーへ割り振る規則はここに入らない。
 * キーの詳細（仕様 §11.11）は共通の集計（`interpretation/key-detail.ts`）の結果をそのまま持つ。
 */
export interface HeatmapExtracted {
  /** キー押下の総数 */
  readonly presses: number;
  /** キーid → 押下数 */
  readonly keyCounts: ReadonlyMap<string, number>;
  /** `keyCounts` の最大値。キーが無ければ0 */
  readonly maxCount: number;
  /** キーid → 移動距離 [u]（仕様 §11.10の `D_k`） */
  readonly keyDistance: ReadonlyMap<string, number>;
  /** `keyDistance` の最大値。キーが無ければ0 */
  readonly maxDistance: number;
  /** 総移動距離 [u]。`keyDistance` の和 */
  readonly totalDistance: number;
  /** キーの詳細。ツールチップと、キーを選んだ時の小窓が読む */
  readonly keyDetails: KeyDetails;
  /**
   * 2打鍵の線。指を絞らない時のKeyboard Flowと同じ組（親指のキーを含む組と連打は除く）を、組の種類ごとに持つ。
   * どちらを描くかは表示だけの設定なので、両方を常に計算しておく。
   */
  readonly flowLines: Readonly<Record<BigramSource, KeyboardFlowLines>>;
}

export function computeHeatmapExtraction({
  metrics,
  keyDetails,
  trace,
}: {
  readonly metrics: Metrics;
  readonly keyDetails: KeyDetails;
  readonly trace: Trace;
}): HeatmapExtracted {
  return {
    presses: metrics.presses,
    keyCounts: metrics.keyCounts,
    maxCount: Math.max(0, ...metrics.keyCounts.values()),
    keyDistance: metrics.keyDistance,
    maxDistance: Math.max(0, ...metrics.keyDistance.values()),
    totalDistance: [...metrics.keyDistance.values()].reduce((sum, value) => sum + value, 0),
    keyDetails,
    flowLines: {
      actual: keyboardFlowLines(trace.strokes, 'actual'),
      'within-hand': keyboardFlowLines(trace.strokes, 'within-hand'),
    },
  };
}

/** engine（`engine/cache.ts` の `getExtraction`）が呼ぶ、Analyzer契約の実体。 */
export const heatmapDefinition: SingleAnalyzerDefinition<HeatmapOptions, HeatmapExtracted> = defineSingleAnalyzer({
  id: 'heatmap',
  options: heatmapOptions,
  extract(context: SingleAnalyzerExtractContext<HeatmapOptions>): HeatmapExtracted {
    return computeHeatmapExtraction({ metrics: context.metrics, keyDetails: context.keyDetails(), trace: context.trace });
  },
  optionsDiscipline: {
    sample: DEFAULT_HEATMAP_OPTIONS,
    alternates: DEFAULT_HEATMAP_OPTIONS,
    context: plainDisciplineContext,
  },
});

/**
 * 格子の図の全部で共通にする色の尺度の最大値（仕様 §11.10）。各図の全キーの押下数の最大値を渡す。
 * 計算できた図だけを渡し、全部0（または図が無い）なら1にする。
 */
export function sharedMaxCount(maxCounts: readonly number[]): number {
  return Math.max(1, ...maxCounts);
}

/**
 * 移動距離の色の尺度の最大値。押下数と同じ組の最大値を取る。距離は1未満にもなるので、押下数のように1で下げない。
 * 全部0（または図が無い）なら1にする。
 */
export function sharedMaxDistance(maxDistances: readonly number[]): number {
  const max = Math.max(0, ...maxDistances);
  return max > 0 ? max : 1;
}

/**
 * 格子の図の全部で共通にする、線の太さの尺度の最大値（組数）。各図の線の組数の最大値を渡す。
 * 計算できた図だけを渡し、線が無い（または図が無い）なら1にする。
 */
export function sharedMaxFlowWeight(maxWeights: readonly number[]): number {
  return Math.max(1, ...maxWeights);
}

/** 色の尺度と線の太さの尺度の最大値。 */
export interface HeatmapScales {
  readonly maxCount: number;
  /** 色にする量が移動距離の時の最大値 */
  readonly maxDistance: number;
  readonly flowMaxWeight: number;
}

/**
 * 一番上の図と格子の図の、色の尺度と線の太さの尺度の最大値。
 * 一番上の図は自身の値だけで決める。格子の図の値に引きずられて、主に見る図が薄くならないようにするため。
 * 格子の図は、格子の図の全部で共通にする。格子の図どうしでは、同じ押下数のキーが同じ濃さになる。
 * 格子の図は計算できたものだけを数え、計算中・失敗の図は尺度に入れない。
 * 格子の図の状態は、画面が持つ形（`SetTargetFigure`の`state`）をそのまま渡せる。
 */
export function heatmapScales(
  top: HeatmapExtracted,
  flowSource: BigramSource,
  setStates: readonly ({ readonly status: 'ready'; readonly extracted: HeatmapExtracted } | { readonly status: 'computing' | 'failed' })[],
): { readonly top: HeatmapScales; readonly set: HeatmapScales } {
  const ready = setStates.flatMap((state) => (state.status === 'ready' ? [state.extracted] : []));
  return {
    top: {
      maxCount: sharedMaxCount([top.maxCount]),
      maxDistance: sharedMaxDistance([top.maxDistance]),
      flowMaxWeight: sharedMaxFlowWeight([top.flowLines[flowSource].maxWeight]),
    },
    set: {
      maxCount: sharedMaxCount(ready.map((extracted) => extracted.maxCount)),
      maxDistance: sharedMaxDistance(ready.map((extracted) => extracted.maxDistance)),
      flowMaxWeight: sharedMaxFlowWeight(ready.map((extracted) => extracted.flowLines[flowSource].maxWeight)),
    },
  };
}
