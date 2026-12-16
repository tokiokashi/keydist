import assert from 'node:assert/strict';
import test from 'node:test';
import type { ControlColumnValues } from '../comparison-column-values.ts';
import { FONT_SIZE, textWidth } from '../figure-text.ts';
import type { TextComparisonExtracted } from './extract.ts';
import { TEXT_COMPARISON_TEXT_IDS } from './texts.ts';
import {
  LEGEND_SWATCH_WIDTH,
  ownRangeOf,
  textColumnLabels,
  textComparisonFigure,
  textComparisonRows,
  textComparisonTableModel,
  valueAxis,
  type TextComparisonLine,
} from './figure-model.ts';
import { textComparisonValueText } from './pane-meta.ts';

/**
 * 図と表が、抽出の値を別のテキスト・別の配列の値と取り違えずに置く事を確かめる。
 * 値は列ごと・行ごとに違えてあり、どこかで列か行がずれると一致しなくなる。
 */

const QUANTITY = 'perCharUnits';

function values(perCharUnits: number): ControlColumnValues {
  return { perCharUnits, perCharPresses: 1, sameFingerRate: 0.1, sameHandContinuationRate: 0.5, rightHandDistanceShare: 0.5 };
}

const ids = TEXT_COMPARISON_TEXT_IDS.slice(0, 4);
const EXTRACTED: TextComparisonExtracted = {
  columns: ids.map((id, index) => ({ id, failure: index === 2 ? 'body' : undefined })),
  rows: [
    {
      kind: 'ok',
      targetKey: 'layout:a',
      cells: [{ kind: 'ok', values: values(0.71) }, { kind: 'ok', values: values(0.64) }, undefined, { kind: 'ok', values: values(0.69) }],
    },
    {
      kind: 'ok',
      targetKey: 'layout:b',
      cells: [{ kind: 'ok', values: values(0.66) }, { kind: 'failed', message: '長すぎる' }, undefined, { kind: 'ok', values: values(0.73) }],
    },
  ],
};
const ORDER = ['layout:b', 'layout:a'];

function linesOf(): readonly TextComparisonLine[] {
  return textComparisonRows(EXTRACTED, ORDER, QUANTITY).flatMap((row) => (row.kind === 'line' ? [row.line] : []));
}

function figureOf(width: number, legendLabels: readonly string[]) {
  const lines = linesOf();
  const range = ownRangeOf(lines);
  assert.ok(range !== undefined);
  return textComparisonFigure({
    width,
    columns: textColumnLabels(EXTRACTED.columns),
    lines,
    legendLabels,
    axis: valueAxis(range),
    quantity: QUANTITY,
  });
}

test('点は自分の列の横の位置に、目盛りと同じ写像の高さで置かれる', () => {
  const figure = figureOf(640, ['B', 'A']);
  const [first, second] = figure.yTicks;
  assert.ok(first !== undefined && second !== undefined);
  const yOf = (value: number) => first.y + ((value - first.value) / (second.value - first.value)) * (second.y - first.y);
  const expected = new Map([
    ['layout:a', [0.71, 0.64, undefined, 0.69]],
    ['layout:b', [0.66, undefined, undefined, 0.73]],
  ]);
  assert.deepEqual(
    figure.lines.map((line) => line.targetKey),
    ORDER,
  );
  for (const line of figure.lines) {
    const want = expected.get(line.targetKey);
    assert.ok(want !== undefined);
    assert.deepEqual(
      line.points.map((point) => [point.column, point.value]),
      want.flatMap((value, column) => (value === undefined ? [] : [[column, value]])),
    );
    for (const point of line.points) {
      assert.equal(point.x, figure.columnXs[point.column]);
      assert.ok(Math.abs(point.y - yOf(point.value)) < 1e-9);
      assert.ok(point.y >= figure.plot.top && point.y <= figure.plot.bottom);
    }
  }
});

test('値の無い列をまたいで線をつながない', () => {
  const figure = figureOf(640, ['B', 'A']);
  const columnsOf = (targetKey: string) =>
    figure.lines.find((line) => line.targetKey === targetKey)?.segments.map((segment) => segment.map((point) => point.column));
  assert.deepEqual(columnsOf('layout:a'), [[0, 1], [3]]);
  assert.deepEqual(columnsOf('layout:b'), [[0], [3]]);
});

test('表のセルは、行の対象と列のテキストの値を出す', () => {
  const columns = textColumnLabels(EXTRACTED.columns);
  const names = new Map([
    ['layout:a', { label: 'A', fullName: 'A' }],
    ['layout:b', { label: 'B', fullName: 'B' }],
  ]);
  const table = textComparisonTableModel(columns, linesOf(), names, QUANTITY);
  const text = (value: number) => textComparisonValueText(QUANTITY, value);
  assert.deepEqual(
    table.rows.map((row) => [row.header, ...row.cells]),
    [
      ['B', text(0.66), '—', '—', text(0.73)],
      ['A', text(0.71), text(0.64), '—', text(0.69)],
    ],
  );
  assert.equal(table.columns.length, EXTRACTED.columns.length);
});

test('凡例の名前どうしは、狭い図でも重ならない', () => {
  const labels = ['とても長い配列の名前（通常シフト）', '月配列2-263式'];
  const figure = figureOf(240, labels);
  const boxes = figure.legend.map((item, index) => ({
    left: item.x,
    right: item.x + LEGEND_SWATCH_WIDTH + 6 + textWidth(labels[index] ?? '', FONT_SIZE),
    top: item.y - FONT_SIZE / 2,
    bottom: item.y + FONT_SIZE / 2,
  }));
  const [a, b] = boxes;
  assert.ok(a !== undefined && b !== undefined);
  const overlaps = a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
  assert.equal(overlaps, false);
  assert.ok(boxes.every((box) => box.top >= figure.plot.bottom && box.bottom <= figure.height));
});
