import { ALL_FINGERS, type Finger } from '#input/shapes/geometry.ts';
import type { Stroke } from '#trace/generate.ts';
import type { PlaybackRanges } from './step-ranges.ts';

/**
 * 打鍵再生の、再生位置までに各指が動いた距離の累計。累計は表示の範囲（`PlaybackRanges`）ごとに、範囲の先頭の再生位置を0として数える。
 * 範囲の境目の再生位置は、手前の範囲では範囲全体の累計、後ろの範囲では0になるので、範囲ごとに別の列で持つ。
 */
export interface PlaybackFingerDistanceTotals {
  /**
   * 範囲ごとの累計。`i`番目の範囲の列は、再生位置`bounds[i] + s`での指`ALL_FINGERS[f]`の累計 [u] を`s * ALL_FINGERS.length + f`に持つ。
   * 再生位置`p`は、ステップを`p`個打ち終えた状態を指す
   */
  readonly ranges: readonly Float64Array[];
}

/** 範囲の`ranges`は`playbackRangesOf`が同じ打鍵の列から作ったもの。 */
export function playbackFingerDistanceTotals(
  strokes: readonly Pick<Stroke, 'presses'>[],
  ranges: Pick<PlaybackRanges, 'bounds'>,
): PlaybackFingerDistanceTotals {
  const width = ALL_FINGERS.length;
  const column = new Map<Finger, number>(ALL_FINGERS.map((finger, index) => [finger, index]));
  const result: Float64Array[] = [];
  for (let range = 0; range + 1 < ranges.bounds.length; range++) {
    const start = ranges.bounds[range]!;
    const end = ranges.bounds[range + 1]!;
    const totals = new Float64Array((end - start + 1) * width);
    for (let position = start; position < end; position++) {
      const row = (position - start + 1) * width;
      totals.copyWithin(row, row - width, row);
      for (const press of strokes[position]!.presses) totals[row + column.get(press.finger)!]! += press.distance;
    }
    result.push(totals);
  }
  return { ranges: result };
}

/** 範囲`range`の中の再生位置`cursor`での、指ごとの累計。並びは`ALL_FINGERS`と同じ。範囲の外の位置は範囲の端の値にする。 */
export function fingerDistanceTotalsAt(
  totals: PlaybackFingerDistanceTotals,
  ranges: Pick<PlaybackRanges, 'bounds'>,
  range: number,
  cursor: number,
): readonly number[] {
  const values = totals.ranges[range];
  const width = ALL_FINGERS.length;
  if (values === undefined) return ALL_FINGERS.map(() => 0);
  const last = values.length / width - 1;
  const step = Math.min(Math.max(0, cursor - (ranges.bounds[range] ?? 0)), last);
  return Array.from(values.subarray(step * width, (step + 1) * width));
}

/** 範囲`range`を打ち終えた時の、指ごとの累計。並びは`ALL_FINGERS`と同じ。 */
export function fingerDistanceRangeTotals(
  totals: PlaybackFingerDistanceTotals,
  ranges: Pick<PlaybackRanges, 'bounds'>,
  range: number,
): readonly number[] {
  return fingerDistanceTotalsAt(totals, ranges, range, ranges.bounds[range + 1] ?? 0);
}
