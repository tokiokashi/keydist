import assert from 'node:assert/strict';
import test from 'node:test';
import { LAYOUT_BY_ID } from '#input/layouts/index.ts';
import { layoutFaceDiffs } from './layout-diff.ts';
import type { Layout } from '#input/layouts/types.ts';

function layoutOf(id: string): Layout {
  const layout = LAYOUT_BY_ID.get(id);
  assert.ok(layout, `${id} が組み込みに無い`);
  return layout;
}

test('同じ配列を比べると、違うキーが無い', () => {
  for (const id of ['qwerty', 'nicola', 'naginata-v18']) {
    const layout = layoutOf(id);
    const diffs = layoutFaceDiffs(layout, layout, undefined);
    assert.ok(diffs.length > 0);
    assert.ok(diffs.every((diff) => diff.presence === 'both' && diff.differingKeys.size === 0));
  }
});

test('面の出力を1キーだけ変えた配列は、その面のそのキーだけが違う', () => {
  const base = layoutOf('nicola');
  const faces = base.faces ?? [];
  const target = faces.findIndex((face) => face.trigger.length === 0);
  assert.ok(target >= 0);
  const face = faces[target]!;
  const rows = face.rows.map((row, index) => {
    if (index !== 1) return row;
    return typeof row === 'string' ? `〓${row.slice(1)}` : ['〓', ...row.slice(1)];
  });
  const changedFace = { ...face, rows };
  const changed: Layout = { ...base, faces: faces.map((item, index) => (index === target ? changedFace : item)) };
  const diffs = layoutFaceDiffs(changed, base, undefined);
  const differing = diffs.flatMap((diff) => [...diff.differingKeys]);
  assert.equal(differing.length, 1);
  assert.equal(diffs.filter((diff) => diff.differingKeys.size > 0).length, 1);
});

test('面を持たない配列どうしは、刻印の違うキーが違うキーになる', () => {
  const diffs = layoutFaceDiffs(layoutOf('qwerty'), layoutOf('dvorak'), undefined);
  assert.equal(diffs.length, 1);
  assert.equal(diffs[0]?.presence, 'both');
  assert.ok((diffs[0]?.differingKeys.size ?? 0) > 0);
});

test('相手に無い面は own-only、自分に無い面は other-only になり、違うキーは数えない', () => {
  const diffs = layoutFaceDiffs(layoutOf('naginata-v18'), layoutOf('nicola'), undefined);
  assert.ok(diffs.some((diff) => diff.presence === 'own-only'));
  assert.ok(diffs.some((diff) => diff.presence === 'other-only'));
  for (const diff of diffs) if (diff.presence !== 'both') assert.equal(diff.differingKeys.size, 0);
});
