import type { Command } from '#input/commands/index.ts';
import { readOverride, type CascadeLevel } from '#input/settings/index.ts';
import { DEFAULT_FINGER_ASSIGNMENT, type FingerAssignment, type PhysicalShape } from '#input/shapes/geometry.ts';
import {
  createUserFingerAssignment,
  deleteUserFingerAssignment,
  duplicateUserFingerAssignment,
  renameUserFingerAssignment,
  updateUserFingerAssignment,
} from '#input/shapes/user-finger-assignments.ts';
import { deleteUserShape, duplicateUserShape, renameUserShape, updateUserShape, type PhysicalShapeContent } from '#input/shapes/user-geometries.ts';
import { createUserFaceLayout, updateUserFaceLayout } from '#input/layouts/face-layout-edit.ts';
import type { FaceLayoutContent } from '#input/layouts/face-layout-file.ts';
import { createUserLayout, updateUserLayout, type UserLayoutContent, type UserLayoutEditResult } from '#input/layouts/layout-edit.ts';
import type { UserLayout } from '#input/layouts/user-layouts.ts';
import type { PresetLibrary } from '#input/presets/index.ts';
import {
  addComboToSet,
  createComboSet,
  deleteComboSet,
  removeComboFromSet,
  renameComboSet,
  type ComboSet,
  type ComboSetEntry,
} from '#input/combo-set/combo-set.ts';
import {
  createUserRomajiRule,
  duplicateUserRomajiRule,
  renameUserRomajiRule,
  updateUserRomajiRule,
  type RomajiRuleContent,
} from '#input/romaji/rule-edit.ts';
import type { RomajiBaseRuleId, UserRomajiRule } from '#input/romaji/rules.ts';
import type { PlaybackCalibration } from '#interpretation/timing/calibration.ts';
import type { KeystrokeRecord } from '#interpretation/record/keystroke-record.ts';
import type { PersonalSpeed } from '#interpretation/timing/calibration-codec.ts';
import {
  createSetup,
  deleteSetup,
  duplicateSetup,
  relabelSetup,
  setSetupComboSet,
  setSetupShape,
  type SetupIdGenerator,
  type SetupLibrary,
} from '#input/setup/index.ts';
import {
  appendCopiedUserText,
  deleteUserText,
  markUserTextsSeen,
  editUserTextContent,
  renameUserText,
  setUserTextLanguageOverride,
  setTextReadingCorrection,
  setTextWordReadingCorrection,
  uniqueAutoTextName,
  type TextIdGenerator,
  type TextLibrary,
} from '#input/text/library.ts';
import type { WordAnchor, WordReadingCorrection } from '#input/text/word-reading.ts';
import { builtinTextById, deriveEditedTextName } from '#input/text/builtin.ts';
import { resolveTextSelection } from '#input/text/resolve.ts';
import { DEFAULT_TEXT_REF, withTextSelection, type TextRef, type TextSelectionState } from '#input/text/selection.ts';
import type { TextLanguage } from '#input/text/language.ts';
import { withStandaloneAnalyzerOptions, type StandaloneAnalyzerOptionsState } from './standalone-analyzer-options.ts';
import { withMultiBaseline, withMultiTargets, type MultiTargetSelection } from './multi-target-selection.ts';
import { withSingleTarget, type SingleTargetSelection } from './single-target-selection.ts';
import { findWorkspace, withWorkspaceConditionOverrides, withWorkspaceText, type WorkspaceLibrary } from './workspace.ts';
import type { AnalysisTarget } from '#input/setup/index.ts';
import {
  resetSettingsItem,
  setSettingsOverride,
  withWorkspaceConditions,
  type SettingsCascadeOverrides,
  type SettingsItemId,
  type SettingsValueMap,
} from './settings-items.ts';

/**
 * このリポジトリが今持つ資産の集合。
 *
 * 資産は当面 `setupLibrary`（`SetupLibrary<SettingsValueMap>`）の1つだけにする。
 * Setupの手持ち（`setups`）とカスケードの上書き（`overrides`）を分けて2資産にする案も
 * あったが、採らなかった: Setupの削除・複製は「Setup本体の一覧」と「そのSetup固有の
 * カスケード上書き（`overrides.setup[id]`）」を同時に書き換えないと整合しない
 * （`input/setup/collection.ts` の `deleteSetup` / `duplicateSetup` 参照）。2資産に
 * 分けると、この2つを常にペアで扱うコマンドを毎回書く必要が生じ、"複数資産に触れる
 * コマンド"を1項目として原子的に積む仕組み（`applyCommand`）を使えばよいだけの話を
 * 複雑にする。`SetupLibrary` は元からこの2つを1つの値として扱う型なので、資産の粒度も
 * それに合わせるのが素直。Workspaceなど将来の資産は、この資産とは独立に読み書きできる
 * ものが増えた時点で新しいキーとして足す（先回りして今は足さない）。
 *
 * この粒度の帰結: `applyExternalChange`（タブ間追従）は資産キー単位でしか履歴を絞れない
 * ため、他タブが`setupLibrary`に何か1つでも書き込むと、このタブのUndo/Redo履歴は
 * （カスケードの上書き・Setupの作成/削除のどちらであっても）全部消える。単一ユーザー向けの
 * ツールで複数タブを同時に編集する場面は稀という前提でこれを許容する。細かくしたくなったら、
 * 資産をさらに分ける（例: `setups`と`overrides`を分離する）か、資産単位ではなく項目単位
 * （どのSetup・どのレベル・どの項目に触れたか）で履歴の破棄範囲を判定する仕組みへ広げる、
 * の2方向がある。
 *
 * `fingerAssignments`（自作の指の割り当ての手持ち）は独立した2つ目のキーとして足す。`setupLibrary`に同居させなかった
 * 理由: `setupLibrary`を1資産にまとめたのは「Setup本体とそのSetup固有の上書き
 * （`overrides.setup[id]`）が**同じidで結ばれた1対の状態**で、片方だけ書き換えると
 * 整合が壊れる」からだった（`input/setup/overrides.ts`参照）。自作の指の割り当ての手持ちと
 * カスケードの`fingerAssignmentId`はそういう対にならない: 後者はどのレベルにも置ける
 * ただの文字列値で、前者を指しているとは限らない（組み込みidのこともある）し、前者を
 * 削除しても後者を道連れで書き換える必要が無い（`resolveFingerAssignment`が解決の
 * たびに検査し、無ければ診断付きでfallbackする。`input/shapes/user-finger-assignments.ts`の
 * `deleteUserFingerAssignment`コメント参照）。原子的に2箇所を書き換える理由が無いので、
 * 「独立に読み書きできるものは新しいキーとして足す」という元のコメント通りの扱いにする。
 */
export interface KeydistAssets {
  readonly setupLibrary: SetupLibrary<SettingsValueMap>;
  readonly fingerAssignments: readonly FingerAssignment[];
  /**
   * 自作の物理配列の手持ち。`fingerAssignments`と同じ理由で独立したキーにする: カスケードの
   * `defaultShapeId`はどのレベルにも置けるただの文字列値で、この手持ちを指しているとは限らず
   * （組み込みのidのこともある）、物理配列を削除しても道連れで書き換える必要が無い
   * （`resolveShapeForLayout`が解決のたびに検査し、無ければ診断付きで既定へ戻す）。
   */
  readonly userShapes: readonly PhysicalShape[];
  /**
   * ユーザーが自作したテキストの手持ち。`Setup`（配列 ×
   * 物理配列）と同じく、器（単体ページ / 将来のWorkspace）をまたいで共有する資産にする。
   * どのテキストを今使っているかという「選択」は器ごとに別のキー（`standaloneTextSelection`）
   * に持つ（`setupLibrary.setups`と「今選んでいるSetup」がそもそも別概念であるのと同じ分担。
   * ただしSetupの選択は各hostのローカルstateで、資産にはしていない。テキストの選択を資産に
   * するのは、リロードをまたいで「最後に使ったテキスト」を復元したいため）。
   */
  readonly textLibrary: TextLibrary;
  /**
   * 単体ページ全体で共有する「今使っているテキストの選択」。`standaloneAnalyzerOptions`・
   * `multiTargetSelection`と同じ理由（`textLibrary`とも対にならない、独立に読み書きできる値）
   * で新しいキーとして足す。型（`TextSelectionState`）自体は器を知らない汎用の値にしてあるので、
   * 将来Workspaceが自分の選択を持ちたくなった時は`workspaceTextSelection`のような別キーを
   * 同じ型で足すだけで済む（今回は単体ページ用のこのキーだけ実装する）。
   */
  readonly standaloneTextSelection: TextSelectionState;
  /**
   * 単体ページの「Analyzerごとの最後に使った解析設定」。
   * `standaloneText`と同じ理由（`setupLibrary`とも`fingerAssignments`とも対にならない、
   * 独立に読み書きできる値）で4つ目の資産キーとして足す。値の型は`engine`からは
   * `unknown`のまま扱う（`standalone-analyzer-options.ts`冒頭コメント参照。engineは
   * 個別Analyzerの`Options`型へ依存できないため）。
   */
  readonly standaloneAnalyzerOptions: StandaloneAnalyzerOptionsState;
  /**
   * 個別画面のMulti（比較表・N感度等）が共有する「対象の集合」（選んだ対象・色・基準）。
   * Analyzerごとには持たない。他資産と対にならない、独立に読み書きできる値なので
   * 別のキーとして持つ。
   */
  readonly multiTargetSelection: MultiTargetSelection;
  /**
   * 個別画面のSingle（Bigram Flow等）が共有する「今選んでいる対象」。Multiとは
   * 連動させない（まだ選んでいない時にMultiで基準を選ぶと、一度だけ埋める。`setMultiBaselineCommand`）。
   */
  readonly singleTargetSelection: SingleTargetSelection;
  /**
   * 保存したWorkspaceの手持ち。ペイン・配置・自分のテキストの選択まで1件ずつが
   * 自分で持つので、他の資産とは対にならない。新しいキーとして足す。
   * Workspaceのテキストの選択はここ（`Workspace.text`）に入り、`textLibrary`（自作テキストの実体）は
   * 個別画面と共有する。
   */
  readonly workspaces: WorkspaceLibrary;
  /**
   * 条件のプリセットの手持ち。`setupLibrary`に同居させない（保存・削除・書き出しがSetupと
   * 整合を取る必要が無く、別キーなら他タブの書き込みでこのタブのカスケード上書きの履歴が
   * 消えない）。適用だけが`setupLibrary`に触れる（`preset-commands.ts`）。
   */
  readonly presetLibrary: PresetLibrary<SettingsValueMap>;
  /**
   * 自作の配列の手持ち。`fingerAssignments`と同じく、他の資産と対にならない独立の値なので
   * 別のキーとして持つ。
   */
  readonly userLayouts: readonly UserLayout[];
  /** 自作のローマ字規則の手持ち。`userLayouts`とは別のキーで、互いに触れずに読み書きする。 */
  readonly userRomajiRules: readonly UserRomajiRule[];
  /**
   * コンボの組の手持ち。配列の定義には入らない独立の資産で、Setupが`Setup.comboSetId`で0か1つ選ぶ。
   * `userRomajiRules`と同じく、Setupとは対にならない（組を削除しても、選んでいるSetupは書き換えず、解決の側が「組が無い」として扱う）。
   */
  readonly comboSets: readonly ComboSet[];
  /**
   * 個人の打鍵・指移動の速度。配列・物理配列・指の割り当てのどれにも紐づかず、他の資産と
   * 対にならない独立の値なので別のキーとして持つ。
   */
  readonly personalSpeed: PersonalSpeed;
  /**
   * 打鍵の記録の手持ち（`spec/keystroke-record.md`）。評価テキストの範囲を打った時のストロークごとの時刻で、
   * 他の資産と対にならない独立の値なので別のキーとして持つ。大きくなる値なので、データ・設定の管理の書き出しファイルには入れず、
   * 記録の画面が記録だけを書き出す・読み込む。
   */
  readonly keystrokeRecords: readonly KeystrokeRecord[];
}

type SetupLibraryComputation = { readonly ok: true; readonly library: SetupLibrary<SettingsValueMap> } | { readonly ok: false; readonly reason: unknown };

/**
 * `setupLibrary` だけに触れるコマンドの共通の骨組み。`compute` が失敗を報告したら
 * `rejected` に、`compute` が渡された参照をそのまま返したら（=何もしなかったら）
 * `no-op` に変換する。実際の値の変化があるかどうかの最終判定（`Object.is` での比較）は
 * `applyCommand` 側（`input/commands/history.ts`）が担うので、ここでは「呼び出した
 * 純関数が何と言ったか」だけを`CommandOutcome`の形に写す。
 */
function setupLibraryCommand(label: string, compute: (library: SetupLibrary<SettingsValueMap>) => SetupLibraryComputation): Command<KeydistAssets> {
  return (current) => {
    const result = compute(current.setupLibrary);
    if (!result.ok) return { kind: 'rejected', reason: result.reason };
    if (result.library === current.setupLibrary) return { kind: 'no-op' };
    return { kind: 'applied', label, changes: { setupLibrary: result.library } };
  };
}

/** 条件の書き込みの結果。`ok`なら書き換えた後の上書き（Workspaceの条件を差し込んだ形。`workspace`を含みうる）。 */
type CascadeComputation = { readonly ok: true; readonly overrides: SettingsCascadeOverrides } | { readonly ok: false; readonly reason: unknown };

/** Workspaceのレベルへ書こうとしたが、書き先のWorkspaceが無い（単体ページ・削除済み）時の`rejected`の理由。 */
export interface WorkspaceLevelUnavailableError {
  readonly kind: 'workspace-level-unavailable';
  readonly workspaceId: string | undefined;
}

/**
 * カスケードの上書きを、Workspaceの条件を差し込んだ形で読む（`cascadeCommand`が計算に渡すものと同じ）。
 * `workspaceId`を渡さなければ`setupLibrary`の上書きそのもの。渡したWorkspaceが無ければ`undefined`。
 */
export function cascadeOverridesView(
  assets: Pick<KeydistAssets, 'setupLibrary' | 'workspaces'>,
  workspaceId?: string,
): SettingsCascadeOverrides | undefined {
  if (workspaceId === undefined) return assets.setupLibrary.overrides;
  const workspace = findWorkspace(assets.workspaces, workspaceId);
  return workspace === undefined ? undefined : withWorkspaceConditions(assets.setupLibrary.overrides, workspace.conditions);
}

const CASCADE_BUCKET_KEYS = ['global', 'shape', 'inputMethod', 'layout', 'setup'] as const;

/** `workspace`以外のレベルが、1つも変わっていないか（参照の一致で見る。`withLevelOverrides`は触っていないレベルを共有する）。 */
function sameLevelsExceptWorkspace(next: SettingsCascadeOverrides, base: SettingsCascadeOverrides): boolean {
  return CASCADE_BUCKET_KEYS.every((key) => next[key] === base[key]);
}

/**
 * カスケードの条件を書くコマンドの共通の骨組み。全体・物理配列・打ち方・配列・Setupのレベルは`setupLibrary`に、
 * Workspaceのレベルは書き先のWorkspaceの資産（`Workspace.conditions`）に持つ。書き換えの計算は、Workspaceの
 * 条件を差し込んだ1つの上書き（`withWorkspaceConditions`）に対して行い、結果を元の置き場へ振り分ける。
 * 計算の側はレベルの置き場を知らずに済み、1コマンドなので元に戻すの1回で、両方の置き場の変更が一緒に戻る。
 *
 * `workspaceId`はWorkspaceのレベルへ書く時だけ渡す。渡さずにWorkspaceのレベルへ書こうとすると
 * （単体ページは Workspaceのレベルを持たない）、書かずに`rejected`にする。
 * `compute`が渡された上書きの参照をそのまま返したら何もしなかったことになり、`no-op`にする
 * （同じ値の書き込みで、履歴に空の1手を積まない）。
 */
export function cascadeCommand(
  label: string,
  workspaceId: string | undefined,
  compute: (overrides: SettingsCascadeOverrides, assets: Readonly<KeydistAssets>) => CascadeComputation,
): Command<KeydistAssets> {
  return (current) => {
    const library = current.setupLibrary;
    const workspace = workspaceId === undefined ? undefined : findWorkspace(current.workspaces, workspaceId);
    if (workspaceId !== undefined && workspace === undefined) {
      return { kind: 'rejected', reason: { kind: 'workspace-level-unavailable', workspaceId } satisfies WorkspaceLevelUnavailableError };
    }
    const view = workspace === undefined ? library.overrides : withWorkspaceConditions(library.overrides, workspace.conditions);
    const result = compute(view, current);
    if (!result.ok) return { kind: 'rejected', reason: result.reason };
    if (result.overrides === view) return { kind: 'no-op' };

    const { workspace: nextConditions, ...rest } = result.overrides;
    if (workspace === undefined && nextConditions !== undefined) {
      return { kind: 'rejected', reason: { kind: 'workspace-level-unavailable', workspaceId } satisfies WorkspaceLevelUnavailableError };
    }
    const changes: { setupLibrary?: KeydistAssets['setupLibrary']; workspaces?: WorkspaceLibrary } = {};
    if (!sameLevelsExceptWorkspace(rest, library.overrides)) changes.setupLibrary = { ...library, overrides: rest };
    if (workspace !== undefined && nextConditions !== workspace.conditions) {
      const workspaces = withWorkspaceConditionOverrides(current.workspaces, workspace.id, nextConditions);
      if (workspaces !== current.workspaces) changes.workspaces = workspaces;
    }
    if (changes.setupLibrary === undefined && changes.workspaces === undefined) return { kind: 'no-op' };
    return { kind: 'applied', label, changes };
  };
}

/**
 * カスケードの上書きを1項目・1レベルへ書き込む（レベル指定は必須）。
 * Workspaceのレベルへ書く時は、書き先の`workspaceId`を渡す。
 */
export function setCascadeOverrideCommand<K extends SettingsItemId>(
  level: CascadeLevel,
  itemId: K,
  value: SettingsValueMap[K],
  workspaceId?: string,
): Command<KeydistAssets> {
  return cascadeCommand(`設定を変更する: ${itemId}`, workspaceId, (overrides) => {
    const result = setSettingsOverride(overrides, level, itemId, value);
    // `setSettingsOverride`は既に同じ値が入っていれば同じ`overrides`参照を返す
    // （`input/settings/write.ts`の規約）。変化が無い時は`cascadeCommand`が`no-op`にする。
    return result.ok ? { ok: true, overrides: result.overrides } : { ok: false, reason: result.error };
  });
}

/**
 * 1項目の上書きを、あるレベルから別のレベルへ移す（昇格）。移し先へ書き、元の上書きは消す。
 * 1つのコマンドなので、元に戻すの1回で両方戻る。元に上書きが無ければ何もしない。
 * 移し先の既定値（`targetDefault`）と同じ値になる時は、移し先には書かず上書きを消す
 * （同じ値を残すと、既定のままなのに「変更」と出てしまうため）。
 */
export function promoteCascadeOverrideCommand<K extends SettingsItemId>(
  from: CascadeLevel,
  to: CascadeLevel,
  itemId: K,
  targetDefault: SettingsValueMap[K],
  workspaceId?: string,
): Command<KeydistAssets> {
  return cascadeCommand(`設定を上のレベルへ移す: ${itemId}`, workspaceId, (overrides) => {
    const value = readOverride(overrides, from, itemId);
    if (value === undefined) return { ok: true, overrides };
    const written =
      JSON.stringify(value) === JSON.stringify(targetDefault)
        ? { ok: true as const, overrides: resetSettingsItem(overrides, to, itemId) }
        : setSettingsOverride(overrides, to, itemId, value);
    if (!written.ok) return { ok: false, reason: written.error };
    return { ok: true, overrides: resetSettingsItem(written.overrides, from, itemId) };
  });
}

/**
 * 1項目・1レベルの上書きだけを消す。`resetItem`は消すものが無ければ同じ`overrides`参照を
 * 返す（`input/settings/reset.ts`）ので、変化が無い時は`cascadeCommand`が`no-op`にする。
 */
export function resetCascadeItemCommand(level: CascadeLevel, itemId: SettingsItemId, workspaceId?: string): Command<KeydistAssets> {
  return cascadeCommand(`設定をリセットする: ${itemId}`, workspaceId, (overrides) => ({
    ok: true,
    overrides: resetSettingsItem(overrides, level, itemId),
  }));
}

/**
 * 複数のレベルから、指定した項目の上書きをまとめて消す（1コマンド＝元に戻すの1回で全部戻る）。
 * 条件のモーダルの「すべて初期化」が、全体・Workspace・今の配列の上書きを一度に消すために使う。
 */
export function resetCascadeItemsAtLevelsCommand(
  targets: readonly { readonly level: CascadeLevel; readonly itemIds: readonly SettingsItemId[] }[],
  workspaceId?: string,
): Command<KeydistAssets> {
  return cascadeCommand('複数のレベルの設定をまとめてリセットする', workspaceId, (overrides) => ({
    ok: true,
    overrides: targets.reduce((current, { level, itemIds }) => itemIds.reduce((inner, id) => resetSettingsItem(inner, level, id), current), overrides),
  }));
}

/** Setupを新規作成する。 */
export function createSetupCommand(layoutId: string, shapeId: string, generateId: SetupIdGenerator, label?: string): Command<KeydistAssets> {
  return setupLibraryCommand('Setupを作成する', (library) => ({
    ok: true,
    library: createSetup(library, layoutId, shapeId, generateId, label),
  }));
}

/** Setupを複製する。複製元が存在しない場合は何もしない（`duplicateSetup` 自身の方針）。 */
export function duplicateSetupCommand(sourceSetupId: string, generateId: SetupIdGenerator, label?: string): Command<KeydistAssets> {
  return setupLibraryCommand('Setupを複製する', (library) => ({
    ok: true,
    library: duplicateSetup(library, sourceSetupId, generateId, label),
  }));
}

/**
 * Setupを削除する。存在しないidの削除は何もしない（`deleteSetup`自身が、対象が無ければ
 * 同一のlibrary参照を返す規約になっている。`input/setup/collection.ts`参照）。
 */
export function deleteSetupCommand(setupId: string): Command<KeydistAssets> {
  return setupLibraryCommand('Setupを削除する', (library) => ({ ok: true, library: deleteSetup(library, setupId) }));
}

/**
 * Setupのラベルを付け直す。対象が存在しない、または既に同じラベルなら何もしない
 * （`relabelSetup`自身の規約。`input/setup/collection.ts`参照）。
 */
export function relabelSetupCommand(setupId: string, label: string | undefined): Command<KeydistAssets> {
  return setupLibraryCommand('Setupのラベルを変更する', (library) => ({
    ok: true,
    library: relabelSetup(library, setupId, label),
  }));
}

/** Setupの物理配列を付け替える。対象が存在しない、または既に同じ物理配列なら何もしない。 */
export function setSetupShapeCommand(setupId: string, shapeId: string): Command<KeydistAssets> {
  return setupLibraryCommand('Setupの物理配列を変更する', (library) => ({
    ok: true,
    library: setSetupShape(library, setupId, shapeId),
  }));
}

/** Setupが重ねるコンボの組を付け替える。`undefined`で組を外す。対象が存在しない、または既に同じ組なら何もしない。 */
export function setSetupComboSetCommand(setupId: string, comboSetId: string | undefined): Command<KeydistAssets> {
  return setupLibraryCommand('Setupのコンボの組を変更する', (library) => ({
    ok: true,
    library: setSetupComboSet(library, setupId, comboSetId),
  }));
}

type FingerAssignmentsComputation =
  | { readonly ok: true; readonly assignments: readonly FingerAssignment[] }
  | { readonly ok: false; readonly reason: unknown };

/** `fingerAssignments`だけに触れるコマンドの共通の骨組み。`setupLibraryCommand`と同じ形。 */
function fingerAssignmentsCommand(
  label: string,
  compute: (assignments: readonly FingerAssignment[]) => FingerAssignmentsComputation,
): Command<KeydistAssets> {
  return (current) => {
    const result = compute(current.fingerAssignments);
    if (!result.ok) return { kind: 'rejected', reason: result.reason };
    if (result.assignments === current.fingerAssignments) return { kind: 'no-op' };
    return { kind: 'applied', label, changes: { fingerAssignments: result.assignments } };
  };
}

/** 自作の指の割り当てを新規作成する。`base`省略時は組み込みの既定（列固定）から始める。 */
export function createFingerAssignmentCommand(
  generateId: () => string,
  base: FingerAssignment = DEFAULT_FINGER_ASSIGNMENT,
  name?: string,
): Command<KeydistAssets> {
  return fingerAssignmentsCommand('指の割り当てを作成する', (assignments) => ({
    ok: true,
    assignments: createUserFingerAssignment(assignments, generateId, base, name),
  }));
}

/** 自作の指の割り当てを複製する。複製元が存在しない場合は何もしない（`duplicateUserFingerAssignment`自身の方針）。 */
export function duplicateFingerAssignmentCommand(sourceId: string, generateId: () => string, name?: string): Command<KeydistAssets> {
  return fingerAssignmentsCommand('指の割り当てを複製する', (assignments) => ({
    ok: true,
    assignments: duplicateUserFingerAssignment(assignments, sourceId, generateId, name),
  }));
}

/**
 * 自作の指の割り当てを削除する。存在しないidの削除は何もしない。
 * これを参照しているカスケードの`fingerAssignmentId`上書きはここでは触らない
 * （理由は`input/shapes/user-finger-assignments.ts`の`deleteUserFingerAssignment`コメント、
 * および`KeydistAssets`のコメント参照）。
 */
export function deleteFingerAssignmentCommand(id: string): Command<KeydistAssets> {
  return fingerAssignmentsCommand('指の割り当てを削除する', (assignments) => ({
    ok: true,
    assignments: deleteUserFingerAssignment(assignments, id),
  }));
}

/** 自作の指の割り当ての名前を変更する。対象が存在しない、または既に同じ名前なら何もしない。 */
export function renameFingerAssignmentCommand(id: string, name: string): Command<KeydistAssets> {
  return fingerAssignmentsCommand('指の割り当ての名前を変更する', (assignments) => ({
    ok: true,
    assignments: renameUserFingerAssignment(assignments, id, name),
  }));
}

/** 自作の指の割り当ての中身（基本の指・指ごとの担当キー・ホームキー）を書き換える。対象が存在しない、または中身が同じなら何もしない。 */
export function setFingerAssignmentContentCommand(
  id: string,
  content: Pick<FingerAssignment, 'baseFinger' | 'fingerKeys' | 'homeKey'>,
): Command<KeydistAssets> {
  return fingerAssignmentsCommand('指の割り当てを編集する', (assignments) => ({
    ok: true,
    assignments: updateUserFingerAssignment(assignments, id, content),
  }));
}

type UserShapesComputation = { readonly ok: true; readonly shapes: readonly PhysicalShape[] } | { readonly ok: false; readonly reason: unknown };

/** `userShapes`だけに触れるコマンドの共通の骨組み。`fingerAssignmentsCommand`と同じ形。 */
function userShapesCommand(label: string, compute: (shapes: readonly PhysicalShape[]) => UserShapesComputation): Command<KeydistAssets> {
  return (current) => {
    const result = compute(current.userShapes);
    if (!result.ok) return { kind: 'rejected', reason: result.reason };
    if (result.shapes === current.userShapes) return { kind: 'no-op' };
    return { kind: 'applied', label, changes: { userShapes: result.shapes } };
  };
}

/**
 * 自作の物理配列を、組み込みか自作の物理配列から複製して作る。複製元を渡さなければ何もしない。
 * 自作の物理配列は複製でだけ作る（キーの数とキーのidを複製元から写すため。`input/shapes/user-geometries.ts`）。
 */
export function duplicateShapeCommand(source: PhysicalShape | undefined, generateId: () => string, name?: string): Command<KeydistAssets> {
  return userShapesCommand('物理配列を複製する', (shapes) => ({ ok: true, shapes: duplicateUserShape(shapes, source, generateId, name) }));
}

/**
 * 自作の物理配列を削除する。存在しないidの削除は何もしない。
 * これを指すカスケードの`defaultShapeId`の上書きはここでは触らない
 * （理由は`input/shapes/user-geometries.ts`の`deleteUserShape`コメント）。
 */
export function deleteShapeCommand(id: string): Command<KeydistAssets> {
  return userShapesCommand('物理配列を削除する', (shapes) => ({ ok: true, shapes: deleteUserShape(shapes, id) }));
}

/** 自作の物理配列の名前を変更する。対象が存在しない、または既に同じ名前なら何もしない。 */
export function renameShapeCommand(id: string, name: string): Command<KeydistAssets> {
  return userShapesCommand('物理配列の名前を変更する', (shapes) => ({ ok: true, shapes: renameUserShape(shapes, id, name) }));
}

/** 自作の物理配列の中身（段ごとのずれ・列ごとのずれ・分割・親指のキーの位置）を書き換える。対象が無い、または中身が同じなら何もしない。 */
export function setShapeContentCommand(id: string, content: PhysicalShapeContent): Command<KeydistAssets> {
  return userShapesCommand('物理配列を編集する', (shapes) => ({ ok: true, shapes: updateUserShape(shapes, id, content) }));
}

/**
 * 自作の配列を削除する。存在しないidの削除は何もしない。
 * この配列を対象に選んでいる所（対象の選択・Setup・Workspaceのペイン）は書き換えず、
 * 解決の側が「見つからない」として扱う。元に戻せば、同じ参照が再び解決できる。
 */
export function deleteUserLayoutCommand(id: string): Command<KeydistAssets> {
  return (current) => {
    const next = current.userLayouts.filter((layout) => layout.id !== id);
    if (next.length === current.userLayouts.length) return { kind: 'no-op' };
    return { kind: 'applied', label: '自作の配列を削除する', changes: { userLayouts: next } };
  };
}

/** `userLayouts`だけに触れる書き込みの共通の骨組み。変化が無ければ（参照が同じなら）何もしない。保存できない入力は拒否する。 */
function userLayoutsCommand(label: string, compute: (layouts: readonly UserLayout[]) => UserLayoutEditResult): Command<KeydistAssets> {
  return (current) => {
    const result = compute(current.userLayouts);
    if (!result.ok) return { kind: 'rejected', reason: result.reason };
    if (result.layouts === current.userLayouts) return { kind: 'no-op' };
    return { kind: 'applied', label, changes: { userLayouts: result.layouts } };
  };
}

/** 段の文字で表す自作の配列を新規作成する。保存できない不備のある入力は拒否する。 */
export function createUserLayoutCommand(generateId: () => string, content: UserLayoutContent): Command<KeydistAssets> {
  return userLayoutsCommand('自作の配列を作成する', (layouts) => createUserLayout(layouts, generateId, content));
}

/**
 * 自作の配列の中身（名前・段の文字・ホームキー・ローマ字規則）を書き換える。
 * 対象が存在しない、または中身が同じなら何もしない。取り込み形式の配列と、保存できない不備のある入力は拒否する。
 */
export function updateUserLayoutCommand(id: string, content: UserLayoutContent): Command<KeydistAssets> {
  return userLayoutsCommand('自作の配列を編集する', (layouts) => updateUserLayout(layouts, id, content));
}

/** 履歴に出す名前に使う、画面と同じ呼び方。 */
const FACE_LAYOUT_KIND_NAME = { kana: 'かな', alpha: 'ローマ字' } as const;

/** 面で定義する自作の配列（かなの種類・英字の種類）を新規作成する。保存できない誤りのある入力は拒否する。 */
export function createUserFaceLayoutCommand(generateId: () => string, content: FaceLayoutContent): Command<KeydistAssets> {
  return userLayoutsCommand(`自作の${FACE_LAYOUT_KIND_NAME[content.kind]}配列を作成する`, (layouts) =>
    createUserFaceLayout(layouts, generateId, content),
  );
}

/**
 * 面で定義する自作の配列の中身を書き換える。対象が存在しない、または中身が同じなら何もしない。
 * 面で定義する配列でない対象と、保存できない誤りのある入力は拒否する。
 */
export function updateUserFaceLayoutCommand(id: string, content: FaceLayoutContent): Command<KeydistAssets> {
  return userLayoutsCommand(`自作の${FACE_LAYOUT_KIND_NAME[content.kind]}配列を編集する`, (layouts) => updateUserFaceLayout(layouts, id, content));
}

/**
 * 自作のローマ字規則を削除する。存在しないidの削除は何もしない。
 * この規則を推奨に持つ自作の配列は書き換えない。配列の解決が、見つからない規則を
 * 推奨なし（全体の値の規則で打つ）として扱う。
 */
export function deleteUserRomajiRuleCommand(id: string): Command<KeydistAssets> {
  return (current) => {
    const next = current.userRomajiRules.filter((rule) => rule.id !== id);
    if (next.length === current.userRomajiRules.length) return { kind: 'no-op' };
    return { kind: 'applied', label: '自作のローマ字規則を削除する', changes: { userRomajiRules: next } };
  };
}

/** `userRomajiRules`だけに触れるコマンドの共通の骨組み。変化が無ければ（参照が同じなら）何もしない。 */
function userRomajiRulesCommand(label: string, compute: (rules: readonly UserRomajiRule[]) => readonly UserRomajiRule[]): Command<KeydistAssets> {
  return (current) => {
    const next = compute(current.userRomajiRules);
    if (next === current.userRomajiRules) return { kind: 'no-op' };
    return { kind: 'applied', label, changes: { userRomajiRules: next } };
  };
}

/** 自作のローマ字規則を新規作成する。差分を持たない、`base`だけの規則から始める。 */
export function createUserRomajiRuleCommand(generateId: () => string, name: string, base: RomajiBaseRuleId): Command<KeydistAssets> {
  return userRomajiRulesCommand('自作のローマ字規則を作成する', (rules) => createUserRomajiRule(rules, generateId, name, base));
}

/** 自作のローマ字規則を複製する。複製元が存在しない場合は何もしない。 */
export function duplicateUserRomajiRuleCommand(sourceId: string, generateId: () => string, name?: string): Command<KeydistAssets> {
  return userRomajiRulesCommand('自作のローマ字規則を複製する', (rules) => duplicateUserRomajiRule(rules, sourceId, generateId, name));
}

/** 自作のローマ字規則の名前を変更する。対象が存在しない、または既に同じ名前なら何もしない。 */
export function renameUserRomajiRuleCommand(id: string, name: string): Command<KeydistAssets> {
  return userRomajiRulesCommand('自作のローマ字規則の名前を変更する', (rules) => renameUserRomajiRule(rules, id, name));
}

/** 自作のローマ字規則の中身（基底のルール・差分・促音の生成）を書き換える。対象が存在しない、または中身が同じなら何もしない。 */
export function setUserRomajiRuleContentCommand(id: string, content: RomajiRuleContent): Command<KeydistAssets> {
  return userRomajiRulesCommand('自作のローマ字規則を編集する', (rules) => updateUserRomajiRule(rules, id, content));
}

/** `comboSets`だけに触れる書き込みの共通の骨組み。変化が無ければ（参照が同じなら）何もしない。 */
function comboSetsCommand(label: string, compute: (sets: readonly ComboSet[]) => readonly ComboSet[]): Command<KeydistAssets> {
  return (current) => {
    const next = compute(current.comboSets);
    if (next === current.comboSets) return { kind: 'no-op' };
    return { kind: 'applied', label, changes: { comboSets: next } };
  };
}

/**
 * コンボの組を削除する。存在しないidの削除は何もしない。
 * この組を選んでいるSetupは書き換えず、解決の側が組を重ねない扱いにする。元に戻せば、同じ参照が再び解決できる。
 */
export function deleteComboSetCommand(id: string): Command<KeydistAssets> {
  return comboSetsCommand('コンボの組を削除する', (sets) => deleteComboSet(sets, id));
}

/** コンボの組を新規作成する。コンボは持たず、基準の綴り（ローマ字規則のid）は作る時に決めて変えない。 */
export function createComboSetCommand(generateId: () => string, name: string, romajiRuleId: string): Command<KeydistAssets> {
  return comboSetsCommand('コンボの組を作成する', (sets) => createComboSet(sets, generateId, name, romajiRuleId));
}

/** コンボの組の名前を変更する。対象が存在しない、または既に同じ名前なら何もしない。 */
export function renameComboSetCommand(id: string, name: string): Command<KeydistAssets> {
  return comboSetsCommand('コンボの組の名前を変更する', (sets) => renameComboSet(sets, id, name));
}

/** コンボの組にコンボを1件足す。対象が存在しない、または同じコンボが既にあれば拒否する。 */
export function addComboCommand(id: string, entry: ComboSetEntry): Command<KeydistAssets> {
  return (current) => {
    const result = addComboToSet(current.comboSets, id, entry);
    if (!result.ok) return { kind: 'rejected', reason: result.problem };
    return { kind: 'applied', label: 'コンボを追加する', changes: { comboSets: result.sets } };
  };
}

/** コンボの組からコンボを1件外す。位置が範囲外なら何もしない。 */
export function removeComboCommand(id: string, index: number): Command<KeydistAssets> {
  return comboSetsCommand('コンボを削除する', (sets) => removeComboFromSet(sets, id, index));
}

/**
 * テキストの選択の持ち主。個別画面は全体で1つの選択（`standaloneTextSelection`）、Workspaceは
 * 自分の選択を持つ（`Workspace.text`）。コマンドの名前に持ち主を埋め込まず、引数として
 * 渡す形にしてある（持ち主が増えても、別名の関数一式を複製しない）。
 */
export type TextSelectionHolder = 'standalone' | { readonly workspaceId: string };

/** 持ち主が今持っている選択。Workspaceが（他タブでの削除等で）無ければ`undefined`。 */
export function textSelectionOf(assets: Readonly<KeydistAssets>, holder: TextSelectionHolder): TextSelectionState | undefined {
  return holder === 'standalone' ? assets.standaloneTextSelection : findWorkspace(assets.workspaces, holder.workspaceId)?.text;
}

/** 持ち主の選択を書き換える`changes`の断片。値が同じ参照なら、その資産は変わらない（`applyCommand`が判定する）。 */
function withTextSelectionOf(assets: Readonly<KeydistAssets>, holder: TextSelectionHolder, selection: TextSelectionState): Partial<KeydistAssets> {
  return holder === 'standalone'
    ? { standaloneTextSelection: selection }
    : { workspaces: withWorkspaceText(assets.workspaces, holder.workspaceId, selection) };
}

/**
 * `textLibrary`・持ち主の選択キーの両方に触れうるコマンドの共通の骨組み
 * （`setupLibraryCommand`と同じ形。この2資産はcopy-on-write・削除時のフォールバックで
 * 同時に書き換わることがあるペアなので、Setup本体とその上書きのように1つの`compute`へまとめる）。
 * `applyCommand`（`input/commands/history.ts`の`diffChanges`）が最終的に「実際に変わった
 * キーだけ」を履歴へ積むので、ここでは2キーとも無条件に`changes`へ含めてよい。
 */
function currentTextCommand(
  holder: TextSelectionHolder,
  label: string,
  compute: (current: { readonly library: TextLibrary; readonly selection: TextSelectionState }) => {
    readonly library: TextLibrary;
    readonly selection: TextSelectionState;
  },
): Command<KeydistAssets> {
  return (current) => {
    const selection = textSelectionOf(current, holder);
    // 持ち主のWorkspaceが（他タブでの削除等で）無ければ、何も書かない
    if (selection === undefined) return { kind: 'no-op' };
    const next = compute({ library: current.textLibrary, selection });
    if (next.library === current.textLibrary && next.selection === selection) {
      return { kind: 'no-op' };
    }
    return {
      kind: 'applied',
      label,
      changes: { textLibrary: next.library, ...withTextSelectionOf(current, holder, next.selection) },
    };
  };
}

/** `textLibrary`だけに触れるコマンドの共通の骨組み。`setupLibraryCommand`と同じ形。 */
function textLibraryCommand(label: string, compute: (library: TextLibrary) => TextLibrary): Command<KeydistAssets> {
  return (current) => {
    const next = compute(current.textLibrary);
    if (next === current.textLibrary) return { kind: 'no-op' };
    return { kind: 'applied', label, changes: { textLibrary: next } };
  };
}

/**
 * 新規の空テキストを作り、そのまま選択する。
 * 自動生成名（未指定なら「新しいテキスト」）が既に使われていれば連番を振る
 * （`uniqueAutoTextName`。自動生成名は見分けが付くようにする）。
 */
export function createTextCommand(holder: TextSelectionHolder, generateId: TextIdGenerator, name?: string): Command<KeydistAssets> {
  return currentTextCommand(holder, 'テキストを作成する', ({ library }) => {
    const uniqueName = uniqueAutoTextName(library, name ?? '新しいテキスト');
    const { library: nextLibrary, created } = appendCopiedUserText(library, generateId, { text: '', name: uniqueName });
    return { library: nextLibrary, selection: { ref: { kind: 'user', id: created.id } } };
  });
}

/**
 * 今選んでいるテキスト（組み込み・ユーザーテキストのどちらでもよい）を複製し、複製先を
 * 選択する。自動生成名（「元の名前」のコピー）が既に使われていれば連番を振る
 * （`createTextCommand`と同じ理由）。
 */
export function duplicateTextCommand(holder: TextSelectionHolder, generateId: TextIdGenerator, name?: string): Command<KeydistAssets> {
  return currentTextCommand(holder, 'テキストを複製する', ({ library, selection }) => {
    const resolved = resolveTextSelection(selection, library);
    const uniqueName = name ?? uniqueAutoTextName(library, `${resolved.name}のコピー`);
    const { library: nextLibrary, created } = appendCopiedUserText(
      library,
      generateId,
      {
        text: resolved.text,
        name: resolved.name,
        ...(resolved.languageOverride === undefined ? {} : { languageOverride: resolved.languageOverride }),
        readingCorrections: resolved.readingCorrections,
        wordReadingCorrections: resolved.wordReadingCorrections,
      },
      uniqueName,
    );
    return { library: nextLibrary, selection: { ref: { kind: 'user', id: created.id } } };
  });
}

/** ユーザーテキストの名前を付け直す。組み込みは対象外（`renameUserText`は該当idが無ければno-op）。 */
export function renameTextCommand(id: string, name: string): Command<KeydistAssets> {
  return textLibraryCommand('テキストの名前を変更する', (library) => renameUserText(library, id, name));
}

/**
 * ユーザーテキストを削除する。指定した持ち主の選択が消したテキストを指していた場合は
 * 既定の組み込みへフォールバックする（選択が指す実体が無くなった状態を残さないため）。
 */
export function deleteTextCommand(holder: TextSelectionHolder, id: string): Command<KeydistAssets> {
  return currentTextCommand(holder, 'テキストを削除する', ({ library, selection }) => {
    const nextLibrary = deleteUserText(library, id);
    if (nextLibrary === library) return { library, selection };
    const nextSelection = selection.ref.kind === 'user' && selection.ref.id === id ? { ref: DEFAULT_TEXT_REF } : selection;
    return { library: nextLibrary, selection: nextSelection };
  });
}

/**
 * 指定した持ち主の選択を切り替える。存在しない参照（削除済み・不正なid）は何もしない
 * （他のコマンドと同じ「存在しない対象は無視する」方針）。
 */
export function selectTextCommand(holder: TextSelectionHolder, ref: TextRef): Command<KeydistAssets> {
  return (current) => {
    const selection = textSelectionOf(current, holder);
    if (selection === undefined) return { kind: 'no-op' };
    if (ref.kind === 'user' && !current.textLibrary.texts.some((text) => text.id === ref.id)) {
      return { kind: 'no-op' };
    }
    if (ref.kind === 'builtin' && builtinTextById(ref.id) === undefined) {
      return { kind: 'no-op' };
    }
    const next = withTextSelection(selection, ref);
    // 開いたコピーの「新しい」印はここで外す
    const nextLibrary = ref.kind === 'user' ? markUserTextsSeen(current.textLibrary, [ref.id]) : current.textLibrary;
    if (next === selection && nextLibrary === current.textLibrary) return { kind: 'no-op' };
    return {
      kind: 'applied',
      label: 'テキストを選ぶ',
      changes:
        nextLibrary === current.textLibrary
          ? withTextSelectionOf(current, holder, next)
          : { ...withTextSelectionOf(current, holder, next), textLibrary: nextLibrary },
    };
  };
}

/**
 * 「新しい」印を外す（一覧を見た時）。印の無い・存在しないidだけなら何もしない。
 * 履歴には積まない（`CommandOutcome`の`quiet`）。
 */
export function markTextsSeenCommand(ids: readonly string[]): Command<KeydistAssets> {
  return (current) => {
    if (markUserTextsSeen(current.textLibrary, ids) === current.textLibrary) return { kind: 'no-op' };
    // 印を外しただけでUndoの履歴を増やさない（「元に戻す」が編集でなく印を戻してしまうため）。
    // 履歴の中の本文の写しからも同じ印を外し、Undoで印が戻らないようにする
    return {
      kind: 'quiet',
      label: 'テキストを確認済みにする',
      transforms: { textLibrary: (library) => markUserTextsSeen(library, ids) },
    };
  };
}

/**
 * テキストの本文を書き換える。呼び出し側（`hosts/shared/TextChip.tsx`）は**打鍵の瞬間の対象**（`ref`）を
 * 渡す。「適用時点の選択」を読み直す実装ではなく、これを明示的に運ぶのが肝心
 * （競合の再現: 同じユーザーテキストをタブA・Bで選択中、
 * タブBが入力→debounce待ちの間（既定400ms）にタブAが別のテキストへ選択を切り替えると、
 * その切り替えはタブ間同期でタブBの`assetsRef`にも先に届く。debounce完了時に「今の選択」を
 * 読み直す実装だと、そこはもうタブAが切り替えた後の選択になっており、タブBが打っていた
 * 内容が無関係な別テキストへ書き込まれてしまう。21回中3回この事故が再現した）。
 *
 * - `ref`がユーザーテキストを指す: そのidが今も手持ちにあれば、選択がどこを向いていようと
 *   構わずそのテキストをその場で編集する（上の事故そのものへの対策）。idが手持ちから
 *   消えていれば（他タブでの削除等）何もしない
 * - `ref`が組み込みを指す: copy-on-writeで自作テキストを作る。選択を新しいテキストへ
 *   移すのは、指定した持ち主の選択が今もその組み込みを指している時だけ。選択が既に他へ
 *   移っていれば（他タブが同じ組み込みを先にcopy-on-writeした等）選択は動かさず、打った
 *   内容を自作テキストとして残すだけにする。何もしないと、2タブが同じ組み込みを同時に
 *   書き換えた時に後のタブの入力が消える
 */
export function setTextContentCommand(holder: TextSelectionHolder, ref: TextRef, text: string, generateId: TextIdGenerator): Command<KeydistAssets> {
  return (current) => {
    const library = current.textLibrary;

    if (ref.kind === 'user') {
      const target = library.texts.find((entry) => entry.id === ref.id);
      if (target === undefined) return { kind: 'no-op' };
      const nextLibrary = editUserTextContent(library, ref.id, text);
      if (nextLibrary === library) return { kind: 'no-op' };
      return { kind: 'applied', label: 'テキストを変更する', changes: { textLibrary: nextLibrary } };
    }

    // 生の選択ではなく解決後の参照と比べる。選択が消えた自作テキストを指していて既定の
    // 組み込みへ戻って表示されている間も、その組み込みへの編集として複製を作るため
    // （生の参照と比べると一致せず、打った内容が全部捨てられる）
    const selection = textSelectionOf(current, holder);
    if (selection === undefined) return { kind: 'no-op' };
    const resolvedRef = resolveTextSelection(selection, library).ref;
    const builtin = builtinTextById(ref.id);
    if (builtin === undefined || builtin.text === text) return { kind: 'no-op' };

    const name = uniqueAutoTextName(library, deriveEditedTextName(builtin.name));
    const notSelected = resolvedRef.kind !== 'builtin' || resolvedRef.id !== ref.id;
    // 選ばれないコピーは、打った本人の画面から本文が消えたように見える。文脈バーのチップに
    // 印を付けて知らせるため、まだ見ていない印を付けて残す
    // 組み込みのテキストに保存した読みの修正は、写した先にも持たせる（編集の前後で読みが変わらないように）。
    // 編集で現れなくなった表記の直しは、数値に使われない
    // 語ごとの直しは、指定（表記・順番・前後の文字）をそのまま写し、編集した本文に当て直す。見つからない直しは、写した先でも見つからない直しとして残る
    const readingCorrections = library.builtinReadingCorrections?.[ref.id];
    const wordReadingCorrections = library.builtinWordReadingCorrections?.[ref.id];
    const copySource = {
      text,
      name,
      ...(readingCorrections === undefined ? {} : { readingCorrections }),
      ...(wordReadingCorrections === undefined ? {} : { wordReadingCorrections }),
    };
    const { library: nextLibrary, created } = appendCopiedUserText(library, generateId, notSelected ? { ...copySource, unseen: true } : copySource);
    if (notSelected) {
      return { kind: 'applied', label: 'テキストを変更する', changes: { textLibrary: nextLibrary } };
    }
    const nextSelection: TextSelectionState = { ref: { kind: 'user', id: created.id } };
    return {
      kind: 'applied',
      label: 'テキストを変更する',
      changes: { textLibrary: nextLibrary, ...withTextSelectionOf(current, holder, nextSelection) },
    };
  };
}

/**
 * テキストの表記の読みを直す。`reading`がundefinedなら、その表記の直しを消して辞書の読みに戻す。
 * `ref`は操作の瞬間に見ていたテキストを指す（選択を読み直さない）。自作のテキストはその資産に、
 * 組み込みのテキストは本文を写さずに、組み込みのテキストのidに紐づけて直しだけを保存する。
 */
export function setReadingCorrectionCommand(ref: TextRef, surface: string, reading: string | undefined): Command<KeydistAssets> {
  return textLibraryCommand('読みを直す', (library) => setTextReadingCorrection(library, ref, surface, reading));
}

/**
 * テキストの中の1つの語の読みを直す。`remove`の語の指定の直しをすべて消し、`add`があれば足す（同じ指定の直しは置き換える）。
 * 語の読みを直す・直しを消す・見つからない直しを付け直す・見つからない直しを消す、のどれもこの1つのコマンドで行う。
 * `ref`は操作の瞬間に見ていたテキストを指す。保存先は`setReadingCorrectionCommand`と同じ。
 */
export function setWordReadingCorrectionCommand(
  ref: TextRef,
  remove: readonly WordAnchor[],
  add: WordReadingCorrection | undefined,
): Command<KeydistAssets> {
  return textLibraryCommand('語の読みを直す', (library) => setTextWordReadingCorrection(library, ref, remove, add));
}

/**
 * 指定した持ち主が今使っているテキストの言語判定を手動で上書きする。`undefined`で
 * 自動判定へ戻す。組み込みは言語が固定なので、選択が組み込みを指している間は何もしない
 * （`resolveTextSelection`の`isBuiltin`参照。built-inにはそもそも上書きの入れ物が無い）。
 * ボタン操作による即時反映（debounceを挟まない）なので、`setTextContentCommand`と違い
 * 適用時点の選択を読んでよい（打鍵からの遅延が競合を生む余地が無いため）。
 */
export function setTextLanguageOverrideCommand(holder: TextSelectionHolder, override: TextLanguage | undefined): Command<KeydistAssets> {
  return currentTextCommand(holder, '言語判定を変更する', ({ library, selection }) => {
    const resolved = resolveTextSelection(selection, library);
    if (resolved.isBuiltin) return { library, selection };
    return { library: setUserTextLanguageOverride(library, resolved.ref.id, override), selection };
  });
}

/**
 * 1 Analyzerぶんの解析設定を書き換える。
 * `options`は呼び出し側（`hosts/standalone`）が対象Analyzerの`Options`型で組み立てた値を
 * そのまま渡す（`engine`は個別Analyzerの型を知らないので`unknown`として受け取る。
 * `standalone-analyzer-options.ts`冒頭コメント参照）。
 */
export function setStandaloneAnalyzerOptionsCommand(analyzerId: string, options: unknown): Command<KeydistAssets> {
  return (current) => {
    const next = withStandaloneAnalyzerOptions(current.standaloneAnalyzerOptions, analyzerId, options);
    if (next === current.standaloneAnalyzerOptions) return { kind: 'no-op' };
    return {
      kind: 'applied',
      label: `解析設定を変更する: ${analyzerId}`,
      changes: { standaloneAnalyzerOptions: next },
    };
  };
}

/**
 * Multiの集合（`multiTargetSelection`）だけに触れるコマンドの共通の骨組み。`compute`は今の
 * 集合を受け取り、次の集合を返す（不変条件の保証は`compute`側が呼ぶ
 * `withMultiTargets`/`withMultiBaseline`が持つ。`multi-target-selection.ts`のコメント参照）。
 */
function multiTargetSelectionCommand(label: string, compute: (current: MultiTargetSelection) => MultiTargetSelection): Command<KeydistAssets> {
  return (current) => {
    const next = compute(current.multiTargetSelection);
    if (next === current.multiTargetSelection) return { kind: 'no-op' };
    return { kind: 'applied', label, changes: { multiTargetSelection: next } };
  };
}

/**
 * Multiの集合の選んだ対象を丸ごと差し替える。追加・削除のどちらも
 * この1本のコマンドを通す（`targets`は加えた順。表示の並びはホストが一覧の順に並べ直す。基準の記録は
 * 触らない。外した対象は効く基準から外れるだけで、付け直すと戻る。`effectiveMultiBaseline`）。
 */
export function setMultiTargetsCommand(targets: readonly AnalysisTarget[]): Command<KeydistAssets> {
  return multiTargetSelectionCommand('対象の集合を変更する', (current) => withMultiTargets(current, targets));
}

/**
 * Multiの集合の基準を差し替える。`undefined`で「基準なし」にする（比較表が使う。
 * N感度など基準の概念を持たないAnalyzerは呼ばない）。
 *
 * Singleの対象がまだ選ばれていなければ、同じコマンドでSingleにも基準を書く。1コマンド・1履歴なので、Undoで基準とSingleが一緒に戻る。Singleに値が
 * 入った後は基準を変えてもSingleは変わらない（連動させない）。
 */
export function setMultiBaselineCommand(baseline: AnalysisTarget | undefined): Command<KeydistAssets> {
  return (current) => {
    const next = withMultiBaseline(current.multiTargetSelection, baseline);
    if (next === current.multiTargetSelection) return { kind: 'no-op' };
    const fillSingle = baseline !== undefined && current.singleTargetSelection.target === undefined;
    return {
      kind: 'applied',
      label: '基準を変更する',
      changes: fillSingle
        ? { multiTargetSelection: next, singleTargetSelection: withSingleTarget(current.singleTargetSelection, baseline) }
        : { multiTargetSelection: next },
    };
  };
}

/**
 * 共有リンクで受け取った集合を、選んだ対象と基準ごと1つの操作で書く。
 * 1コマンド・1履歴なので、Undo 1回で受け取る前の集合へ戻る。基準を選ぶ操作
 * （`setMultiBaselineCommand`）と違い、Singleの対象は書かない（リンクが運ぶのはMultiの集合だけ）。
 * `baseline`が`undefined`なら基準の記録も消す（リンクが基準を運ばないなら「基準なし」で開く）。
 */
export function setMultiSelectionCommand(targets: readonly AnalysisTarget[], baseline: AnalysisTarget | undefined): Command<KeydistAssets> {
  return multiTargetSelectionCommand('共有された対象の集合を取り込む', (current) => withMultiBaseline(withMultiTargets(current, targets), baseline));
}

/**
 * トップで選んだ配列を、Singleの対象にし、Multiの組の1つとしても入れる。
 * Multiにすでにあれば重複させず、並びも動かさない（`withMultiTargets`が畳む）。
 * 1コマンド・1履歴なので、Undo 1回でSingleとMultiが一緒に戻る。どちらか一方だけが
 * すでに揃っていても、もう一方は書く。両方が揃っていれば何もしない。
 */
export function setTargetForSingleAndMultiCommand(target: AnalysisTarget): Command<KeydistAssets> {
  return (current) => {
    const multi = withMultiTargets(current.multiTargetSelection, [...current.multiTargetSelection.targets, target]);
    const single = withSingleTarget(current.singleTargetSelection, target);
    if (multi === current.multiTargetSelection && single === current.singleTargetSelection) return { kind: 'no-op' };
    return {
      kind: 'applied',
      label: '対象を選ぶ',
      changes: { multiTargetSelection: multi, singleTargetSelection: single },
    };
  };
}

/** Singleの対象を差し替える。 */
export function setSingleTargetCommand(target: AnalysisTarget): Command<KeydistAssets> {
  return (current) => {
    const next = withSingleTarget(current.singleTargetSelection, target);
    if (next === current.singleTargetSelection) return { kind: 'no-op' };
    return { kind: 'applied', label: '対象を選ぶ', changes: { singleTargetSelection: next } };
  };
}

/**
 * 個人速度を保存する。`undefined`なら破棄して「個人速度無し」に戻す。
 * 測定の結果の保存・保存値の編集・全破棄のどれも、この1つのコマンドで書く。
 */
export function setPersonalSpeedCommand(calibration: PlaybackCalibration | undefined): Command<KeydistAssets> {
  return (current) => {
    if (current.personalSpeed.calibration === calibration) return { kind: 'no-op' };
    return {
      kind: 'applied',
      label: calibration === undefined ? '個人速度を削除する' : '個人速度を保存する',
      changes: { personalSpeed: { calibration } },
    };
  };
}

/**
 * 打鍵の記録を足す。同じidの記録が既にあれば拒否する。
 */
export function addKeystrokeRecordCommand(record: KeystrokeRecord): Command<KeydistAssets> {
  return (current) => {
    if (current.keystrokeRecords.some((candidate) => candidate.id === record.id)) return { kind: 'rejected', reason: '同じidの記録があります' };
    return { kind: 'applied', label: '打鍵の記録を保存する', changes: { keystrokeRecords: [...current.keystrokeRecords, record] } };
  };
}

/** 打鍵の記録を取り込む。idが手持ちと重なる記録は取り込まない。 */
export function importKeystrokeRecordsCommand(records: readonly KeystrokeRecord[]): Command<KeydistAssets> {
  return (current) => {
    const known = new Set(current.keystrokeRecords.map((record) => record.id));
    const added = records.filter((record) => !known.has(record.id));
    if (added.length === 0) return { kind: 'no-op' };
    return { kind: 'applied', label: '打鍵の記録を読み込む', changes: { keystrokeRecords: [...current.keystrokeRecords, ...added] } };
  };
}

/** 打鍵の記録を1件削除する。存在しないidの削除は何もしない。 */
export function deleteKeystrokeRecordCommand(id: string): Command<KeydistAssets> {
  return (current) => {
    const next = current.keystrokeRecords.filter((record) => record.id !== id);
    if (next.length === current.keystrokeRecords.length) return { kind: 'no-op' };
    return { kind: 'applied', label: '打鍵の記録を削除する', changes: { keystrokeRecords: next } };
  };
}
