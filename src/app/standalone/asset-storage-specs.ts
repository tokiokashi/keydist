import type { AssetCodec } from '#input/codec/index.ts';
import { emptyCascadeOverrides } from '#input/settings/index.ts';
import { emptyTextLibrary } from '#input/text/library.ts';
import { TEXT_LIBRARY_CODEC } from '#input/text/library-codec.ts';
import { initialTextSelection } from '#input/text/selection.ts';
import { STANDALONE_TEXT_SELECTION_CODEC } from '#input/text/selection-codec.ts';
import { completeLeftColumnKeys, USER_FINGER_ASSIGNMENTS_CODEC } from '#input/shapes/user-finger-assignments.ts';
import { USER_SHAPES_CODEC } from '#input/shapes/user-geometries.ts';
import { USER_LAYOUTS_CODEC } from '#input/layouts/user-layouts.ts';
import { USER_ROMAJI_RULES_CODEC } from '#input/romaji/user-rules-codec.ts';
import { COMBO_SETS_CODEC } from '#input/combo-set/combo-set.ts';
import { COMBO_SETS_STORAGE_KEY } from '#platform/assets/combo-sets-storage.ts';
import { USER_LAYOUTS_ASSET_STORAGE_KEY } from '#platform/assets/user-layouts-asset-storage.ts';
import { USER_ROMAJI_RULES_STORAGE_KEY } from '#platform/assets/user-romaji-rules-storage.ts';
import type { KeydistAssets } from '#engine/commands.ts';
import { SETUP_LIBRARY_CODEC } from '#engine/setup-codec.ts';
import { SETUP_LIBRARY_STORAGE_KEY } from '#platform/assets/setup-library-storage.ts';
import { USER_FINGER_ASSIGNMENTS_STORAGE_KEY } from '#platform/assets/user-finger-assignments-storage.ts';
import { USER_SHAPES_STORAGE_KEY } from '#platform/assets/user-shapes-storage.ts';
import { TEXT_LIBRARY_STORAGE_KEY } from '#platform/assets/text-library-storage.ts';
import { STANDALONE_TEXT_SELECTION_STORAGE_KEY } from '#platform/assets/standalone-text-selection-storage.ts';
import { STANDALONE_ANALYZER_OPTIONS_STORAGE_KEY } from '#platform/assets/standalone-analyzer-options-storage.ts';
import { initialStandaloneAnalyzerOptions } from '#engine/standalone-analyzer-options.ts';
import { STANDALONE_ANALYZER_OPTIONS_CODEC } from '#engine/standalone-analyzer-options-codec.ts';
import { initialMultiTargetSelection } from '#engine/multi-target-selection.ts';
import { MULTI_TARGET_SELECTION_CODEC } from '#engine/multi-target-selection-codec.ts';
import { MULTI_TARGET_SELECTION_STORAGE_KEY } from '#platform/assets/multi-target-selection-storage.ts';
import { initialSingleTargetSelection } from '#engine/single-target-selection.ts';
import { SINGLE_TARGET_SELECTION_CODEC } from '#engine/single-target-selection-codec.ts';
import { SINGLE_TARGET_SELECTION_STORAGE_KEY } from '#platform/assets/single-target-selection-storage.ts';
import { initialWorkspaceLibrary } from '#engine/workspace.ts';
import { PRESET_LIBRARY_CODEC } from '#engine/preset-codec.ts';
import { PRESET_LIBRARY_STORAGE_KEY } from '#platform/assets/preset-library-storage.ts';
import { emptyPresetLibrary } from '#input/presets/index.ts';
import { WORKSPACE_LIBRARY_CODEC } from '#engine/workspace-codec.ts';
import { WORKSPACES_STORAGE_KEY } from '#platform/assets/workspaces-storage.ts';
import { EMPTY_PERSONAL_SPEED, PERSONAL_SPEED_CODEC } from '#interpretation/timing/calibration-codec.ts';
import { PERSONAL_SPEED_STORAGE_KEY } from '#platform/assets/personal-speed-storage.ts';
import { KEYSTROKE_RECORDS_CODEC } from '#interpretation/record/keystroke-record.ts';
import { KEYSTROKE_RECORDS_STORAGE_KEY } from '#platform/assets/keystroke-records-storage.ts';
import { repairStandaloneAnalyzerOptions, repairWorkspaceAnalyzerOptions } from './analyzer-options-repair.ts';

/**
 * `KeydistAssets`（`engine/commands.ts`）の各キーを、永続化に要る3点
 * （storageキー・codec・初期値）と結びつける表。資産を1つ足す時は、
 * `use-keydist-assets.ts`側を書き換えず、表を1行足すだけにする。
 *
 * `{ [K in keyof KeydistAssets]: AssetStorageSpec<KeydistAssets[K]> }` という形にしているので、
 * `KeydistAssets` にキーを足したのにこの表へ行を足し忘れると型検査で落ちる（コンパイルが
 * 通らない）。逆にキーを消した時も、この表に消し忘れの行が残っていれば型エラーになる
 * （`Record`ではなくmapped typeにしている理由）。
 *
 * 置き場所: storageキー定数は`platform/assets/*-storage.ts`（既存のまま）、codecは
 * `input`/`engine`（既存のまま）、この表自体（両方をimportして束ねる）は`app`に置く
 * （`docs/architecture.md`の依存規則で`platform`は`input`までしかimportできず、
 * `engine`のcodecへは届かないため。`app`はEVERYTHING importできる）。
 *
 * ## `app/state/app-state-storage.ts`（`keydist:app-state`の1文書集約）との違い
 *
 * `AppStateV2`はキー1つの下に複数スライスを同居させ、`patchAppStateSlice`で
 * スライス単位に部分書き込みする集中管理。この表の資産は**あえて
 * 資産ごとに別のstorageキー**へ分ける（`createAssetTabSync`が資産1つにつき1キーを前提に
 * 書かれている。`platform/asset-tab-sync.ts`参照）。理由は2つ:
 * - **版番号・codecを資産ごとに独立させたい。** 1文書に同居させると、1つの資産のmigrationが
 *   他の資産の値も巻き込んで読み書きすることになり、`defineAssetCodec`の
 *   `currentVersion`/`migrations`が資産ごとに閉じなくなる
 * - **タブ間の「最後の書き込みが勝つ」判定を資産単位にしたい。** 1キーに同居させると、
 *   別の資産だけを書き換えた他タブの変更で、このタブが今編集中の資産の値まで
 *   `applyExternalChange`に巻き込まれてしまう（`engine/commands.ts`の`KeydistAssets`
 *   コメント「独立に読み書きできるものは新しいキーとして足す」と同じ判断）
 *
 */
export interface AssetStorageSpec<T> {
  readonly storageKey: string;
  readonly codec: AssetCodec<T>;
  /** 初回起動時・storageに何も無い時の値。 */
  readonly initial: () => T;
  /**
   * 起動時に読めた値から、codecが判断できない読めない部分を知らせずに捨てる。捨てた時は別の参照を返し、
   * 読み込み（`loadAssetsAndRepair`）がその形を書き戻す。何も捨てなければ同じ参照を返す。
   */
  readonly repair?: (value: T) => T;
}

export const ASSET_STORAGE_SPECS: { readonly [K in keyof KeydistAssets]: AssetStorageSpec<KeydistAssets[K]> } = {
  setupLibrary: {
    storageKey: SETUP_LIBRARY_STORAGE_KEY,
    codec: SETUP_LIBRARY_CODEC,
    initial: () => ({ setups: [], overrides: emptyCascadeOverrides() }),
  },
  fingerAssignments: {
    storageKey: USER_FINGER_ASSIGNMENTS_STORAGE_KEY,
    codec: USER_FINGER_ASSIGNMENTS_CODEC,
    initial: () => [],
    repair: completeLeftColumnKeys,
  },
  userShapes: {
    storageKey: USER_SHAPES_STORAGE_KEY,
    codec: USER_SHAPES_CODEC,
    initial: () => [],
  },
  textLibrary: {
    storageKey: TEXT_LIBRARY_STORAGE_KEY,
    codec: TEXT_LIBRARY_CODEC,
    initial: emptyTextLibrary,
  },
  standaloneTextSelection: {
    storageKey: STANDALONE_TEXT_SELECTION_STORAGE_KEY,
    codec: STANDALONE_TEXT_SELECTION_CODEC,
    initial: initialTextSelection,
  },
  standaloneAnalyzerOptions: {
    storageKey: STANDALONE_ANALYZER_OPTIONS_STORAGE_KEY,
    codec: STANDALONE_ANALYZER_OPTIONS_CODEC,
    initial: initialStandaloneAnalyzerOptions,
    repair: repairStandaloneAnalyzerOptions,
  },
  multiTargetSelection: {
    storageKey: MULTI_TARGET_SELECTION_STORAGE_KEY,
    codec: MULTI_TARGET_SELECTION_CODEC,
    initial: initialMultiTargetSelection,
  },
  singleTargetSelection: {
    storageKey: SINGLE_TARGET_SELECTION_STORAGE_KEY,
    codec: SINGLE_TARGET_SELECTION_CODEC,
    initial: initialSingleTargetSelection,
  },
  workspaces: {
    storageKey: WORKSPACES_STORAGE_KEY,
    codec: WORKSPACE_LIBRARY_CODEC,
    initial: initialWorkspaceLibrary,
    repair: repairWorkspaceAnalyzerOptions,
  },
  presetLibrary: {
    storageKey: PRESET_LIBRARY_STORAGE_KEY,
    codec: PRESET_LIBRARY_CODEC,
    initial: emptyPresetLibrary,
  },
  userLayouts: {
    storageKey: USER_LAYOUTS_ASSET_STORAGE_KEY,
    codec: USER_LAYOUTS_CODEC,
    initial: () => [],
  },
  userRomajiRules: {
    storageKey: USER_ROMAJI_RULES_STORAGE_KEY,
    codec: USER_ROMAJI_RULES_CODEC,
    initial: () => [],
  },
  comboSets: {
    storageKey: COMBO_SETS_STORAGE_KEY,
    codec: COMBO_SETS_CODEC,
    initial: () => [],
  },
  personalSpeed: {
    storageKey: PERSONAL_SPEED_STORAGE_KEY,
    codec: PERSONAL_SPEED_CODEC,
    initial: () => EMPTY_PERSONAL_SPEED,
  },
  keystrokeRecords: {
    storageKey: KEYSTROKE_RECORDS_STORAGE_KEY,
    codec: KEYSTROKE_RECORDS_CODEC,
    initial: () => [],
  },
};

/** `ASSET_STORAGE_SPECS`の全キー。反復のたびに`Object.keys`とキャストを書かずに済むように。 */
export const ASSET_KEYS = Object.keys(ASSET_STORAGE_SPECS) as readonly (keyof KeydistAssets)[];

/**
 * 全資産の初期値。storageに何も無い時の手持ちで、読み込み前の描画にも使う。
 * `ASSET_STORAGE_SPECS`が`KeydistAssets`の全キーを型で強制しているので、`unknown`経由のcastは
 * 「全キー分そろっている」という保証済みの前提を表す1箇所だけの変換として許容する
 * （`Array#map`がタプルの相関をunionへ潰してしまうため）。
 */
export function initialAssets(): KeydistAssets {
  const entries = ASSET_KEYS.map((key) => [key, ASSET_STORAGE_SPECS[key].initial()] as const);
  return Object.fromEntries(entries) as unknown as KeydistAssets;
}
