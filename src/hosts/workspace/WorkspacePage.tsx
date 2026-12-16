import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { resolvePaneHelp } from '#analyzers/pane-help.tsx';
import { createScaleRegistry } from '#analyzers/shared-scale.ts';
import { createPlaybackBroadcast } from '#analyzers/playback/playback-broadcast.ts';
import { createPlaybackSeekStore } from '#hosts/shared/playback-seek.ts';
import { PlaybackBroadcastProvider } from '#analyzers/playback/playback-broadcast.tsx';
import { SharedScaleProvider } from '#analyzers/shared-scale.tsx';
import type { Command } from '#input/commands/index.ts';
import { setReadingCorrectionCommand, setWordReadingCorrectionCommand, type KeydistAssets } from '#engine/commands.ts';
import type { EngineComputer } from '#engine/computer.ts';
import {
  addWorkspacePaneCommand,
  startWorkspaceFromSampleCommand,
  closeWorkspacePaneCommand,
  duplicateWorkspacePaneCommand,
  renameWorkspaceCommand,
  setWorkspaceGridCommand,
  setWorkspaceCompactPanesCommand,
  linkWorkspacePaneToNewGroupCommand,
  setWorkspacePaneBindingCommand,
  setWorkspacePaneOptionsBindingCommand,
  setWorkspaceTargetCommand,
} from '#engine/workspace-commands.ts';
import {
  BLANK_PANE_ID,
  newPaneOptions,
  OWN_OPTIONS,
  paneOptionsOwnerKey,
  resolvePaneOptions,
  followBinding,
  findWorkspace,
  NO_BINDING,
  resolveWorkspacePaneTarget,
  workspaceLayoutIds,
  type WorkspaceIdGenerator,
  type WorkspacePane,
  type WorkspacePaneTarget,
} from '#engine/workspace.ts';
import { SAMPLE_KINDS, sampleLabel, type SampleKind } from '#engine/sample-workspace.ts';
import { withWorkspaceConditions } from '#engine/settings-items.ts';
import type { PresetIdGenerator } from '#input/presets/index.ts';
import type { TextIdGenerator } from '#input/text/library.ts';
import { ContextBar, type ContextBarHistory } from '#hosts/shared/ContextBar.tsx';
import { DefaultShapeChip } from '#hosts/shared/DefaultShapeChip.tsx';
import { KeySelectionContext, useKeySelectionStore } from '#hosts/shared/key-selection-store.tsx';
import { useStableResolvedText } from '#hosts/shared/stable-resolved-text.ts';
import type { ReadingSource } from '#hosts/shared/reading-evaluation.ts';
import type { BunsetsuSource } from '#hosts/shared/segmentation.ts';
import type { NgramTableSource } from '#hosts/shared/ngram-table.ts';
import { useReadingEvaluation } from '#hosts/shared/use-reading-evaluation.ts';
import { useHeldEvaluation, useResolvedTextSelection } from '#hosts/shared/use-resolved-text-selection.ts';
import { useLatestCallback } from '#hosts/shared/use-latest-callback.ts';
import type { PaneEnvironment } from '#hosts/shared/panes/pane-environment.ts';
import type { PaneCatalog } from '#hosts/shared/resolve-pane-input.ts';
import { ReadingChip } from '#hosts/shared/ReadingChip.tsx';
import { TextChip, type TextContentCommit } from '#hosts/shared/TextChip.tsx';
import { workspacePaneTargets } from './pane-targets.ts';
import { PaneMenu } from '#hosts/shared/PaneHeaderParts.tsx';
import { AddPaneMenu } from './AddPaneMenu.tsx';
import { findWorkspaceAnalyzer, findWorkspacePaneMeta, type WorkspaceAnalyzerEntry } from './analyzer-registry.ts';
import type { PaneBindingChoice, WorkspacePaneRuntime } from './pane-runtime.ts';
import { summarizeLinkGroups } from './group-summary.ts';
import { displayedPaneIds, type GridColumnRange } from '#engine/workspace-grid.ts';
import { defaultGridSize } from './grid-metrics.ts';
import { useMaximizeKeys } from './use-maximize-keys.ts';
import { useFocusAfterClose } from './use-focus-after-close.ts';
import { WorkspaceGrid } from './WorkspaceGrid.tsx';
import { WorkspaceName } from './WorkspaceName.tsx';
import { WorkspaceStack } from './WorkspaceStack.tsx';
import { useStacked } from './use-stacked.ts';
import { WorkspacePaneView } from './WorkspacePaneView.tsx';
import { initialWorkspaceColorSlots } from '#engine/workspace-colors.ts';
import './workspace.css';

/** ペインの解析設定を間引いて資産へ反映する関数（`app`が組み立てる。ペインごとに別の待ち行列を持つ）。 */
export type PaneOptionsCommit = ((ownerKey: string, paneId: string, options: unknown) => void) & {
  /** 待っている書き込みを今すぐ行う（ペインの複製・Undoの前に呼ぶ）。 */
  readonly flush: () => void;
};

export interface WorkspacePageProps {
  readonly workspaceId: string;
  readonly assets: KeydistAssets;
  /** 資産の初回読み込みが済んでいるか。済む前は、Workspaceが無く見えても無いとは限らない。 */
  readonly assetsReady: boolean;
  readonly dispatch: (command: Command<KeydistAssets>) => void;
  /** Workspaceの全ペインが共有する。同じ条件の計算は1回で済む。 */
  readonly cache: EngineComputer;
  /** 漢字を読みに直す入口（`app` が組み立てる）。漢字を含む日本語のテキストのときだけ呼ぶ。 */
  readonly reading: ReadingSource;
  /** 文節の分割器の入口（`app` が組み立てる）。区切りを使うペインが求めるまで呼ばない。 */
  readonly bunsetsu?: BunsetsuSource;
  /** 同梱の文節の読みの表の入口（`app` が組み立てる）。表を入力にする解析のペインが求めるまで呼ばない。 */
  readonly ngramTables?: NgramTableSource;
  readonly catalog: PaneCatalog;
  readonly generateTextId: TextIdGenerator;
  /** ペインのidの発行。 */
  readonly generateId: WorkspaceIdGenerator;
  /** プリセットの新しいidの発行（条件のモーダルのプリセットの節が使う）。 */
  readonly generatePresetId: PresetIdGenerator;
  readonly history: ContextBarHistory;
  readonly onTextContentCommit: TextContentCommit;
  readonly onPaneOptionsCommit: PaneOptionsCommit;
  /**
   * このWorkspaceを複製する・削除する・ファイルへ書き出す。書き込みと、その後どの画面へ移るかは組み立て側（`app`）が決める
   * （削除すると画面ごとの履歴が使えなくなるため。移り先と元に戻す手段もそちらが持つ）。
   */
  readonly onDuplicate: () => void;
  readonly onDelete: () => void;
  readonly onExport: () => void;
}

/**
 * 保存したWorkspaceの画面（`/workspace/<id>`）。Analyzerをペインとして並べる器で、ペインは
 * 個別画面と同じAnalyzerのcomponent（`hosts/shared/panes/`）を載せる。
 *
 * 持つのは、文脈バー（Workspace名・このWorkspace自身のテキスト・Undo/Redo）と、ペインの追加・
 * 複製・閉じる・並びの変更を資産のコマンドへ結ぶところ。書き込みはすべて`dispatch`を通す。
 * ペインの対象は「連動の組に従う」か「固定」（ペイン自身が持つ）。従うペインは、従う組の対象を読む。組の切り替えはペインの見出し（見出しの連動のメニュー）で行い、文脈バーには置かない。
 */
export function WorkspacePage({
  workspaceId,
  assets,
  assetsReady,
  dispatch,
  cache,
  reading,
  bunsetsu,
  ngramTables,
  catalog,
  generateTextId,
  generateId,
  generatePresetId,
  history,
  onTextContentCommit,
  onPaneOptionsCommit,
  onDuplicate,
  onDelete,
  onExport,
}: WorkspacePageProps) {
  const workspace = findWorkspace(assets.workspaces, workspaceId);
  // スマホ幅では格子を外し、ペインを縦に積む。資産の格子は読むだけなので、戻ると元の並びで描き直される
  const stacked = useStacked();
  // 拡大表示しているペイン。保存しない見た目だけの状態で、リロードで解ける（資産・Undoの履歴には入れない）。
  // 拡大できるのは格子の面だけなので、縦積みへ変わったら解く（戻した時に勝手に拡大し直さない）
  const [maximizedId, setMaximizedId] = useState<string | undefined>(undefined);
  // ペインどうしで揃える目盛りの範囲を集める所（Workspaceごとに1つ）
  // biome-ignore lint/correctness/useExhaustiveDependencies: workspaceIdは作り直す時を決める合図。本体では読まない。依存から外すと、Workspaceを替えても前の範囲が残る
  const scaleRegistry = useMemo(() => createScaleRegistry(), [workspaceId]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: workspaceIdは作り直す時を決める合図。本体では読まない。依存から外すと、Workspaceを替えても前の再生の知らせが残る
  const playbackBroadcast = useMemo(() => createPlaybackBroadcast(), [workspaceId]);
  // 図（Run Chart）で押した文字位置を、同じ対象を映す打鍵再生のペインへ伝える所（Workspaceごとに1つ）
  // biome-ignore lint/correctness/useExhaustiveDependencies: workspaceIdは作り直す時を決める合図。本体では読まない。依存から外すと、Workspaceを替えても前のペインの登録が残る
  const playbackSeek = useMemo(() => createPlaybackSeekStore(), [workspaceId]);
  // 図のキーの選択。同じ配列・物理配列を映すペインどうしで連動する。保存しない見た目だけの状態で、
  // Workspaceを開き直すと外れる（資産・Undoの履歴には入れない）
  const keySelection = useKeySelectionStore();
  const { closeWindowsExcept: closeKeyWindowsExcept } = keySelection;
  // ペインを拡大した時は、他のペインのキーの詳細の小窓を閉じる（選択は残す。小窓はbodyへ出るので`inert`が届かない）
  useEffect(() => {
    if (maximizedId !== undefined) closeKeyWindowsExcept(maximizedId);
  }, [maximizedId, closeKeyWindowsExcept]);
  if (stacked && maximizedId !== undefined) setMaximizedId(undefined);
  // 面の今見えている列の範囲を読む関数（面が持つ）。ペインを足す・複製する時に、見えている範囲へ置くために読む。
  // 縦積みでは面が無いので、`undefined`のまま（既定の範囲に置く）
  const visibleRangeRef = useRef<(() => GridColumnRange) | null>(null);
  const visibleRange = useCallback((): GridColumnRange | undefined => visibleRangeRef.current?.(), []);

  // 待っている変更（解析設定）を先に資産へ書いてから、ペインを増減する・戻す。待ち中の値を
  // 残したまま操作すると、操作の後にその値が書かれて、操作の結果を上書きする。
  // 並びの変更はドラッグ・大きさの変更を離した時に即座に書くので、待ちは無い。
  const flushPending = useCallback(() => {
    onPaneOptionsCommit.flush();
  }, [onPaneOptionsCommit]);

  const pageHistory: ContextBarHistory = useMemo(
    () => ({
      canUndo: history.canUndo,
      canRedo: history.canRedo,
      // 戻す・やり直すでペインが増減する。新しく現れるペインが隠れないよう、拡大は解く
      undo: () => {
        flushPending();
        setMaximizedId(undefined);
        history.undo();
      },
      redo: () => {
        flushPending();
        setMaximizedId(undefined);
        history.redo();
      },
    }),
    [history, flushPending],
  );

  // Workspaceの保存はどれも`workspace`を作り直す。中身が同じテキストは同じ参照のまま渡して、
  // テキストと関係の無い保存（並び・連動の組の対象）で全ペインが依頼を出し直さないようにする。
  const { resolved, body: textBody } = useResolvedTextSelection(workspace?.text, assets.textLibrary);
  const resolvedText = useStableResolvedText(resolved);
  // 漢字を含む日本語のテキストは、評価の前に読みに直す。ペインへ渡すのは直した後のテキストと、その状態
  const evaluation = useHeldEvaluation(useReadingEvaluation(resolvedText, reading), textBody);
  const textSet = useMemo(() => ({ reading, library: assets.textLibrary }), [reading, assets.textLibrary]);
  // 見出しのⓘの説明の呼び名を、Workspaceのテキストの言語に合わせる（テキストが無い間は日本語）
  const language = resolvedText?.language ?? 'ja';

  // 条件のモーダルの元に戻すも、文脈バーと同じく待っている書き込みを先に反映してから戻す
  const undo = useLatestCallback(pageHistory.undo);

  // このWorkspaceの条件（Workspaceのレベル）を、全体・配列・Setupの上書きに差し込む。ペインの解決・条件のモーダルは
  // この値だけを見る。Workspaceの保存は`workspace`を作り直すので、中身（`conditions`）の参照で組み直す。
  const workspaceConditions = workspace?.conditions;
  const overrides = useMemo(
    () => withWorkspaceConditions(assets.setupLibrary.overrides, workspaceConditions),
    [assets.setupLibrary.overrides, workspaceConditions],
  );

  const env: PaneEnvironment | undefined = useMemo(
    () =>
      evaluation === undefined
        ? undefined
        : {
            setups: assets.setupLibrary.setups,
            overrides,
            workspaceId,
            catalog,
            resolvedText: evaluation.text,
            reading: evaluation.state,
            ...(bunsetsu === undefined ? {} : { bunsetsu }),
            ...(ngramTables === undefined ? {} : { ngramTables }),
            textSet,
            cache,
            dispatch,
            presetLibrary: assets.presetLibrary,
            generatePresetId,
            undo,
            assetsReady,
            playbackSeek,
          },
    [
      assets.setupLibrary.setups,
      overrides,
      workspaceId,
      assets.presetLibrary,
      catalog,
      evaluation,
      cache,
      dispatch,
      generatePresetId,
      undo,
      assetsReady,
      playbackSeek,
      bunsetsu,
      ngramTables,
      textSet,
    ],
  );

  const panes = workspace?.panes;
  // 読みの候補の並べ方が比べる配列。テキストを使うペインに載った配列すべて
  const paneTargets = useMemo(() => (workspace === undefined ? [] : workspacePaneTargets(workspace)), [workspace]);
  const panesById = useMemo(() => new Map((panes ?? []).map((pane) => [pane.id, pane] as const)), [panes]);
  const workspaceGrid = workspace?.grid;
  // 画面に見えている並びの読み順（上→下・左→右）のペインのid。縦積みの並び・閉じた後のフォーカスの行き先に使う
  const compactPanes = workspace?.compactPanes === true;
  const paneIds = useMemo(() => (workspaceGrid === undefined ? [] : displayedPaneIds(workspaceGrid, compactPanes)), [workspaceGrid, compactPanes]);
  // ペインを閉じた後に、フォーカスをbodyへ落とさない（どの経路で閉じても同じ規則）
  const pageRef = useFocusAfterClose(paneIds);
  useMaximizeKeys(maximizedId, () => setMaximizedId(undefined));

  const groups = workspace?.groups;
  const optionSets = workspace?.optionSets;
  const colorSlots = workspace?.colorSlots ?? initialWorkspaceColorSlots();
  const groupSummaries = useMemo(() => (env === undefined || groups === undefined ? [] : summarizeLinkGroups(env, groups)), [env, groups]);

  const runtime: WorkspacePaneRuntime | undefined = useMemo(
    () =>
      env === undefined
        ? undefined
        : {
            env,
            paneOptions: (pane: WorkspacePane) => (optionSets === undefined ? pane.options : resolvePaneOptions({ optionSets }, pane)),
            setPaneOptionsShared: (paneId: string, shared: boolean) => {
              // 待っている設定の書き込みを先に反映する。持ち方を替えた後にその値が書かれると、切り替えの結果を上書きする
              flushPending();
              dispatch(setWorkspacePaneOptionsBindingCommand(workspaceId, paneId, { kind: shared ? 'shared' : 'own' }));
            },
            paneOptionsKey: (pane: WorkspacePane) => paneOptionsOwnerKey(pane),
            commitPaneOptions: (paneId: string, options: unknown) => {
              const pane = panesById.get(paneId);
              if (pane !== undefined) onPaneOptionsCommit(paneOptionsOwnerKey(pane), paneId, options);
            },
            paneTarget: (pane: WorkspacePane, kind: WorkspacePaneTarget['kind']) =>
              groups === undefined ? undefined : resolveWorkspacePaneTarget(pane.binding, groups, kind),
            setPaneTarget: (paneId: string, target: WorkspacePaneTarget) => {
              // 従うペインで対象を選ぶと、その組の対象を書き換える（同じ組の他のペインも一緒に変わる）。
              const binding = panesById.get(paneId)?.binding;
              if (binding?.mode === 'follow') {
                dispatch(setWorkspaceTargetCommand(workspaceId, binding.group, target));
              } else {
                dispatch(setWorkspacePaneBindingCommand(workspaceId, paneId, { mode: 'fixed', target }));
              }
            },
            colorSlots,
            groups: groups ?? [],
            groupSummaries,
            bindPane: (paneId: string, choice: PaneBindingChoice) => {
              const pane = panesById.get(paneId);
              if (pane === undefined || groups === undefined) return;
              if (choice.kind === 'group') {
                dispatch(setWorkspacePaneBindingCommand(workspaceId, paneId, followBinding(choice.id)));
                return;
              }
              // 固定・新しい組は、今映している対象をそのまま持つ（押した瞬間に見た目が変わらないように）。
              const kind = findWorkspaceAnalyzer(pane.analyzerId)?.cardinality;
              const current = kind === undefined ? undefined : resolveWorkspacePaneTarget(pane.binding, groups, kind);
              if (current === undefined) return;
              dispatch(
                choice.kind === 'fixed'
                  ? setWorkspacePaneBindingCommand(workspaceId, paneId, { mode: 'fixed', target: current })
                  : linkWorkspacePaneToNewGroupCommand(workspaceId, paneId, generateId(), current),
              );
            },
            duplicatePane: (paneId: string) => {
              flushPending();
              // 写したペインが隣に現れるので、拡大は解いて見えるようにする
              setMaximizedId(undefined);
              dispatch(duplicateWorkspacePaneCommand(workspaceId, paneId, generateId(), visibleRange()));
            },
            closePane: (paneId: string) => {
              flushPending();
              setMaximizedId((current) => (current === paneId ? undefined : current));
              dispatch(closeWorkspacePaneCommand(workspaceId, paneId));
            },
            // 縦積みは格子を使わず拡大できないので、渡さない（⋯に項目を出さない）
            ...(stacked ? {} : { maximizedPaneId: maximizedId, maximizePane: setMaximizedId }),
          },
    [
      stacked,
      maximizedId,
      env,
      onPaneOptionsCommit,
      dispatch,
      workspaceId,
      generateId,
      flushPending,
      visibleRange,
      panesById,
      groups,
      optionSets,
      groupSummaries,
      colorSlots,
    ],
  );

  const titleOf = useCallback(
    (paneId: string) => {
      const pane = panesById.get(paneId);
      return (pane === undefined ? undefined : findWorkspacePaneMeta(pane.analyzerId)?.name) ?? '使えないAnalyzer';
    },
    [panesById],
  );

  const analyzerIdOf = useCallback((paneId: string) => panesById.get(paneId)?.analyzerId ?? '', [panesById]);

  const descriptionOf = useCallback(
    (paneId: string) => {
      const pane = panesById.get(paneId);
      return (pane === undefined ? undefined : findWorkspacePaneMeta(pane.analyzerId)?.description) ?? '';
    },
    [panesById],
  );

  const helpOf = useCallback(
    (paneId: string) => {
      const pane = panesById.get(paneId);
      return pane === undefined ? undefined : resolvePaneHelp(findWorkspacePaneMeta(pane.analyzerId)?.help, language);
    },
    [panesById, language],
  );

  const renderPane = useCallback(
    (paneId: string) => {
      const pane = panesById.get(paneId);
      if (pane === undefined || runtime === undefined) return null;
      return <WorkspacePaneView pane={pane} runtime={runtime} />;
    },
    [panesById, runtime],
  );

  const addPane = (entry: WorkspaceAnalyzerEntry) => {
    flushPending();
    // 足したペインが隠れないよう、拡大は解く
    setMaximizedId(undefined);
    const pane: WorkspacePane = {
      id: generateId(),
      analyzerId: entry.id,
      // 同じAnalyzerのペインがあれば、その設定を写した「このペインだけ」。無ければ共有に従う（組が無ければ足す時に作られる）
      ...newPaneOptions(workspace!, entry.id),
      // 新しいペインは最初の組に従う（比較中に黙って別の対象を映さない）。
      binding: followBinding(workspace!.groups[0]!.id),
    };
    dispatch(addWorkspacePaneCommand(workspaceId, pane, defaultGridSize(entry.id), visibleRange()));
  };

  const addBlankPane = () => {
    flushPending();
    setMaximizedId(undefined);
    dispatch(
      addWorkspacePaneCommand(
        workspaceId,
        { id: generateId(), analyzerId: BLANK_PANE_ID, options: undefined, optionsBinding: OWN_OPTIONS, binding: NO_BINDING },
        defaultGridSize(BLANK_PANE_ID),
        visibleRange(),
      ),
    );
  };

  // 今開いている空のWorkspaceへサンプルの並びを入れる（新しいWorkspaceは作らない）。元に戻すで空へ戻る
  const startFromSample = (kind: SampleKind) => {
    flushPending();
    setMaximizedId(undefined);
    dispatch(startWorkspaceFromSampleCommand(workspaceId, generateId, kind));
  };

  if (workspace === undefined) {
    return (
      <div className="workspace-page">
        <ContextBar disabled history={pageHistory}>
          {null}
        </ContextBar>
        {assetsReady ? (
          <div className="workspace-missing" data-workspace-missing="true">
            <h1>Workspaceが見つからない</h1>
            <p>削除されたか、このブラウザに保存されていないWorkspaceです。</p>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <SharedScaleProvider value={scaleRegistry}>
      <PlaybackBroadcastProvider value={playbackBroadcast}>
        <KeySelectionContext.Provider value={keySelection}>
          <div ref={pageRef} className="workspace-page" data-stacked={stacked || undefined}>
            <ContextBar disabled={!assetsReady} history={pageHistory}>
              <WorkspaceName name={workspace.name} onRename={(next) => dispatch(renameWorkspaceCommand(workspaceId, next))} />
              {/* 待っている変更（並び・解析設定）を先に書いてから複製・書き出し・削除する。写す・書き出す・戻す中身が古くならないように */}
              <PaneMenu
                paneName={workspace.name}
                label="Workspaceの操作"
                className="workspace-menu"
                items={[
                  {
                    id: 'compact',
                    label: '空いた所に詰める',
                    description: 'ペインを縮める・動かす・閉じた時に、下のペインが上の空きへ移ります',
                    checked: workspace.compactPanes === true,
                    onSelect: () => dispatch(setWorkspaceCompactPanesCommand(workspaceId, workspace.compactPanes !== true)),
                  },
                  {
                    id: 'duplicate',
                    label: '複製',
                    onSelect: () => {
                      flushPending();
                      onDuplicate();
                    },
                  },
                  {
                    id: 'export',
                    label: '書き出し',
                    ...(workspace.text.ref.kind === 'user' ? { description: '自作のテキストの本文を含めて書き出します' } : {}),
                    onSelect: () => {
                      flushPending();
                      onExport();
                    },
                  },
                  {
                    id: 'delete',
                    label: '削除',
                    onSelect: () => {
                      flushPending();
                      onDelete();
                    },
                  },
                ]}
              />
              {/* 空の間は、中央の大きい「ペインを追加」を使う（同じ操作を2つ出さない）。
                  拡大中は、隠れた格子へ足しても見えないので、フォーカスも操作も届かせない */}
              {workspace.panes.length === 0 ? null : (
                <span className="workspace-add-pane-slot" inert={maximizedId !== undefined}>
                  <AddPaneMenu onAdd={addPane} onAddBlank={addBlankPane} />
                </span>
              )}
              <TextChip
                holder={{ workspaceId }}
                textLibrary={assets.textLibrary}
                selection={workspace.text}
                dispatch={dispatch}
                generateTextId={generateTextId}
                onTextContentCommit={onTextContentCommit}
              />
              {evaluation === undefined ? null : (
                <ReadingChip
                  evaluation={evaluation}
                  source={reading}
                  targets={paneTargets}
                  setups={assets.setupLibrary.setups}
                  catalog={catalog}
                  overrides={overrides}
                  onCorrect={(ref, surface, value) => dispatch(setReadingCorrectionCommand(ref, surface, value))}
                  onCorrectWord={(ref, remove, add) => dispatch(setWordReadingCorrectionCommand(ref, remove, add))}
                />
              )}
              <DefaultShapeChip
                overrides={overrides}
                workspaceId={workspaceId}
                dispatch={dispatch}
                shapes={catalog.setupCatalog.shapes}
                layoutIds={workspaceLayoutIds(workspace)}
                layouts={catalog.setupCatalog.layouts}
              />
            </ContextBar>
            {/* プリレンダーやハイドレーション前は操作を効かせない（個別画面と同じ扱い）。 */}
            <fieldset disabled={!assetsReady} style={{ display: 'contents', border: 0, padding: 0, margin: 0, minWidth: 0 }}>
              {workspace.panes.length === 0 ? (
                <div className="workspace-empty" data-workspace-empty="true">
                  <p>ペインを追加して、並べて見られます。</p>
                  <AddPaneMenu onAdd={addPane} onAddBlank={addBlankPane} variant="empty" />
                  <div className="workspace-sample-buttons">
                    {SAMPLE_KINDS.map((kind) => (
                      <button key={kind} type="button" className="workspace-sample-button" onClick={() => startFromSample(kind)}>
                        {sampleLabel(kind)}で始める
                      </button>
                    ))}
                  </div>
                </div>
              ) : stacked ? (
                <WorkspaceStack paneIds={paneIds} titleOf={titleOf} descriptionOf={descriptionOf} helpOf={helpOf} renderPane={renderPane} />
              ) : (
                <div className="workspace-stage">
                  <WorkspaceGrid
                    grid={workspace.grid}
                    analyzerIdOf={analyzerIdOf}
                    titleOf={titleOf}
                    descriptionOf={descriptionOf}
                    helpOf={helpOf}
                    renderPane={renderPane}
                    compact={workspace.compactPanes === true}
                    visibleRangeRef={visibleRangeRef}
                    maximizedId={maximizedId !== undefined && panesById.has(maximizedId) ? maximizedId : undefined}
                    onGridChange={(grid) => dispatch(setWorkspaceGridCommand(workspaceId, grid))}
                  />
                </div>
              )}
            </fieldset>
          </div>
        </KeySelectionContext.Provider>
      </PlaybackBroadcastProvider>
    </SharedScaleProvider>
  );
}
