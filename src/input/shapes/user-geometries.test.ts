import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PHYSICAL_SHAPES, type PhysicalShape } from './geometry.ts';
import { setRowStagger, setSplit, setSplitAt, setSplitGap, setThumbPosition } from './physical-shape-edit.ts';
import {
  deleteUserShape,
  duplicateUserShape,
  physicalShapeBuildProblem,
  renameUserShape,
  updateUserShape,
  physicalShapeContent,
  USER_SHAPES_CODEC,
  USER_SHAPE_ID_PREFIX,
} from './user-geometries.ts';

const COPY: PhysicalShape = duplicateUserShape([], PHYSICAL_SHAPES['row-staggered'], () => 'shape-abc123', '自作の物理配列')[0]!;

test('複製: 複製元のキーの数とキーのidを写し、idと名前だけを変える', () => {
  assert.equal(COPY.id, 'shape-abc123');
  assert.ok(COPY.id.startsWith(USER_SHAPE_ID_PREFIX));
  assert.equal(COPY.name, '自作の物理配列');
  const source = PHYSICAL_SHAPES['row-staggered'];
  assert.deepEqual(COPY.rowWidths, source.rowWidths);
  assert.deepEqual(
    COPY.thumbs.map((thumb) => thumb.id),
    source.thumbs.map((thumb) => thumb.id),
  );
  assert.deepEqual(
    (COPY.extraKeys ?? []).map((spec) => spec.id),
    (source.extraKeys ?? []).map((spec) => spec.id),
  );
  assert.equal(COPY.pitchMm, source.pitchMm);
});

test('codec: encode→decodeで往復できる', () => {
  const decoded = USER_SHAPES_CODEC.decode(USER_SHAPES_CODEC.encode([COPY]));
  assert.equal(decoded.ok, true);
  if (decoded.ok) {
    assert.deepEqual(decoded.value, [COPY]);
    assert.deepEqual(decoded.diagnostics, []);
  }
});

test('codec: 組み込みの物理配列を全部写しても読める', () => {
  const copies = Object.values(PHYSICAL_SHAPES).map((shape) => ({ ...shape, id: `${USER_SHAPE_ID_PREFIX}${shape.id}` }));
  const decoded = USER_SHAPES_CODEC.decode(USER_SHAPES_CODEC.encode(copies));
  assert.equal(decoded.ok, true);
  if (decoded.ok) assert.equal(decoded.value.length, copies.length);
});

test('codec: 物理配列を組めない要素は捨てて、残りを読む', () => {
  const broken = [
    // 右親指のキーが無い
    { ...COPY, id: 'shape-no-right-thumb', thumbs: COPY.thumbs.filter((thumb) => thumb.finger === 'LT') },
    // 追加のキーのidが、そのまま物理キーのidにならない（旧idの`space`は親指のキーへ解決される）
    { ...COPY, id: 'shape-bad-extra', extraKeys: [{ id: 'space', row: 0, col: -1, x: -1, y: 0 }] },
    // 段にキーが無い
    { ...COPY, id: 'shape-no-rows', rowWidths: [] },
    // 組み込みの名前空間のid
    { ...COPY, id: 'row-staggered' },
    COPY,
  ];
  const decoded = USER_SHAPES_CODEC.decode({ version: 1, shapes: broken });
  assert.equal(decoded.ok, true);
  if (!decoded.ok) return;
  assert.deepEqual(
    decoded.value.map((shape) => shape.id),
    [COPY.id],
  );
  assert.equal(decoded.diagnostics.length, 4);
});

test('codec: 未来バージョンの資産は黙って切り捨てず失敗として報告する', () => {
  const result = USER_SHAPES_CODEC.decode({ version: 999, shapes: [] });
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.reason.kind, 'future-version');
});

test('編集: 変えた値だけが変わり、値が変わらない操作は同じ参照を返す', () => {
  const staggered = setRowStagger(COPY, 1, 1.5);
  assert.equal(staggered.rowStagger?.[1], 1.5);
  assert.deepEqual(staggered.rowWidths, COPY.rowWidths);
  assert.equal(setRowStagger(staggered, 1, 1.5), staggered);
  assert.equal(setRowStagger(COPY, 9, 1), COPY);

  const split = setSplit(COPY, true);
  assert.equal(split.splitAt, 5);
  assert.equal(split.splitGap, 2);
  assert.equal(setSplitAt(split, 7).splitAt, 7);
  assert.equal(setSplitGap(split, 3.5).splitGap, 3.5);
  assert.equal(setSplit(split, false).splitAt, undefined);
  assert.equal(setSplit(split, false).splitGap, undefined);
  // 分割しない物理配列では、分割の値を変える操作は何もしない
  assert.equal(setSplitAt(COPY, 7), COPY);
  assert.equal(setSplitGap(COPY, 3), COPY);

  const thumbId = COPY.thumbs[0]!.id;
  const moved = setThumbPosition(COPY, thumbId, { col: 3.5 });
  assert.equal(moved.thumbs[0]!.col, 3.5);
  assert.equal(moved.thumbs[0]!.y, COPY.thumbs[0]!.y);
  assert.equal(setThumbPosition(COPY, 'no-such-key', { col: 1 }), COPY);
});

test('編集: 範囲の外の値は組める範囲へ丸める', () => {
  const staggered = setRowStagger(COPY, 0, 1000);
  assert.equal(staggered.rowStagger?.[0], 6);
  assert.equal(physicalShapeBuildProblem(staggered), undefined);
  const gap = setSplitGap(setSplit(COPY, true), -5);
  assert.equal(gap.splitGap, 0);
});

test('手持ちの操作: 複製・改名・削除・編集', () => {
  const shapes = [COPY];
  const twice = duplicateUserShape(shapes, COPY, () => 'shape-second');
  assert.deepEqual(
    twice.map((shape) => shape.name),
    ['自作の物理配列', '自作の物理配列のコピー'],
  );
  assert.equal(
    duplicateUserShape(shapes, undefined, () => 'shape-x'),
    shapes,
  );

  assert.equal(renameUserShape(shapes, COPY.id, '別の名前')[0]!.name, '別の名前');
  assert.equal(renameUserShape(shapes, COPY.id, COPY.name), shapes);
  assert.equal(renameUserShape(shapes, 'shape-absent', '名前'), shapes);

  assert.deepEqual(deleteUserShape(shapes, COPY.id), []);
  assert.equal(deleteUserShape(shapes, 'shape-absent'), shapes);

  const edited = updateUserShape(shapes, COPY.id, physicalShapeContent(setRowStagger(COPY, 2, 2)));
  assert.equal(edited[0]!.rowStagger?.[2], 2);
  assert.equal(edited[0]!.name, COPY.name);
  assert.equal(updateUserShape(shapes, COPY.id, physicalShapeContent(COPY)), shapes);
});
