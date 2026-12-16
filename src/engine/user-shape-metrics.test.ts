import assert from 'node:assert/strict';
import test from 'node:test';
import { PHYSICAL_SHAPES, type PhysicalShape } from '#input/shapes/geometry.ts';
import { duplicateUserShape } from '#input/shapes/user-geometries.ts';
import { setRowStagger } from '#input/shapes/physical-shape-edit.ts';
import { LOADED_LAYOUT_BY_ID } from '../../test/kanji-direct-tables.ts';
import { generateEngineTrace, interpretEngineTrace } from './pipeline.ts';
import { resolveEngineInput } from './resolved-input.ts';
import { EMPTY_SETTINGS_OVERRIDES, setSettingsOverride } from './settings-items.ts';

/**
 * 自作の物理配列で測った数値。組み込みを複製しただけの物理配列が、複製元と同じ数値を出すことを確かめる
 * （自作の物理配列は組み込みと同じ`PhysicalShape`で、カタログに混ぜるだけで解決と計算に乗る）。
 */

const TEXT = 'こんにちは、きょうはしゃしんをとりにいきます。';
const BUILTIN = PHYSICAL_SHAPES['row-staggered'];

function shapesWith(userShapes: readonly PhysicalShape[]): ReadonlyMap<string, PhysicalShape> {
  return new Map([
    ...Object.values(PHYSICAL_SHAPES).map((shape) => [shape.id, shape] as const),
    ...userShapes.map((shape) => [shape.id, shape] as const),
  ]);
}

function measure(shapeId: string, userShapes: readonly PhysicalShape[]) {
  const overrides = setSettingsOverride(EMPTY_SETTINGS_OVERRIDES, { kind: 'global' }, 'defaultShapeId', shapeId);
  assert.ok(overrides.ok, overrides.ok ? '' : 'defaultShapeIdを置けない');
  if (!overrides.ok) throw new Error('unreachable');
  const result = resolveEngineInput({
    target: { kind: 'layout', layoutId: 'qwerty' },
    setups: new Map(),
    catalog: { layouts: LOADED_LAYOUT_BY_ID, shapes: shapesWith(userShapes) },
    userLayouts: new Map(),
    overrides: overrides.overrides,
    text: TEXT,
    language: 'ja',
  });
  assert.ok(result.ok, result.ok ? '' : JSON.stringify(result.error));
  if (!result.ok) throw new Error('unreachable');
  const trace = generateEngineTrace(result.input);
  return { geometry: result.input.geometry, metrics: interpretEngineTrace(trace, result.input).metrics, strokes: trace.trace.strokes };
}

test('組み込みを複製しただけの自作の物理配列は、複製元と同じ数値を出す', () => {
  const shapes = duplicateUserShape([], BUILTIN, () => 'shape-copy', '複製したロウスタッガード');
  const copy = shapes[0]!;
  assert.equal(copy.id, 'shape-copy');

  const builtin = measure(BUILTIN.id, shapes);
  const user = measure(copy.id, shapes);
  assert.ok(builtin.metrics.totalUnits > 0);
  assert.deepEqual(user.strokes, builtin.strokes);
  // 数値に付随する物理配列のidと名前だけが違う
  const { geometryId: userId, geometryName: userName, ...userNumbers } = user.metrics;
  const { geometryId: builtinId, geometryName: builtinName, ...builtinNumbers } = builtin.metrics;
  assert.deepEqual(userNumbers, builtinNumbers);
  assert.equal(userId, 'shape-copy');
  assert.equal(userName, '複製したロウスタッガード');
  assert.equal(builtinId, BUILTIN.id);
  assert.equal(builtinName, BUILTIN.name);
});

test('段ごとのずれを変えた自作の物理配列は、複製元と違う距離を出す', () => {
  const shapes = duplicateUserShape([], BUILTIN, () => 'shape-staggered');
  const edited = [setRowStagger(shapes[0]!, 3, 3)];
  const builtin = measure(BUILTIN.id, edited);
  const user = measure('shape-staggered', edited);
  assert.notEqual(user.metrics.totalUnits, builtin.metrics.totalUnits);
});

test('手持ちに無い物理配列を選んでいる時は、組み込みの既定で測る', () => {
  const absent = measure('shape-deleted', []);
  const fallback = measure('row-staggered', []);
  assert.equal(absent.geometry.id, 'row-staggered');
  assert.deepEqual(absent.metrics, fallback.metrics);
});
