import assert from 'node:assert/strict';
import test from 'node:test';
import type { PlaybackRateChartPoint } from '#interpretation/timing/playback.ts';
import {
  RATE_CHART_DOT_LIMIT,
  RATE_CHART_HEIGHT,
  RATE_CHART_MARGIN,
  RATE_CHART_REASON_LANE_HEIGHT,
  RATE_CHART_WIDTH,
  rateChartAxisInsets,
  rateChartModel,
  rateChartOwnRange,
  rateChartPositionAt,
  rateChartReadout,
  rateChartX,
} from './rate-chart-model.ts';

/** 抽出が出す点の形を、座標の検査に使う小さな値で組む。 */
function points(entries: readonly Partial<PlaybackRateChartPoint>[]): PlaybackRateChartPoint[] {
  return [{ cursor: 0, inputText: '' }, ...entries.map((entry, index) => ({ cursor: index + 1, inputText: '', ...entry }))];
}

const BOTH = { chain: true, arpeggio: true };
const NONE = { chain: false, arpeggio: false };
/** ChainとArpeggioの帯の縦の位置。図の縦いっぱい */
const FULL = { y: RATE_CHART_MARGIN.top, height: RATE_CHART_HEIGHT - RATE_CHART_MARGIN.top - RATE_CHART_MARGIN.bottom };

test('打鍵が無い時はモデルを作らない', () => {
  assert.equal(rateChartModel([{ cursor: 0, inputText: '' }], BOTH), undefined);
});

test('座標: 位置0は左端、最後の位置は右端で、位置から座標へ往復できる', () => {
  assert.equal(rateChartX(0, 4), RATE_CHART_MARGIN.left);
  assert.equal(rateChartX(4, 4), RATE_CHART_WIDTH - RATE_CHART_MARGIN.right);
  for (const position of [0, 1, 2, 3, 4]) assert.equal(rateChartPositionAt(rateChartX(position, 4), 4), position);
  // 範囲の外は端に丸める
  assert.equal(rateChartPositionAt(-50, 4), 0);
  assert.equal(rateChartPositionAt(RATE_CHART_WIDTH + 50, 4), 4);
});

test('縦軸は最大値の1.1倍（下限は1.1）で、値の無い点は線に含めない', () => {
  const model = rateChartModel(points([{ actionsPerSecond: 2 }, { kanaPerSecond: 1, actionsPerSecond: 3 }]), NONE)!;
  assert.equal(model.yMax, 3 * 1.1);
  assert.deepEqual(
    model.yTicks.map((tick) => tick.value),
    [0, 3 * 1.1 * 0.5, 3 * 1.1],
  );
  // かな/秒は位置2の1点だけ、アクション/秒は位置1・2の2点
  assert.equal(model.kanaDots.length, 1);
  assert.equal(model.actionDots.length, 2);
  assert.match(model.kanaPath, /^M[\d.]+,[\d.]+$/);
  assert.match(model.actionPath, /^M[\d.]+,[\d.]+ L[\d.]+,[\d.]+$/);
  const low = rateChartModel(points([{ actionsPerSecond: 0.2 }]), NONE)!;
  assert.equal(low.yMax, 1.1);
});

test('帯: 連続する区間を1本にまとめ、表示を選んだ種類だけを作る', () => {
  // 位置1・2がChain、位置4がArpeggio、位置5・6がChain。位置Nの点はステップN（位置N-1からNの間）を表す
  const data = points([{ chain: true }, { chain: true }, {}, { arpeggio: true }, { chain: true }, { chain: true }]);
  const both = rateChartModel(data, BOTH)!;
  const span = (from: number, to: number) => ({ x: rateChartX(from, 6), width: rateChartX(to, 6) - rateChartX(from, 6) });
  assert.deepEqual(both.bands, [
    { kind: 'chain', ...span(0, 2), ...FULL },
    { kind: 'chain', ...span(4, 6), ...FULL },
    { kind: 'arpeggio', ...span(3, 4), ...FULL },
  ]);
  assert.deepEqual(
    rateChartModel(data, { chain: true, arpeggio: false })!.bands.map((band) => band.kind),
    ['chain', 'chain'],
  );
  assert.deepEqual(
    rateChartModel(data, { chain: false, arpeggio: true })!.bands.map((band) => band.kind),
    ['arpeggio'],
  );
  assert.deepEqual(rateChartModel(data, NONE)!.bands, []);
});

test('帯: 延びた理由は表示の選択に依らず、図の下端の段に置く。待機は打鍵の時間を延ばした項と別の段に置く', () => {
  // 位置1・2が同指の移動、位置3が全指の移動と待機、位置5が待機
  const data = points([
    { lengthenedBy: 'sameFingerMovement' },
    { lengthenedBy: 'sameFingerMovement' },
    { lengthenedBy: 'allFingerMovement', wait: true },
    {},
    { wait: true },
  ]);
  const span = (from: number, to: number) => ({ x: rateChartX(from, 5), width: rateChartX(to, 5) - rateChartX(from, 5) });
  const bottom = RATE_CHART_HEIGHT - RATE_CHART_MARGIN.bottom;
  const lane0 = { y: bottom - RATE_CHART_REASON_LANE_HEIGHT, height: RATE_CHART_REASON_LANE_HEIGHT };
  const lane1 = { y: bottom - 2 * RATE_CHART_REASON_LANE_HEIGHT, height: RATE_CHART_REASON_LANE_HEIGHT };
  const expected = [
    { kind: 'sameFingerMovement', ...span(0, 2), ...lane0 },
    { kind: 'allFingerMovement', ...span(2, 3), ...lane0 },
    { kind: 'wait', ...span(2, 3), ...lane1 },
    { kind: 'wait', ...span(4, 5), ...lane1 },
  ];
  assert.deepEqual(rateChartModel(data, NONE)!.bands, expected);
  assert.deepEqual(rateChartModel(data, BOTH)!.bands, expected);
});

test('点の丸は、点が多い時は描かない', () => {
  const few = rateChartModel(points(Array.from({ length: RATE_CHART_DOT_LIMIT - 1 }, () => ({ actionsPerSecond: 1 }))), NONE)!;
  assert.equal(few.actionDots.length, RATE_CHART_DOT_LIMIT - 1);
  const many = rateChartModel(points(Array.from({ length: RATE_CHART_DOT_LIMIT }, () => ({ actionsPerSecond: 1 }))), NONE)!;
  assert.equal(many.actionDots.length, 0);
  assert.notEqual(many.actionPath, '');
});

test('横軸の目盛りは先頭・中央・末尾で、打鍵が1つなら重ならない', () => {
  assert.deepEqual(
    rateChartModel(points([{}, {}, {}, {}]), NONE)!.xTicks.map((tick) => tick.value),
    [0, 2, 4],
  );
  assert.deepEqual(
    rateChartModel(points([{}]), NONE)!.xTicks.map((tick) => tick.value),
    [0, 1],
  );
});

test('読み上げ: 値の無い項目は「—」、あれば小数2桁', () => {
  assert.equal(
    rateChartReadout({ cursor: 2, inputText: 'かあ', kanaPerSecond: 1 / 1.2, actionsPerSecond: 1.25 }, 'ja'),
    '2ステップ目、集計入力「かあ」、かな/秒は0.83、アクション/秒は1.25',
  );
  assert.equal(rateChartReadout({ cursor: 0, inputText: '' }, 'ja'), '0ステップ目、集計入力「—」、かな/秒は—、アクション/秒は—');
});

test('横軸の左右の余白の割合は、再生位置0と最後のx座標と一致する', () => {
  const insets = rateChartAxisInsets();
  assert.equal((parseFloat(insets.left) / 100) * RATE_CHART_WIDTH, rateChartX(0, 10));
  assert.equal(RATE_CHART_WIDTH - (parseFloat(insets.right) / 100) * RATE_CHART_WIDTH, rateChartX(10, 10));
});

test('揃える範囲: 報告は0を含む値の範囲で、値が無ければ報告しない', () => {
  assert.deepEqual(rateChartOwnRange(points([{ actionsPerSecond: 2 }, { kanaPerSecond: 3, actionsPerSecond: 1 }])), { min: 0, max: 3 });
  assert.equal(rateChartOwnRange(points([{}, {}])), undefined);
  assert.equal(rateChartOwnRange(points([{ actionsPerSecond: Number.NaN }])), undefined);
});

test('揃えた範囲の最大から縦軸を作り、1未満の時は1の1.1倍にする。報告は揃えた範囲に依らない', () => {
  const data = points([{ actionsPerSecond: 2 }]);
  assert.equal(rateChartModel(data, NONE, { min: 0, max: 5 })!.yMax, 5 * 1.1);
  assert.equal(rateChartModel(data, NONE, { min: 0, max: 0.3 })!.yMax, 1.1);
  assert.equal(rateChartModel(data, NONE)!.yMax, 2 * 1.1);
  assert.deepEqual(rateChartOwnRange(data), { min: 0, max: 2 });
});

test('区間: 区間の点だけを横軸いっぱいに出し、縦軸は全部の点から決める', () => {
  const data = points([
    { actionsPerSecond: 1 },
    { actionsPerSecond: 2 },
    { actionsPerSecond: 8 },
    { actionsPerSecond: 3 },
    { actionsPerSecond: 4 },
    { actionsPerSecond: 5 },
  ]);
  const whole = rateChartModel(data, NONE)!;
  const part = rateChartModel(data, NONE, undefined, { start: 2, end: 6 })!;
  assert.equal(part.start, 2);
  assert.equal(part.total, 4);
  assert.equal(part.yMax, whole.yMax);
  // 区間の左端の点が横軸の左端、右端の点が右端に来る。座標は区間の端から数える
  assert.equal(part.actionDots.length, 5);
  assert.equal(part.actionDots[0]!.x, rateChartX(0, 4));
  assert.equal(part.actionDots.at(-1)!.x, rateChartX(4, 4));
  assert.deepEqual(
    part.xTicks.map((tick) => tick.value),
    [2, 4, 6],
  );
  // 区間の中の位置5の値は、全体の中の位置5と同じ高さ
  assert.equal(part.actionDots[3]!.y, whole.actionDots[4]!.y);
  assert.equal(rateChartPositionAt(rateChartX(3, 4), 4, 2), 5);
});

test('区間: 帯は区間の左端から数える', () => {
  const data = points([{}, { chain: true }, { chain: true }, { chain: true }, {}, {}]);
  const part = rateChartModel(data, BOTH, undefined, { start: 2, end: 6 })!;
  // 位置3・4のステップがChain。区間の左端は位置2
  assert.deepEqual(part.bands, [{ kind: 'chain', x: rateChartX(0, 4), width: rateChartX(2, 4) - rateChartX(0, 4), ...FULL }]);
});
