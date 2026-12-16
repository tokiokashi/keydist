import { builtinTextById } from '#input/text/builtin.ts';
import { formatTickValue, multiple, multiplesIn, niceTicks } from '../axis-ticks.ts';
import type { ControlColumnId } from '../comparison-column-values.ts';
import type { FigureTableModel } from '../figure-table.ts';
import { FIGURE_INSET, FONT_SIZE, textWidth } from '../figure-text.ts';
import type { ScaleRange } from '../shared-scale.ts';
import type { TextComparisonColumn, TextComparisonExtracted } from './extract.ts';
import { textComparisonAxisTitle, textComparisonValueText } from './pane-meta.ts';

/**
 * テキスト別の比較の表示モデル（画面に依存しない純粋な関数）。
 * 抽出の行を対象の順に並べ、図の座標・目盛り・凡例の置き場所と、表の行を決める。順位・並べ替え・判定の印・テキストをまとめた値は持たない。
 * 座標の単位は画面のpxで、図は測った幅をそのままSVGの座標の幅にする（文字の大きさを幅で変えない）。
 */

/** テキスト1本（列）の名前。 */
export interface TextColumnLabel {
  readonly id: string;
  /** 横軸と表の列に出す短い名前（「小説」「自然科学」） */
  readonly short: string;
  /** 出どころのまとまり（「青空文庫」「Wikipedia」）。まとまりの無い名前は空 */
  readonly group: string;
  /** テキストの名前（「青空文庫・小説（人間失格）」）。ポインターを合わせた時に出す */
  readonly name: string;
  readonly failure: TextComparisonColumn['failure'];
}

/** 組み込みのテキストの名前（「出どころ・分野（作品）」の形）を、まとまりと短い名前に分ける。 */
export function splitTextName(name: string): { readonly group: string; readonly short: string } {
  const separator = name.indexOf('・');
  const group = separator < 0 ? '' : name.slice(0, separator);
  const rest = separator < 0 ? name : name.slice(separator + 1);
  return { group, short: rest.replace(/（[^（）]*）$/u, '') };
}

export function textColumnLabels(columns: readonly TextComparisonColumn[]): readonly TextColumnLabel[] {
  return columns.map((column) => {
    const name = builtinTextById(column.id)?.name ?? column.id;
    return { id: column.id, name, ...splitTextName(name), failure: column.failure };
  });
}

/** 1配列の線。値は列と同じ並びで、値が無い列（テキストの失敗・計算を始められない長さ）は`undefined`。 */
export interface TextComparisonLine {
  readonly targetKey: string;
  readonly values: readonly (number | undefined)[];
  /** 値が無いセルの理由。列と同じ並び。テキストそのものの失敗は列が持つので、ここには入れない */
  readonly messages: readonly (string | undefined)[];
}

/** 対象の順に並べた1行の状態。抽出にまだ無い対象（依頼の作り直し途中の一瞬）は`pending`。 */
export type TextComparisonRowState =
  | { readonly kind: 'line'; readonly line: TextComparisonLine }
  | { readonly kind: 'failed'; readonly targetKey: string; readonly message: string }
  | { readonly kind: 'pending'; readonly targetKey: string };

export function textComparisonRows(
  extracted: TextComparisonExtracted,
  order: readonly string[],
  quantity: ControlColumnId,
): readonly TextComparisonRowState[] {
  const byKey = new Map(extracted.rows.map((row) => [row.targetKey, row]));
  return order.map((targetKey): TextComparisonRowState => {
    const row = byKey.get(targetKey);
    if (row === undefined) return { kind: 'pending', targetKey };
    if (row.kind === 'failed') return { kind: 'failed', targetKey, message: row.message };
    return {
      kind: 'line',
      line: {
        targetKey,
        values: row.cells.map((cell) => (cell?.kind === 'ok' && Number.isFinite(cell.values[quantity]) ? cell.values[quantity] : undefined)),
        messages: row.cells.map((cell) => (cell?.kind === 'failed' ? cell.message : undefined)),
      },
    };
  });
}

/** 線の値の最小と最大。値が1つも無ければ`undefined`（他のペインの範囲を広げない）。 */
export function ownRangeOf(lines: readonly TextComparisonLine[]): ScaleRange | undefined {
  const values = lines.flatMap((line) => line.values.filter((value): value is number => value !== undefined));
  if (values.length === 0) return undefined;
  return { min: Math.min(...values), max: Math.max(...values) };
}

/** 縦軸の範囲と目盛り。範囲は値の最小と最大を含む、目盛りの値から目盛りの値まで。0を含めることは強制しない（数%の差を読むため）。 */
export interface ValueAxis {
  readonly lo: number;
  readonly hi: number;
  readonly ticks: readonly { readonly value: number; readonly text: string }[];
}

/** 縦軸に取りたい目盛りの本数の目安。 */
const TICK_TARGET = 5;

export function valueAxis(range: ScaleRange): ValueAxis {
  // 値が1つだけ（最小と最大が同じ）の時は、値の前後に幅を取る
  const pad = range.max > range.min ? 0 : Math.max(Math.abs(range.max) * 0.01, 1e-6);
  const { step } = niceTicks({ lo: range.min - pad, hi: range.max + pad }, TICK_TARGET);
  const lo = multiple(Math.floor((range.min - pad) / step + 1e-9), step);
  const hi = multiple(Math.ceil((range.max + pad) / step - 1e-9), step);
  const { first, last } = multiplesIn({ lo, hi }, step);
  const ticks: { value: number; text: string }[] = [];
  for (let index = first; index <= last; index++) {
    const value = multiple(index, step);
    ticks.push({ value, text: formatTickValue(value, step) });
  }
  return { lo, hi, ticks };
}

/** 図の点1つ。 */
export interface FigurePoint {
  readonly x: number;
  readonly y: number;
  /** 列の番号 */
  readonly column: number;
  readonly value: number;
}

/** 1配列の線の座標。値が無い列で線を切る（`segments`）。 */
export interface FigureLine {
  readonly targetKey: string;
  readonly segments: readonly (readonly FigurePoint[])[];
  readonly points: readonly FigurePoint[];
}

export interface FigureLegendItem {
  readonly targetKey: string;
  /** 見本の左端と、行の中央の高さ */
  readonly x: number;
  readonly y: number;
}

export interface TextComparisonFigure {
  readonly width: number;
  readonly height: number;
  readonly plot: { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number };
  /** 列ごとの横の位置。列の幅の中央 */
  readonly columnXs: readonly number[];
  /** 横軸の名前の向き。列の幅に横書きで収まらない時は、1字ずつ縦に積む */
  readonly labelOrientation: 'horizontal' | 'vertical';
  /** 横軸の名前の上端の高さ */
  readonly labelTop: number;
  /** 出どころのまとまりの括り。まとまりの無い列は括らない */
  readonly groups: readonly { readonly label: string; readonly x1: number; readonly x2: number; readonly y: number }[];
  readonly yTicks: readonly { readonly value: number; readonly y: number; readonly text: string }[];
  readonly yTitle: string;
  readonly lines: readonly FigureLine[];
  readonly legend: readonly FigureLegendItem[];
}

export const LEGEND_SWATCH_WIDTH = 24;
/** 縦に積んだ横軸の名前の、1字の送り [px]。 */
export const VERTICAL_LABEL_STEP = FONT_SIZE + 1;
const LEGEND_TEXT_GAP = 6;
const LEGEND_ITEM_GAP = 16;
const LEGEND_ROW_HEIGHT = 18;
const PLOT_TOP = 24;
const PLOT_HEIGHT = 220;
const PLOT_RIGHT_GAP = 12;
const TICK_LABEL_GAP = 6;
const LABEL_GAP = 6;
const GROUP_BAND = 26;

/** 凡例の見本と名前の1項目の幅。 */
function legendItemWidth(label: string): number {
  return LEGEND_SWATCH_WIDTH + LEGEND_TEXT_GAP + textWidth(label, FONT_SIZE);
}

export interface TextComparisonFigureInput {
  readonly width: number;
  readonly columns: readonly TextColumnLabel[];
  readonly lines: readonly TextComparisonLine[];
  /** 凡例の名前。`lines`と同じ並び */
  readonly legendLabels: readonly string[];
  readonly axis: ValueAxis;
  readonly quantity: ControlColumnId;
}

export function textComparisonFigure({ width, columns, lines, legendLabels, axis, quantity }: TextComparisonFigureInput): TextComparisonFigure {
  const tickWidth = Math.max(0, ...axis.ticks.map((tick) => textWidth(tick.text, FONT_SIZE)));
  const left = FIGURE_INSET + Math.ceil(tickWidth) + TICK_LABEL_GAP;
  const right = width - PLOT_RIGHT_GAP;
  const top = PLOT_TOP;
  const bottom = top + PLOT_HEIGHT;
  const spacing = columns.length === 0 ? 0 : (right - left) / columns.length;
  const columnXs = columns.map((_, index) => left + spacing * (index + 0.5));
  const labelWidth = Math.max(0, ...columns.map((column) => textWidth(column.short, FONT_SIZE)));
  const labelLength = Math.max(0, ...columns.map((column) => [...column.short].length));
  const labelOrientation = labelWidth + LABEL_GAP <= spacing ? 'horizontal' : 'vertical';
  const labelTop = bottom + LABEL_GAP;
  const labelHeight = labelOrientation === 'horizontal' ? FONT_SIZE : labelLength * VERTICAL_LABEL_STEP;
  const groupY = labelTop + labelHeight + LABEL_GAP;

  const groups: { label: string; x1: number; x2: number; y: number }[] = [];
  columns.forEach((column, index) => {
    if (column.group === '') return;
    const x1 = left + spacing * index + 2;
    const x2 = left + spacing * (index + 1) - 2;
    const last = groups.at(-1);
    if (last !== undefined && last.label === column.group && columns[index - 1]?.group === column.group) last.x2 = x2;
    else groups.push({ label: column.group, x1, x2, y: groupY });
  });

  const span = axis.hi - axis.lo || 1;
  const yOf = (value: number) => bottom - ((value - axis.lo) / span) * (bottom - top);
  const figureLines = lines.map((line): FigureLine => {
    const points: FigurePoint[] = [];
    const segments: FigurePoint[][] = [];
    let current: FigurePoint[] = [];
    line.values.forEach((value, column) => {
      if (value === undefined) {
        if (current.length > 0) segments.push(current);
        current = [];
        return;
      }
      const point = { x: columnXs[column] ?? left, y: yOf(value), column, value };
      points.push(point);
      current.push(point);
    });
    if (current.length > 0) segments.push(current);
    return { targetKey: line.targetKey, segments, points };
  });

  // 凡例は図の下に、幅に収まるところで折り返して並べる。図の外に出す一覧にしないのは、画像にした時にも名前が付いてくるため
  const legendTop = (groups.length > 0 ? groupY + GROUP_BAND - LABEL_GAP : groupY) + LABEL_GAP;
  const legend: FigureLegendItem[] = [];
  let x = FIGURE_INSET;
  let row = 0;
  lines.forEach((line, index) => {
    const itemWidth = legendItemWidth(legendLabels[index] ?? '');
    if (x > FIGURE_INSET && x + itemWidth > width - FIGURE_INSET) {
      row++;
      x = FIGURE_INSET;
    }
    legend.push({ targetKey: line.targetKey, x, y: legendTop + row * LEGEND_ROW_HEIGHT + LEGEND_ROW_HEIGHT / 2 });
    x += itemWidth + LEGEND_ITEM_GAP;
  });
  const height = lines.length === 0 ? legendTop : legendTop + (row + 1) * LEGEND_ROW_HEIGHT + FIGURE_INSET;

  return {
    width,
    height,
    plot: { left, top, right, bottom },
    columnXs,
    labelOrientation,
    labelTop,
    groups,
    yTicks: axis.ticks.map((tick) => ({ ...tick, y: yOf(tick.value) })),
    yTitle: textComparisonAxisTitle(quantity),
    lines: figureLines,
    legend,
  };
}

/** 表の表題。何の値の表かを、表だけを読んでも分かる形にする。 */
export function textComparisonCaption(quantity: ControlColumnId): string {
  return `テキストごとの${textComparisonAxisTitle(quantity)}`;
}

/** 値の表。行は配列（対象の順）、列はテキスト（図の横軸の順）。値の無いセルは「—」。 */
export function textComparisonTableModel(
  columns: readonly TextColumnLabel[],
  lines: readonly TextComparisonLine[],
  names: ReadonlyMap<string, { readonly label: string; readonly fullName: string }>,
  quantity: ControlColumnId,
): FigureTableModel {
  return {
    caption: textComparisonCaption(quantity),
    rowHeader: '対象',
    columns: columns.map((column) => column.short),
    columnTitles: columns.map((column) => column.name),
    columnGroups: columnGroupsOf(columns),
    rows: lines.map((line) => {
      const name = names.get(line.targetKey);
      return {
        key: line.targetKey,
        header: name?.label ?? '—',
        title: name?.fullName,
        cells: line.values.map((value) => (value === undefined ? '—' : textComparisonValueText(quantity, value))),
      };
    }),
  };
}

/** 表の列の上に置く、出どころのまとまりの見出し。続く同じまとまりの列を1つに括る。 */
function columnGroupsOf(columns: readonly TextColumnLabel[]): readonly { readonly label: string; readonly span: number }[] {
  const groups: { label: string; span: number }[] = [];
  columns.forEach((column, index) => {
    const last = groups.at(-1);
    if (last !== undefined && index > 0 && columns[index - 1]?.group === column.group) last.span++;
    else groups.push({ label: column.group, span: 1 });
  });
  return groups;
}
