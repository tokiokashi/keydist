import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { StructuralAggregate } from '#interpretation/structure/aggregate.ts';
import { structureExtractionOf } from './extract.ts';
import { elementRowsOf, transitionSegmentsOf } from './view-model.ts';

/** 量ごとに違う値を持つ集計。行が別の量の値を取り違えると、どれかの値が合わなくなる。 */
const aggregate = {
  strokeCount: 100,
  arpeggio: { spans: 7, meanSpanLength: 2.5, coverage: { strokes: 30, rate: 0.3 } },
  roll: {
    longRoll: { strokes: 11, rate: 0.11 },
    twoRoll: { strokes: 22, rate: 0.22 },
    anyRoll: { strokes: 33, rate: 0.33 },
  },
  directionalTransitions: { total: 50, inward: 20, outward: 15, same: 8, mixed: 5, empty: 2 },
  redirect: { events: 9, pivots: { strokes: 4, rate: 0.04 } },
  sfb: { events: 13, involvedStrokes: { strokes: 17, rate: 0.17 } },
} as unknown as StructuralAggregate;

const extracted = structureExtractionOf({
  aggregate,
  longRolls: Array.from({ length: 3 }) as never,
  twoRolls: Array.from({ length: 6 }) as never,
});

describe('打鍵の構造の行', () => {
  it('要素ごとに、件数と割合を同じ要素の値から取る', () => {
    const rows = Object.fromEntries(elementRowsOf(extracted).map((row) => [row.id, row]));
    assert.deepEqual(Object.fromEntries(Object.entries(rows).map(([id, row]) => [id, [row.count, row.strokes, row.rate]])), {
      'long-roll': [3, 11, 0.11],
      'two-roll': [6, 22, 0.22],
      arpeggio: [7, 30, 0.3],
      redirect: [9, 4, 0.04],
    });
  });

  it('遷移の向きの割合は、向きごとの数を遷移の数で割る', () => {
    assert.deepEqual(
      transitionSegmentsOf(extracted).map((segment) => [segment.id, segment.count, segment.share]),
      [
        ['inward', 20, 0.4],
        ['outward', 15, 0.3],
        ['same', 8, 0.16],
        ['mixed', 5, 0.1],
        ['empty', 2, 0.04],
      ],
    );
  });

  it('遷移が0件の時、割合は0になる', () => {
    const none = structureExtractionOf({
      aggregate: { ...aggregate, directionalTransitions: { total: 0, inward: 0, outward: 0, same: 0, mixed: 0, empty: 0 } },
      longRolls: [],
      twoRolls: [],
    });
    assert.ok(transitionSegmentsOf(none).every((segment) => segment.share === 0));
  });
});
