import type { PhysicalShape } from './geometry.ts';
import {
  columnStaggerValues,
  rowStaggerValues,
  shapeColumnCount,
  SHAPE_LIMITS,
  withPhysicalShapeContent,
  physicalShapeContent,
} from './user-geometries.ts';

/**
 * 自作の物理配列の編集の純関数。どの関数も元の物理配列を書き換えず、値が変わらなければ同じ参照を返す
 * （`finger-assignment-edit.ts`と同じ規約。コマンド層が参照の一致でno-opを判定する）。
 *
 * 編集できるのは、段ごとのずれ・列ごとのずれ・分割の位置と間隔・親指のキーの位置だけで、
 * キーの数とキーのidは変えない（`user-geometries.ts`）。
 */

/** 分割を始める列の既定。組み込みの分割する物理配列と同じ、左手5列の位置にする。 */
export const DEFAULT_SPLIT_AT = 5;

/** 左右の手の間に空ける量の既定 [u]。組み込みの分割する物理配列と同じ。 */
export const DEFAULT_SPLIT_GAP = 2;

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

/** 全部0のずれは、項目ごと持たない形にする（組み込みの段ずれの無い物理配列と同じ形）。 */
const staggerField = (values: readonly number[]): readonly number[] | undefined => (values.every((value) => value === 0) ? undefined : values);

/** 段`row`のずれを`value`にする。段の範囲の外は何もしない。 */
export function setRowStagger(shape: PhysicalShape, row: number, value: number): PhysicalShape {
  const values = [...rowStaggerValues(shape)];
  if (row < 0 || row >= values.length) return shape;
  const next = clamp(value, -SHAPE_LIMITS.stagger, SHAPE_LIMITS.stagger);
  if (values[row] === next) return shape;
  values[row] = next;
  return withPhysicalShapeContent(shape, { ...physicalShapeContent(shape), rowStagger: staggerField(values) });
}

/** 列`col`のずれを`value`にする。列の範囲の外は何もしない。 */
export function setColumnStagger(shape: PhysicalShape, col: number, value: number): PhysicalShape {
  const values = [...columnStaggerValues(shape)];
  if (col < 0 || col >= values.length) return shape;
  const next = clamp(value, -SHAPE_LIMITS.stagger, SHAPE_LIMITS.stagger);
  if (values[col] === next) return shape;
  values[col] = next;
  return withPhysicalShapeContent(shape, { ...physicalShapeContent(shape), columnStagger: staggerField(values) });
}

/** 分割するかを切り替える。分割しない形にする時は、分割の位置と間隔の両方を落とす。 */
export function setSplit(shape: PhysicalShape, split: boolean): PhysicalShape {
  const splits = shape.splitAt !== undefined;
  if (splits === split) return shape;
  const content = physicalShapeContent(shape);
  if (!split) return withPhysicalShapeContent(shape, { ...content, splitAt: undefined, splitGap: undefined });
  return withPhysicalShapeContent(shape, {
    ...content,
    splitAt: Math.min(DEFAULT_SPLIT_AT, shapeColumnCount(shape)),
    splitGap: DEFAULT_SPLIT_GAP,
  });
}

/** 分割を始める列を`col`にする。分割しない物理配列には何もしない。 */
export function setSplitAt(shape: PhysicalShape, col: number): PhysicalShape {
  if (shape.splitAt === undefined) return shape;
  const next = clamp(Math.round(col), 0, shapeColumnCount(shape));
  if (shape.splitAt === next) return shape;
  return withPhysicalShapeContent(shape, { ...physicalShapeContent(shape), splitAt: next });
}

/** 左右の手の間に空ける量を`gap`にする。分割しない物理配列には何もしない。 */
export function setSplitGap(shape: PhysicalShape, gap: number): PhysicalShape {
  if (shape.splitAt === undefined) return shape;
  const next = clamp(gap, 0, SHAPE_LIMITS.splitGap);
  if ((shape.splitGap ?? 0) === next) return shape;
  return withPhysicalShapeContent(shape, { ...physicalShapeContent(shape), splitGap: next });
}

/** 親指のキー`id`の位置を変える。渡さなかった方の値は変えない。そのidのキーが無ければ何もしない。 */
export function setThumbPosition(shape: PhysicalShape, id: string, position: { readonly col?: number; readonly y?: number }): PhysicalShape {
  const target = shape.thumbs.find((thumb) => thumb.id === id);
  if (target === undefined) return shape;
  const col = position.col === undefined ? target.col : clamp(position.col, -SHAPE_LIMITS.thumbCol, SHAPE_LIMITS.thumbCol);
  const y = position.y === undefined ? target.y : clamp(position.y, -SHAPE_LIMITS.thumbY, SHAPE_LIMITS.thumbY);
  if (target.col === col && target.y === y) return shape;
  return withPhysicalShapeContent(shape, {
    ...physicalShapeContent(shape),
    thumbs: shape.thumbs.map((thumb) => (thumb.id === id ? { ...thumb, col, y } : thumb)),
  });
}
