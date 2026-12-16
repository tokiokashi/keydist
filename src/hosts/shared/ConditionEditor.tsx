import { useState, type ReactNode } from 'react';
import { MISSING_FINGER_ASSIGNMENT_NAME, MISSING_ROMAJI_RULE_NAME, MISSING_SHAPE_NAME } from '#input/setup/index.ts';
import type { Command } from '#input/commands/index.ts';
import type { FingerAssignment, PhysicalShape } from '#input/shapes/geometry.ts';
import { groupShapes } from '#input/shapes/shape-groups.ts';
import type { ChainInterpretation } from '#interpretation/structure/chain.ts';
import type { ArpeggioInterpretation } from '#interpretation/structure/arpeggio.ts';
import { DEFAULT_TRIGGER_ACTIVATION_GROUPINGS } from '#input/semantics/index.ts';
import { ROMAJI_RULES, type UserRomajiRule } from '#input/romaji/rules.ts';
import type { KeydistAssets } from '#engine/commands.ts';
import type { PresetIdGenerator, PresetLibrary } from '#input/presets/index.ts';
import { FINGER_ASSIGNMENT_REGISTRY, defaultFingerAssignmentId } from '#engine/finger-assignment.ts';
import { DEFAULT_SHAPE_ID, type SettingsCascadeOverrides, type SettingsItemId, type SettingsValueMap } from '#engine/settings-items.ts';
import {
  CheckboxOptionField,
  OptionField,
  SegmentedOptionField,
  SelectOptionField,
  type OptionBinding,
  type OptionChoice,
} from '#ui/primitives/option-fields.tsx';
import {
  ACTION_EXCEPTION_CLASSES,
  actionCountModeOf,
  canEditAtLayout,
  canEditAtSetup,
  canPromoteLayoutValue,
  classGroupingOf,
  canEditAtWorkspace,
  globalOverrideOf,
  layoutOverrideOf,
  promoteToGlobalCommand,
  promoteWorkspaceToGlobalCommand,
  setGlobalCommand,
  setLayoutCommand,
  setSetupConditionCommand,
  setupOverrideOf,
  setWorkspaceCommand,
  staticDefaultOf,
  workspaceOverrideOf,
  withActionCountMode,
  withClassGrouping,
  type ActionCountMode,
  type GlobalEditableId,
} from './condition-edit.ts';
import { ACTION_COUNT_TEXT, conditionDiagnosticText, conditionItemLabel, THUMB_TEXT, type ConditionSummaryRow } from './condition-summary.ts';
import { InfoButton } from '#ui/primitives/info-button.tsx';
import { PaneMenu, type PaneMenuItem } from './PaneHeaderParts.tsx';
import './condition-editor.css';

/**
 * 条件のモーダルの中身。条件を、項目ごとの行で編集する。開いた時の編集先は、単体ページでは全体（グローバル）、
 * Workspaceのペインではそのレベル（Workspaceの中で変えた値は、そのWorkspaceだけに入る）。
 * 行ごとに、全体・Workspace（Workspaceのペインだけ）・「この配列だけ別に」（対象が配列、Setupなら、その配列の時）へ
 * 編集先を切り替えられる（docs/architecture.md「条件の編集とURL」）。
 *
 * 行に出す値は、編集しているレベルの値（上書きが無ければ継承する値。全体なら既定値）で、この画面で効いている値とは限らない。
 * 強いレベル（配列・Setupなど）の上書きが勝っている時は、行の札（出どころ）と理由で分かるようにする。
 * 書き込みは`dispatch`のコマンドだけ（`condition-edit.ts`）。
 */
export interface ConditionEditorContext {
  readonly overrides: SettingsCascadeOverrides;
  readonly dispatch: (command: Command<KeydistAssets>) => void;
  /** 既定の物理配列に選べるもの。 */
  readonly shapes: ReadonlyMap<string, PhysicalShape>;
  /** 自作の指の割り当て（組み込みの2つに足して選べる）。 */
  readonly customFingerAssignments?: ReadonlyMap<string, FingerAssignment> | undefined;
  /** 自作のローマ字規則（組み込みに足して選べる）。 */
  readonly customRomajiRules?: readonly UserRomajiRule[] | undefined;
  /**
   * 配列のレベルへ書く先。対象が配列、またはSetupの時に渡す（Setupなら、その配列）。
   * 複数の対象を持つペインは渡さない（行が全体とWorkspaceのレベルだけになる）。
   */
  readonly layout?: { readonly id: string; readonly name: string };
  /**
   * Workspaceのレベルへ書く先。Workspaceのペインだけが渡す（渡すと、行はWorkspaceのレベルで開く）。
   * 単体ページは渡さない（Workspaceのレベルを持たず、全体のレベルで開く）。
   */
  readonly workspace?: { readonly id: string };
  /**
   * Setupのレベルだけを編集する時に渡す（Setupの編集画面）。渡すと、行の編集先はこのSetupのレベルに固定され、
   * 全体・Workspace・配列への切り替えは出ない。継承する値は、行の`setupBase`（Setupのレベルの手前までの値）。
   * `layoutId`は、継承する値が配列の値のとき、戻す先をそう呼ぶために使う。
   */
  readonly setup?: { readonly id: string; readonly layoutId: string };
  /**
   * 編集先を全体・Workspace・配列のどれか1つに固定する時に渡す（データ・設定の管理の条件の表）。`setup`と同じく、
   * 行の編集先は固定のレベルだけで、他のレベルへの切り替えも全体へ移す操作も出ない。そのレベルに置けない項目の行は出さない。
   * `'workspace'`は`workspace`、`'layout'`は`layout`も渡す。継承する値は`'layout'`なら行の`layoutBase`、
   * `'workspace'`なら全体の値。
   */
  readonly fixedScope?: 'global' | 'workspace' | 'layout';
  /** 同じ項目を他の適用範囲でも上書きしている行の、その旨の文。条件の表が渡す。 */
  readonly otherScopeNotes?: ReadonlyMap<SettingsItemId, string>;
  /**
   * 対象にSetupを含むペインが渡す、そのSetup。モーダルに、Setupごとに編集画面を開くリンクを出す
   * （Setupのレベルの条件はそこで変える。このモーダルは書かない）。`name`は複数のSetupを区別する表示名で、
   * 単一対象のペインは省く（リンクの文言は「このSetup」になる）。
   */
  readonly openSetups?: readonly { readonly id: string; readonly name?: string }[];
  /** 全体で変えても画面が変わらない行の理由（`overrideWinsNotices`）。 */
  readonly notices?: ReadonlyMap<SettingsItemId, string>;
  /** Workspaceのレベルを変えても画面が変わらない行の理由（`overrideWinsNotices`の`'Workspace'`）。 */
  readonly workspaceNotices?: ReadonlyMap<SettingsItemId, string>;
  /** このペインが自分で動かす項目（N感度の先読みN）。全体の値として編集させない。 */
  readonly hiddenIds?: readonly SettingsItemId[];
  /** 保存したプリセット。モーダル上部のプリセットの節が読む。 */
  readonly presetLibrary: PresetLibrary<SettingsValueMap>;
  /** プリセットの新しいidの発行（純粋層は乱数を持たないので、`app`が注入する）。 */
  readonly generatePresetId: PresetIdGenerator;
  /**
   * 直前の操作を元に戻す（文脈バーの元に戻すと同じもの）。モーダルは背後を操作できなくするので、
   * プリセットの適用・削除の直後に、モーダルの中から戻せるようにするために渡す。
   */
  readonly undo: () => void;
}

export interface ConditionEditorProps {
  readonly editor: ConditionEditorContext;
  /** この画面で効いている条件（出どころ・効くか・診断）。行の札と注記に使う。 */
  readonly rows: readonly ConditionSummaryRow[];
}

/** 行の編集先。 */
type EditScope = 'workspace' | 'global' | 'layout' | 'setup';

/** 編集先の名前。ボタンには出さず、開いたメニューの見出しと読み上げ名に使う。 */
const SCOPE_TEXT: Readonly<Record<EditScope, string>> = {
  workspace: 'Workspace',
  global: '全体',
  layout: 'この配列',
  setup: 'このSetup',
};

const CENTER_SHIFT_THUMB_CHOICES = [
  { value: 'right', label: THUMB_TEXT.right },
  { value: 'left', label: THUMB_TEXT.left },
  { value: 'opposite', label: THUMB_TEXT.opposite },
] as const;

const SPACE_THUMB_CHOICES = [
  { value: 'right', label: THUMB_TEXT.right },
  { value: 'left', label: THUMB_TEXT.left },
] as const;

const ON_OFF = [
  { value: 'on', label: 'ON' },
  { value: 'off', label: 'OFF' },
] as const;

export function ConditionEditor({ editor, rows }: ConditionEditorProps) {
  const { overrides, dispatch, layout, workspace, setup } = editor;
  const rowOf = (id: SettingsItemId) => rows.find((row) => row.id === id);

  // 行ごとに、いま編集しているレベル。選ばなければ開いた時の既定（Workspaceのペインは Workspace、単体ページは全体）。
  // 強いレベルの値が勝っている行も、開いた時は既定のレベルの値と、勝つ理由を見せる。
  const [chosenScope, setChosenScope] = useState<ReadonlyMap<SettingsItemId, EditScope>>(new Map());
  const layoutEditable = (id: SettingsItemId) => layout !== undefined && canEditAtLayout(id) && !editor.hiddenIds?.includes(id);
  const defaultScopeOf = (id: SettingsItemId): EditScope => (workspace !== undefined && canEditAtWorkspace(id) ? 'workspace' : 'global');
  const setupEditable = (id: SettingsItemId) => setup !== undefined && canEditAtSetup(id) && !editor.hiddenIds?.includes(id);
  const fixedScope = editor.fixedScope;
  /** 行を出さない項目。固定したレベルに置けない項目も含む。 */
  const hidden = (id: SettingsItemId) =>
    editor.hiddenIds?.includes(id) === true ||
    (setup !== undefined && !canEditAtSetup(id)) ||
    (fixedScope === 'layout' && !canEditAtLayout(id)) ||
    (fixedScope === 'workspace' && !canEditAtWorkspace(id));
  const scopeOf = (id: SettingsItemId): EditScope => {
    if (setup !== undefined) return setupEditable(id) ? 'setup' : 'global';
    if (fixedScope === 'layout') return layout !== undefined && canEditAtLayout(id) ? 'layout' : 'global';
    if (fixedScope === 'workspace') return workspace !== undefined && canEditAtWorkspace(id) ? 'workspace' : 'global';
    if (fixedScope === 'global') return 'global';
    const chosen = chosenScope.get(id) ?? defaultScopeOf(id);
    if (chosen === 'layout') return layoutEditable(id) ? 'layout' : defaultScopeOf(id);
    if (chosen === 'workspace') return workspace !== undefined && canEditAtWorkspace(id) ? 'workspace' : 'global';
    return 'global';
  };
  const chooseScope = (id: SettingsItemId, scope: EditScope) => setChosenScope((current) => new Map(current).set(id, scope));

  /** 既定と違う値を、いま編集しているレベルで持っているか。行の左線に使う。 */
  const changed = (id: GlobalEditableId) => {
    const scope = scopeOf(id);
    if (setup !== undefined && scope === 'setup') return setupOverrideOf(overrides, setup.id, id) !== undefined;
    if (layout !== undefined && scope === 'layout') return layoutOverrideOf(overrides, layout.id, id) !== undefined;
    if (scope === 'workspace') return workspaceOverrideOf(overrides, id) !== undefined;
    return globalOverrideOf(overrides, id) !== undefined;
  };

  /**
   * 行の入力と結ぶ。編集しているレベルが配列なら、値は配列の上書き（無ければ継承する値）で、
   * 継承する値と同じ値へ戻せば配列の上書きが消える。全体なら全体の上書き（無ければ既定値）。
   */
  function scoped<K extends GlobalEditableId>(
    id: K,
    globalValue: SettingsValueMap[K],
    globalDefault: SettingsValueMap[K],
  ): OptionBinding<SettingsValueMap[K]> {
    const scope = scopeOf(id);
    if (setup !== undefined && scope === 'setup') {
      const row = rowOf(id);
      const inherited = (row?.setupBase ?? globalValue) as SettingsValueMap[K];
      // 継承する値が配列のレベルの値・配列の推奨の時は、戻す先をそう呼ぶ（全体の値へ戻すと言うと事実と合わない）
      const layoutValue = layoutOverrideOf(overrides, setup.layoutId, id);
      const fromLayout = layoutValue !== undefined && JSON.stringify(layoutValue) === JSON.stringify(inherited);
      return {
        value: setupOverrideOf(overrides, setup.id, id) ?? inherited,
        defaultValue: inherited,
        resetTarget: fromLayout ? '配列の値' : row?.hasLayoutRecommendation === true ? '推奨' : '全体の値',
        onChange: (next) => dispatch(setSetupConditionCommand(setup.id, id, next, inherited)),
      };
    }
    if (layout !== undefined && scope === 'layout') {
      const row = rowOf(id);
      const inherited = (row === undefined ? globalValue : row.layoutBase) as SettingsValueMap[K];
      // 継承する値がWorkspaceの値の時は、戻す先をそう呼ぶ（全体の値へ戻すと言うと事実と合わない）
      const workspaceValue = workspaceOverrideOf(overrides, id);
      const fromWorkspace = workspaceValue !== undefined && JSON.stringify(workspaceValue) === JSON.stringify(inherited);
      return {
        value: layoutOverrideOf(overrides, layout.id, id) ?? inherited,
        defaultValue: inherited,
        resetTarget: row?.hasLayoutRecommendation === true ? '推奨' : fromWorkspace ? 'Workspaceの値' : '全体の値',
        onChange: (next) => dispatch(setLayoutCommand(layout.id, id, next, inherited)),
      };
    }
    if (workspace !== undefined && scope === 'workspace') {
      return {
        value: workspaceOverrideOf(overrides, id) ?? globalValue,
        defaultValue: globalValue,
        resetTarget: '全体の値',
        onChange: (next) => dispatch(setWorkspaceCommand(workspace.id, id, next, globalValue)),
      };
    }
    return {
      value: globalValue,
      defaultValue: globalDefault,
      onChange: (next) => dispatch(setGlobalCommand(id, next, globalDefault)),
    };
  }

  function bind<K extends Exclude<GlobalEditableId, 'fingerAssignmentId'>>(id: K): OptionBinding<SettingsValueMap[K]> {
    const defaultValue = staticDefaultOf(id);
    return scoped(id, globalOverrideOf(overrides, id) ?? defaultValue, defaultValue);
  }

  const boolBinding = (id: 'sfbHomeCost' | 'keepSymbols' | 'keepAlphanumerics'): OptionBinding<'on' | 'off'> => {
    const inner = bind(id);
    return {
      value: inner.value ? 'on' : 'off',
      defaultValue: inner.defaultValue ? 'on' : 'off',
      ...(inner.resetTarget === undefined ? {} : { resetTarget: inner.resetTarget }),
      onChange: (next) => inner.onChange(next === 'on'),
    };
  };

  /**
   * 行の編集先（Workspace・全体・配列）の切り替え。札の横に置く1つのメニューにまとめる。ボタンは⋯だけにして
   * （書き先の名前の長さで1列に収まらなくなるため）、いま編集しているレベルは開いたメニューの見出しと
   * 読み上げ名が持つ。
   */
  const scopeMenu = (id: GlobalEditableId, label: string, notApplicable: boolean) => {
    if (setup !== undefined || fixedScope !== undefined) return null;
    const scope = scopeOf(id);
    const canWorkspace = workspace !== undefined && canEditAtWorkspace(id);
    const canLayout = layoutEditable(id) && !notApplicable;
    const items: PaneMenuItem[] = [];
    if (scope === 'layout' && layout !== undefined) {
      if (canPromoteLayoutValue(layoutOverrideOf(overrides, layout.id, id), rowOf(id)?.promotedBase)) {
        items.push({
          id: 'promote',
          label: '全体へ移す',
          description: `「${layout.name}」の値を全体の値にして、この配列だけの値は消します`,
          onSelect: () => {
            dispatch(promoteToGlobalCommand(layout.id, id, globalDefaultOf(id) as never));
            chooseScope(id, 'global');
          },
        });
      }
    }
    if (scope === 'workspace' && workspace !== undefined && workspaceOverrideOf(overrides, id) !== undefined) {
      // Workspaceのレベルは全体のすぐ上なので、移してもこのWorkspaceの画面の値は変わらない。
      // 変わるのは、単体ページと、Workspaceの値を持たない他のWorkspace。
      items.push({
        id: 'promote-workspace',
        label: '全体へ移す',
        description: 'Workspaceの値を全体の値にして、Workspaceだけの値は消します。他の画面にも反映されます',
        onSelect: () => {
          dispatch(promoteWorkspaceToGlobalCommand(workspace.id, id, globalDefaultOf(id) as never));
          chooseScope(id, 'global');
        },
      });
    }
    if (scope !== 'workspace' && canWorkspace) {
      items.push({ id: 'workspace', label: 'Workspaceを編集', onSelect: () => chooseScope(id, 'workspace') });
    }
    if (scope !== 'global') items.push({ id: 'global', label: '全体を編集', onSelect: () => chooseScope(id, 'global') });
    if (scope !== 'layout' && canLayout && layout !== undefined) {
      const hasOverride = layoutOverrideOf(overrides, layout.id, id) !== undefined;
      items.push({
        id: 'layout',
        label: hasOverride ? 'この配列の値を編集' : 'この配列だけ別に',
        onSelect: () => chooseScope(id, 'layout'),
      });
    }
    if (items.length === 0) return null;
    const text = SCOPE_TEXT[scope];
    return (
      <PaneMenu
        paneName={label}
        label={`${label}の編集先: ${text}`}
        title={
          scope === 'layout'
            ? `「${layout?.name ?? 'この配列'}」の値を編集しています`
            : scope === 'workspace'
              ? 'このWorkspaceの値を編集しています'
              : '全体の値を編集しています'
        }
        caption={`編集中: ${text}`}
        align="start"
        className="condition-scope-menu"
        data={{ 'data-condition-scope': scope }}
        items={items}
      />
    );
  };

  /** 行の外枠。左線（全体で変えた行）・効かない行・下のレベルが勝つ理由をここで共通に持つ。 */
  const row = (id: GlobalEditableId, content: (badge: ReactNode) => ReactNode) => {
    if (hidden(id)) return null;
    const summary = rowOf(id);
    const notApplicable = summary !== undefined && !summary.applicable;
    const diagnostics = (summary?.diagnostics ?? [])
      .map((diagnostic) => (summary === undefined ? undefined : conditionDiagnosticText(summary, diagnostic)))
      .filter((text): text is string => text !== undefined);
    // 配列の値を編集している行では、配列の値が勝つ理由は要らない（いま見ているのがその値）。
    const scope = scopeOf(id);
    const notice = scope === 'layout' || scope === 'setup' ? undefined : (scope === 'workspace' ? editor.workspaceNotices : editor.notices)?.get(id);
    return (
      <div key={id} className="condition-row" data-item={id} data-changed={changed(id) || undefined} data-not-applicable={notApplicable || undefined}>
        {content(
          <>
            <OriginBadge id={id} row={summary} changedHere={changed(id) || summary?.origin.kind === 'global'} />
            {scopeMenu(id, summary?.label ?? conditionItemLabel(id) ?? id, notApplicable)}
          </>,
        )}
        {notApplicable ? (
          <p className="condition-row-flag">
            {summary?.inapplicableBecause === 'text' ? 'このテキストでは数値が変わりません' : 'この配列・Setupでは数値が変わりません'}
          </p>
        ) : null}
        {notice === undefined ? null : (
          <p className="condition-row-notice" data-condition-notice="true">
            {notice}
          </p>
        )}
        {editor.otherScopeNotes?.get(id) === undefined ? null : (
          <p className="condition-row-others" data-condition-others="true">
            {editor.otherScopeNotes.get(id)}
          </p>
        )}
        {diagnostics.map((text, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: 診断の文を毎回作り直す表示だけの一覧で、同じ文が並びうる
          <p key={index} className="condition-row-diagnostic">
            {text}
          </p>
        ))}
      </div>
    );
  };

  const shapeChoices: OptionChoice<string>[] = groupShapes(editor.shapes.values()).flatMap((group) =>
    group.shapes.map((shape) => ({ value: shape.id, label: shape.name, group: group.label })),
  );
  const shapeBinding = bind('defaultShapeId');
  if (!editor.shapes.has(shapeBinding.value)) {
    // 選ばれているidが手持ちに無い時も、実際の状態をそのまま見せる。
    shapeChoices.unshift({ value: shapeBinding.value, label: `（${MISSING_SHAPE_NAME}）` });
  }

  const fingerChoices = [...Object.values(FINGER_ASSIGNMENT_REGISTRY), ...(editor.customFingerAssignments?.values() ?? [])].map((assignment) => ({
    value: assignment.id,
    label: assignment.name,
  }));
  // 指の割り当ての既定は物理配列で決まる。ここで見せる既定は、編集しているレベルから見た既定の物理配列で決まる値
  // （全体の行は全体の物理配列、Workspaceの行はWorkspaceの物理配列。配列の値で決めない）。
  const globalShapeId = globalOverrideOf(overrides, 'defaultShapeId') ?? DEFAULT_SHAPE_ID;
  const workspaceShapeId = workspaceOverrideOf(overrides, 'defaultShapeId') ?? globalShapeId;
  const derivedFingerIdFor = (shapeId: string) => {
    const shape = editor.shapes.get(shapeId) ?? editor.shapes.get(DEFAULT_SHAPE_ID);
    return shape === undefined ? (fingerChoices[0]?.value ?? '') : defaultFingerAssignmentId(shape);
  };
  const derivedFingerId = derivedFingerIdFor(globalShapeId);
  const fingerBinding = scoped(
    'fingerAssignmentId',
    globalOverrideOf(overrides, 'fingerAssignmentId') ??
      (scopeOf('fingerAssignmentId') === 'workspace' ? derivedFingerIdFor(workspaceShapeId) : derivedFingerId),
    derivedFingerId,
  );
  if (!fingerChoices.some((choice) => choice.value === fingerBinding.value)) {
    fingerChoices.unshift({ value: fingerBinding.value, label: `（${MISSING_FINGER_ASSIGNMENT_NAME}）` });
  }
  /** 全体のレベルでの既定値。配列・Workspaceの値を全体へ移す時、これと同じなら全体の上書きは持たない。 */
  const globalDefaultOf = (id: GlobalEditableId): unknown => (id === 'fingerAssignmentId' ? derivedFingerId : staticDefaultOf(id));

  const windowBinding = bind('windowSize');
  const holdBinding = bind('triggerRealizationPolicy');
  const actionBinding = bind('actionRealizationPolicy');
  const chainBinding = bind('chainInterpretation');
  const arpeggioBinding = bind('arpeggioInterpretation');

  const actionMode = actionCountModeOf(actionBinding.value);
  const exceptionCount = ACTION_EXCEPTION_CLASSES.filter(
    ({ key }) => classGroupingOf(actionBinding.value, key) !== DEFAULT_TRIGGER_ACTIVATION_GROUPINGS[key],
  ).length;

  const romajiRow = rowOf('romajiRuleId');
  const romajiBinding = bind('romajiRuleId');
  const romajiChoices = [
    ...Object.entries(ROMAJI_RULES).map(([id, rule]) => ({ value: id, label: rule.name })),
    ...(editor.customRomajiRules ?? []).map((rule) => ({ value: rule.id, label: rule.name })),
  ];
  if (!romajiChoices.some((choice) => choice.value === romajiBinding.value)) {
    romajiChoices.unshift({ value: romajiBinding.value, label: `（${MISSING_ROMAJI_RULE_NAME}）` });
  }

  return (
    <div className="condition-editor">
      <div className="condition-groups">
        <section className="condition-group" aria-label="距離の測り方">
          <h3 className="condition-group-title">
            距離の測り方
            <InfoButton
              name="先読みN"
              description="先読みNは、同じ指を残すかホームへ戻すかを決める時に、先の何かな（英語のテキストでは何字）まで見る値です。"
            />
          </h3>
          {row('windowSize', (badge) => (
            <OptionField label="先読みN" binding={windowBinding} badge={badge}>
              {(id) => (
                <fieldset className="plain-group condition-stepper" id={id} aria-labelledby={`${id}-label`}>
                  <button
                    type="button"
                    aria-label="先読みNを1減らす"
                    disabled={windowBinding.value <= 1}
                    onClick={() => windowBinding.onChange(windowBinding.value - 1)}
                  >
                    −
                  </button>
                  <output aria-label="先読みN">{windowBinding.value}</output>
                  <button type="button" aria-label="先読みNを1増やす" onClick={() => windowBinding.onChange(windowBinding.value + 1)}>
                    ＋
                  </button>
                </fieldset>
              )}
            </OptionField>
          ))}
          {row('sfbHomeCost', (badge) => (
            <SegmentedOptionField label="同指連続のホーム復帰距離" binding={boolBinding('sfbHomeCost')} choices={ON_OFF} badge={badge} />
          ))}
          {row('centerShiftThumb', (badge) => (
            <SegmentedOptionField label="センターシフトの親指" binding={bind('centerShiftThumb')} choices={CENTER_SHIFT_THUMB_CHOICES} badge={badge} />
          ))}
          {row('spaceThumb', (badge) => (
            <SegmentedOptionField label="空白の親指" binding={bind('spaceThumb')} choices={SPACE_THUMB_CHOICES} badge={badge} />
          ))}
        </section>

        <section className="condition-group" aria-label="シフト系キー">
          <h3 className="condition-group-title">シフト系キー</h3>
          {row('triggerRealizationPolicy', (badge) => (
            <SegmentedOptionField
              label="シフト系キーの押し続け"
              binding={{
                value: holdBinding.value.useHold ? 'on' : 'off',
                defaultValue: holdBinding.defaultValue.useHold ? 'on' : 'off',
                ...(holdBinding.resetTarget === undefined ? {} : { resetTarget: holdBinding.resetTarget }),
                onChange: (next) => holdBinding.onChange({ useHold: next === 'on' }),
              }}
              choices={[
                { value: 'on', label: 'する' },
                { value: 'off', label: 'しない' },
              ]}
              badge={badge}
            />
          ))}
          {row('actionRealizationPolicy', (badge) => (
            <>
              <SegmentedOptionField<ActionCountMode>
                label="アクション数の扱い"
                binding={{
                  value: actionMode,
                  defaultValue: actionCountModeOf(actionBinding.defaultValue),
                  ...(actionBinding.resetTarget === undefined ? {} : { resetTarget: actionBinding.resetTarget }),
                  // 既定（配列の値の編集中は継承する値）へ戻す操作は、例外ごと戻るよう、戻す先の値から組み直す。
                  onChange: (next) =>
                    actionBinding.onChange(
                      withActionCountMode(
                        next === actionCountModeOf(actionBinding.defaultValue) ? actionBinding.defaultValue : actionBinding.value,
                        next,
                      ),
                    ),
                }}
                choices={[
                  { value: 'combined', label: ACTION_COUNT_TEXT.combined },
                  { value: 'separate', label: ACTION_COUNT_TEXT.separate },
                ]}
                badge={badge}
              />
              {actionMode === 'separate' ? (
                <details className="condition-fold" data-condition-fold="action-exceptions">
                  <summary>
                    <span>例外</span>
                    <span className="condition-fold-count">{exceptionCount === 0 ? '既定のまま' : `${exceptionCount}件を変更`}</span>
                  </summary>
                  <div className="condition-fold-body">
                    {ACTION_EXCEPTION_CLASSES.map(({ key, label }) => (
                      <div key={key} className="condition-fold-row" data-exception-class={key}>
                        <span id={`condition-exception-${key}`}>{label}</span>
                        <fieldset className="plain-group option-segmented" aria-labelledby={`condition-exception-${key}`}>
                          {(['combined', 'separate'] as const).map((grouping) => (
                            <button
                              key={grouping}
                              type="button"
                              aria-pressed={classGroupingOf(actionBinding.value, key) === grouping}
                              onClick={() => actionBinding.onChange(withClassGrouping(actionBinding.value, key, grouping))}
                            >
                              {grouping === 'combined' ? '1アクション' : '2アクション'}
                            </button>
                          ))}
                        </fieldset>
                      </div>
                    ))}
                  </div>
                </details>
              ) : null}
            </>
          ))}
        </section>

        {romajiRow === undefined ? null : (
          <section className="condition-group" aria-label="ローマ字">
            <h3 className="condition-group-title">ローマ字</h3>
            {row('romajiRuleId', (badge) => (
              <SelectOptionField label="ローマ字規則" binding={romajiBinding} choices={romajiChoices} badge={badge} />
            ))}
          </section>
        )}

        <section className="condition-group" aria-label="物理配列と指の割り当て">
          <h3 className="condition-group-title">物理配列と指の割り当て</h3>
          {row('defaultShapeId', (badge) => (
            <SelectOptionField label="既定の物理配列" binding={shapeBinding} choices={shapeChoices} badge={badge} />
          ))}
          {row('fingerAssignmentId', (badge) => (
            <SelectOptionField label="指の割り当て" binding={fingerBinding} choices={fingerChoices} badge={badge} />
          ))}
        </section>

        {hidden('keepSymbols') ? null : (
          <section className="condition-group" aria-label="日本語の記号">
            <h3 className="condition-group-title">
              日本語の記号
              <InfoButton
                name="日本語の記号の評価"
                description="ONでは、「、」「。」以外の記号も評価に入れます。OFFでは、「、」「。」以外の記号を評価に入れません。"
              />
            </h3>
            {row('keepSymbols', (badge) => (
              <SegmentedOptionField label="日本語の記号の評価" binding={boolBinding('keepSymbols')} choices={ON_OFF} badge={badge} />
            ))}
          </section>
        )}

        {hidden('keepAlphanumerics') ? null : (
          <section className="condition-group" aria-label="日本語の英数字">
            <h3 className="condition-group-title">
              日本語の英数字
              <InfoButton
                name="日本語の英数字の評価"
                description="ONでは、英字と数字も評価に入れます。OFFでは、半角と全角の英字と数字を評価に入れません。ONでは、ローマ字を経る配列は半角の英数字を打ち、全角の英数字とかな配列の英数字は打てない文字として数えます。"
              />
            </h3>
            {row('keepAlphanumerics', (badge) => (
              <SegmentedOptionField label="日本語の英数字の評価" binding={boolBinding('keepAlphanumerics')} choices={ON_OFF} badge={badge} />
            ))}
          </section>
        )}

        {hidden('chainInterpretation') ? null : (
          <section className="condition-group" aria-label="チェーンの区切り">
            <h3 className="condition-group-title">チェーンの区切り</h3>
            {row('chainInterpretation', () => (
              <>
                {CHAIN_FIELDS.map(({ key, label }) => (
                  <CheckboxOptionField
                    key={key}
                    label={label}
                    binding={{
                      value: chainBinding.value[key],
                      defaultValue: chainBinding.defaultValue[key],
                      onChange: (next) => chainBinding.onChange({ ...chainBinding.value, [key]: next }),
                    }}
                  />
                ))}
              </>
            ))}
          </section>
        )}

        {hidden('arpeggioInterpretation') ? null : (
          <section className="condition-group" aria-label="アルペジオ">
            <h3 className="condition-group-title">アルペジオ</h3>
            {row('arpeggioInterpretation', () => (
              <>
                {ARPEGGIO_FIELDS.map(({ key, label }) => (
                  <CheckboxOptionField
                    key={key}
                    label={label}
                    binding={{
                      value: arpeggioBinding.value[key],
                      defaultValue: arpeggioBinding.defaultValue[key],
                      onChange: (next) => arpeggioBinding.onChange({ ...arpeggioBinding.value, [key]: next }),
                    }}
                  />
                ))}
              </>
            ))}
          </section>
        )}
      </div>
    </div>
  );
}

const CHAIN_FIELDS: readonly { readonly key: keyof ChainInterpretation; readonly label: string }[] = [
  { key: 'breakOnSameFinger', label: '同じ指の連続（親指を除く）で区切る' },
  { key: 'breakOnTriggerOnly', label: 'シフト系キーだけのアクションで区切る' },
  { key: 'breakOnThumbOnly', label: '親指だけのアクションで区切る' },
  { key: 'breakOnOppositeHandSimultaneous', label: '左右の手で同時に出力したら区切る' },
];

const ARPEGGIO_FIELDS: readonly { readonly key: keyof ArpeggioInterpretation; readonly label: string }[] = [
  { key: 'includeThumb', label: '親指の出力を含める' },
  { key: 'bridgeSameFinger', label: '同じ指の連続をつなぎとして扱う' },
  { key: 'includeSingleRedirectTail', label: '直後の逆向きの1回を末尾に含める' },
];

/**
 * 行の出どころの札。この画面で効いている値の出どころ（下のレベルが勝っていればそのレベル）を出し、
 * 全体で変えていなければ「既定値」。値は行の入力が全体の値を示すので、札だけが食い違いを伝える。
 */
function OriginBadge({ id, row, changedHere }: { id: GlobalEditableId; row: ConditionSummaryRow | undefined; changedHere: boolean }) {
  const lower = row !== undefined && row.origin.kind !== 'default' && row.origin.kind !== 'global';
  if (lower) {
    return (
      <span className="condition-origin" data-origin="lower">
        {row.originLabel.replace(/^上書き: /, '')}で変更
      </span>
    );
  }
  if (changedHere)
    return (
      <span className="condition-origin" data-origin="global">
        全体で変更
      </span>
    );
  return (
    <span className="condition-origin" data-origin="default">
      {id === 'fingerAssignmentId' ? '既定値（物理配列から）' : '既定値'}
    </span>
  );
}
