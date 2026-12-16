import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyPresetValues, type PresetLibrary } from '#input/presets/index.ts';
import { levelOverrides } from '#input/settings/index.ts';
import { SETTINGS_ITEMS } from '#engine/settings-items.ts';
import type { SettingsCascadeOverrides, SettingsValueMap } from '#engine/settings-items.ts';
import { conditionItemLabel } from './condition-summary.ts';
import { applyResultText, changedGlobalItemCount, isSavableName, presetRows, skippedItemsText } from './preset-panel.ts';

const LIBRARY: PresetLibrary<SettingsValueMap> = {
  presets: [
    { id: 'a', name: '厳しめ', values: { windowSize: 5, sfbHomeCost: false } },
    { id: 'b', name: '全部既定', values: {} },
    { id: 'c', name: '既定と同じ値を含む', values: { windowSize: 3 } },
  ],
};

test('presetRows: 全体の上書きが適用後と同じ行にだけ「今の値と同じ」が付く', () => {
  const overrides: SettingsCascadeOverrides = { global: { windowSize: 5, sfbHomeCost: false } };
  const rows = presetRows(LIBRARY, overrides);
  assert.deepEqual(
    rows.map((row) => [row.name, row.sameAsCurrent]),
    [
      ['厳しめ', true],
      ['全部既定', false],
      ['既定と同じ値を含む', false],
    ],
  );
});

test('presetRows: 上書きが無ければ、空の値と、既定と同じ値だけのプリセットが同じになる', () => {
  const rows = presetRows(LIBRARY, {});
  assert.deepEqual(
    rows.map((row) => row.sameAsCurrent),
    [false, true, true],
  );
});

test('presetRows: キーの並びが違っても同じ値なら同じとみなす', () => {
  const rows = presetRows(LIBRARY, { global: { sfbHomeCost: false, windowSize: 5 } });
  assert.equal(rows[0]?.sameAsCurrent, true);
});

test('changedGlobalItemCount: 増えた・消えた・変わった項目を数え、同じ値は数えない', () => {
  const before: SettingsCascadeOverrides = { global: { windowSize: 5, sfbHomeCost: false, centerShiftThumb: 'opposite' } };
  const after: SettingsCascadeOverrides = { global: { windowSize: 5, sfbHomeCost: true, romajiRuleId: 'azik' } };
  // sfbHomeCost=変更、centerShiftThumb=消えた、romajiRuleId=増えた。windowSizeは同じ
  assert.equal(changedGlobalItemCount(before, after), 3);
  assert.equal(changedGlobalItemCount(before, before), 0);
  assert.equal(changedGlobalItemCount({}, {}), 0);
});

test('changedGlobalItemCount: 全体以外のレベルは数えない', () => {
  const before: SettingsCascadeOverrides = { layout: { qwerty: { windowSize: 2 } } };
  assert.equal(changedGlobalItemCount(before, {}), 0);
});

test('applyResultText: 変わった項目数を出し、元に戻せる', () => {
  const result = applyResultText('厳しめ', 4, []);
  assert.equal(result.undoable, true);
  assert.ok(result.text.includes('「厳しめ」') && result.text.includes('4項目'));
});

test('applyResultText: 変わる項目が無ければ元に戻せない', () => {
  const result = applyResultText('厳しめ', 0, []);
  assert.equal(result.undoable, false);
});

test('skippedItemsText: 行の名前へ写し、写せない項目は件数にする。内部のidは出さない', () => {
  assert.equal(skippedItemsText([]), undefined);
  const named = skippedItemsText(['windowSize', 'romajiRuleId']) ?? '';
  assert.ok(named.includes('先読みN') && named.includes('ローマ字規則'));
  const mixed = skippedItemsText(['windowSize', 'chainInterpretation', 'unknownItem']);
  assert.ok(mixed?.includes('先読みN') && mixed.includes('チェーンの区切り') && mixed.includes('1項目'));
  assert.doesNotMatch(mixed ?? '', /playbackRate|unknownItem/);
});

test('applyResultText: 入れなかった項目があれば結果の行に添える', () => {
  const text = applyResultText('厳しめ', 2, ['windowSize']).text;
  assert.ok(text.includes('2項目') && text.includes('先読みN'));
});

test('conditionItemLabel: モーダルの行の名前と一致する', () => {
  assert.equal(conditionItemLabel('chainInterpretation'), 'チェーンの区切り');
  assert.equal(conditionItemLabel('arpeggioInterpretation'), 'アルペジオ');
  assert.equal(conditionItemLabel('playbackStepsPerSecond'), undefined);
  assert.equal(conditionItemLabel('nothing'), undefined);
});

test('isSavableName: 空白だけの名前は保存できない', () => {
  assert.equal(isSavableName(''), false);
  assert.equal(isSavableName('  　 '), false);
  assert.equal(isSavableName(' 厳しめ '), true);
});

const WORKSPACE = { kind: 'workspace' } as const;

test('presetRows: Workspaceは解決した値で比べる。全体N=7の画面で、全体の既定のプリセットは「同じ」ではない', () => {
  const view: SettingsCascadeOverrides = { global: { windowSize: 7 } };
  const rows = presetRows(LIBRARY, view, WORKSPACE);
  // 厳しめ(N=5・sfbHomeCost=false)・全部既定・N=3のどれも、今の値（N=7）とは違う
  assert.deepEqual(
    rows.map((row) => row.sameAsCurrent),
    [false, false, false],
  );
  // 全体がN=7、WorkspaceがN=3の時は、N=3の既定と同じ値のプリセットが同じ
  const withWorkspace: SettingsCascadeOverrides = { global: { windowSize: 7 }, workspace: { windowSize: 3 } };
  assert.deepEqual(
    presetRows(LIBRARY, withWorkspace, WORKSPACE).map((row) => row.sameAsCurrent),
    [false, true, true],
  );
  // Workspaceに値が無く全体が既定なら、既定のプリセットは同じ
  assert.deepEqual(
    presetRows(LIBRARY, {}, WORKSPACE).map((row) => row.sameAsCurrent),
    [false, true, true],
  );
});

test('changedGlobalItemCount: Workspaceは継承した値で比べ、全体と同じ値の上書きの有無は数えない', () => {
  const before: SettingsCascadeOverrides = { global: { windowSize: 7 } };
  const after: SettingsCascadeOverrides = { global: { windowSize: 7 }, workspace: { windowSize: 7 } };
  assert.equal(changedGlobalItemCount(before, after, WORKSPACE), 0);
  const changed: SettingsCascadeOverrides = { global: { windowSize: 7 }, workspace: { windowSize: 3 } };
  assert.equal(changedGlobalItemCount(before, changed, WORKSPACE), 1);
});

test('Workspaceへ適用する: プリセットに無い指の割り当ては、全体に上書きがあると入れなかった項目になり、「今の値と同じ」とは出ない', () => {
  const library: PresetLibrary<SettingsValueMap> = { presets: [{ id: 'e', name: '空', values: {} }] };
  const view: SettingsCascadeOverrides = { global: { fingerAssignmentId: 'X-custom', windowSize: 5 } };
  const applied = applyPresetValues(SETTINGS_ITEMS, view, WORKSPACE, {});
  assert.deepEqual(applied.skipped, ['fingerAssignmentId']);
  // 既定値を書ける項目（先読みN）は、既定値をWorkspaceへ明示的に書く
  assert.deepEqual(levelOverrides(applied.overrides, WORKSPACE), { windowSize: 3 });
  assert.equal(presetRows(library, view, WORKSPACE)[0]?.sameAsCurrent, false);
  // 全体が指の割り当てだけの時も、同じと誤って出さない
  assert.equal(presetRows(library, { global: { fingerAssignmentId: 'X-custom' } }, WORKSPACE)[0]?.sameAsCurrent, false);
  // 全体に指の割り当ての上書きが無ければ入れなかった項目は無く、同じになる
  assert.equal(presetRows(library, {}, WORKSPACE)[0]?.sameAsCurrent, true);
  const none = applyResultText('空', 0, ['fingerAssignmentId']);
  assert.equal(none.undoable, false);
  assert.ok(none.text.includes('指の割り当て'));
});
