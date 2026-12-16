import assert from 'node:assert/strict';
import test from 'node:test';
import { createEngineCache } from '#engine/cache.ts';
import { resolveEngineInput, type ResolvedInput } from '#engine/resolved-input.ts';
import { EMPTY_SETTINGS_OVERRIDES } from '#engine/settings-items.ts';
import type { EngineSetMemberInput } from '#engine/request.ts';
import { PHYSICAL_SHAPES, type PhysicalShape } from '#input/shapes/geometry.ts';
import { readyTextSetEntry, type SourceText, type TextSetEntry } from '#interpretation/text-set.ts';
import { LOADED_LAYOUT_BY_ID } from '../../../test/kanji-direct-tables.ts';
import { CONTROL_COLUMN_IDS, computeComparisonRowValues, type ControlColumnValues } from '../comparison-column-values.ts';
import { textComparisonDefinition, textComparisonWarmup, type TextComparisonOkRow } from './extract.ts';
import { DEFAULT_TEXT_COMPARISON_OPTIONS } from './options.ts';

/**
 * テキスト別の比較の値が、同じテキストを評価に渡すテキストとして解決した時の比較表の列の値と一致することを、
 * engineの経路（`createEngineCache`）で確かめる。期待値は、テキストごとに`resolveEngineInput`で解決し直し、
 * 比較表と同じ関数（`computeComparisonRowValues`）で求める。
 */

const CATALOG = {
  layouts: LOADED_LAYOUT_BY_ID,
  shapes: new Map<string, PhysicalShape>(Object.values(PHYSICAL_SHAPES).map((shape) => [shape.id, shape])),
};

/** 読みに直した後のテキスト。境はTK音直入力法のコンボを止める位置に、語はT-Codeが表記で打てる語にして、どちらも値を変える */
const SOURCES: readonly SourceText[] = [
  { text: 'わたしはにほんごをかく。かいたぶんをよむ。', comboBarriers: [10, 16], notationWords: [{ start: 4, end: 8, surface: '日本語' }] },
  { text: 'きょうはいいてんきでしたね！ABCはうちません。', comboBarriers: [7, 18] },
];

function resolve(layoutId: string, source: SourceText): ResolvedInput {
  const result = resolveEngineInput({
    target: { kind: 'layout', layoutId },
    setups: new Map(),
    catalog: CATALOG,
    userLayouts: new Map(),
    overrides: EMPTY_SETTINGS_OVERRIDES,
    text: source.text,
    language: 'ja',
    comboBarriers: source.comboBarriers,
    notationWords: source.notationWords,
  });
  if (!result.ok) throw new Error(`解決できない: ${layoutId}`);
  return result.input;
}

/** テキストを選ばずに、最小のテキストで解決したメンバー。テキストの組だけを持たせる */
function member(layoutId: string, textSet: readonly TextSetEntry[]): EngineSetMemberInput {
  const result = resolveEngineInput({
    target: { kind: 'layout', layoutId },
    setups: new Map(),
    catalog: CATALOG,
    userLayouts: new Map(),
    overrides: EMPTY_SETTINGS_OVERRIDES,
    text: 'あ',
    language: 'ja',
    textSet,
  });
  if (!result.ok) throw new Error(`解決できない: ${layoutId}`);
  return { target: { kind: 'layout', layoutId }, resolution: result };
}

/** 抽出を通さずに、テキストを評価に渡すテキストとして測った比較表の列の値。 */
function comparisonValues(layoutId: string, source: SourceText): ControlColumnValues {
  const input = resolve(layoutId, source);
  const cache = createEngineCache();
  const values = computeComparisonRowValues(cache.getInterpretation(input).metrics, cache.getTrace(input).trace, cache.getInterpretation(input).analysis);
  return Object.fromEntries(CONTROL_COLUMN_IDS.map((id) => [id, values[id]])) as ControlColumnValues;
}

const TEXT_SET: readonly TextSetEntry[] = [
  readyTextSetEntry('first', SOURCES[0]!),
  { id: 'missing', status: 'failed', stage: 'body' },
  readyTextSetEntry('second', SOURCES[1]!),
];

const LAYOUT_IDS = ['qwerty', 'jis-kana', 'tk-onchoku', 'tcode'] as const;

function extractRows(): readonly TextComparisonOkRow[] {
  const members = LAYOUT_IDS.map((layoutId) => member(layoutId, TEXT_SET));
  const { extracted } = createEngineCache().getSetExtraction(members, textComparisonDefinition, DEFAULT_TEXT_COMPARISON_OPTIONS);
  return extracted.rows.map((row) => {
    if (row.kind !== 'ok') throw new Error(`値が出ない: ${row.targetKey}`);
    return row;
  });
}

test('テキスト別の比較: 各テキストの値は、そのテキストを評価に渡して測った比較表の値と一致する', () => {
  const rows = extractRows();
  LAYOUT_IDS.forEach((layoutId, index) => {
    const cells = rows[index]?.cells ?? [];
    assert.deepEqual(cells[0], { kind: 'ok', values: comparisonValues(layoutId, SOURCES[0]!) }, `${layoutId} の1本目`);
    assert.deepEqual(cells[2], { kind: 'ok', values: comparisonValues(layoutId, SOURCES[1]!) }, `${layoutId} の2本目`);
  });
});

test('テキスト別の比較: 本文を取得できなかったテキストは、その列だけ値を持たない', () => {
  const members = LAYOUT_IDS.map((layoutId) => member(layoutId, TEXT_SET));
  const { extracted } = createEngineCache().getSetExtraction(members, textComparisonDefinition, DEFAULT_TEXT_COMPARISON_OPTIONS);
  assert.deepEqual(extracted.columns, [
    { id: 'first', failure: undefined },
    { id: 'missing', failure: 'body' },
    { id: 'second', failure: undefined },
  ]);
  for (const row of extractRows()) {
    assert.equal(row.cells[1], undefined);
    assert.equal(row.cells[0]?.kind, 'ok');
    assert.equal(row.cells[2]?.kind, 'ok');
  }
});

test('テキスト別の比較: 先に段で求めても、抽出の値は変わらない', () => {
  const members = LAYOUT_IDS.map((layoutId) => member(layoutId, TEXT_SET));
  const plain = createEngineCache().getSetExtraction(members, textComparisonDefinition, DEFAULT_TEXT_COMPARISON_OPTIONS).extracted;
  const cache = createEngineCache();
  for (const one of members) {
    for (let step = 0; step < textComparisonWarmup.steps; step++) cache.warmSetMember(one, textComparisonDefinition, step);
  }
  assert.deepEqual(cache.getSetExtraction(members, textComparisonDefinition, DEFAULT_TEXT_COMPARISON_OPTIONS).extracted, plain);
});
