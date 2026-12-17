import assert from 'node:assert/strict';
import test from 'node:test';
import { LAYOUT_BY_ID } from '#input/layouts/index.ts';
import { ALL_FINGERS, PHYSICAL_SHAPES, type Finger, type PhysicalShape } from '#input/shapes/geometry.ts';
import type { AnalysisTarget, Setup } from '#input/setup/index.ts';
import { EMPTY_SETTINGS_OVERRIDES } from '#engine/settings-items.ts';
import { resolveEngineInput } from '#engine/resolved-input.ts';
import { createEngineCache } from '#engine/cache.ts';
import { noRemember } from '#analyzers/contract.ts';
import { computeFingerDistanceExtraction } from '#analyzers/finger-distance/extract.ts';
import { computeMetrics } from '#interpretation/metrics.ts';
import { findOptionsKeyDisciplineViolations, findViewOptionsExtractionViolations } from '#analyzers/options.ts';
import { analyzeStrokeStructure } from '#interpretation/structure/aggregate.ts';
import { analyzeHandRhythm } from '#interpretation/structure/hand-rhythm.ts';
import { handRhythmDefinition } from '#analyzers/hand-rhythm/extract.ts';
import { pairRowsOf } from '#analyzers/hand-rhythm/value-rows.ts';
import { computeComparisonExtraction, computeComparisonRowValues } from './extract.ts';
import { DISCIPLINE_TRACE, disciplineMetrics, disciplinePress, disciplineStroke } from '../set-discipline-material.ts';
import { DEFAULT_HAND_RHYTHM_OPTIONS } from '#analyzers/hand-rhythm/options.ts';
import { layerComboPressesDefinition } from '#analyzers/layer-combo-presses/extract.ts';
import { DEFAULT_LAYER_COMBO_PRESSES_OPTIONS } from '#analyzers/layer-combo-presses/options.ts';
import { ALTERNATE_COMPARISON_OPTIONS, COMPARISON_COLUMNS, DEFAULT_COMPARISON_OPTIONS, comparisonOptions } from './options.ts';

/** テスト用の`Trace`の打鍵に、既定の解釈で構造解析を当てた集計。打鍵の構造の列を見ないテストと、3列を上書きして使うテストに渡す。 */
const DISCIPLINE_ANALYSIS = analyzeStrokeStructure(DISCIPLINE_TRACE.strokes);

/**
 * `computeComparisonRowValues`（`extract.ts`）が、`interpretation/metrics.ts`の
 * `computeMetrics`を同条件で直接呼んだ値と一致することを検証する
 * （AGENTS.md「比較表に出る数値を、同条件でinterpretation/metrics.tsを直接呼んだ値と
 * 突き合わせる」）。条件: 配列qwerty・物理配列row-staggered・指割当既定・テキスト
 * "hello world"・windowSize等はengineの既定（`EMPTY_SETTINGS_OVERRIDES`）。
 */

const CATALOG = {
  layouts: LAYOUT_BY_ID,
  shapes: new Map<string, PhysicalShape>(Object.values(PHYSICAL_SHAPES).map((shape) => [shape.id, shape])),
};

test('computeComparisonRowValues: interpretation/metrics.tsを同条件で直接呼んだ値と一致する', () => {
  const setup: Setup = { id: 'setup-a', number: 1, layoutId: 'qwerty', shapeId: 'row-staggered' };
  const resolution = resolveEngineInput({
    target: { kind: 'setup', setupId: setup.id },
    setups: new Map([[setup.id, setup]]),
    catalog: CATALOG,
    userLayouts: new Map(),
    overrides: EMPTY_SETTINGS_OVERRIDES,
    text: 'hello world',
    language: 'en',
  });
  assert.ok(resolution.ok);
  if (!resolution.ok) return;

  const cache = createEngineCache();
  const traceResult = cache.getTrace(resolution.input);
  const directMetrics = computeMetrics(traceResult.trace, resolution.input.geometry, {
    windowSize: resolution.input.tracePolicy.windowSize,
    sfbHomeCost: resolution.input.tracePolicy.sfbHomeCost,
    centerShiftThumb: resolution.input.tracePolicy.centerShiftThumb ?? 'right',
    spaceThumb: resolution.input.tracePolicy.spaceThumb ?? 'right',
    chainInterpretation: resolution.input.chainInterpretation,
    arpeggioInterpretation: resolution.input.arpeggioInterpretation,
    triggerRealizationPolicy: resolution.input.tracePolicy.triggerRealizationPolicy!,
    actionRealizationPolicy: resolution.input.tracePolicy.actionRealizationPolicy!,
    romajiRuleId: resolution.input.romajiRuleId,
    keepSymbols: resolution.input.keepSymbols,
    keepAlphanumerics: resolution.input.keepAlphanumerics,
    reading: resolution.input.reading,
  });

  const { metrics: engineMetrics, analysis: engineAnalysis } = cache.getInterpretation(resolution.input);
  // 実行値の確認（AGENTS.md「数値は必ず実行して出す」）: engine経由・直接呼び出しの
  // どちらも同じ入力なので、同じ値になるはず（テスト自身の前提確認）。
  assert.equal(engineMetrics.totalUnits, directMetrics.totalUnits);

  const row = computeComparisonRowValues(engineMetrics, traceResult.trace, engineAnalysis);
  const adjacentMean = directMetrics.adjacent.reduce((sum, item) => sum + item.meanExcess, 0) / directMetrics.adjacent.length;
  const adjacentStdDev = directMetrics.adjacent.reduce((sum, item) => sum + item.stdDev, 0) / directMetrics.adjacent.length;

  const {
    rightHandDistanceShare,
    rightHandPressShare,
    rightHandActionShare,
    movedPressShare,
    perMovedPressUnits,
    textCharsPerAction,
    actionsPerTextChar,
    actionsPerUnit,
    textCharsPerUnit,
    unitsPerTextChar,
    physicalBigramCombinations,
    logicalBigramCombinations,
    comboDefinitions,
    comboMatched,
    comboHits,
    // 切り替えのキーの2列は、別のテストがレイヤーとコンボのキー数のペインの全体の行と比べる
    triggerParticipationRate: _triggerParticipationRate,
    triggerSameHandRate: _triggerSameHandRate,
    alternationCoverage,
    sameHandContinuationRate,
    handSwitches,
    handContinuations,
    bothHandPairShare,
    bothHandStrokes,
    alternationRuns,
    alternationMeanLength,
    alternationMaxLength,
    // 打鍵の構造の3列は、別のテストがengineの構造解析の集計と比べる
    rollActionShare: _rollActionShare,
    arpeggioActionShare: _arpeggioActionShare,
    redirectPivotShare: _redirectPivotShare,
    ...existing
  } = row;
  assert.deepEqual(existing, {
    actions: directMetrics.actions,
    totalUnits: directMetrics.totalUnits,
    meanPerStroke: directMetrics.meanPerStroke,
    perCharUnits: directMetrics.perCharUnits,
    perCharSteps: directMetrics.perCharSteps,
    perCharPresses: directMetrics.perCharPresses,
    perActionPresses: directMetrics.perActionPresses,
    perPressUnits: directMetrics.perPressUnits,
    singleTapLayerRate: directMetrics.singleTapLayerRate,
    singleTapRate: directMetrics.singleTapRate,
    singleKeyRate: directMetrics.singleKeyRate,
    sameFinger: directMetrics.sameFinger,
    sameFingerRate: (directMetrics.sameFinger / Math.max(1, directMetrics.strokes)) * 100,
    adjacentMean,
    adjacentStdDev,
  });
  assert.ok(rightHandDistanceShare > 0 && rightHandDistanceShare < 100);
  assert.ok(rightHandPressShare > 0 && rightHandPressShare < 100);
  assert.equal(movedPressShare, directMetrics.movedPressShare);
  assert.equal(perMovedPressUnits, directMetrics.perMovedPressUnits);
  assert.ok(movedPressShare > 0 && movedPressShare < 100);
  assert.ok(perMovedPressUnits > directMetrics.perPressUnits);
  // 読みに直していないテキストでは文字数と入力かな数が同じなので、文字数に関わる5つの比は入力かな数で数えた値と同じ
  assert.equal(directMetrics.textChars, directMetrics.inputChars);
  assert.equal(textCharsPerAction, directMetrics.textCharsPerAction);
  assert.equal(actionsPerTextChar, directMetrics.actionsPerTextChar);
  assert.equal(actionsPerUnit, directMetrics.actionsPerUnit);
  assert.equal(textCharsPerUnit, directMetrics.textCharsPerUnit);
  assert.equal(unitsPerTextChar, directMetrics.unitsPerTextChar);
  assert.equal(textCharsPerAction, directMetrics.inputChars / directMetrics.actions);
  assert.equal(actionsPerTextChar, directMetrics.actions / directMetrics.inputChars);
  assert.equal(unitsPerTextChar, directMetrics.perCharUnits);
  assert.ok(physicalBigramCombinations > 0 && logicalBigramCombinations >= physicalBigramCombinations);
  assert.equal(comboDefinitions, directMetrics.combos.definitions);
  assert.equal(comboMatched, directMetrics.combos.matched);
  assert.equal(comboHits, directMetrics.combos.hits);
  const { aggregate: handRhythm } = analyzeHandRhythm(traceResult.trace.strokes);
  assert.ok(handRhythm.alternation.coverage.rate !== handRhythm.continuationRate);
  assert.equal(alternationCoverage, handRhythm.alternation.coverage.rate * 100);
  assert.equal(sameHandContinuationRate, handRhythm.continuationRate * 100);
  assert.equal(handSwitches, handRhythm.switches);
  assert.equal(rightHandActionShare, (handRhythm.strokesByHand.right / (handRhythm.strokesByHand.left + handRhythm.strokesByHand.right)) * 100);
  assert.equal(handContinuations, handRhythm.continuations);
  assert.equal(bothHandPairShare, 0);
  assert.equal(bothHandStrokes, 0);
  assert.equal(alternationRuns, handRhythm.alternation.runs);
  assert.equal(alternationMeanLength, handRhythm.alternation.meanLength);
  assert.equal(alternationMaxLength, handRhythm.alternation.maxLength);
});

const HAND_RHYTHM_CASES: readonly { readonly layoutId: string; readonly text: string; readonly language: 'en' | 'ja' }[] = [
  { layoutId: 'qwerty', text: 'the quick brown fox jumps over the lazy dog', language: 'en' },
  { layoutId: 'shingeta', text: 'こんにちは、せかいのみなさん', language: 'ja' },
  { layoutId: 'nicola', text: 'こんにちは、せかいのみなさん', language: 'ja' },
  { layoutId: 'naginata-v18', text: 'こんにちは、せかいのみなさん', language: 'ja' },
];

function handRhythmRowOf(layoutId: string, text: string, language: 'en' | 'ja') {
  const shapeId = LAYOUT_BY_ID.get(layoutId)?.requiresJisShape === true ? 'jis-row-staggered' : 'row-staggered';
  const setup: Setup = { id: 'setup-a', number: 1, layoutId, shapeId };
  const resolution = resolveEngineInput({
    target: { kind: 'setup', setupId: setup.id },
    setups: new Map([[setup.id, setup]]),
    catalog: CATALOG,
    userLayouts: new Map(),
    overrides: EMPTY_SETTINGS_OVERRIDES,
    text,
    language,
  });
  assert.ok(resolution.ok, layoutId);
  if (!resolution.ok) throw new Error('unreachable');
  const cache = createEngineCache();
  const { trace } = cache.getTrace(resolution.input);
  const { metrics, analysis } = cache.getInterpretation(resolution.input);
  const row = computeComparisonRowValues(metrics, trace, analysis);
  const extracted = cache.getExtraction(resolution.input, handRhythmDefinition, DEFAULT_HAND_RHYTHM_OPTIONS).extracted;
  const layerCombo = cache.getExtraction(resolution.input, layerComboPressesDefinition, DEFAULT_LAYER_COMBO_PRESSES_OPTIONS).extracted;
  return { row, extracted, analysis, layerCombo };
}

test('切り替えのキーの列: レイヤーとコンボのキー数のペインの全体の行と同じ値で、切り替えのキーを使わない配列は値が無い', () => {
  for (const { layoutId, text, language } of HAND_RHYTHM_CASES) {
    const { row, layerCombo } = handRhythmRowOf(layoutId, text, language);
    const all = layerCombo.triggerGroups.find((group) => group.id === 'all')?.rows[0];
    assert.ok(all !== undefined, layoutId);
    if (layoutId === 'qwerty') {
      assert.equal(all.participated, 0);
      assert.ok(Number.isNaN(row.triggerParticipationRate));
      assert.ok(Number.isNaN(row.triggerSameHandRate));
      continue;
    }
    assert.ok(all.participated > 0, layoutId);
    assert.equal(row.triggerParticipationRate, (all.participated / layerCombo.strokes) * 100, layoutId);
    assert.equal(row.triggerSameHandRate, (all.sameHand / all.participated) * 100, layoutId);
  }
});

test('打鍵の構造の列: engineが同じTraceに当てた構造解析の集計と同じ値で、列どうしを取り違えない', () => {
  for (const { layoutId, text, language } of HAND_RHYTHM_CASES) {
    const { row, analysis } = handRhythmRowOf(layoutId, text, language);
    const { roll, arpeggio, redirect } = analysis.aggregate;
    assert.equal(row.rollActionShare, roll.anyRoll.rate * 100, layoutId);
    assert.equal(row.arpeggioActionShare, arpeggio.coverage.rate * 100, layoutId);
    assert.equal(row.redirectPivotShare, redirect.pivots.rate * 100, layoutId);
    assert.ok(row.arpeggioActionShare <= row.rollActionShare, layoutId);
  }
});

test('打鍵の構造の列: 3つの割合を、集計のそれぞれの値から取り違えずに読む', () => {
  const { aggregate } = DISCIPLINE_ANALYSIS;
  const coverage = (rate: number) => ({ strokes: 0, rate });
  const analysis = {
    aggregate: {
      ...aggregate,
      roll: { ...aggregate.roll, anyRoll: coverage(0.1) },
      arpeggio: { ...aggregate.arpeggio, coverage: coverage(0.2) },
      redirect: { ...aggregate.redirect, pivots: coverage(0.3) },
    },
  };
  const row = computeComparisonRowValues(disciplineMetrics(1), DISCIPLINE_TRACE, analysis);
  assert.equal(row.rollActionShare, 10);
  assert.equal(row.arpeggioActionShare, 20);
  assert.equal(row.redirectPivotShare, 30);
});

test('Hand Rhythmの列: 左右の手の交互のペインの抽出と同じ値で、列どうしを取り違えない', () => {
  for (const { layoutId, text, language } of HAND_RHYTHM_CASES) {
    const { row, extracted } = handRhythmRowOf(layoutId, text, language);
    const { aggregate, pairCount } = extracted;
    const { alternation, bothHandStrokes } = aggregate;
    assert.equal(row.handSwitches, aggregate.switches, layoutId);
    assert.equal(row.handContinuations, aggregate.continuations, layoutId);
    assert.equal(row.bothHandStrokes, bothHandStrokes.simultaneous + bothHandStrokes.mixed, layoutId);
    assert.equal(row.alternationRuns, alternation.runs, layoutId);
    assert.equal(row.alternationCoverage, alternation.coverage.rate * 100, layoutId);
    assert.equal(row.sameHandContinuationRate, aggregate.continuationRate * 100, layoutId);
    if (alternation.runs === 0) {
      assert.ok(Number.isNaN(row.alternationMeanLength), layoutId);
      assert.ok(Number.isNaN(row.alternationMaxLength), layoutId);
    } else {
      assert.equal(row.alternationMeanLength, alternation.meanLength, layoutId);
      assert.equal(row.alternationMaxLength, alternation.maxLength, layoutId);
    }
    // ペインの「組全体の○%」と同じ値になる。
    assert.equal(pairCount, aggregate.switches + aggregate.continuations, layoutId);
    const paneShare = pairRowsOf(extracted).find((item) => item.id === 'both-hand-pairs')?.text;
    assert.equal(paneShare, `${aggregate.bothHandPairs}組（組全体の${COMPARISON_COLUMNS.bothHandPairShare.format(row.bothHandPairShare)}）`, layoutId);
  }
});

test('Hand Rhythmの列: 実在の配列で、列の値が互いに異なり、取り違えると落ちる', () => {
  const { row } = handRhythmRowOf('qwerty', 'the quick brown fox jumps over the lazy dog', 'en');
  // 切り替え・続き・連続の数・最長の長さは、この入力ではすべて異なる値になる。
  const distinct = [row.handSwitches, row.handContinuations, row.alternationRuns, row.alternationMaxLength];
  assert.equal(new Set(distinct).size, distinct.length);
  assert.ok(row.alternationMeanLength >= 3 && row.alternationMeanLength <= row.alternationMaxLength);
});

test('Hand Rhythmの列: 両手の打鍵を含む組の割合は、押す手が無い打鍵を含む組を分母に入れない', () => {
  // 左→右が1回、右→左が1回、左→左が1回、左→両手（切り替え0.5・継続0.5）、両手→左（継続1）の5組と、押す手が無い打鍵を含む組2。
  // 両手を含む組は2組で、分母は5組。後者は分母に入れない。
  const left = disciplineStroke(0, [disciplinePress('LI', 'f', 4)]);
  const right = disciplineStroke(1, [disciplinePress('RI', 'j', 7)]);
  const both = disciplineStroke(2, [disciplinePress('LI', 'f', 4), disciplinePress('RI', 'j', 7)]);
  const none = disciplineStroke(3, []);
  const strokes = [left, right, left, left, both, left, none, left];
  const aggregate = analyzeHandRhythm(strokes).aggregate;
  assert.equal(aggregate.switches, 2.5);
  assert.equal(aggregate.continuations, 2.5);
  assert.equal(aggregate.bothHandPairs, 2);
  const row = computeComparisonRowValues(disciplineMetrics(1), { ...DISCIPLINE_TRACE, strokes }, analyzeStrokeStructure(strokes));
  assert.equal(row.bothHandPairShare, (2 / 5) * 100);
});

test('Hand Rhythmの列: 打鍵が無い入力では、割合と件数が0で、平均と最長の長さは値なし', () => {
  const row = computeComparisonRowValues(disciplineMetrics(0), { ...DISCIPLINE_TRACE, strokes: [] }, analyzeStrokeStructure([]));
  for (const column of [
    'handSwitches',
    'handContinuations',
    'bothHandPairShare',
    'bothHandStrokes',
    'alternationRuns',
    'alternationCoverage',
    'sameHandContinuationRate',
  ] as const) {
    assert.equal(row[column], 0, column);
  }
  assert.ok(Number.isNaN(row.alternationMeanLength));
  assert.ok(Number.isNaN(row.alternationMaxLength));
});

test('右手距離率: 指ごとの距離のAnalyzerの右手の小計と同じ値（%）になる', () => {
  for (const text of ['hello world', 'the quick brown fox jumps over the lazy dog', 'asdf']) {
    const setup: Setup = { id: 'setup-a', number: 1, layoutId: 'qwerty', shapeId: 'row-staggered' };
    const resolution = resolveEngineInput({
      target: { kind: 'setup', setupId: setup.id },
      setups: new Map([[setup.id, setup]]),
      catalog: CATALOG,
      userLayouts: new Map(),
      overrides: EMPTY_SETTINGS_OVERRIDES,
      text,
      language: 'en',
    });
    assert.ok(resolution.ok);
    if (!resolution.ok) return;
    const cache = createEngineCache();
    const { metrics } = cache.getInterpretation(resolution.input);
    const right = computeFingerDistanceExtraction(metrics).hands.right;
    const row = computeComparisonRowValues(metrics, cache.getTrace(resolution.input).trace, cache.getInterpretation(resolution.input).analysis);
    assert.ok(Math.abs(row.rightHandDistanceShare - right.distanceShare * 100) < 1e-9, text);
  }
});

test('右手アクション率: 層キーも同時押しも使わない打鍵では、右手キー率と一致する', () => {
  for (const text of ['hello world', 'the quick brown fox jumps over the lazy dog', 'asdf']) {
    const setup: Setup = { id: 'setup-a', number: 1, layoutId: 'qwerty', shapeId: 'row-staggered' };
    const resolution = resolveEngineInput({
      target: { kind: 'setup', setupId: setup.id },
      setups: new Map([[setup.id, setup]]),
      catalog: CATALOG,
      userLayouts: new Map(),
      overrides: EMPTY_SETTINGS_OVERRIDES,
      text,
      language: 'en',
    });
    assert.ok(resolution.ok);
    if (!resolution.ok) return;
    const cache = createEngineCache();
    const { metrics } = cache.getInterpretation(resolution.input);
    const row = computeComparisonRowValues(metrics, cache.getTrace(resolution.input).trace, cache.getInterpretation(resolution.input).analysis);
    assert.ok(Math.abs(row.rightHandActionShare - row.rightHandPressShare) < 1e-9, text);
  }
});

test('右手距離率: 右手だけ・左手だけ・0の入力で、親指を右手に数え、0除算しない', () => {
  const zero = Object.fromEntries(ALL_FINGERS.map((finger) => [finger, 0])) as Record<Finger, number>;
  const setup: Setup = { id: 'setup-a', number: 1, layoutId: 'qwerty', shapeId: 'row-staggered' };
  const resolution = resolveEngineInput({
    target: { kind: 'setup', setupId: setup.id },
    setups: new Map([[setup.id, setup]]),
    catalog: CATALOG,
    userLayouts: new Map(),
    overrides: EMPTY_SETTINGS_OVERRIDES,
    text: 'a',
    language: 'en',
  });
  assert.ok(resolution.ok);
  if (!resolution.ok) return;
  const cache = createEngineCache();
  const base = cache.getInterpretation(resolution.input).metrics;
  const { trace } = cache.getTrace(resolution.input);
  const only = (fingers: readonly Finger[]) => Object.assign({ ...zero }, ...fingers.map((finger) => ({ [finger]: 1 })));
  const row = (perFinger: Record<Finger, number>, perFingerPresses: Record<Finger, number>) =>
    computeComparisonRowValues({ ...base, perFinger, perFingerPresses }, trace, DISCIPLINE_ANALYSIS);

  const none = row(zero, zero);
  assert.equal(none.rightHandDistanceShare, 0);

  const thumb = row(only(['RT']), only(['RT']));
  assert.equal(thumb.rightHandDistanceShare, 100);

  const left = row(only(['LT', 'LI']), only(['LP']));
  assert.equal(left.rightHandDistanceShare, 0);

  const mixed = row(only(['LI', 'RI', 'RM']), only(['LI', 'RI', 'RT', 'LM']));
  assert.ok(Math.abs(mixed.rightHandDistanceShare - (2 / 3) * 100) < 1e-9);
});

test('computeComparisonExtraction: 解決できたメンバーはok行、失敗はfailed行になる（行を消さない）', () => {
  const setup: Setup = { id: 'setup-a', number: 1, layoutId: 'qwerty', shapeId: 'row-staggered' };
  const resolution = resolveEngineInput({
    target: { kind: 'setup', setupId: setup.id },
    setups: new Map([[setup.id, setup]]),
    catalog: CATALOG,
    userLayouts: new Map(),
    overrides: EMPTY_SETTINGS_OVERRIDES,
    text: 'hello world',
    language: 'en',
  });
  assert.ok(resolution.ok);
  if (!resolution.ok) return;

  const cache = createEngineCache();
  const traceResult = cache.getTrace(resolution.input);
  const interpretationResult = cache.getInterpretation(resolution.input);

  const targetA: AnalysisTarget = { kind: 'setup', setupId: 'setup-a' };
  const targetDeleted: AnalysisTarget = { kind: 'setup', setupId: 'setup-deleted' };
  const extracted = computeComparisonExtraction(
    [
      {
        target: targetA,
        trace: traceResult.trace,
        analysis: interpretationResult.analysis,
        metrics: interpretationResult.metrics,
        requestTrace: {
          requestTrace: () => {
            throw new Error('unused');
          },
        },
        remember: noRemember,
      },
    ],
    [{ target: targetDeleted, kind: 'reference', message: '配列が見つかりません（削除された可能性があります）' }],
  );

  assert.equal(extracted.rows.length, 2);
  const okRow = extracted.rows.find((row) => row.targetKey === 'setup:setup-a');
  const failedRow = extracted.rows.find((row) => row.targetKey === 'setup:setup-deleted');
  assert.equal(okRow?.kind, 'ok');
  assert.equal(failedRow?.kind, 'failed');
  if (failedRow?.kind === 'failed') {
    assert.equal(failedRow.failureKind, 'reference');
    assert.match(failedRow.message, /削除/);
  }
});

test('optionsDiscipline: affectsの宣言どおりの入れ忘れが無い（比較表は全項目がview）', () => {
  const keyViolations = findOptionsKeyDisciplineViolations(comparisonOptions, DEFAULT_COMPARISON_OPTIONS, ALTERNATE_COMPARISON_OPTIONS);
  assert.deepEqual(keyViolations, []);

  // 比較表は全項目がaffects:'view'なので、抽出を呼ぶ関数はoptionsを無視した
  // ダミー関数でよい（定義の`extract`を通す検査は`comparisonDefinition.optionsDiscipline`側）。
  const viewViolations = findViewOptionsExtractionViolations(comparisonOptions, DEFAULT_COMPARISON_OPTIONS, ALTERNATE_COMPARISON_OPTIONS, () => 'dummy');
  assert.deepEqual(viewViolations, []);
});

test('文字数に関わる5つの比: 値を持たない（null）時は、列の値がNaNになり0を当てはめない', () => {
  const none = { textCharsPerAction: null, actionsPerTextChar: null, actionsPerUnit: null, textCharsPerUnit: null, unitsPerTextChar: null };
  const row = computeComparisonRowValues({ ...disciplineMetrics(0), ...none }, DISCIPLINE_TRACE, DISCIPLINE_ANALYSIS);
  for (const id of ['textCharsPerAction', 'actionsPerTextChar', 'actionsPerUnit', 'textCharsPerUnit', 'unitsPerTextChar'] as const) {
    assert.ok(Number.isNaN(row[id]), id);
  }
  // アクション/文字を持たない古い形の値でも、表示は値が無い扱いになり壊れない
  const { actionsPerTextChar: _omitted, ...withoutField } = disciplineMetrics(6);
  assert.ok(
    Number.isNaN(
      computeComparisonRowValues(withoutField as ReturnType<typeof disciplineMetrics>, DISCIPLINE_TRACE, DISCIPLINE_ANALYSIS).actionsPerTextChar,
    ),
  );
  const valued = computeComparisonRowValues(disciplineMetrics(6), DISCIPLINE_TRACE, DISCIPLINE_ANALYSIS);
  for (const id of ['textCharsPerAction', 'actionsPerTextChar', 'actionsPerUnit', 'textCharsPerUnit', 'unitsPerTextChar'] as const) {
    assert.ok(Number.isFinite(valued[id]), id);
  }
});
