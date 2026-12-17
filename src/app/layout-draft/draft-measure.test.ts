import assert from 'node:assert/strict';
import test from 'node:test';
import { comparisonDefinition, type ComparisonRowValues } from '#analyzers/comparison/extract.ts';
import { DEFAULT_COMPARISON_OPTIONS } from '#analyzers/comparison/options.ts';
import { createEngineCache, type EngineCache } from '#engine/cache.ts';
import { createUserFaceLayoutCommand, updateUserFaceLayoutCommand, type KeydistAssets } from '#engine/commands.ts';
import type { EngineSetMemberInput } from '#engine/request.ts';
import { EMPTY_SETTINGS_OVERRIDES, type SettingsCascadeOverrides } from '#engine/settings-items.ts';
import { applyCommand, emptyCommandHistory, type Command } from '#input/commands/index.ts';
import type { KanaLayoutContent } from '#input/layouts/face-layout-file.ts';
import type { FaceUserLayout } from '#input/layouts/user-layouts.ts';
import { NO_READING_CORRECTIONS } from '#input/text/reading.ts';
import { NO_WORD_READING_CORRECTIONS } from '#input/text/word-reading.ts';
import { EMPTY_PERSONAL_SPEED } from '#interpretation/timing/calibration-codec.ts';
import type { PaneText } from '#hosts/shared/reading-evaluation.ts';
import { resolvePaneInput } from '#hosts/shared/resolve-pane-input.ts';
import { paneCatalog } from '../standalone/catalog.ts';
import { draftCatalog, layoutMember } from './draft-measure.ts';

const TEXT: PaneText = {
  ref: { kind: 'user', id: 'text' },
  name: 'テキスト',
  text: 'あかさたなはまあかさたなはまあさかな',
  language: 'ja',
  languageOverride: undefined,
  isBuiltin: false,
  readingCorrections: NO_READING_CORRECTIONS,
  wordReadingCorrections: NO_WORD_READING_CORRECTIONS,
};

/** ホーム段だけに出力を置いた、単打の面だけのかな配列。 */
const CONTENT: KanaLayoutContent = {
  kind: 'kana',
  name: '私のかな配列',
  faces: [{ trigger: [], inputRole: 'layer', outputs: { a: 'あ', s: 'か', d: 'さ', f: 'た', j: 'な', k: 'は', l: 'ま' } }],
  composition: { dakuten: false, handakuten: false },
};

/** `a` と `q` の出力を入れ替えた下書き。ホーム段の外へ出た「あ」の分だけ移動距離が変わる。 */
const SWAPPED: KanaLayoutContent = {
  ...CONTENT,
  faces: [{ trigger: [], inputRole: 'layer', outputs: { q: 'あ', s: 'か', d: 'さ', f: 'た', j: 'な', k: 'は', l: 'ま' } }],
};

const SAVED_ID = 'user-saved';

function assetsWith(userLayouts: readonly FaceUserLayout[]): KeydistAssets {
  return {
    userLayouts,
    userRomajiRules: [],
    fingerAssignments: [],
    comboSets: [],
    personalSpeed: EMPTY_PERSONAL_SPEED,
    keystrokeRecords: [],
  } as unknown as KeydistAssets;
}

function apply(assets: KeydistAssets, command: Command<KeydistAssets>): KeydistAssets {
  const result = applyCommand(assets, emptyCommandHistory<KeydistAssets>(), command);
  assert.equal(result.outcome.kind, 'applied');
  return result.assets;
}

/** 比較表の抽出で、1件の対象の列の値を求める。 */
function measure(cache: EngineCache, member: EngineSetMemberInput): ComparisonRowValues {
  const row = cache.getSetExtraction([member], comparisonDefinition, DEFAULT_COMPARISON_OPTIONS).extracted.rows[0];
  assert.equal(row?.kind, 'ok', row?.kind === 'failed' ? row.message : 'no row');
  if (row?.kind !== 'ok') throw new Error('unreachable');
  return row.values;
}

/** 保存した後に、単体ページの比較表と同じ経路（資産からカタログを組み、配列を対象に解決する）で測る。 */
function measureSaved(assets: KeydistAssets, layoutId: string, overrides: SettingsCascadeOverrides): ComparisonRowValues {
  const target = { kind: 'layout', layoutId } as const;
  return measure(createEngineCache(), { target, resolution: resolvePaneInput(target, new Map(), paneCatalog(assets), overrides, TEXT) });
}

const savedAssets = apply(
  assetsWith([]),
  createUserFaceLayoutCommand(() => SAVED_ID, CONTENT),
);

/** 保存済みの配列にだけ、配列のレベルで物理配列を上書きした条件。 */
const LAYOUT_OVERRIDES: SettingsCascadeOverrides = { layout: { [SAVED_ID]: { defaultShapeId: 'ortholinear' } } };

test('保存済みの配列の下書きは、保存してから比較表で測った値と一致し、配列のレベルの上書きも同じに当たる', () => {
  const cache = createEngineCache();
  const built = draftCatalog(savedAssets, SAVED_ID, { form: 'face', content: SWAPPED });
  assert.ok(built !== undefined);
  const draft = measure(cache, layoutMember(built.layoutId, built.catalog, LAYOUT_OVERRIDES, TEXT));

  const afterSave = measureSaved(apply(savedAssets, updateUserFaceLayoutCommand(SAVED_ID, SWAPPED)), SAVED_ID, LAYOUT_OVERRIDES);
  assert.deepEqual(draft, afterSave);
  // 上書きが下書きに当たっていなければ、上書きの無い条件と同じ値になる
  assert.notDeepEqual(draft, measure(cache, layoutMember(built.layoutId, built.catalog, EMPTY_SETTINGS_OVERRIDES, TEXT)));
});

test('同じidの保存済みの版と下書きを同じ計算の窓口で測っても、互いの値を取り違えない', () => {
  const cache = createEngineCache();
  const savedCatalog = paneCatalog(savedAssets);
  const savedBefore = measure(cache, layoutMember(SAVED_ID, savedCatalog, EMPTY_SETTINGS_OVERRIDES, TEXT));

  const built = draftCatalog(savedAssets, SAVED_ID, { form: 'face', content: SWAPPED });
  assert.ok(built !== undefined);
  const draft = measure(cache, layoutMember(built.layoutId, built.catalog, EMPTY_SETTINGS_OVERRIDES, TEXT));
  const savedAgain = measure(cache, layoutMember(SAVED_ID, savedCatalog, EMPTY_SETTINGS_OVERRIDES, TEXT));

  assert.notDeepEqual(draft, savedBefore);
  assert.deepEqual(savedAgain, savedBefore);
  assert.deepEqual(savedBefore, measureSaved(savedAssets, SAVED_ID, EMPTY_SETTINGS_OVERRIDES));
});

test('新しい配列の下書きは、手持ちの配列と取り違えず、保存してから測った値と一致する', () => {
  // 一時のidの元と同じidの配列を手持ちに置き、その配列を測らない事を見る
  const occupied = apply(
    savedAssets,
    createUserFaceLayoutCommand(() => 'user-draft', SWAPPED),
  );
  const built = draftCatalog(occupied, undefined, { form: 'face', content: CONTENT });
  assert.ok(built !== undefined);
  const draft = measure(createEngineCache(), layoutMember(built.layoutId, built.catalog, EMPTY_SETTINGS_OVERRIDES, TEXT));

  const afterSave = measureSaved(
    apply(
      occupied,
      createUserFaceLayoutCommand(() => 'user-new', CONTENT),
    ),
    'user-new',
    EMPTY_SETTINGS_OVERRIDES,
  );
  assert.deepEqual(draft, afterSave);
  assert.notDeepEqual(draft, measureSaved(occupied, 'user-draft', EMPTY_SETTINGS_OVERRIDES));
});
