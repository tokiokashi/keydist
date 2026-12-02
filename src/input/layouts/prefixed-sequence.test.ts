import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COMBO_LAYER_ID, SINGLE_LAYER_ID, faceFromEntries, fromFaces, withPrefixedSequenceInputs, type Face } from './types.ts';

const base: Face = { ...faceFromEntries([], 'prefix', { a: 'あ', s: 'い' }), inputRole: 'layer' };
const afterJ: Face = { ...faceFromEntries(['j'], 'prefix', { a: 'ぁ' }), inputRole: 'layer', triggerPersistence: 'single' };
const faces = fromFaces('prefixed', '前置を持つ打鍵列', [base, afterJ]);
const layout = withPrefixedSequenceInputs(faces, [
  ['ぃゃ', { prefix: ['j'], body: ['s', 'a'] }],
  ['っぁ', { prefix: ['j', 'j'], body: ['a'] }],
]);

/** 出力の打ち方の、ステップごとのtriggerのキー・出力のキー・帰属先。 */
function steps(output: string) {
  const [alternative] = layout.canonicalInputs.get(output)!;
  return alternative!.baseRealizations.map((realization) => ({
    actions: realization.actions,
    triggers: realization.defaultTriggerKeys ?? [],
    outputs: realization.defaultOutputKeys,
    layer: realization.input.aggregationGroupId,
  }));
}

test('前置の1打ごとにトリガーだけのステップを作り、最後のステップの同時押しを出力にする', () => {
  const faceLayer = faces.faceLayerIds!.get(afterJ)!;
  assert.deepEqual(steps('ぃゃ'), [
    { actions: [['j']], triggers: ['j'], outputs: [], layer: faceLayer },
    { actions: [['s', 'a']], triggers: [], outputs: ['s', 'a'], layer: faceLayer },
  ]);
  const [alternative] = layout.canonicalInputs.get('ぃゃ')!;
  assert.deepEqual(
    alternative!.semanticInputs.map((input) => input.requirements),
    [[], [{ kind: 'overlap', keys: ['a', 's'] }]],
  );
});

test('前置の並びが1キーの前置の面のtriggerと違えば、並びごとの層に全ステップを入れる', () => {
  const [first, second, last] = steps('っぁ');
  assert.deepEqual(
    [first, second, last].map((step) => [step!.triggers, step!.outputs]),
    [
      [['j'], []],
      [['j'], []],
      [[], ['a']],
    ],
  );
  const layer = first!.layer;
  assert.ok(second!.layer === layer && last!.layer === layer);
  assert.ok(![SINGLE_LAYER_ID, COMBO_LAYER_ID, faces.faceLayerIds!.get(afterJ)].includes(layer));
  assert.equal(layout.layerDefinitions!.find((definition) => definition.id === layer)?.kind, 'layer');
});
