import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildGeometry, ALL_FINGERS, type Finger } from '#input/shapes/geometry.ts';
import { generateTrace, type Stroke, type TracePolicy } from '#trace/generate.ts';
import { computeMetrics, DEFAULT_METRIC_CONDITIONS, homeSpacing, meanStdDevMax, rightHandPressShare, textCharMetrics } from './metrics.ts';
import { faceFromEntries, fromFaces, fromKana } from '#input/layouts/index.ts';
import { LOADED_LAYOUTS_JA, LOADED_LAYOUT_BY_ID } from '../../test/kanji-direct-tables.ts';
import { dist } from '#input/shapes/geometry.ts';
import { SAMPLE_TEXT_JA } from '../../test/kana-sample-text.ts';
import { DEFAULT_CHAIN_INTERPRETATION } from './structure/chain.ts';
import { DEFAULT_ARPEGGIO_INTERPRETATION } from './structure/arpeggio.ts';

const geometry = buildGeometry('row-staggered');
// LAYOUT_BY_IDの 'qwerty' はローマ字テーブル付きのJA版で上書きされる。
// ローマ字表に無いasciiはそのまま通るので、英字のテストにもそのまま使える。
const qwerty = LOADED_LAYOUT_BY_ID.get('qwerty')!;
const opts = (o: Partial<TracePolicy> = {}): TracePolicy => ({
  windowSize: 3,
  sfbHomeCost: true,
  ...o,
});

const near = (a: number, b: number, msg?: string) => assert.ok(Math.abs(a - b) < 1e-9, `${msg ?? ''} expected ${b}, got ${a}`);

test('入力文字数はローマ字展開前の文字数になる', () => {
  // 「し」はsiに展開されて2アクションになるが、入力文字数は展開前の1
  const t = generateTrace('し', qwerty, geometry, opts());
  assert.equal(t.strokes.length, 2);
  assert.equal(t.inputChars, 1);
});

test('Metricsは数値を算出した測定条件をスナップショットで保持する', () => {
  const trace = generateTrace('し', qwerty, geometry, opts({ windowSize: 7, sfbHomeCost: false }));
  const metrics = computeMetrics(trace, geometry, {
    windowSize: 7,
    sfbHomeCost: false,
    centerShiftThumb: 'opposite',
    spaceThumb: 'left',
    chainInterpretation: {
      ...DEFAULT_CHAIN_INTERPRETATION,
      breakOnOppositeHandSimultaneous: true,
    },
    arpeggioInterpretation: {
      ...DEFAULT_ARPEGGIO_INTERPRETATION,
      bridgeSameFinger: true,
    },
    triggerRealizationPolicy: { useHold: true },
    actionRealizationPolicy: { triggerActivation: 'semantic', triggerActivationClassOverrides: { 'order-free': 'separate' } },
    romajiRuleId: 'qwerty',
    keepSymbols: true,
    keepAlphanumerics: false,
    reading: null,
  });

  assert.deepEqual(metrics.conditions, {
    windowSize: 7,
    sfbHomeCost: false,
    centerShiftThumb: 'opposite',
    spaceThumb: 'left',
    chainInterpretation: {
      ...DEFAULT_CHAIN_INTERPRETATION,
      breakOnOppositeHandSimultaneous: true,
    },
    arpeggioInterpretation: {
      ...DEFAULT_ARPEGGIO_INTERPRETATION,
      bridgeSameFinger: true,
    },
    triggerRealizationPolicy: { useHold: true },
    actionRealizationPolicy: { triggerActivation: 'semantic', triggerActivationClassOverrides: { 'order-free': 'separate' } },
    romajiRuleId: 'qwerty',
    keepSymbols: true,
    keepAlphanumerics: false,
    reading: null,
  });
});

test('スキップされた文字も入力文字数に数える', () => {
  // 分母を「打てた文字数」にすると配列ごとに分母が動いてしまうため、
  // 展開前の原文の文字数で固定する（skipの有無に関わらない）
  const t = generateTrace('a漢b', qwerty, geometry, opts());
  assert.equal(t.skipped, 1);
  assert.equal(t.inputChars, 3);
});

test('1文字で動く距離はアクション数ではなく入力文字数を分母にする', () => {
  // 「し」→ si（2アクション、入力文字数は1）
  const m = computeMetrics(generateTrace('し', qwerty, geometry, opts()), geometry);
  assert.equal(m.strokes, 2);
  assert.equal(m.inputChars, 1);
  near(m.perCharUnits, m.totalUnits, '1文字あたり = 総距離 / 1');
  near(m.meanPerStroke, m.totalUnits / 2, '1アクションあたり = 総距離 / 2');
  // アクション数を分母にすると、展開でアクションが増えた分だけ小さく出てしまう
  near(m.perCharUnits, m.meanPerStroke * 2, 'アクション数分母では展開の効果が消える');
});

test('コンボ相当（複数文字を1見出しで打つ）でも入力文字数は変わらない', () => {
  // 「きゃ」を1ステップで打てる配列でも、入力文字数は原文通り2
  const l = fromKana('t', 't', {
    き: [['d']],
    ゃ: [['k']],
    きゃ: [['f']],
  });
  const combo = computeMetrics(generateTrace('きゃ', l, geometry, opts()), geometry);
  assert.equal(combo.strokes, 1);
  assert.equal(combo.inputChars, 2);

  const splitLayout = fromKana('t-split', 't-split', {
    き: [['d']],
    ゃ: [['k']],
  });
  const split = computeMetrics(generateTrace('きゃ', splitLayout, geometry, opts()), geometry);
  assert.equal(split.strokes, 2);
  assert.equal(split.inputChars, 2);

  // アクション数は減っても入力文字数は同じなので、削減の効果が1文字で動く距離に出る
  assert.ok(combo.perCharUnits <= split.perCharUnits + 1e-9);
});

test('1文字を打つアクション数はステップ数を入力文字数で割った値になる', () => {
  // 「し」→ si（2アクション、入力文字数は1）
  const m = computeMetrics(generateTrace('し', qwerty, geometry, opts()), geometry);
  assert.equal(m.strokes, 2);
  assert.equal(m.inputChars, 1);
  near(m.perCharSteps, 2, 'アクション/文字 = ステップ数 / 入力文字数');
});

test('1文字あたりの押下キー数は押下数を入力文字数で割った値になる', () => {
  // 「し」→ si（同時押しを含まないので押下数もステップ数と同じ2）
  const m = computeMetrics(generateTrace('し', qwerty, geometry, opts()), geometry);
  assert.equal(m.presses, 2);
  near(m.perCharPresses, 2, '押下/文字 = 押下数 / 入力文字数');
});

test('単打面率は単打面の1キー直接出力だけを文字数ベースで数える', () => {
  const asuka = LOADED_LAYOUT_BY_ID.get('asuka')!;
  const asukaMetrics = computeMetrics(generateTrace('はあ', asuka, geometry, opts()), geometry);
  near(asukaMetrics.singleTapLayerRate, 50, '飛鳥: 単打面「は」だけを数える');

  const shingeta = LOADED_LAYOUT_BY_ID.get('shingeta')!;
  const shingetaMetrics = computeMetrics(generateTrace('のきゃ', shingeta, geometry, opts()), geometry);
  near(shingetaMetrics.singleTapLayerRate, 100 / 3, '新下駄: 2文字コンボ「きゃ」は単打面率へ含めない');

  const romajiMetrics = computeMetrics(generateTrace('あか', qwerty, geometry, opts()), geometry);
  near(romajiMetrics.singleTapLayerRate, 0, 'ローマ字展開後の英字キーはカナ配列の単打面配置として数えない');
});

test('単打面率はlegacy inputRoleではなくcanonical classificationをauthorityにする', () => {
  const layout = fromKana('tap-authority', 'tap-authority', {
    あ: [['f']],
  });
  const trace = generateTrace('あ', layout, geometry, opts());

  const legacyCompositionOnly = {
    ...trace,
    strokes: trace.strokes.map((stroke) => ({
      ...stroke,
      inputRole: 'composition' as const,
      classifications: [],
    })),
  };
  near(computeMetrics(legacyCompositionOnly, geometry).singleTapLayerRate, 100, 'legacy inputRole=compositionだけでは単打面から除外しない');

  const canonicalComposition = {
    ...trace,
    strokes: trace.strokes.map((stroke) => ({
      ...stroke,
      inputRole: 'layer' as const,
      classifications: ['composition'] as const,
    })),
  };
  near(
    computeMetrics(canonicalComposition, geometry).singleTapLayerRate,
    0,
    'composition classificationがあればlegacy inputRole=layerでも単打面から除外する',
  );
});

test('単打面率は文字数、単打率・1キー率はaction数を分母にする', () => {
  const layout = fromKana('rate-bases', 'rate-bases', {
    きゃ: [['f']],
    あ: [['d'], ['k']],
  });
  const metrics = computeMetrics(generateTrace('きゃあ', layout, geometry, opts()), geometry);

  assert.equal(metrics.inputChars, 3);
  assert.equal(metrics.actions, 3);
  assert.equal(metrics.strokes, 3);
  near(metrics.singleTapLayerRate, 200 / 3, '単打面率: きゃの2文字 / 全3文字');
  near(metrics.singleTapRate, 100 / 3, '単打率: きゃの1単打action / 全3action');
  near(metrics.singleKeyRate, 100, '1キー率: 3 actionすべて1物理キー');
});

test('単打率は文字種ではなくbase layerの直接出力で判定する', () => {
  const layout = fromKana('base-layer-taps', 'base-layer-taps', {
    ー: [['f']],
    '、': [['j']],
    '☆': [['k']],
    きゃ: [['l']],
  });
  const metrics = computeMetrics(generateTrace('ー、☆きゃ', layout, geometry, opts()), geometry);

  assert.equal(metrics.actions, 4);
  near(metrics.singleTapLayerRate, 100, 'base layerの全出力を単打面として数える');
  near(metrics.singleTapRate, 100, '文字種によらずbase layerの直接出力を単打として数える');
  near(metrics.singleKeyRate, 100, '全actionが1キー');
});

test('単打率はかなを1キーで直接出す独立actionだけを数える', () => {
  const romajiMetrics = computeMetrics(generateTrace('あか', qwerty, geometry, opts()), geometry);
  near(romajiMetrics.singleTapRate, 0, 'ローマ字のa / k / aをかな配列の単打とは数えない');
  near(romajiMetrics.singleKeyRate, 100, 'ローマ字の各actionは1キー入力として数える');

  const tsuki = LOADED_LAYOUT_BY_ID.get('tsuki-2-263')!;
  const prefixMetrics = computeMetrics(generateTrace('あ', tsuki, geometry, opts()), geometry);
  near(prefixMetrics.singleTapRate, 0, '月配列: 前置シフトを含む入力は単打には含めない');
  near(prefixMetrics.singleKeyRate, 100, '月配列: 前置シフトも出力も各actionは1キー');

  const shingeta = LOADED_LAYOUT_BY_ID.get('shingeta')!;
  const comboMetrics = computeMetrics(generateTrace('きゃ', shingeta, geometry, opts()), geometry);
  near(comboMetrics.singleTapRate, 0, '新下駄: 多キー同時押しは単打に含めない');
  near(comboMetrics.singleKeyRate, 0, '新下駄: 多キー同時押しは1キー打鍵でもない');
});

test('1キー率はActionRealizationPolicy適用後の共通Stroke streamを数える', () => {
  const asuka = LOADED_LAYOUT_BY_ID.get('asuka')!;
  const combinedTrace = generateTrace(
    'あだ',
    asuka,
    geometry,
    opts({
      triggerRealizationPolicy: { useHold: true },
      actionRealizationPolicy: { triggerActivation: 'disabled' },
    }),
  );
  const separateTrace = generateTrace(
    'あだ',
    asuka,
    geometry,
    opts({
      triggerRealizationPolicy: { useHold: true },
      actionRealizationPolicy: { triggerActivation: 'semantic', triggerActivationClassOverrides: { 'order-free': 'separate' } },
    }),
  );
  const baseConditions = {
    ...DEFAULT_METRIC_CONDITIONS,
    triggerRealizationPolicy: { useHold: true },
  };

  const combined = computeMetrics(combinedTrace, geometry, {
    ...baseConditions,
    actionRealizationPolicy: { triggerActivation: 'disabled' },
  });
  const separate = computeMetrics(separateTrace, geometry, {
    ...baseConditions,
    actionRealizationPolicy: { triggerActivation: 'semantic', triggerActivationClassOverrides: { 'order-free': 'separate' } },
  });

  assert.equal(combinedTrace.strokes.length, 2);
  assert.equal(separateTrace.strokes.length, 3);
  assert.equal(combined.actions, 2);
  assert.equal(separate.actions, 3);
  near(combined.singleKeyRate, 50, '2 action中、hold継続の1 actionだけが1キー');
  near(separate.singleKeyRate, 100, 'trigger-onlyを含め3 actionすべてfresh 1キー');
});

test('1キー率はsemanticを見ずrealized Strokeのfresh key数だけ数える', () => {
  const asuka = LOADED_LAYOUT_BY_ID.get('asuka')!;
  const trace = generateTrace(
    'あだ',
    asuka,
    geometry,
    opts({
      triggerRealizationPolicy: { useHold: true },
      actionRealizationPolicy: {
        triggerActivation: 'semantic',
        triggerActivationClassOverrides: { 'order-free': 'separate' },
      },
    }),
  );
  const metrics = computeMetrics(trace, geometry);

  assert.equal(trace.strokes.length, 3);
  assert.equal(
    trace.strokes[0].participations.some((p) => p.roles.includes('output')),
    false,
  );
  assert.ok(trace.strokes[2].participations.some((p) => p.roles.includes('held-trigger')));
  for (const stroke of trace.strokes) {
    const keys = new Set(stroke.presses.flatMap((press) => press.keys.map((key) => key.id)));
    assert.equal(keys.size, 1);
  }
  near(metrics.singleKeyRate, 100);
});

test('月配列2-263は全actionが1キーならサンプルでも1キー率100%', () => {
  const tsuki = LOADED_LAYOUT_BY_ID.get('tsuki-2-263')!;
  const text = SAMPLE_TEXT_JA.replace(/\s+/g, '');
  const metrics = computeMetrics(generateTrace(text, tsuki, geometry, opts()), geometry);
  near(metrics.singleKeyRate, 100);
});

test('複数文字の単打見出しは単打面率では文字数、単打率では1actionとして数える', () => {
  const layout = fromKana('multi-char-single-tap', 'multi-char-single-tap', {
    きゃ: [['f']],
    あ: [['d'], ['k']],
  });
  const metrics = computeMetrics(generateTrace('きゃあ', layout, geometry, opts()), geometry);

  near(metrics.singleTapLayerRate, 200 / 3);
  near(metrics.singleTapRate, 100 / 3);
  near(metrics.singleKeyRate, 100);
});

test('単打率はhold継続中の1キー入力を単打に含めない', () => {
  const asuka = LOADED_LAYOUT_BY_ID.get('asuka')!;
  const trace = generateTrace(
    'あだ',
    asuka,
    geometry,
    opts({
      triggerRealizationPolicy: { useHold: true },
    }),
  );
  const metrics = computeMetrics(trace, geometry);

  assert.equal(trace.strokes.length, 2);
  assert.ok(trace.strokes[1].participations.some((p) => p.roles.includes('held-trigger')));
  near(metrics.singleTapRate, 0, 'held triggerに依存する文字は新規1キーでも単打ではない');
  near(metrics.singleTapLayerRate, 0, 'hold継続の文字は単打面にも含めない');
});

test('単打面率はhold継続中のシフト文字を単打面扱いしない', () => {
  const asuka = LOADED_LAYOUT_BY_ID.get('asuka')!;
  const trace = generateTrace(
    'あだ',
    asuka,
    geometry,
    opts({
      triggerRealizationPolicy: { useHold: true },
    }),
  );
  const metrics = computeMetrics(trace, geometry);
  near(metrics.singleTapLayerRate, 0);
  assert.ok(trace.strokes.some((stroke) => stroke.participations.some((p) => p.roles.includes('held-trigger'))));
});

test('コンボはアクション/文字を下げるが、押下/文字は下げない', () => {
  // 「きゃ」を3キー同時押しの1ステップで打てる配列と、2ステップに分けて打つ配列を比較する。
  // コンボは押すキー自体は減らさないため、押下数は両者で変わらない
  const combo = fromKana('combo', 'combo', {
    きゃ: [['d', 'k', 'l']],
  });
  const split = fromKana('split', 'split', {
    き: [['d']],
    ゃ: [['k', 'l']],
  });

  const comboMetrics = computeMetrics(generateTrace('きゃ', combo, geometry, opts()), geometry);
  const splitMetrics = computeMetrics(generateTrace('きゃ', split, geometry, opts()), geometry);

  assert.equal(comboMetrics.strokes, 1);
  assert.equal(splitMetrics.strokes, 2);
  assert.equal(comboMetrics.presses, splitMetrics.presses, 'コンボでも押下キー数の合計は変わらない');

  assert.ok(comboMetrics.perCharSteps < splitMetrics.perCharSteps, 'コンボはアクション/文字を下げる');
  near(comboMetrics.perCharPresses, splitMetrics.perCharPresses, '押下/文字はコンボで変わらない');
});

test('コンボの定義数・命中定義数・延べ命中回数を分けて数える', () => {
  const combo = LOADED_LAYOUT_BY_ID.get('tk-onchoku')!;
  const trace = generateTrace('やくやまにゅうりょくきゃ', combo, geometry, opts());
  const m = computeMetrics(trace, geometry);

  assert.deepEqual(trace.comboHits, ['aku', 'yuu', 'yoku', 'ya']);
  assert.deepEqual(m.combos, { definitions: 76, matched: 4, hits: 4 });
});

test('層別集計とヒートマップのキー押下数は保存則を満たす', () => {
  const text = SAMPLE_TEXT_JA.replace(/\s+/g, '');
  for (const layout of LOADED_LAYOUTS_JA) {
    const m = computeMetrics(generateTrace(text, layout, geometry, opts()), geometry);
    const layerPresses = m.layers.reduce((sum, layer) => sum + layer.presses, 0);
    assert.equal(layerPresses + m.comboPresses, m.presses, `${layout.id} の層別押下数`);

    const byKey = new Map<string, number>();
    for (const layer of m.layers) {
      for (const [key, count] of layer.keyCounts) {
        byKey.set(key, (byKey.get(key) ?? 0) + count);
      }
    }
    for (const [key, count] of m.comboKeyCounts) {
      byKey.set(key, (byKey.get(key) ?? 0) + count);
    }
    assert.deepEqual(byKey, m.keyCounts, `${layout.id} の層別キー押下数`);
  }
});

test('キーごとの移動距離の和は総移動距離に等しい', () => {
  const text = SAMPLE_TEXT_JA.replace(/\s+/g, '');
  for (const layout of LOADED_LAYOUTS_JA) {
    const m = computeMetrics(generateTrace(text, layout, geometry, opts()), geometry);
    const sum = [...m.keyDistance.values()].reduce((a, b) => a + b, 0);
    near(sum, m.totalUnits, `${layout.id} のキーごとの移動距離の和`);
  }
});

test('1本の指が複数キーを押す時、移動距離はキーの数で等分して各キーに帰属させる', () => {
  // a と q はどちらも左小指。指は2キーの間を押し、距離は2キーへ半分ずつ入る
  const layout = fromKana('test', 'test', { x: [['a', 'q']] });
  const trace = generateTrace('x', layout, geometry, opts());
  const press = trace.strokes[0].presses[0];
  assert.equal(press.keys.length, 2);
  assert.ok(press.distance > 0);
  const m = computeMetrics(trace, geometry);
  near(m.keyDistance.get('a') ?? NaN, press.distance / 2, 'a');
  near(m.keyDistance.get('q') ?? NaN, press.distance / 2, 'q');
  near(m.totalUnits, press.distance, '和');
});

test('層操作キーと出力キーを同時押しの中で分離する', () => {
  const cases = [
    { layoutId: 'naginata-v18', text: 'が', trigger: 'j', output: 'f' },
    { layoutId: 'shingeta', text: 'れ', trigger: 'k', output: 'd' },
  ];
  for (const { layoutId, text, trigger, output } of cases) {
    const layout = LOADED_LAYOUTS_JA.find((entry) => entry.id === layoutId)!;
    const trace = generateTrace(text, layout, geometry, opts());
    const metrics = computeMetrics(trace, geometry);
    const layer = metrics.layers.find((stat) => stat.presses > 0)!;

    assert.deepEqual(trace.strokes[0].triggerKeys, [trigger], `${layoutId} のトリガー`);
    assert.deepEqual(trace.strokes[0].pairedTriggerKeys, [trigger], `${layoutId} の対向トリガー`);

    const { faces: _faces, faceLayerIds: _faceLayerIds, ...withoutFaceMetadata } = layout;
    const canonicalOnlyTrace = generateTrace(text, withoutFaceMetadata, geometry, opts());
    assert.deepEqual(
      canonicalOnlyTrace.strokes[0].pairedTriggerKeys,
      [trigger],
      `${layoutId} はFace metadataなしでもcanonical roleから対向トリガーを判定する`,
    );
    assert.equal(layer.keyCounts.get(trigger), 1, `${layoutId} のトリガー実押下`);
    assert.equal(layer.keyCounts.get(output), 1, `${layoutId} の出力実押下`);
    assert.equal(layer.triggerKeyCounts.get(trigger), 1, `${layoutId} のトリガー集計`);
    assert.equal(layer.triggerKeyCounts.get(output) ?? 0, 0, `${layoutId} の出力をトリガー扱いしない`);
    assert.equal(layer.pairedTriggerKeyCounts.get(trigger), 1, `${layoutId} の対向トリガー`);
    assert.equal(layer.pairedTriggerKeyCounts.get(output) ?? 0, 0, `${layoutId} の出力を対向トリガー扱いしない`);
  }
});

test('2-key explicit modifierはcanonical roleからpaired triggerとして扱う', () => {
  const layout = fromFaces('paired-explicit-modifier', 'paired-explicit-modifier', [
    {
      ...faceFromEntries(['d', 'k'], 'simultaneous', { f: 'x' }),
      inputRole: 'modifier',
      triggerPersistence: 'single',
    },
  ]);

  const { faces: _faces, faceLayerIds: _faceLayerIds, ...withoutFaceMetadata } = layout;
  const trace = generateTrace('x', withoutFaceMetadata, geometry, opts());

  assert.equal(trace.strokes.length, 1);
  assert.deepEqual(trace.strokes[0].triggerKeys, ['d', 'k']);
  assert.deepEqual(trace.strokes[0].pairedTriggerKeys, ['d', 'k']);
});

test('層トリガー1個の同時打鍵は対向トリガー扱いしない', () => {
  const cases = [
    { layoutId: 'naginata-v18', text: 'ぎ', trigger: 'j', output: 'w' },
    { layoutId: 'shingeta', text: 'ご', trigger: 'k', output: 'w' },
  ];
  for (const { layoutId, text, trigger, output } of cases) {
    const layout = LOADED_LAYOUTS_JA.find((entry) => entry.id === layoutId)!;
    const trace = generateTrace(text, layout, geometry, opts());
    const metrics = computeMetrics(trace, geometry);
    const layer = metrics.layers.find((stat) => stat.presses > 0)!;

    assert.deepEqual(trace.strokes[0].pairedTriggerKeys, [], `${layoutId} の対向トリガーなし`);
    assert.equal(layer.pairedTriggerKeyCounts.get(trigger) ?? 0, 0, `${layoutId} のトリガー`);
    assert.equal(layer.pairedTriggerKeyCounts.get(output) ?? 0, 0, `${layoutId} の出力`);
  }
});

test('指ごとの押下数はサンプル文の実測値と一致する', () => {
  const text = SAMPLE_TEXT_JA.replace(/\s+/g, '');
  const qwerty = LOADED_LAYOUTS_JA.find((l) => l.id === 'qwerty')!;
  const oonishi = LOADED_LAYOUTS_JA.find((l) => l.id === 'oonishi')!;
  const naginata = LOADED_LAYOUTS_JA.find((l) => l.id === 'naginata-v18')!;
  const qwertyMetrics = computeMetrics(generateTrace(text, qwerty, geometry, opts()), geometry);
  const oonishiMetrics = computeMetrics(generateTrace(text, oonishi, geometry, opts()), geometry);
  const naginataMetrics = computeMetrics(generateTrace(text, naginata, geometry, opts()), geometry);

  assert.equal(text.length, 1676);
  assert.equal(qwertyMetrics.perFingerPresses.LP, 443);
  assert.equal(oonishiMetrics.perFingerPresses.LR, 304);
  assert.equal(naginataMetrics.perFingerPresses.RT, 590);
});

test('指ごとの押下数の合計は総押下数と一致する', () => {
  // マトリックスは指ごとの押下数を並べる図なので、そこに出ない押下があってはいけない。
  // 親指のように移動距離が0の指を列から落とすと、この和が崩れる
  const text = SAMPLE_TEXT_JA.replace(/\s+/g, '');
  for (const layout of LOADED_LAYOUTS_JA) {
    const m = computeMetrics(generateTrace(text, layout, geometry, opts()), geometry);
    const sum = ALL_FINGERS.reduce((a, f) => a + m.perFingerPresses[f], 0);
    assert.equal(sum, m.presses, `${layout.id} の指ごとの押下数の合計`);
  }
});

test('全打鍵で指の相対位置が変わらなければ隣接指の標準偏差は0になる', () => {
  // 'j' は右人差し指のホームキー。連打では他の指は一切動かない
  const m = computeMetrics(generateTrace('jjjj', qwerty, geometry, opts()), geometry);
  for (const stat of m.adjacent) {
    near(stat.stdDev, 0, stat.pair.join('-'));
    near(stat.maxExcess, stat.meanExcess, `${stat.pair.join('-')} max`);
    // ホームから動いていないので超過は0（仕様 §11.6）
    near(stat.meanExcess, 0, `${stat.pair.join('-')} excess`);
  }
});

test('どの物理配列でもホーム段だけを打てば隣接指の超過は0になる', () => {
  // 引くのは定数1uではなくペアごとの実ホーム間隔なので、列ずれのある物理配列でも
  // ホームに居る状態がちょうど0になる（仕様 §11.6）
  for (const shape of ['row-staggered', 'ortholinear', 'column-staggered'] as const) {
    const g = buildGeometry(shape);
    const m = computeMetrics(generateTrace('asdf jkl;', qwerty, g, opts()), g);
    for (const stat of m.adjacent) {
      near(stat.meanExcess, 0, `${shape} ${stat.pair.join('-')} mean`);
      near(stat.maxExcess, 0, `${shape} ${stat.pair.join('-')} max`);
    }
  }
});

test('隣接指の標準偏差は打鍵ごとのスナップショットから求めた分散の平方根と一致する', () => {
  const text = 'asdf jkl; yhn';
  const trace = generateTrace(text, qwerty, geometry, opts());
  const m = computeMetrics(trace, geometry);

  for (const stat of m.adjacent) {
    // metrics.tsとは独立に、Trace.strokesの位置スナップショットから直接計算する
    const samples = trace.strokes.map((s) => dist(s.positions[stat.pair[0]], s.positions[stat.pair[1]]) - homeSpacing(geometry, stat.pair));
    const mean = samples.reduce((a, b) => a + b, 0) / samples.length;
    const variance = samples.reduce((a, b) => a + (b - mean) ** 2, 0) / samples.length;
    near(stat.meanExcess, mean, `${stat.pair.join('-')} mean`);
    near(stat.stdDev, Math.sqrt(variance), `${stat.pair.join('-')} stdDev`);
    near(stat.maxExcess, Math.max(...samples), `${stat.pair.join('-')} max`);
  }
});

test('指ごとの同指連続回数の合計は全体の同指連続回数と一致する', () => {
  // 同指連続はPress単位で数える（仕様 §11.7）。内訳の合計が全体とずれてはいけない
  const text = SAMPLE_TEXT_JA.replace(/\s+/g, '');
  let anySameFinger = false;
  for (const layout of LOADED_LAYOUTS_JA) {
    const m = computeMetrics(generateTrace(text, layout, geometry, opts()), geometry);
    const sum = ALL_FINGERS.reduce((a, f) => a + m.perFingerSameFinger[f], 0);
    assert.equal(sum, m.sameFinger, `${layout.id} の指ごとの同指連続回数の合計`);
    if (m.sameFinger > 0) anySameFinger = true;
  }
  assert.ok(anySameFinger, '同指連続が1件も出ない入力では検査にならない');
});

test('指ごとのPressの回数の合計は全Pressの数と一致する', () => {
  const text = SAMPLE_TEXT_JA.replace(/\s+/g, '');
  for (const layout of LOADED_LAYOUTS_JA) {
    const trace = generateTrace(text, layout, geometry, opts());
    const m = computeMetrics(trace, geometry);
    const total = trace.strokes.reduce((a, stroke) => a + stroke.presses.length, 0);
    const sum = ALL_FINGERS.reduce((a, f) => a + m.perFingerPressEvents[f], 0);
    assert.equal(sum, total, `${layout.id} の指ごとのPressの回数の合計`);
  }
});

test('1本の指が2キーを同時に押してもPressは1回で、押下数は2になる', () => {
  // dとeはどちらも左中指。「きゃ」は左中指の2キー同時押しの後に同じ指で別の位置cを打つ
  const chord = fromKana('chord', 'chord', {
    き: [['d', 'e']],
    ゃ: [['c']],
  });
  const m = computeMetrics(generateTrace('きゃきゃ', chord, geometry, opts()), geometry);
  assert.equal(m.perFingerPresses.LM, 6, '押したキーの数: (2+1)×2');
  assert.equal(m.perFingerPressEvents.LM, 4, 'Pressの回数: 2×2');
  assert.ok(m.perFingerSameFinger.LM > 0 && m.perFingerSameFinger.LM <= m.perFingerPressEvents.LM);
  assert.equal(m.perFingerSameFinger.LM, m.sameFinger);
});

test('meanStdDevMaxは引数の上限を超える要素数でも最大値を返す', () => {
  const n = 200_000;
  const values = new Array<number>(n).fill(1);
  values[n - 1] = 7;
  values[12] = -3;
  const { mean, max } = meanStdDevMax(values);
  assert.equal(max, 7);
  assert.ok(Math.abs(mean - (n - 2 + 7 - 3) / n) < 1e-9);
});

test('meanStdDevMaxは空配列で0、負の値だけの配列で負の最大値を返す', () => {
  assert.deepEqual(meanStdDevMax([]), { mean: 0, stdDev: 0, max: 0 });
  assert.equal(meanStdDevMax([-5, -2, -9]).max, -2);
});

test('文字数Wは入力かな数に、読みに直した語の表記の字数と読みの字数の差を足した数になる', () => {
  const trace = generateTrace('しし', qwerty, geometry, opts());
  const plain = computeMetrics(trace, geometry);
  assert.equal(plain.inputChars, 2);
  assert.equal(plain.textChars, 2);
  // 表記が読みより短い語（今日 → きょう は表記2字・読み3字）の差は負で、Wは入力かな数より小さくなる
  assert.equal(computeMetrics(trace, geometry, DEFAULT_METRIC_CONDITIONS, -1).textChars, 1);
  assert.equal(computeMetrics(trace, geometry, DEFAULT_METRIC_CONDITIONS, 3).textChars, 5);
});

test('文字数に関わる5つの比: 分母が0なら値を持たず、0を当てはめない（アクション/文字はアクションが0でも持たない）', () => {
  const ordinary = textCharMetrics(6, 3, 2);
  assert.equal(ordinary.textCharsPerAction, 2);
  assert.equal(ordinary.actionsPerTextChar, 0.5);
  assert.equal(ordinary.actionsPerUnit, 1.5);
  assert.equal(ordinary.textCharsPerUnit, 3);
  assert.equal(ordinary.unitsPerTextChar, 1 / 3);
  // アクションが0
  const noAction = textCharMetrics(6, 0, 0);
  assert.equal(noAction.textCharsPerAction, null);
  // 文字数があってアクションが0: 0とすると、小さいほど手間が少ない向きのこの列で最も良い値に見える
  assert.equal(noAction.actionsPerTextChar, null);
  assert.equal(noAction.actionsPerUnit, null);
  assert.equal(noAction.textCharsPerUnit, null);
  assert.equal(noAction.unitsPerTextChar, 0);
  // 距離が0でアクションがある（アクション/uと文字/uは値を持たない。0とすると最も悪い値に見える）
  const noDistance = textCharMetrics(6, 3, 0);
  assert.equal(noDistance.textCharsPerAction, 2);
  assert.equal(noDistance.actionsPerTextChar, 0.5);
  assert.equal(noDistance.actionsPerUnit, null);
  assert.equal(noDistance.textCharsPerUnit, null);
  assert.equal(noDistance.unitsPerTextChar, 0);
  // 文字数が0
  const noChar = textCharMetrics(0, 3, 2);
  assert.equal(noChar.textCharsPerAction, 0);
  assert.equal(noChar.actionsPerTextChar, null);
  assert.equal(noChar.unitsPerTextChar, null);
  // 空のテキスト: 5つとも値を持たない
  const empty = computeMetrics(generateTrace('', qwerty, geometry, opts()), geometry);
  assert.equal(empty.textChars, 0);
  assert.equal(empty.textCharsPerAction, null);
  assert.equal(empty.actionsPerTextChar, null);
  assert.equal(empty.actionsPerUnit, null);
  assert.equal(empty.textCharsPerUnit, null);
  assert.equal(empty.unitsPerTextChar, null);
});

test('右手キー率: 親指以外のキーと同時に押した親指は数えず、親指だけの押下は数える', () => {
  const press = (finger: Finger, keys = 1) => ({ finger, keys: Array.from({ length: keys }, () => ({})) });
  const stroke = (...presses: ReturnType<typeof press>[]) => ({ presses }) as unknown as Pick<Stroke, 'presses'>;
  const share = rightHandPressShare({
    strokes: [
      stroke(press('LI'), press('RT')), // 右親指のシフトと左手の文字キー: 左1
      stroke(press('RT')), // 親指だけ: 右1
      stroke(press('LT')), // 親指だけ: 左1
      stroke(press('RI'), press('RM')), // 右手の同時押し: 右2
      stroke(press('LP', 2)), // 1本の指で2キー: 左2
      stroke(), // 押下なし
    ],
  });
  near(share, (3 / 7) * 100);
  assert.equal(rightHandPressShare({ strokes: [] }), 0);
});
