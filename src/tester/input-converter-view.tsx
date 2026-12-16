import { InfoButton } from '#ui/primitives/info-button.tsx';
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { PhysicalKeyboard, type PhysicalKeyboardKeyView } from '#ui/keyboard/physical-keyboard.tsx';
import {
  buildGeometry,
  DEFAULT_FINGER_ASSIGNMENT,
  JIS_FINGER_ASSIGNMENT,
  isPresetGeometryKind,
  PHYSICAL_SHAPES,
  presetGeometryKind,
  presetGeometryStandard,
  presetGeometryTopology,
  SHIFT_KEY,
  THUMB_KEY,
  type PhysicalKeyboardStandard,
} from '#input/shapes/geometry.ts';
import { browserKeyBindingsForShape, type BrowserKeyBindingOverrides } from '#input/shapes/browser-key-codes.ts';
import { groupShapes } from '#input/shapes/shape-groups.ts';
import {
  aggregationLegendMap,
  aggregationTriggerKeys,
  compactLayerGuideDefinitions,
  layerDefinitionsWithLabels,
  presentationLayerGuide,
  presentationTriggerColorSlots,
  semanticCombinationLabels,
} from '#input/layouts/layers.ts';
import { allLayerTriggerKeys, matchKeyPatterns, summarizeCandidateMatches } from '#input/layouts/key-pattern-picker.ts';
import { LAYOUTS, LAYOUTS_JA, type Layout } from '#input/layouts/index.ts';
import { describeKanjiDirectWait, retryFailedKanjiDirectLayouts } from '#input/layouts/kanji-direct-tables.ts';
import { useKanjiDirectLayout } from './use-kanji-direct-layout.ts';
import { physicalKeysUsedByLayout, visibleGeometryKeys } from '#input/layouts/physical-keys.ts';
import { createWorkspacePanelRegistry } from './panels/panel-registry.ts';
import { WorkspacePanel } from './panels/workspace-panel.tsx';
import { WorkspaceProvider, useWorkspace } from './panels/workspace-runtime.tsx';
import {
  assignBrowserKeyCode,
  loadBrowserKeyBindingOverrides,
  saveBrowserKeyBindingOverrides,
  unassignBrowserKeyCode,
} from './browser-keyboard-bindings.ts';
import { browserCodeDisplayLabel } from '#input/shapes/browser-key-codes.ts';
import { browserCodesForPhysicalKey } from './browser-keyboard-adapter.ts';
import {
  INPUT_CONVERTER_PREFERENCES_VERSION,
  inputConverterLayoutPreferences,
  selectRequestedLayout,
  type InputConverterLayoutPreferencesV2,
  type InputConverterPreferencesV2,
} from './input-converter-preferences.ts';
import { useInputConverterPreferences } from './use-input-converter-preferences.ts';
import { JAPANESE_INPUT_SAMPLE_POOLS, pickRandomSample } from './random-samples.ts';
import {
  longestReverseLookupRoute,
  physicalAvailableKeys,
  reverseLookup,
  reverseLookupGuideActionHighlightKeys,
  reverseLookupGuideActionLabel,
  reverseLookupGuideActionMatchesKeys,
  reverseLookupGuideActionTriggerOnlyKeys,
  reverseLookupGuideActions,
  reverseLookupGuideIndexForText,
  reverseLookupRouteLabel,
} from './reverse-lookup.ts';
import { keyboardStandardForGeometryId, physicalKeyDisplayLabel, physicalKeyEngraving } from '#input/shapes/key-labels.ts';
import { expectedTextFor, typingTargetPresentation as presentTypingTarget } from './typing-target.ts';
import {
  DEFAULT_LAYER_KEY_NAMING,
  LAYER_KEY_NAMING_OPTIONS,
  isLayerKeyNaming,
  layerCardTitle,
  pressedKeyNames,
  recognizedActionKeyNames,
  type LayerKeyNaming,
} from './layer-key-names.ts';
import { useTypingSession } from './use-typing-session.ts';

const DIRECT_JA_INPUT_LAYOUTS = LAYOUTS_JA.filter((layout) => layout.romajiTable === undefined);
// TK音直入力法はコンボ込みで打つので、英文向けの実体（コンボを外した形）ではなく
// ローマ字表付きの実体を出す。idは言語によらず同じ。
const TK_LAYOUT_IDS = new Set(['tk-onchoku', 'tk-onchoku-v2']);
const TK_DIRECT_JA_LAYOUTS = LAYOUTS_JA.filter((layout) => TK_LAYOUT_IDS.has(layout.id));

const INPUT_LAYOUTS = [...LAYOUTS.filter((layout) => !TK_LAYOUT_IDS.has(layout.id)), ...TK_DIRECT_JA_LAYOUTS, ...DIRECT_JA_INPUT_LAYOUTS];

const DEFAULT_INPUT_LAYOUT = DIRECT_JA_INPUT_LAYOUTS[0] ?? INPUT_LAYOUTS[0];
const DEFAULT_GEOMETRY_ID = PHYSICAL_SHAPES['row-staggered'].id;
const USER_LAYOUT_GROUP_LABEL = '自作の配列';
const NO_USER_LAYOUTS: readonly Layout[] = [];

// 組み込みの物理配列は定義の登録順（グループ内はロウ → オーソ → オーソ分割 → カラム）のまま全部使う。
// ANSI・JISの振り分けは選択欄の側で groupShapes が行うので、ここに id を手で並べない。
const PRESET_GEOMETRY_SHAPES = Object.values(PHYSICAL_SHAPES);
const HOME_POSITION_KEYS = new Set(['f', 'j']);
const DEFAULT_SPLIT_PERCENT = 50;
const MIN_SPLIT_PERCENT = 25;
const MAX_SPLIT_PERCENT = 75;

type RandomPracticeMode = 'word' | 'phrase';

const DEFAULT_LAYOUT_PREFERENCES: InputConverterLayoutPreferencesV2 = {
  showDynamicGuide: true,
  showLayerGuide: true,
  showLayerKeys: true,
  showShiftKeys: false,
  showPracticeAssist: true,
  inputText: '',
  practiceText: '',
  randomPracticeMode: null,
};

/** JISかな配列はJISの刻印を前提にするので、物理配列をJISの同じ形へ寄せる */
function geometryIdForLayout(layoutId: string, geometryId: string): string {
  if (layoutId !== 'jis-kana') return geometryId;
  return isPresetGeometryKind(geometryId) ? presetGeometryKind('jis', presetGeometryTopology(geometryId)) : 'jis-row-staggered';
}

function clampSplitPercent(value: number): number {
  return Math.min(MAX_SPLIT_PERCENT, Math.max(MIN_SPLIT_PERCENT, value));
}

type GuideGridLayout = {
  columns: number;
  cardMaxWidthPx: number | null;
};

const MIN_FLOATING_GUIDE_WIDTH = 320;
const MIN_FLOATING_GUIDE_HEIGHT = 240;

const INPUT_SETTINGS_PANEL_ID = 'input.settings';
const INPUT_TYPING_PANEL_ID = 'input.typing';
const INPUT_KEYBOARD_PANEL_ID = 'input.keyboard';
const INPUT_LOOKUP_PANEL_ID = 'input.lookup';
const INPUT_LAYER_GUIDE_PANEL_ID = 'input.layer-guide';

function layerGuideCardPanelId(layerId: string): string {
  return `input.layer:${layerId}`;
}

function px(value: string): number {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function chooseGuideGridLayout(grid: HTMLDivElement, itemCount: number): GuideGridLayout {
  if (itemCount <= 0) return { columns: 1, cardMaxWidthPx: null };

  const style = getComputedStyle(grid);
  const availableWidth = Math.max(0, grid.clientWidth - px(style.paddingLeft) - px(style.paddingRight));
  const availableHeight = Math.max(0, grid.clientHeight - px(style.paddingTop) - px(style.paddingBottom));
  if (availableWidth <= 0 || availableHeight <= 0) {
    return { columns: 1, cardMaxWidthPx: null };
  }

  const columnGap = px(style.columnGap);
  const rowGap = px(style.rowGap);
  const firstCard = grid.querySelector<HTMLElement>('.input-layer-card');
  const svg = firstCard?.querySelector<SVGSVGElement>('svg');

  // The keyboard scales linearly while each card's heading/padding is nearly fixed.
  // Measure those fixed parts from a real card so the packing decision follows the
  // currently selected geometry instead of relying on a hard-coded aspect ratio.
  const cardRect = firstCard?.getBoundingClientRect();
  const svgRect = svg?.getBoundingClientRect();
  const viewBox = svg?.viewBox.baseVal;
  const svgAspect = viewBox !== undefined && viewBox.height > 0 ? viewBox.width / viewBox.height : 2;
  const horizontalChrome = cardRect !== undefined && svgRect !== undefined ? Math.max(0, cardRect.width - svgRect.width) : 24;
  const verticalChrome = cardRect !== undefined && svgRect !== undefined ? Math.max(0, cardRect.height - svgRect.height) : 52;

  let best: GuideGridLayout = { columns: 1, cardMaxWidthPx: availableWidth };
  let bestWidth = -1;

  for (let columns = 1; columns <= itemCount; columns += 1) {
    const rows = Math.ceil(itemCount / columns);
    const cellWidth = (availableWidth - columnGap * Math.max(0, columns - 1)) / columns;
    const cellHeight = (availableHeight - rowGap * Math.max(0, rows - 1)) / rows;
    if (cellWidth <= 0 || cellHeight <= verticalChrome) continue;

    const maxWidthFromHeight = horizontalChrome + (cellHeight - verticalChrome) * svgAspect;
    const cardWidth = Math.min(cellWidth, maxWidthFromHeight);

    if (cardWidth > bestWidth + 0.5 || (Math.abs(cardWidth - bestWidth) <= 0.5 && columns < best.columns)) {
      bestWidth = cardWidth;
      best = {
        columns,
        cardMaxWidthPx: Math.max(horizontalChrome, Math.floor(cardWidth)),
      };
    }
  }

  return best;
}

type RecognizedHoldPhase = NonNullable<ReturnType<typeof useTypingSession>['lastRecognized'][number]['actions'][number]['holdPhase']>;

const HOLD_PHASE_LABEL: Record<RecognizedHoldPhase, string> = {
  start: '押し始め',
  continue: '継続',
};

function RecognizedDetail({
  layout,
  recognized,
  standard,
  naming,
}: {
  layout: Layout;
  recognized: ReturnType<typeof useTypingSession>['lastRecognized'];
  standard: PhysicalKeyboardStandard | undefined;
  naming: LayerKeyNaming;
}) {
  if (recognized.length === 0) {
    return <p className="input-muted input-recognized-empty">-</p>;
  }

  return (
    <div className="input-recognized-list">
      {recognized.map((entry, entryIndex) => {
        const keyNames = recognizedActionKeyNames(layout, entry, naming, standard);
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: 直近に認識した入力の表示だけの一覧で、毎回まるごと差し替わる
          <div className="input-recognized" key={entryIndex}>
            <strong title={entry.output}>{entry.output}</strong>
            <div>
              {entry.actions.map((action, actionIndex) => {
                const actionLabel = [
                  keyNames[actionIndex].keys.join(' + '),
                  action.heldKeys.length > 0 ? `[${keyNames[actionIndex].held.join(' + ')} 押したまま]` : '',
                  action.holdPhase === undefined ? '' : HOLD_PHASE_LABEL[action.holdPhase],
                ]
                  .filter(Boolean)
                  .join(' ');

                return (
                  // biome-ignore lint/suspicious/noArrayIndexKey: 認識した操作の表示だけの一覧で、毎回まるごと差し替わる
                  <code key={actionIndex} title={actionLabel}>
                    {actionLabel}
                  </code>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export interface InputConverterViewProps {
  /**
   * 開いた時に選ぶ配列のid（URLの ?layout=）。保存した選択より優先し、選べる配列に無いidは無視する。
   * 選んだ配列は通常の切り替えと同じく保存する。
   */
  requestedLayoutId?: string;
  /** requestedLayoutId を読んだ後に一度だけ呼ぶ。URLから指定を外すために使う */
  onRequestedLayoutConsumed?: () => void;
  /** 選べる自作の配列（ローマ字の表まで組み立て済みのもの）。組み込みの配列とidが重なるものは選択肢に出さない */
  userLayouts?: readonly Layout[];
  /**
   * 自作の配列の読み込みが終わったか。終わるまでは保存した選択を復元しない
   * （読み込み中に保存した自作の配列を既定へ戻さないため）。
   */
  userLayoutsReady?: boolean;
  /**
   * 見出しに置く共有の操作。URLとクリップボードはTesterが持たないので、組み立て側が描く。
   * 選んでいる配列が組み込みかどうかは、選択肢を持つこちらで判定して渡す。
   */
  renderShare?: (selection: { readonly layoutId: string; readonly builtIn: boolean }) => ReactNode;
}

export function InputConverterView({
  userLayouts: userLayoutsProp = NO_USER_LAYOUTS,
  userLayoutsReady = true,
  requestedLayoutId,
  onRequestedLayoutConsumed,
  renderShare,
}: InputConverterViewProps = {}) {
  const [selectedLayout, setLayout] = useState<Layout>(DEFAULT_INPUT_LAYOUT);
  // 表を別のファイルとして配る漢直の配列は、選んだ時に表を取得する。取得するまでは、表由来の項目が空の配列で表示する
  const { layout, status: layoutTableStatus } = useKanjiDirectLayout(selectedLayout);
  const userLayouts = useMemo(() => {
    const builtInIds = new Set(INPUT_LAYOUTS.map((candidate) => candidate.id));
    return userLayoutsProp.filter((candidate) => !builtInIds.has(candidate.id));
  }, [userLayoutsProp]);
  const selectableLayouts = useMemo(() => [...INPUT_LAYOUTS, ...userLayouts], [userLayouts]);
  const [bindingOverrides, setBindingOverrides] = useState<BrowserKeyBindingOverrides>({});
  const [bindingTargetKey, setBindingTargetKey] = useState<string>();
  const [bindingCapturing, setBindingCapturing] = useState(false);
  const bindingCaptureCodeRef = useRef<string | undefined>(undefined);
  const [geometryId, setGeometryId] = useState(DEFAULT_GEOMETRY_ID);
  // 刻印の表示に使う規格
  const keyboardStandard = keyboardStandardForGeometryId(geometryId);
  const keyLabel = (key: string) => physicalKeyDisplayLabel(key, keyboardStandard);
  const codeLabel = (code: string) => browserCodeDisplayLabel(code, keyboardStandard);
  const browserBindings = useMemo(() => browserKeyBindingsForShape(geometryId, bindingOverrides), [bindingOverrides, geometryId]);
  const session = useTypingSession(layout, browserBindings);
  const [showDynamicGuide, setShowDynamicGuide] = useState(true);
  const [showLayerGuide, setShowLayerGuide] = useState(true);
  const [showLayerKeys, setShowLayerKeys] = useState(true);
  const [showShiftKeys, setShowShiftKeys] = useState(false);
  const [showPracticeAssist, setShowPracticeAssist] = useState(true);
  const [layerKeyNaming, setLayerKeyNaming] = useState<LayerKeyNaming>(DEFAULT_LAYER_KEY_NAMING);
  const [settingsOpen, setSettingsOpen] = useState(true);
  const [splitPercent, setSplitPercent] = useState(DEFAULT_SPLIT_PERCENT);
  const [lookupQuery, setLookupQuery] = useState('');
  const [lookupStepIndex, setLookupStepIndex] = useState(0);
  const [randomPracticeMode, setRandomPracticeMode] = useState<RandomPracticeMode | null>(null);
  const preferences = useInputConverterPreferences();
  const persistedPreferencesRef = useRef<InputConverterPreferencesV2 | null>(null);
  const guideDefinitions = useMemo(() => compactLayerGuideDefinitions(layout), [layout]);
  const workspaceRegistry = useMemo(
    () =>
      createWorkspacePanelRegistry([
        {
          id: INPUT_SETTINGS_PANEL_ID,
          title: 'Settings',
          defaultDockSlot: 'input.sidebar.settings',
          minWidth: 320,
          minHeight: 80,
          defaultFloatingWidth: 520,
          defaultFloatingHeight: 150,
        },
        {
          id: INPUT_TYPING_PANEL_ID,
          title: 'Text Input',
          defaultDockSlot: 'input.main.typing',
          minWidth: 320,
          minHeight: 160,
          defaultFloatingWidth: 520,
          defaultFloatingHeight: 180,
        },
        {
          id: INPUT_KEYBOARD_PANEL_ID,
          title: 'Keyboard View',
          defaultDockSlot: 'input.main.keyboard',
          minWidth: 480,
          minHeight: 360,
          defaultFloatingWidth: 760,
          defaultFloatingHeight: 560,
        },
        {
          id: INPUT_LOOKUP_PANEL_ID,
          title: 'Practice Text',
          defaultDockSlot: 'input.keyboard.lookup',
          minWidth: 420,
          minHeight: 103,
          defaultFloatingWidth: 720,
          defaultFloatingHeight: 240,
        },
        {
          id: INPUT_LAYER_GUIDE_PANEL_ID,
          title: 'Layer Guide',
          defaultDockSlot: 'input.sidebar.guide',
          minWidth: MIN_FLOATING_GUIDE_WIDTH,
          minHeight: MIN_FLOATING_GUIDE_HEIGHT,
          defaultFloatingWidth: 560,
          defaultFloatingHeight: 480,
        },
        ...guideDefinitions.map((definition) => ({
          id: layerGuideCardPanelId(definition.id),
          title: layerCardTitle(layout, definition.id, definition.label, layerKeyNaming, keyboardStandard),
          defaultDockSlot: 'input.sidebar.guide',
          minWidth: MIN_FLOATING_GUIDE_WIDTH,
          minHeight: MIN_FLOATING_GUIDE_HEIGHT,
          defaultFloatingWidth: 420,
          defaultFloatingHeight: 280,
        })),
      ]),
    [guideDefinitions, layout, layerKeyNaming, keyboardStandard],
  );
  const workspacePanelDefinitions = useMemo(() => [...workspaceRegistry.values()], [workspaceRegistry]);
  const workspace = useWorkspace(workspacePanelDefinitions, workspaceRegistry);
  const [guideGridLayout, setGuideGridLayout] = useState<GuideGridLayout>({
    columns: 1,
    cardMaxWidthPx: null,
  });
  const layoutPhysicalKeys = useMemo(() => physicalKeysUsedByLayout(layout), [layout]);
  const escapeIsLayoutInput = layoutPhysicalKeys.has('escape');
  const hasShiftKeys = layoutPhysicalKeys.has(SHIFT_KEY.L) || layoutPhysicalKeys.has(SHIFT_KEY.R);

  const updateSplitFromClientX = (clientX: number, splitter: HTMLElement) => {
    const workspace = splitter.parentElement;
    if (workspace === null) return;
    const bounds = workspace.getBoundingClientRect();
    if (bounds.width <= 0) return;
    setSplitPercent(clampSplitPercent(((clientX - bounds.left) / bounds.width) * 100));
  };

  const layoutPreferences = useMemo(
    (): InputConverterLayoutPreferencesV2 => ({
      showDynamicGuide,
      showLayerGuide,
      showLayerKeys,
      showShiftKeys,
      showPracticeAssist,
      inputText: session.text,
      practiceText: lookupQuery,
      randomPracticeMode,
    }),
    [showDynamicGuide, showLayerGuide, showLayerKeys, showShiftKeys, showPracticeAssist, session.text, lookupQuery, randomPracticeMode],
  );

  const applyLayoutPreferences = (next: InputConverterLayoutPreferencesV2) => {
    setShowDynamicGuide(next.showDynamicGuide);
    setShowLayerGuide(next.showLayerGuide);
    setShowLayerKeys(next.showLayerKeys);
    setShowShiftKeys(next.showShiftKeys);
    setShowPracticeAssist(next.showPracticeAssist);
    session.replaceText(next.inputText);
    setLookupQuery(next.practiceText);
    setLookupStepIndex(0);
    setRandomPracticeMode(next.randomPracticeMode);
  };

  useEffect(() => {
    setBindingOverrides(loadBrowserKeyBindingOverrides(window.localStorage));
  }, []);

  // 保存した選択の復元は、自作の配列の読み込みが終わってから一度だけ行う。
  // 読み込み前に復元すると、保存した自作の配列が選べる配列に無いものとして既定へ戻る。
  const restorePreferences = useEffectEvent(() => {
    const layoutIds = selectableLayouts.map((candidate) => candidate.id);
    const saved = preferences.restoreOnce(
      {
        layoutIds,
        geometryIds: PRESET_GEOMETRY_SHAPES.map((shape) => shape.id),
      },
      {
        layoutId: DEFAULT_INPUT_LAYOUT.id,
        geometryId: DEFAULT_GEOMETRY_ID,
        layout: DEFAULT_LAYOUT_PREFERENCES,
      },
    );
    const requested = selectRequestedLayout(saved, requestedLayoutId, layoutIds, DEFAULT_LAYOUT_PREFERENCES);
    // URLで選んだ配列には、選択欄で切り替えた時と同じ物理配列の補正を掛ける
    const restored = requested === saved ? saved : { ...requested, geometryId: geometryIdForLayout(requested.layoutId, requested.geometryId) };
    persistedPreferencesRef.current = restored;
    // URLで選んだ配列は明示的に保存する。選んだ配列が初期状態の配列と同じだと、
    // 状態が変わらず下の保存の副作用が走らないまま、URLから指定だけが外れるため
    if (restored !== saved) preferences.save(restored);
    if (requestedLayoutId !== undefined) onRequestedLayoutConsumed?.();

    const restoredLayout = selectableLayouts.find((candidate) => candidate.id === restored.layoutId);
    if (restoredLayout !== undefined) setLayout(restoredLayout);
    setGeometryId(restored.geometryId);
    setLayerKeyNaming(restored.layerKeyNaming);
    applyLayoutPreferences(inputConverterLayoutPreferences(restored, restored.layoutId, DEFAULT_LAYOUT_PREFERENCES));
  });
  useEffect(() => {
    if (!userLayoutsReady || persistedPreferencesRef.current !== null) return;
    restorePreferences();
  }, [userLayoutsReady]);

  // 復元後に自作の配列が変わった時（別タブでの編集・削除）は、選んでいる配列を追従させる。
  // 消えていたら既定の配列へ戻す。
  const followUserLayouts = useEffectEvent(() => {
    if (INPUT_LAYOUTS.some((candidate) => candidate.id === layout.id)) return;
    const latest = userLayouts.find((candidate) => candidate.id === layout.id);
    if (latest === undefined) switchLayout(DEFAULT_INPUT_LAYOUT);
    else if (latest !== layout) setLayout(latest);
  });
  // 自作の配列の一覧が変わった時だけ照らす
  // biome-ignore lint/correctness/useExhaustiveDependencies: userLayoutsは照らす時を決める合図。本体では効果イベントの中で読む。依存から外すと、別タブでの編集・削除に追従しない
  useEffect(() => {
    if (!userLayoutsReady || persistedPreferencesRef.current === null) return;
    followUserLayouts();
  }, [userLayouts, userLayoutsReady]);

  // 書き込みのcoalescingはpreferences側が持つ。復元済みのV2全体へ現在配列の
  // 練習環境だけをmergeし、他配列の環境を落とさない。物理配列はglobalのまま。
  const skippedInitialPreferencesWriteRef = useRef(false);
  useEffect(() => {
    if (!skippedInitialPreferencesWriteRef.current) {
      skippedInitialPreferencesWriteRef.current = true;
      return;
    }
    const current = persistedPreferencesRef.current;
    if (current === null) return;

    const next: InputConverterPreferencesV2 = {
      ...current,
      version: INPUT_CONVERTER_PREFERENCES_VERSION,
      layoutId: layout.id,
      geometryId,
      layerKeyNaming,
      layouts: {
        ...current.layouts,
        [layout.id]: layoutPreferences,
      },
    };
    persistedPreferencesRef.current = next;
    preferences.save(next);
  }, [layout.id, geometryId, layerKeyNaming, layoutPreferences, preferences]);

  const switchLayout = (nextLayout: Layout) => {
    // 配列を選び直した時に、表の取得に失敗していた漢直の配列を取得し直せるようにする
    retryFailedKanjiDirectLayouts();
    const nextGeometryId = geometryIdForLayout(nextLayout.id, geometryId);

    const current = persistedPreferencesRef.current;
    if (current !== null) {
      const nextStored: InputConverterPreferencesV2 = {
        ...current,
        version: INPUT_CONVERTER_PREFERENCES_VERSION,
        layoutId: nextLayout.id,
        geometryId: nextGeometryId,
        layerKeyNaming,
        layouts: {
          ...current.layouts,
          [layout.id]: layoutPreferences,
        },
      };
      persistedPreferencesRef.current = nextStored;
      preferences.save(nextStored);
      applyLayoutPreferences(inputConverterLayoutPreferences(nextStored, nextLayout.id, DEFAULT_LAYOUT_PREFERENCES));
    } else {
      applyLayoutPreferences(DEFAULT_LAYOUT_PREFERENCES);
    }

    setGeometryId(nextGeometryId);
    setLayout(nextLayout);
  };

  const updateBindingOverrides = useCallback((next: BrowserKeyBindingOverrides) => {
    setBindingOverrides(next);
    saveBrowserKeyBindingOverrides(next, window.localStorage);
  }, []);

  useEffect(() => {
    if (!bindingCapturing || bindingTargetKey === undefined) {
      bindingCaptureCodeRef.current = undefined;
      return;
    }

    const onKeyDown = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat || bindingCaptureCodeRef.current !== undefined) return;

      bindingCaptureCodeRef.current = event.code;
      updateBindingOverrides(assignBrowserKeyCode(bindingOverrides, bindingTargetKey, event.code));
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (bindingCaptureCodeRef.current !== event.code) return;
      event.preventDefault();
      event.stopPropagation();
      bindingCaptureCodeRef.current = undefined;
      setBindingCapturing(false);
    };

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
    };
  }, [bindingCapturing, bindingOverrides, bindingTargetKey, updateBindingOverrides]);

  const selectedShape = PRESET_GEOMETRY_SHAPES.find((shape) => shape.id === geometryId) ?? PHYSICAL_SHAPES['row-staggered'];
  const geometry = useMemo(() => {
    if (isPresetGeometryKind(geometryId)) {
      return buildGeometry(geometryId, presetGeometryStandard(geometryId) === 'jis' ? JIS_FINGER_ASSIGNMENT : DEFAULT_FINGER_ASSIGNMENT);
    }
    return buildGeometry(selectedShape, DEFAULT_FINGER_ASSIGNMENT);
  }, [geometryId, selectedShape]);
  const visibleKeys = useMemo(
    () =>
      visibleGeometryKeys(layout, geometry)
        .filter((key) => showShiftKeys || (key.id !== SHIFT_KEY.L && key.id !== SHIFT_KEY.R))
        .map((key) => (key.id === SHIFT_KEY.L || key.id === SHIFT_KEY.R ? { ...key, width: 1 } : key)),
    [geometry, layout, showShiftKeys],
  );
  const activeGroupIds = session.presentation.activeAggregationGroupIds;
  const activeDefinitions = useMemo(() => {
    const byId = new Map(layerDefinitionsWithLabels(layout).map((definition) => [definition.id, definition] as const));
    return activeGroupIds.flatMap((id) => {
      const definition = byId.get(id);
      return definition === undefined ? [] : [definition];
    });
  }, [activeGroupIds, layout]);
  const activeTriggerKeys = useMemo(() => new Set(activeGroupIds.flatMap((id) => aggregationTriggerKeys(layout, id))), [activeGroupIds, layout]);
  const layerKeys = useMemo(() => allLayerTriggerKeys(layout), [layout]);
  const layerKeyColorSlots = useMemo(() => presentationTriggerColorSlots(layout), [layout]);
  const availableKeys = useMemo(() => physicalAvailableKeys(geometry), [geometry]);
  const playableRandomSamples = useMemo(
    () => ({
      words: JAPANESE_INPUT_SAMPLE_POOLS.words.filter((sample) => reverseLookup(layout, sample, 1, availableKeys).length > 0),
      phrases: JAPANESE_INPUT_SAMPLE_POOLS.phrases.filter((sample) => reverseLookup(layout, sample, 1, availableKeys).length > 0),
    }),
    [layout, availableKeys],
  );
  // 照合はこの文字列で行い、表示は元のテキストのまま
  const expectedText = useMemo(() => expectedTextFor(layout, lookupQuery), [layout, lookupQuery]);
  const lookupRoutes = useMemo(() => reverseLookup(layout, expectedText, 3, availableKeys), [layout, expectedText, availableKeys]);
  // 物理配列を問わなければ打てる文字か。打てない理由を「配列に無い」と「物理配列に無い」で分ける
  const lookupTypableElsewhere = useMemo(
    () => lookupQuery.length > 0 && lookupRoutes.length === 0 && reverseLookup(layout, expectedText, 1).length > 0,
    [layout, expectedText, lookupQuery, lookupRoutes],
  );
  // 表示・ガイドとも「最長候補」（＝最初のstepでより多くのかなをまとめて打つ経路）に揃える。
  // reverseLookupの並び順は既にこの基準で先頭がそれになるが、選択自体は
  // longestReverseLookupRouteへ委ね、並び順への暗黙の依存を避ける。
  const activeLookupRoute = useMemo(() => longestReverseLookupRoute(lookupRoutes), [lookupRoutes]);
  const otherLookupRoutes = useMemo(() => lookupRoutes.filter((route) => route !== activeLookupRoute), [lookupRoutes, activeLookupRoute]);
  const activeLookupGuideActions = useMemo(
    () => (activeLookupRoute === undefined ? [] : reverseLookupGuideActions(activeLookupRoute)),
    [activeLookupRoute],
  );
  const activeLookupGuideIndex = Math.min(lookupStepIndex, Math.max(0, activeLookupGuideActions.length - 1));
  const activeLookupAction = activeLookupGuideActions[activeLookupGuideIndex];
  const activeLookupStep = activeLookupAction === undefined ? undefined : activeLookupRoute?.steps[activeLookupAction.routeStepIndex];
  const lookupKeys = useMemo(
    () => new Set(!showPracticeAssist || activeLookupAction === undefined ? [] : reverseLookupGuideActionHighlightKeys(layout, activeLookupAction)),
    [activeLookupAction, layout, showPracticeAssist],
  );
  const lookupLegendMap = useMemo(() => {
    if (!showPracticeAssist || activeLookupStep === undefined) {
      return new Map<string, string>();
    }
    const guideIds = new Set(guideDefinitions.map((definition) => definition.id));
    const legends = new Map<string, string>();
    for (const id of activeLookupStep.aggregationGroupIds) {
      if (!guideIds.has(id)) continue;
      for (const [key, label] of aggregationLegendMap(layout, id)) {
        const current = legends.get(key);
        if (current === undefined) legends.set(key, label);
        else if (!current.split(' / ').includes(label)) {
          legends.set(key, `${current} / ${label}`);
        }
      }
    }
    return legends;
  }, [activeLookupStep, guideDefinitions, layout, showPracticeAssist]);

  const lookupTriggerOnlyKeys = useMemo(
    () => new Set(!showPracticeAssist || activeLookupAction === undefined ? [] : reverseLookupGuideActionTriggerOnlyKeys(activeLookupAction)),
    [activeLookupAction, showPracticeAssist],
  );
  const patternResult = useMemo(() => {
    const result = matchKeyPatterns(layout, new Set(session.presentation.selectedKeys));
    const active = new Set(activeGroupIds);
    const visible = (match: (typeof result.exact)[number]) => active.has(match.aggregationGroupId) || (match.orderRequirements?.length ?? 0) === 0;

    const filterMap = (source: typeof result.candidates): typeof result.candidates =>
      new Map([...source].map(([key, matches]) => [key, matches.filter(visible)] as const).filter(([, matches]) => matches.length > 0));

    return {
      exact: result.exact.filter(visible),
      candidates: filterMap(result.candidates),
      continuations: filterMap(result.continuations),
    };
  }, [activeGroupIds, layout, session.presentation.selectedKeys]);
  const keyboardViews = useMemo(() => {
    const pressed = new Set(session.pressedKeys);
    return new Map<string, PhysicalKeyboardKeyView>(
      visibleKeys.map((key) => {
        const outputs = showDynamicGuide ? patternResult.candidates.get(key.id) : undefined;
        const canContinue = showDynamicGuide && patternResult.continuations.has(key.id);
        const guide = outputs !== undefined ? ('output' as const) : canContinue ? ('continuation' as const) : undefined;
        const guideLegend = outputs === undefined ? undefined : summarizeCandidateMatches(outputs);

        return [
          key.id,
          {
            legend:
              lookupKeys.has(key.id) && lookupTriggerOnlyKeys.has(key.id)
                ? ''
                : (lookupLegendMap.get(key.id) ?? guideLegend ?? layout.legends.get(key.id) ?? ''),
            secondaryLegend:
              key.id === THUMB_KEY.LT || key.id === THUMB_KEY.RT
                ? browserCodesForPhysicalKey(key.id, browserBindings)
                    .map((code) => browserCodeDisplayLabel(code, keyboardStandard))
                    .join(' / ') || '未割当'
                : // 補助刻印はQWERTY上の位置を示す。文字キーは小文字のまま残し、Shift等だけ表示名にする
                  physicalKeyEngraving(key.id, keyboardStandard),
            pressed: pressed.has(key.id),
            highlighted: showDynamicGuide && activeTriggerKeys.has(key.id),
            trigger: showLayerKeys && layerKeys.has(key.id),
            accentSlot: showLayerKeys ? layerKeyColorSlots.get(key.id) : undefined,
            guide,
            lookup: lookupKeys.has(key.id),
            home: HOME_POSITION_KEYS.has(key.id),
          },
        ] as const;
      }),
    );
  }, [
    activeTriggerKeys,
    layout,
    patternResult,
    session.pressedKeys,
    showDynamicGuide,
    showLayerKeys,
    browserBindings,
    keyboardStandard,
    layerKeyColorSlots,
    layerKeys,
    lookupKeys,
    lookupLegendMap,
    lookupTriggerOnlyKeys,
    visibleKeys,
  ]);
  const combinationLabels = useMemo(() => {
    const layerLabels = new Set(guideDefinitions.map((definition) => definition.label));
    return semanticCombinationLabels(layout).filter((label) => !layerLabels.has(label));
  }, [guideDefinitions, layout]);

  const selectedBindingCodes = useMemo(
    () => (bindingTargetKey === undefined ? [] : browserCodesForPhysicalKey(bindingTargetKey, browserBindings)),
    [bindingTargetKey, browserBindings],
  );

  const randomPoolForMode = (mode: RandomPracticeMode): readonly string[] =>
    mode === 'word' ? playableRandomSamples.words : playableRandomSamples.phrases;

  const focusCapture = () => {
    requestAnimationFrame(() => session.captureRef.current?.focus());
  };

  const advanceRandomPractice = (mode: RandomPracticeMode) => {
    const next = pickRandomSample(randomPoolForMode(mode), lookupQuery);
    if (next.length === 0) return false;
    session.clear();
    setLookupQuery(next);
    setLookupStepIndex(0);
    focusCapture();
    return true;
  };

  const startOrAdvanceRandomPractice = (mode: RandomPracticeMode) => {
    if (!advanceRandomPractice(mode)) return;
    setRandomPracticeMode(mode);
  };

  const stopRandomPractice = () => {
    setRandomPracticeMode(null);
    focusCapture();
  };

  const typingTargetPresentation = useMemo(() => presentTypingTarget(layout, lookupQuery, session.text), [layout, lookupQuery, session.text]);

  const randomPracticeComplete = randomPracticeMode !== null && typingTargetPresentation.complete && session.pressedKeys.length === 0;

  // biome-ignore lint/correctness/useExhaustiveDependencies: layout.idとlookupQueryは戻す時を決める合図。本体では読まない。依存から外すと、配列や練習の文を替えても手順の位置が残る
  useEffect(() => {
    setLookupStepIndex(0);
  }, [layout.id, lookupQuery]);

  // 手順を進めるのに使った認識の結果。次のactionのキーが同じでも、1回の押下の結果では1つしか進めない
  const consumedRecognitionRef = useRef<readonly string[] | undefined>(undefined);
  useEffect(() => {
    if (activeLookupAction === undefined || session.recognitionKeys.length === 0) return;
    if (consumedRecognitionRef.current === session.recognitionKeys) return;
    // 次のstepの先頭が確定の打鍵なら、手前のstepの最後の打鍵を押した時点で確定の打鍵を示す。文字は確定の打鍵を押すまで保留されることがある
    const nextAction = activeLookupGuideActions[activeLookupGuideIndex + 1];
    if (activeLookupAction.finalInRouteStep && nextAction?.commit !== true) return;
    if (reverseLookupGuideActionMatchesKeys(activeLookupAction, session.recognitionKeys)) {
      consumedRecognitionRef.current = session.recognitionKeys;
      setLookupStepIndex((current) => Math.min(activeLookupGuideActions.length - 1, current + 1));
    }
  }, [activeLookupAction, activeLookupGuideActions, activeLookupGuideIndex, session.recognitionKeys]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: recognitionKeysは文字が変わった時の値だけを読む。依存に入れると、押下のたびに文字から位置を求め直し、手順の中の進みが戻る
  useEffect(() => {
    if (activeLookupRoute === undefined || activeLookupGuideActions.length === 0) return;
    const byText = reverseLookupGuideIndexForText(layout, activeLookupRoute, session.text);
    // 確定の打鍵は文字を出さないので、文字が変わる押下（保留していた入力の確定）と同時に押された時は、確定の打鍵を押し終えた位置へ進める
    const action = activeLookupGuideActions[byText];
    const commitJustPressed = action?.commit === true && reverseLookupGuideActionMatchesKeys(action, session.recognitionKeys);
    setLookupStepIndex(commitJustPressed ? Math.min(activeLookupGuideActions.length - 1, byText + 1) : byText);
  }, [activeLookupGuideActions, activeLookupRoute, layout, session.text]);

  // layer guide panelはWorkspacePanelがdocked/floating切替時に丸ごとunmount/remountする
  // （portal化のため）。そのDOM再生成を検知してResizeObserverを張り直すのに、
  // callback refにすると、
  // node自体の付け替え（=mode切替によるremount含む）でReactが自動的にこの関数を
  // 呼び直してくれるため、featureがpanel modeを読まずに同じ張り直しを実現できる。
  // biome-ignore lint/correctness/useExhaustiveDependencies: geometry.id・layout.id・settingsOpenはrefを呼び直す時を決める合図。本体では読まない。依存から外すと、物理配列・配列・設定の開閉で図が作り直されても、大きさの監視が前の要素のまま残る
  const attachGuideGridRef = useCallback(
    (grid: HTMLDivElement | null) => {
      if (grid === null || guideDefinitions.length === 0) return;

      const update = () => {
        const next = chooseGuideGridLayout(grid, guideDefinitions.length);
        setGuideGridLayout((current) => (current.columns === next.columns && current.cardMaxWidthPx === next.cardMaxWidthPx ? current : next));
      };

      const observer = new ResizeObserver(update);
      observer.observe(grid);
      update();
      return () => observer.disconnect();
    },
    [geometry.id, guideDefinitions.length, layout.id, settingsOpen],
  );

  return (
    <WorkspaceProvider runtime={workspace}>
      <section
        className="feature-shell input-feature"
        data-input-ready={layoutTableStatus === 'loaded' && session.readyLayoutId === layout.id ? layout.id : undefined}
        data-active-layer={activeGroupIds.length > 0 ? activeGroupIds.join('|') : 'single'}
      >
        <header className="input-page-heading">
          <div>
            <h1>Alternative Keyboard Layout Tester</h1>
          </div>
          <p>手元のキーボードで配列の入力を試す画面です。</p>
          {renderShare === undefined ? null : (
            <div className="input-page-share">
              {renderShare({ layoutId: layout.id, builtIn: INPUT_LAYOUTS.some((candidate) => candidate.id === layout.id) })}
            </div>
          )}
        </header>

        <div className="input-workspace" style={{ '--input-sidebar-width': `${splitPercent}%` } as CSSProperties}>
          <aside className="input-sidebar" aria-label="入力テスト設定と早見表">
            <WorkspacePanel
              ariaLabel="Settings"
              className={settingsOpen ? 'input-settings-panel input-settings-panel-open' : 'input-settings-panel'}
              dockClassName="input-panel-dock"
              dockedHeaderAriaLabel="Settingsをクリックまたはドラッグして小窓表示"
              floatingHeaderAriaLabel="Settingsを移動"
              headerClassName="input-panel-heading"
              id={INPUT_SETTINGS_PANEL_ID}
              resizeAriaLabel="Settingsのサイズを変更"
              renderHeader={() => (
                <>
                  <strong>Settings</strong>
                  <button
                    aria-expanded={settingsOpen}
                    aria-label={settingsOpen ? '設定を閉じる' : '設定を開く'}
                    className="input-settings-toggle"
                    onClick={() => setSettingsOpen((current) => !current)}
                    type="button"
                  >
                    {settingsOpen ? '閉じる' : '開く'}
                  </button>
                </>
              )}
            >
              {settingsOpen ? (
                <div className="input-settings-body">
                  <div className="input-toolbar">
                    <label>
                      <span>配列</span>
                      <select
                        aria-label="配列"
                        value={layout.id}
                        onChange={(event) => {
                          const next = selectableLayouts.find((candidate) => candidate.id === event.target.value);
                          if (next === undefined) return;
                          switchLayout(next);
                        }}
                      >
                        {INPUT_LAYOUTS.map((candidate) => (
                          <option key={candidate.id} value={candidate.id}>
                            {candidate.name}
                          </option>
                        ))}
                        {userLayouts.length > 0 && (
                          <optgroup label={USER_LAYOUT_GROUP_LABEL}>
                            {userLayouts.map((candidate) => (
                              <option key={candidate.id} value={candidate.id}>
                                {candidate.name}
                              </option>
                            ))}
                          </optgroup>
                        )}
                      </select>
                    </label>
                    <label>
                      <span>物理配列</span>
                      <select aria-label="物理配列" value={geometryId} onChange={(event) => setGeometryId(event.target.value)}>
                        {groupShapes(PRESET_GEOMETRY_SHAPES).map((group) => (
                          <optgroup key={group.key} label={group.label}>
                            {group.shapes.map((shape) => (
                              <option key={shape.id} value={shape.id}>
                                {shape.name}
                              </option>
                            ))}
                          </optgroup>
                        ))}
                      </select>
                    </label>
                    <label>
                      <span>シフトキーの呼び名</span>
                      <select
                        aria-label="シフトキーの呼び名"
                        value={layerKeyNaming}
                        onChange={(event) => {
                          if (isLayerKeyNaming(event.target.value)) setLayerKeyNaming(event.target.value);
                        }}
                      >
                        {LAYER_KEY_NAMING_OPTIONS.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                </div>
              ) : null}
            </WorkspacePanel>

            {showLayerGuide && (guideDefinitions.length > 0 || combinationLabels.length > 0) ? (
              <WorkspacePanel
                id={INPUT_LAYER_GUIDE_PANEL_ID}
                ariaLabel="Layer Guide"
                className="input-layer-guide"
                dockClassName="input-layer-guide-dock"
                dockedHeaderAriaLabel="Layer Guideを小窓表示"
                floatingHeaderAriaLabel="Layer Guideを移動"
                resizeAriaLabel="Layer Guideのサイズを変更"
                renderHeader={() => (
                  <>
                    <strong>Layer Guide</strong>
                    <span>{guideDefinitions.length} レイヤー</span>
                  </>
                )}
              >
                {combinationLabels.length > 0 ? (
                  <fieldset className="plain-group input-semantic-groups" aria-label="同時押しの組み合わせ">
                    {combinationLabels.map((label) => (
                      <span key={label}>{label}</span>
                    ))}
                  </fieldset>
                ) : null}
                <div
                  className="input-layer-guide-grid"
                  ref={attachGuideGridRef}
                  style={
                    {
                      '--guide-columns': guideGridLayout.columns,
                      '--guide-card-max-width': guideGridLayout.cardMaxWidthPx === null ? '100%' : `${guideGridLayout.cardMaxWidthPx}px`,
                    } as CSSProperties
                  }
                >
                  {guideDefinitions.map((definition) => {
                    const title = layerCardTitle(layout, definition.id, definition.label, layerKeyNaming, keyboardStandard);
                    const guide = presentationLayerGuide(layout, definition.id);
                    const legends = guide?.legends ?? new Map<string, string>();
                    const triggers = new Set(guide?.triggerKeys ?? []);
                    const views = new Map<string, PhysicalKeyboardKeyView>(
                      visibleKeys.map((key) => [
                        key.id,
                        {
                          legend: legends.get(key.id) ?? '',
                          highlighted: triggers.has(key.id),
                          trigger: triggers.has(key.id),
                          accentSlot: triggers.has(key.id) ? layerKeyColorSlots.get(key.id) : undefined,
                          home: HOME_POSITION_KEYS.has(key.id),
                        },
                      ]),
                    );

                    return (
                      <WorkspacePanel
                        ariaLabel={`「${title}」個別の早見表`}
                        className="input-layer-card"
                        dockAriaLabel={`「${title}」を元に戻す`}
                        dockedHeaderAriaLabel={`「${title}」早見表をクリックまたはドラッグして小窓表示`}
                        floatingHeaderAriaLabel={`「${title}」早見表を移動`}
                        id={layerGuideCardPanelId(definition.id)}
                        key={definition.id}
                        resizeAriaLabel={`「${title}」早見表のサイズを変更`}
                        renderHeader={() => (
                          <h3>
                            {title}
                            {definition.presentationModeLabel ? <small>{definition.presentationModeLabel}</small> : null}
                          </h3>
                        )}
                        renderPlaceholder={({ dock }) => (
                          <section className="input-layer-card-placeholder">
                            <strong>{title}</strong>
                            <span>小窓表示中</span>
                            <button aria-label={`「${title}」を元に戻す`} onClick={dock} type="button">
                              戻す
                            </button>
                          </section>
                        )}
                      >
                        <PhysicalKeyboard
                          ariaLabel={`「${title}」レイヤー`}
                          geometryId={geometry.id}
                          split={geometry.split}
                          keys={visibleKeys}
                          keyViews={views}
                          showSecondary={false}
                          unit={24}
                        />
                      </WorkspacePanel>
                    );
                  })}
                </div>
              </WorkspacePanel>
            ) : null}
          </aside>

          {/* biome-ignore lint/a11y/useSemanticElements: 焦点を受けて矢印キーで動かす分割バーなので、操作できないhrには替えられない */}
          <div
            aria-label="早見表と入力領域の幅を調整"
            aria-orientation="vertical"
            aria-valuemax={MAX_SPLIT_PERCENT}
            aria-valuemin={MIN_SPLIT_PERCENT}
            aria-valuenow={Math.round(splitPercent)}
            className="input-splitter"
            onDoubleClick={() => setSplitPercent(DEFAULT_SPLIT_PERCENT)}
            onKeyDown={(event) => {
              if (event.key === 'ArrowLeft') {
                event.preventDefault();
                setSplitPercent((current) => clampSplitPercent(current - 2));
              } else if (event.key === 'ArrowRight') {
                event.preventDefault();
                setSplitPercent((current) => clampSplitPercent(current + 2));
              } else if (event.key === 'Home') {
                event.preventDefault();
                setSplitPercent(MIN_SPLIT_PERCENT);
              } else if (event.key === 'End') {
                event.preventDefault();
                setSplitPercent(MAX_SPLIT_PERCENT);
              }
            }}
            onPointerDown={(event) => {
              event.currentTarget.setPointerCapture(event.pointerId);
              updateSplitFromClientX(event.clientX, event.currentTarget);
            }}
            onPointerMove={(event) => {
              if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
              updateSplitFromClientX(event.clientX, event.currentTarget);
            }}
            onPointerUp={(event) => {
              if (event.currentTarget.hasPointerCapture(event.pointerId)) {
                event.currentTarget.releasePointerCapture(event.pointerId);
              }
            }}
            role="separator"
            tabIndex={0}
          />

          {layoutTableStatus !== 'loaded' ? (
            <section className="input-main">
              {layoutTableStatus === 'loading' ? (
                <p className="pane-busy" aria-busy="true" data-input-layout-table="loading">
                  {describeKanjiDirectWait(layout.name, 'loading')}
                </p>
              ) : (
                <p className="pane-error" role="alert" data-input-layout-table="failed">
                  {describeKanjiDirectWait(layout.name, 'failed')}
                </p>
              )}
            </section>
          ) : (
            <section className="input-main">
              <WorkspacePanel
                ariaLabel="Text Input"
                className="input-capture-panel"
                dockedHeaderAriaLabel="Text Inputをクリックまたはドラッグして小窓表示"
                floatingHeaderAriaLabel="Text Inputを移動"
                headerClassName="input-capture-heading"
                id={INPUT_TYPING_PANEL_ID}
                resizeAriaLabel="Text Inputのサイズを変更"
                renderHeader={() => (
                  <>
                    <strong>Text Input</strong>
                    <InfoButton
                      name="Text Input"
                      description={[
                        'Backspaceで1文字削除します。',
                        randomPracticeMode === null ? 'Enterで改行します。' : 'ランダム練習中は、打ち終わった後のEnterで次のお題へ進みます。',
                        escapeIsLayoutInput ? 'Escは配列入力として扱います。' : 'Escで全削除します。',
                      ].join('')}
                    />
                    {randomPracticeMode !== null ? (
                      <span className="input-random-practice-status" data-complete={randomPracticeComplete || undefined} role="status">
                        {randomPracticeComplete
                          ? `${randomPracticeMode === 'word' ? '単語' : '文章'}モード · 打ち終わりました。Enterで次へ進みます`
                          : `${randomPracticeMode === 'word' ? '単語' : '文章'}モード · 打ち切ったらEnterで次へ`}
                      </span>
                    ) : null}
                    <button type="button" onClick={session.clear}>
                      クリア
                    </button>
                  </>
                )}
              >
                <div className="input-output-shell" data-has-target={lookupQuery.length > 0 || undefined}>
                  {lookupQuery.length > 0 ? (
                    <div aria-hidden="true" className="input-output-visual" data-testid="typing-target">
                      {typingTargetPresentation.typed.map((item, index) => (
                        // biome-ignore lint/suspicious/noArrayIndexKey: 打った文字の位置が識別で、並びは末尾に伸びるだけ
                        <span className={item.correct ? 'input-output-char-correct' : 'input-output-char-error'} key={`typed-${index}`}>
                          {item.char}
                        </span>
                      ))}
                      {typingTargetPresentation.remaining.map((char, index) => (
                        // biome-ignore lint/suspicious/noArrayIndexKey: 目標の文字の位置が識別で、並びは先頭から減るだけ
                        <span className="input-output-char-pending" key={`pending-${index}`}>
                          {char}
                        </span>
                      ))}
                    </div>
                  ) : null}
                  <textarea
                    className="input-output"
                    value={session.text}
                    readOnly
                    rows={3}
                    aria-label="自由入力テキスト"
                    aria-describedby="input-capture-help"
                    data-active={session.active || undefined}
                    ref={session.captureRefCallback}
                    onKeyDownCapture={(event) => {
                      if (randomPracticeMode === null || event.key !== 'Enter') return;
                      event.preventDefault();
                      event.stopPropagation();
                      if (!randomPracticeComplete) return;
                      advanceRandomPractice(randomPracticeMode);
                    }}
                  />
                </div>
                <p className="input-capture-hint" id="input-capture-help">
                  {session.active ? '入力を受け付けています。' : '入力を受け付けていません。'}
                  {session.composing ? 'IMEで変換中のため、キーを認識していません。' : ''}
                </p>
              </WorkspacePanel>

              <WorkspacePanel
                ariaLabel="Keyboard View"
                className="input-keyboard-panel"
                dockClassName="input-panel-dock"
                dockedHeaderAriaLabel="Keyboard Viewをクリックまたはドラッグして小窓表示"
                floatingHeaderAriaLabel="Keyboard Viewを移動"
                headerClassName="input-keyboard-panel-heading"
                id={INPUT_KEYBOARD_PANEL_ID}
                resizeAriaLabel="Keyboard Viewのサイズを変更"
                renderHeader={() => (
                  <>
                    <strong>Keyboard View</strong>
                  </>
                )}
              >
                <div className="input-keyboard-toolbar">
                  <fieldset className="plain-group input-display-options" aria-label="表示設定">
                    <label>
                      <input type="checkbox" checked={showDynamicGuide} onChange={(event) => setShowDynamicGuide(event.target.checked)} />
                      動的ガイド
                    </label>
                    <label>
                      <input
                        type="checkbox"
                        checked={showLayerGuide}
                        onChange={(event) => {
                          if (!event.target.checked) {
                            workspace.dispatch({ type: 'dock', id: INPUT_LAYER_GUIDE_PANEL_ID });
                            for (const definition of guideDefinitions) {
                              workspace.dispatch({
                                type: 'dock',
                                id: layerGuideCardPanelId(definition.id),
                              });
                            }
                          }
                          setShowLayerGuide(event.target.checked);
                        }}
                      />
                      レイヤーの早見表
                    </label>
                    <label>
                      <input type="checkbox" checked={showLayerKeys} onChange={(event) => setShowLayerKeys(event.target.checked)} />
                      レイヤーキー
                    </label>
                    {hasShiftKeys ? (
                      <label>
                        <input type="checkbox" checked={showShiftKeys} onChange={(event) => setShowShiftKeys(event.target.checked)} />
                        Shiftキー
                      </label>
                    ) : null}
                  </fieldset>
                  <p className="input-active-layer" data-active={activeDefinitions.length > 0 || undefined}>
                    <span>現在</span>
                    <strong>{activeDefinitions.length > 0 ? activeDefinitions.map((definition) => definition.label).join(' / ') : '通常'}</strong>
                  </p>
                  <fieldset className="plain-group input-key-status" aria-label="キーの状態">
                    <section>
                      <h2>Pressed</h2>
                      <p>
                        {session.pressedKeys.length > 0
                          ? pressedKeyNames(layout, session.pressedKeys, session.presentation.activeTriggers, layerKeyNaming, keyboardStandard).join(
                              ' + ',
                            )
                          : '—'}
                      </p>
                    </section>
                    <section>
                      <h2>Recognized</h2>
                      <RecognizedDetail layout={layout} naming={layerKeyNaming} recognized={session.lastRecognized} standard={keyboardStandard} />
                    </section>
                  </fieldset>
                </div>
                {bindingTargetKey !== undefined ? (
                  <div className="input-keyboard-heading">
                    <fieldset className="plain-group input-key-binding-inline" aria-label="物理キー割当">
                      <strong>{keyLabel(bindingTargetKey)}</strong>
                      <span aria-hidden="true">←</span>
                      <div className="input-key-binding-codes">
                        {selectedBindingCodes.length === 0 ? (
                          <span className="input-muted">未割当</span>
                        ) : (
                          selectedBindingCodes.map((code) => (
                            <button
                              aria-label={`${keyLabel(bindingTargetKey)}の割り当てから実キー${codeLabel(code)}を解除`}
                              className="input-binding-chip"
                              key={code}
                              onClick={() => updateBindingOverrides(unassignBrowserKeyCode(bindingOverrides, code))}
                              type="button"
                            >
                              <code>{codeLabel(code)}</code>
                              <span aria-hidden="true">×</span>
                            </button>
                          ))
                        )}
                      </div>
                      <button
                        className="input-binding-add"
                        data-capturing={bindingCapturing || undefined}
                        onClick={() => setBindingCapturing((current) => !current)}
                        type="button"
                      >
                        {bindingCapturing ? '実キーを押してください…' : 'キーを追加'}
                      </button>
                      <button
                        className="input-binding-reset"
                        onClick={() => {
                          updateBindingOverrides({});
                          setBindingCapturing(false);
                        }}
                        type="button"
                      >
                        すべて初期化
                      </button>
                      <button
                        className="input-binding-close"
                        onClick={() => {
                          setBindingTargetKey(undefined);
                          setBindingCapturing(false);
                        }}
                        type="button"
                      >
                        閉じる
                      </button>
                    </fieldset>
                  </div>
                ) : null}
                <div className="input-keyboard-content">
                  <div className="input-keyboard-stage">
                    <div className="input-keyboard-main">
                      <PhysicalKeyboard
                        ariaLabel="現在の物理キー状態"
                        geometryId={geometry.id}
                        split={geometry.split}
                        horizontalAlign="left"
                        keys={visibleKeys}
                        keyViews={keyboardViews}
                        selectedKeyId={bindingTargetKey}
                        onKeyClick={(key) => {
                          setBindingTargetKey(key.id);
                          setBindingCapturing(true);
                        }}
                      />
                    </div>
                    <WorkspacePanel
                      ariaLabel="Practice Text"
                      className="input-assist-slot"
                      dockClassName="input-panel-dock"
                      dockedHeaderAriaLabel="Practice Textをクリックまたはドラッグして小窓表示"
                      floatingHeaderAriaLabel="Practice Textを移動"
                      headerClassName="input-lookup-field-heading"
                      id={INPUT_LOOKUP_PANEL_ID}
                      resizeAriaLabel="Practice Textのサイズを変更"
                      renderHeader={() => (
                        <>
                          <span>Practice Text</span>
                          <span className="input-random-samples">
                            <button
                              aria-label={showPracticeAssist ? '入力アシストを非表示' : '入力アシストを表示'}
                              aria-pressed={showPracticeAssist}
                              data-active={showPracticeAssist || undefined}
                              onClick={() => setShowPracticeAssist((current) => !current)}
                              type="button"
                            >
                              アシスト
                            </button>
                            <span>ランダム</span>
                            <button
                              aria-label="ランダムな単語"
                              aria-pressed={randomPracticeMode === 'word'}
                              data-active={randomPracticeMode === 'word' || undefined}
                              disabled={playableRandomSamples.words.length === 0}
                              onClick={() => startOrAdvanceRandomPractice('word')}
                              type="button"
                            >
                              単語
                            </button>
                            <button
                              aria-label="ランダムな文章"
                              aria-pressed={randomPracticeMode === 'phrase'}
                              data-active={randomPracticeMode === 'phrase' || undefined}
                              disabled={playableRandomSamples.phrases.length === 0}
                              onClick={() => startOrAdvanceRandomPractice('phrase')}
                              type="button"
                            >
                              文章
                            </button>
                            {randomPracticeMode !== null ? (
                              <button aria-label="ランダム練習を停止" className="input-random-stop" onClick={stopRandomPractice} type="button">
                                停止
                              </button>
                            ) : null}
                          </span>
                        </>
                      )}
                    >
                      <div className="input-lookup-content">
                        <div className="input-lookup-field input-lookup-field-body" data-random-practice-mode={randomPracticeMode ?? undefined}>
                          <input
                            aria-label="打ちたい文字"
                            type="text"
                            value={lookupQuery}
                            onChange={(event) => {
                              setRandomPracticeMode(null);
                              setLookupQuery(event.target.value);
                              setLookupStepIndex(0);
                            }}
                            placeholder="例: ぎゃ"
                            autoComplete="off"
                          />
                        </div>
                        <div className="input-lookup-results" aria-live="polite">
                          {lookupQuery.length === 0 ? (
                            <span className="input-muted">この配列での打ち方を表示します。</span>
                          ) : activeLookupRoute === undefined || activeLookupStep === undefined || activeLookupAction === undefined ? (
                            <span className="input-muted">
                              {lookupTypableElsewhere ? 'この物理配列には必要なキーが無く、打てません。' : 'この配列では打ち方が見つかりません。'}
                            </span>
                          ) : (
                            <>
                              <fieldset className="plain-group input-lookup-guide" aria-label="入力順ガイド">
                                <span className="input-lookup-nav">
                                  <button
                                    aria-label="前の入力単位"
                                    disabled={lookupStepIndex <= 0}
                                    onClick={() => setLookupStepIndex((current) => Math.max(0, current - 1))}
                                    type="button"
                                  >
                                    ←
                                  </button>
                                  <button
                                    aria-label="次の入力単位"
                                    disabled={activeLookupGuideIndex >= activeLookupGuideActions.length - 1}
                                    onClick={() => setLookupStepIndex((current) => Math.min(activeLookupGuideActions.length - 1, current + 1))}
                                    type="button"
                                  >
                                    →
                                  </button>
                                </span>
                                <span className="input-lookup-progress">
                                  {Math.min(activeLookupGuideIndex + 1, activeLookupGuideActions.length)}
                                  {' / '}
                                  {activeLookupGuideActions.length}
                                </span>
                                <strong>{activeLookupAction.output}</strong>
                                <code>{reverseLookupGuideActionLabel(layout, activeLookupAction, keyboardStandard, layerKeyNaming)}</code>
                              </fieldset>
                              <ol>
                                <li data-active>
                                  <code>{reverseLookupRouteLabel(layout, activeLookupRoute, keyboardStandard, layerKeyNaming)}</code>
                                  {activeLookupRoute.steps.some((step) => step.origin === 'combo') ? <small>コンボ</small> : null}
                                  {otherLookupRoutes.length > 0 ? (
                                    <span className="input-lookup-alt">
                                      <button
                                        aria-describedby="input-lookup-alt-popover"
                                        aria-label={`他の打ち方 ${otherLookupRoutes.length}件`}
                                        className="input-lookup-alt-toggle"
                                        type="button"
                                      >
                                        {`+${otherLookupRoutes.length}`}
                                      </button>
                                      {/*
                              hoverだけでなくkeyboard focusでも開くよう、buttonのfocusを
                              :focus-withinで拾う。中身は読み上げ用のstatic textだけなので
                              tooltipとして扱ってよい。
                            */}
                                      <div className="input-lookup-alt-popover" id="input-lookup-alt-popover" role="tooltip">
                                        <span className="input-lookup-alt-heading">他の打ち方</span>
                                        <ol>
                                          {otherLookupRoutes.map((route, index) => (
                                            // biome-ignore lint/suspicious/noArrayIndexKey: 打ち方の候補を毎回作り直す表示だけの一覧で、同じ表示が並びうる
                                            <li key={`${reverseLookupRouteLabel(layout, route)}:${index}`}>
                                              <code>{reverseLookupRouteLabel(layout, route, keyboardStandard, layerKeyNaming)}</code>
                                              {route.steps.some((step) => step.origin === 'combo') ? <small>コンボ</small> : null}
                                            </li>
                                          ))}
                                        </ol>
                                      </div>
                                    </span>
                                  ) : null}
                                </li>
                              </ol>
                            </>
                          )}
                        </div>
                      </div>
                    </WorkspacePanel>
                  </div>
                </div>
              </WorkspacePanel>
            </section>
          )}
        </div>
      </section>
    </WorkspaceProvider>
  );
}
