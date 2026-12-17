import type { TextLanguage } from '#input/text/language.ts';
import type { PlaybackRateChartPoint } from '#interpretation/timing/playback.ts';
import { kanaUnitOf } from '../unit-words.ts';
import {
  CHART_DOT_LIMIT,
  CHART_HEIGHT,
  CHART_MARGIN,
  CHART_PLOT_HEIGHT,
  CHART_WIDTH,
  chartAxisInsets,
  chartPositionAt,
  chartX,
  formatCoordinate,
} from '../chart-frame.ts';
import { scaleRangeWithZero, type ScaleRange } from '../shared-scale.ts';

/**
 * 速度グラフの座標の計算。値は抽出が出した点をそのまま使い、ここでは平均も時間も計算しない。
 * 描画（`rate-chart.tsx`）はこの結果を並べるだけにする。
 */

export const RATE_CHART_WIDTH = CHART_WIDTH;
export const RATE_CHART_HEIGHT = CHART_HEIGHT;
export const RATE_CHART_MARGIN = CHART_MARGIN;

/** 点ごとの丸を描く上限。これを超える長い列では線だけにする（点が重なって線と見分けがつかない） */
export const RATE_CHART_DOT_LIMIT = CHART_DOT_LIMIT;

/** 表示の小窓で出すかを選ぶ帯の種類。 */
export type RateChartStructureKind = 'chain' | 'arpeggio';

/** ステップの時間が延びた理由の帯の種類。常に出す。 */
export type RateChartReasonKind = 'sameFingerMovement' | 'allFingerMovement' | 'wait';

export type RateChartBandKind = RateChartStructureKind | RateChartReasonKind;

/** 延びた理由の帯の段の高さ（viewBoxの座標）。帯は図の下端に段を重ねて置き、線の値を隠さないよう細くする */
export const RATE_CHART_REASON_LANE_HEIGHT = 6;

/**
 * 延びた理由の帯を置く段。0が図の下端。打鍵の時間を延ばした項（同指の移動・全指の移動）は1ステップに1つなので同じ段に置き、
 * 待機は打鍵の時間を延ばした項と同じステップに重なりうるので別の段に置く。
 */
const REASON_LANE: Readonly<Record<RateChartReasonKind, number>> = { sameFingerMovement: 0, allFingerMovement: 0, wait: 1 };

export interface RateChartBand {
  readonly kind: RateChartBandKind;
  /** 帯の左端のx座標 */
  readonly x: number;
  readonly width: number;
  /** 帯の上端のy座標 */
  readonly y: number;
  readonly height: number;
}

export interface RateChartTick {
  readonly value: number;
  readonly position: number;
}

export interface RateChartDot {
  readonly x: number;
  readonly y: number;
}

export interface RateChartModel {
  /** 図の左端の再生位置。全体を出す時は0 */
  readonly start: number;
  /** 図が出す再生位置の幅（打鍵のステップ数）。図の右端の再生位置は`start + total` */
  readonly total: number;
  readonly yMax: number;
  readonly yTicks: readonly RateChartTick[];
  readonly xTicks: readonly RateChartTick[];
  readonly kanaPath: string;
  readonly actionPath: string;
  readonly kanaDots: readonly RateChartDot[];
  readonly actionDots: readonly RateChartDot[];
  readonly bands: readonly RateChartBand[];
}

/** 図に出す再生位置の区間（`start`以上`end`以下）。 */
export interface RateChartSpan {
  readonly start: number;
  readonly end: number;
}

export interface RateChartDisplay {
  readonly chain: boolean;
  readonly arpeggio: boolean;
}

const PLOT_HEIGHT = CHART_PLOT_HEIGHT;

/**
 * 図が出す区間（`start`以上`end`以下）とその中の点。`span`を渡さなければ全体。
 * 図の座標と表の行が、同じ点を同じ範囲で選ぶための入口。
 */
export function rateChartVisiblePoints(allPoints: readonly PlaybackRateChartPoint[], span?: RateChartSpan) {
  const last = allPoints.at(-1)?.cursor ?? 0;
  const start = Math.max(0, span?.start ?? 0);
  const end = Math.min(last, span?.end ?? last);
  return { start, end, points: allPoints.filter((point) => point.cursor >= start && point.cursor <= end) };
}

/** 点が、`kind`の帯に入るか。区間の左端の点は、手前の区間のステップなので帯に数えない。 */
export function rateChartInBand(point: PlaybackRateChartPoint, kind: RateChartBandKind, start: number): boolean {
  if (point.cursor <= start) return false;
  switch (kind) {
    case 'chain':
    case 'arpeggio':
    case 'wait':
      return point[kind] === true;
    case 'sameFingerMovement':
    case 'allFingerMovement':
      return point.lengthenedBy === kind;
  }
}

/**
 * グラフの幅に対する、横軸（再生位置0から最後まで）の左端と右端の余白の割合（百分率）。
 * シークバーのつまみの動く範囲をこの横軸に合わせるのに使う。
 */
export const rateChartAxisInsets = chartAxisInsets;

export const rateChartX = chartX;

/** グラフ内のx座標（viewBoxの座標）から、いちばん近い再生位置を求める。`start`は図の左端の再生位置。 */
export function rateChartPositionAt(viewX: number, total: number, start = 0): number {
  return start + Math.round(chartPositionAt(viewX, total));
}

/** 帯の種類ごとの上端と高さ。ChainとArpeggioは図の縦いっぱい、延びた理由は下端の段。 */
function bandVerticalOf(kind: RateChartBandKind): { y: number; height: number } {
  if (kind === 'chain' || kind === 'arpeggio') return { y: RATE_CHART_MARGIN.top, height: PLOT_HEIGHT };
  const bottom = RATE_CHART_MARGIN.top + PLOT_HEIGHT - REASON_LANE[kind] * RATE_CHART_REASON_LANE_HEIGHT;
  return { y: bottom - RATE_CHART_REASON_LANE_HEIGHT, height: RATE_CHART_REASON_LANE_HEIGHT };
}

/** 延びた理由の帯の種類。凡例と表の列もこの順に並べる。 */
export const RATE_CHART_REASON_KINDS: readonly RateChartReasonKind[] = ['sameFingerMovement', 'allFingerMovement', 'wait'];

/** 帯の凡例と表の列見出しに出す名前。 */
export const RATE_CHART_BAND_LABEL: Readonly<Record<RateChartBandKind, string>> = {
  chain: 'Chain',
  arpeggio: 'Arpeggio',
  sameFingerMovement: '同指の移動',
  allFingerMovement: '全指の移動',
  wait: '待機',
};

/** 図に出す帯の種類。ChainとArpeggioは表示する種類（`display`）に含まれる時だけ、延びた理由は常に出す。 */
export function rateChartBandKinds(display: RateChartDisplay): RateChartBandKind[] {
  return [...(['chain', 'arpeggio'] as const).filter((kind) => display[kind]), ...RATE_CHART_REASON_KINDS];
}

/**
 * 連続する同じ種類の区間を1本の帯にまとめる。位置`c`の点は、ステップ`c`（位置`c-1`から`c`の間）を表す。
 * 種類は`rateChartBandKinds`が決める。
 * `points`は`start`以上の位置の点で、帯のx座標は`start`を左端にして求める。
 */
function bandsOf(points: readonly PlaybackRateChartPoint[], start: number, total: number, display: RateChartDisplay): RateChartBand[] {
  const bands: RateChartBand[] = [];
  for (const kind of rateChartBandKinds(display)) {
    const vertical = bandVerticalOf(kind);
    let startPosition: number | undefined;
    const close = (endPosition: number) => {
      if (startPosition === undefined) return;
      const x = rateChartX(startPosition - start, total);
      bands.push({ kind, x, width: rateChartX(endPosition - start, total) - x, ...vertical });
      startPosition = undefined;
    };
    for (const point of points) {
      if (point.cursor <= start) continue;
      if (rateChartInBand(point, kind, start)) startPosition ??= point.cursor - 1;
      else close(point.cursor - 1);
    }
    close(start + total);
  }
  return bands;
}

function finiteRates(points: readonly PlaybackRateChartPoint[]): number[] {
  return points
    .flatMap((point) => [point.kanaPerSecond, point.actionsPerSecond])
    .filter((value): value is number => value !== undefined && Number.isFinite(value));
}

/**
 * このペインが縦軸の共有に報告する範囲（0を含む）。描く値が1つも無ければ`undefined`。
 * 揃えた範囲には依らない（報告が循環しない）。
 */
export function rateChartOwnRange(points: readonly PlaybackRateChartPoint[]): ScaleRange | undefined {
  const values = finiteRates(points);
  return values.length === 0 ? undefined : scaleRangeWithZero(values);
}

/**
 * 点の並びが空（打鍵が無い）の時は`undefined`を返す。
 * `sharedRange`は並んだペイン全部を含む範囲で、縦軸の上限はこの最大値（1未満なら1）の1.1倍で決める。
 * 渡さなければ、このペインの値だけで決める。
 * `span`を渡すと、その区間の点だけを横軸いっぱいに出す。縦軸は区間によらず、全部の点（`points`）から決める。
 * 渡さなければ、全体を出す。
 */
export function rateChartModel(
  allPoints: readonly PlaybackRateChartPoint[],
  display: RateChartDisplay,
  sharedRange?: ScaleRange,
  span?: RateChartSpan,
): RateChartModel | undefined {
  const { start, end, points } = rateChartVisiblePoints(allPoints, span);
  const total = end - start;
  if (total <= 0) return undefined;

  const yMax = Math.max(1, sharedRange?.max ?? Math.max(0, ...finiteRates(allPoints))) * 1.1;
  const yOf = (value: number) => RATE_CHART_MARGIN.top + (1 - value / yMax) * PLOT_HEIGHT;

  const seriesOf = (pick: (point: PlaybackRateChartPoint) => number | undefined) => {
    const dots: RateChartDot[] = [];
    for (const point of points) {
      const value = pick(point);
      if (value === undefined || !Number.isFinite(value)) continue;
      dots.push({ x: rateChartX(point.cursor - start, total), y: yOf(value) });
    }
    const path = dots.map((dot, index) => `${index === 0 ? 'M' : 'L'}${formatCoordinate(dot.x)},${formatCoordinate(dot.y)}`).join(' ');
    return { path, dots: points.length <= RATE_CHART_DOT_LIMIT ? dots : [] };
  };
  const kana = seriesOf((point) => point.kanaPerSecond);
  const action = seriesOf((point) => point.actionsPerSecond);

  return {
    start,
    total,
    yMax,
    yTicks: [0, 0.5, 1].map((ratio) => ({ value: yMax * ratio, position: yOf(yMax * ratio) })),
    xTicks: [...new Set([0, Math.round(total / 2), total])].map((at) => ({ value: start + at, position: rateChartX(at, total) })),
    kanaPath: kana.path,
    actionPath: action.path,
    kanaDots: kana.dots,
    actionDots: action.dots,
    bands: bandsOf(points, start, total, display),
  };
}

export type RateChartLegendKind = 'kana' | 'action' | RateChartBandKind;

export interface RateChartLegendItem {
  readonly kind: RateChartLegendKind;
  readonly label: string;
  /** 見本（線か帯）の左端のx座標。名前は見本の右に置く */
  readonly x: number;
}

/** 凡例の見本の幅と、見本と名前の間・項目の間の空き（viewBoxの座標） */
export const RATE_CHART_LEGEND_SWATCH_WIDTH = 18;
export const RATE_CHART_LEGEND_LABEL_GAP = 6;
const LEGEND_ITEM_GAP = 16;
/** 凡例の字の大きさ（`playback-view.css`の`.playback-rate-legend text`）。全角の字はこの幅、他の字は約6割の幅として名前の幅を見積もる */
const LEGEND_FONT_SIZE = 11;

function legendLabelWidth(label: string): number {
  let width = 0;
  for (const char of label) width += char.charCodeAt(0) > 0xff ? LEGEND_FONT_SIZE : LEGEND_FONT_SIZE * 0.6;
  return width;
}

/** 図の上の凡例。線の2つの後に、出す帯（`rateChartBandKinds`）を左から詰めて並べる。 */
export function rateChartLegend(display: RateChartDisplay, kanaUnit: string): RateChartLegendItem[] {
  const entries: { kind: RateChartLegendKind; label: string }[] = [
    { kind: 'kana', label: `${kanaUnit}/秒` },
    { kind: 'action', label: 'アクション/秒' },
    ...rateChartBandKinds(display).map((kind) => ({ kind, label: RATE_CHART_BAND_LABEL[kind] })),
  ];
  let x = RATE_CHART_MARGIN.left;
  return entries.map((entry) => {
    const item = { ...entry, x };
    x += RATE_CHART_LEGEND_SWATCH_WIDTH + RATE_CHART_LEGEND_LABEL_GAP + legendLabelWidth(entry.label) + LEGEND_ITEM_GAP;
    return item;
  });
}

/** かな/秒・アクション/秒の表示。値を出せない時は「—」。 */
export function formatRate(value: number | undefined): string {
  return value === undefined ? '—' : value.toFixed(2);
}

/** グラフの下に出す、1つの再生位置の値の読み上げ。 */
export function rateChartReadout(point: PlaybackRateChartPoint, language: TextLanguage): string {
  const input = point.inputText === '' ? '—' : point.inputText;
  return `${point.cursor}ステップ目、集計入力「${input}」、${kanaUnitOf(language)}/秒は${formatRate(point.kanaPerSecond)}、アクション/秒は${formatRate(point.actionsPerSecond)}`;
}
