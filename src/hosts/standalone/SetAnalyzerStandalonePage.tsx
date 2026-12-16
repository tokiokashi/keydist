import { useMemo, useRef } from 'react';
import type { Command } from '#input/commands/index.ts';
import {
  setMultiBaselineCommand,
  setMultiTargetsCommand,
  setReadingCorrectionCommand,
  setWordReadingCorrectionCommand,
  type KeydistAssets,
} from '#engine/commands.ts';
import type { EngineComputer } from '#engine/computer.ts';
import { analysisTargetKey, layoutIdsOfTargets } from '#input/setup/index.ts';
import type { PresetIdGenerator } from '#input/presets/index.ts';
import type { TextIdGenerator } from '#input/text/library.ts';
import type { SetAnalyzerPaneParts } from '#analyzers/pane-parts.tsx';
import { useStableResolvedText } from '#hosts/shared/stable-resolved-text.ts';
import type { ReadingSource } from '#hosts/shared/reading-evaluation.ts';
import type { BunsetsuSource } from '#hosts/shared/segmentation.ts';
import type { NgramTableSource } from '#hosts/shared/ngram-table.ts';
import { useReadingEvaluation } from '#hosts/shared/use-reading-evaluation.ts';
import { useHeldEvaluation, useResolvedTextSelection } from '#hosts/shared/use-resolved-text-selection.ts';
import { ContextBar, type ContextBarHistory } from '#hosts/shared/ContextBar.tsx';
import { ReadingChip } from '#hosts/shared/ReadingChip.tsx';
import { TextChip, type TextContentCommit } from '#hosts/shared/TextChip.tsx';
import { DefaultShapeChip } from '#hosts/shared/DefaultShapeChip.tsx';
import { decodeStoredAnalyzerOptions } from '#hosts/shared/decode-analyzer-options.ts';
import { SetAnalyzerPane } from '#hosts/shared/panes/SetAnalyzerPane.tsx';
import type { PaneChrome, PaneEnvironment } from '#hosts/shared/panes/pane-environment.ts';
import type { PaneCatalog } from '#hosts/shared/resolve-pane-input.ts';
import { useMultiColorSlots } from '#hosts/shared/use-set-target-selection.ts';
import { useLatestCallback } from '#hosts/shared/use-latest-callback.ts';
import { useOptionsDraft } from '#hosts/shared/use-options-draft.ts';
import { STANDALONE_WRITE_LOG_KEY } from '#hosts/shared/options-write-log.ts';
import { effectiveMultiBaseline } from '#engine/multi-target-selection.ts';
import { AddToWorkspaceMenu, type AddToWorkspaceDestination } from '#hosts/shared/AddToWorkspaceMenu.tsx';
import { changedConditionLabels, setPaneConditionScope } from '#hosts/shared/changed-condition.ts';
import { conditionExcludeIdsOf } from '#hosts/shared/condition-summary.ts';
import { urlOptionsNotices, useSharedLink, useTargetShareSource } from './use-shared-link.ts';
import {
  describeConditionShareNotice,
  describeShareEncodeNotice,
  describeTextShareNotice,
  encodeTextToUrl,
  encodeMultiTargetsToUrl,
  encodePlaybackOpenParams,
  hasSharedTargetParams,
} from './target-share.ts';
import './standalone.css';

/**
 * 対象の集合を見るAnalyzer（Set）の単体ページ。ペインは1枚だけで、Workspaceのペインと
 * 同じcomponent（`hosts/shared/panes/SetAnalyzerPane.tsx`）を使う。
 *
 * 対象は**配列かSetupの集合**（用語表「対象」）。集合（選んだ対象・色・基準）は
 * MultiのAnalyzerが共有する資産（`assets.multiTargetSelection`）が持ち、
 * 書き込みはすべて`dispatch`を経由する
 * （`SingleAnalyzerStandalonePage.tsx`と同じ形）。テキストは単体ページ全体で
 * 共有の「最後に使ったテキスト」を使う。
 */
export interface SetAnalyzerStandalonePageProps<Options, Extracted, RowContext> {
  /** 単体ページに載せるAnalyzer（各Analyzerの`definition.tsx`がexportする、ペインに渡すもの）。 */
  readonly analyzer: SetAnalyzerPaneParts<Options, Extracted, RowContext>;
  readonly assets: KeydistAssets;
  readonly assetsReady: boolean;
  readonly dispatch: (command: Command<KeydistAssets>) => void;
  readonly cache: EngineComputer;
  /** 漢字を読みに直す入口（`app` が組み立てる）。漢字を含む日本語のテキストのときだけ呼ぶ。 */
  readonly reading: ReadingSource;
  /** 文節の分割器の入口（`app` が組み立てる）。区切りを使う設定のときだけ呼ぶ。 */
  readonly bunsetsu?: BunsetsuSource;
  /** 同梱の文節の読みの表の入口（`app` が組み立てる）。表を入力にする解析のときだけ呼ぶ。 */
  readonly ngramTables?: NgramTableSource;
  readonly catalog: PaneCatalog;
  readonly generateTextId: TextIdGenerator;
  /** `TextChip`の本文debounce書き込み（`app/standalone`がuseDebouncedCommitで組み立てる）。 */
  readonly onTextContentCommit: TextContentCommit;
  /** 資産のコマンド履歴（文脈バーのUndo / Redo）。`app` が組み立てる。 */
  readonly history: ContextBarHistory;
  /** プリセットの新しいidの発行（条件のモーダルのプリセットの節が使う）。 */
  readonly generatePresetId: PresetIdGenerator;
  readonly onOptionsCommit: (options: Options) => void;
  /**
   * 見出しの「Workspaceに追加」で送り先を選んだ時。今の解析設定（`options`）を添えて渡す。
   * 書き込みと通知は組み立て側（`app`）が持つ。
   */
  readonly onAddToWorkspace: (destination: AddToWorkspaceDestination, options: unknown) => void;
  /**
   * 図で押した点から、その対象の打鍵再生の画面を開く。対象と最初の文字位置をURLのパラメータで渡す。
   * 画面の移動はrouterを使える`app`が持つ。渡さない時は、図から打鍵再生へ移る操作を出さない。
   */
  readonly onOpenPlayback?: (params: URLSearchParams) => void;
}

/** 個別画面のペインの枠まわり。ペインのAnalyzer名がページのh1で、見出しを文脈バーの下に固定する。 */
const STANDALONE_CHROME: PaneChrome = { headingLevel: 1, stickyHeader: true, autoOpenTargetSelection: true };

export function SetAnalyzerStandalonePage<Options, Extracted, RowContext>({
  analyzer,
  assets,
  assetsReady,
  dispatch,
  cache,
  reading,
  bunsetsu,
  ngramTables,
  catalog,
  generateTextId,
  onTextContentCommit,
  onOptionsCommit,
  history,
  generatePresetId,
  onAddToWorkspace,
  onOpenPlayback,
}: SetAnalyzerStandalonePageProps<Options, Extracted, RowContext>) {
  const analyzerId = analyzer.definition.id;
  const { resolved, body: textBody } = useResolvedTextSelection(assets.standaloneTextSelection, assets.textLibrary);
  const resolvedText = useStableResolvedText(resolved);
  // 漢字を含む日本語のテキストは、評価の前に読みに直す。ペインへ渡すのは直した後のテキストと、その状態
  // テキストの組を測る解析は、選んだテキストを読まないので読みに直さない
  const evaluation = useHeldEvaluation(useReadingEvaluation(resolvedText, reading, assetsReady && analyzer.textSet === undefined), textBody);
  const textSet = useMemo(() => ({ reading, library: assets.textLibrary }), [reading, assets.textLibrary]);

  // 解析設定は資産（standaloneAnalyzerOptions）が正
  // （SingleAnalyzerStandalonePageと同じ形）。
  const storedOptionsRaw = assets.standaloneAnalyzerOptions[analyzerId];
  const decoded = useMemo(() => decodeStoredAnalyzerOptions(analyzer.definition, storedOptionsRaw), [analyzer.definition, storedOptionsRaw]);
  // `SingleAnalyzerStandalonePage`と同じ形: 見た目は即座に反映しつつ（controlled）、
  // 資産への書き込みは呼び出し側がdebounceする（`onOptionsCommit`）。
  const [optionsDraft, setOptionsDraft] = useOptionsDraft<Options>(decoded, STANDALONE_WRITE_LOG_KEY);
  // 表を入力にする解析は、表の元が選んだテキストの時だけテキストを使う。テキストの組を測る解析は使わない。
  // 使わない間は、テキストの選択と読みの修正を出さない
  const usesText = analyzer.textSet === undefined && (analyzer.ngramTable === undefined || analyzer.ngramTable.usesText(optionsDraft));
  // URL経由で解析設定と対象を受け取る（共有リンク。`use-shared-link.ts`）。書き込みは1つのコマンドで、Undo 1回で戻る。
  const shareSource = useTargetShareSource(catalog, assets.setupLibrary.setups);
  const {
    optionDiagnostics: urlDiagnostics,
    targetNotices,
    textNotices,
  } = useSharedLink({
    analyzerId,
    optionsDefinition: analyzer.urlOptions,
    currentOptions: decoded,
    kind: 'multi',
    assetsReady,
    source: shareSource,
    dispatch,
    setOptionsDraft,
  });

  const undo = useLatestCallback(history.undo);
  const selectedTargets = assets.multiTargetSelection.targets;
  const openPlayback = useMemo(() => {
    if (onOpenPlayback === undefined) return undefined;
    return (targetKey: string, charPosition: number) => {
      const target = selectedTargets.find((candidate) => analysisTargetKey(candidate) === targetKey);
      const params = target === undefined ? undefined : encodePlaybackOpenParams(target, charPosition, shareSource);
      if (params !== undefined) onOpenPlayback(params);
    };
  }, [onOpenPlayback, selectedTargets, shareSource]);
  const env: PaneEnvironment = useMemo(
    () => ({
      setups: assets.setupLibrary.setups,
      overrides: assets.setupLibrary.overrides,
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
      ...(openPlayback === undefined ? {} : { openPlayback }),
    }),
    [
      assets.setupLibrary,
      assets.presetLibrary,
      catalog,
      evaluation,
      cache,
      dispatch,
      generatePresetId,
      undo,
      assetsReady,
      openPlayback,
      bunsetsu,
      ngramTables,
      textSet,
    ],
  );

  const changeOptions = (next: Options) => {
    setOptionsDraft(next);
    onOptionsCommit(next);
  };

  // 共有リンクで対象が届く間は、空の対象の選択を自動で開かない。開くかの判断は資産の読み込み後の
  // 最初の描画で1回だけ決まるので、その時点のURLを一度だけ読んで保持する（取り込み後にURLから
  // パラメータが消えても、判断を「開く」へ戻さない）。`window`はブラウザでだけ読む。
  const sharedTargetsAtReadyRef = useRef<boolean | undefined>(undefined);
  if (assetsReady && sharedTargetsAtReadyRef.current === undefined) {
    sharedTargetsAtReadyRef.current = hasSharedTargetParams(window.location.search, 'multi');
  }
  const colorSlots = useMultiColorSlots(assets.multiTargetSelection);
  const baseChrome: PaneChrome = sharedTargetsAtReadyRef.current === true ? { ...STANDALONE_CHROME, holdTargetSelectionClosed: true } : STANDALONE_CHROME;
  const chrome: PaneChrome = {
    ...baseChrome,
    headerAction: <AddToWorkspaceMenu workspaces={assets.workspaces} onAdd={(destination) => onAddToWorkspace(destination, optionsDraft)} />,
  };

  return (
    <div className="standalone-page">
      <ContextBar
        disabled={!assetsReady}
        history={history}
        share={{
          description: '今の対象・解析設定・テキスト（組み込みのもの）を含むこの画面のURLをコピーします',
          query: () => {
            const params = analyzer.urlOptions.encodeOptionsToUrl(optionsDraft);
            const selection = assets.multiTargetSelection;
            const encoded = encodeMultiTargetsToUrl(selection.targets, effectiveMultiBaseline(selection), shareSource);
            for (const [key, value] of encoded.params) params.append(key, value);
            const text = usesText ? encodeTextToUrl(assets.standaloneTextSelection) : { params: new URLSearchParams(), userText: false };
            for (const [key, value] of text.params) params.append(key, value);
            const changedConditions = changedConditionLabels({
              targets: selection.targets,
              setups: new Map(assets.setupLibrary.setups.map((setup) => [setup.id, setup] as const)),
              catalog,
              overrides: assets.setupLibrary.overrides,
              text: evaluation.text,
              scope: setPaneConditionScope(evaluation.text.language),
              excludeIds: conditionExcludeIdsOf(analyzer.conditionExcludeIds, optionsDraft),
            });
            return {
              params,
              notices: [
                ...describeShareEncodeNotice(encoded.notice),
                ...describeTextShareNotice(text.userText),
                ...describeConditionShareNotice(changedConditions),
              ],
            };
          },
        }}
      >
        {usesText ? (
          <>
            <TextChip
              holder="standalone"
              textLibrary={assets.textLibrary}
              selection={assets.standaloneTextSelection}
              dispatch={dispatch}
              generateTextId={generateTextId}
              onTextContentCommit={onTextContentCommit}
            />
            <ReadingChip
              evaluation={evaluation}
              source={reading}
              targets={assets.multiTargetSelection.targets}
              setups={assets.setupLibrary.setups}
              catalog={catalog}
              overrides={assets.setupLibrary.overrides}
              onCorrect={(ref, surface, value) => dispatch(setReadingCorrectionCommand(ref, surface, value))}
              onCorrectWord={(ref, remove, add) => dispatch(setWordReadingCorrectionCommand(ref, remove, add))}
            />
          </>
        ) : null}
        <DefaultShapeChip
          overrides={assets.setupLibrary.overrides}
          dispatch={dispatch}
          shapes={catalog.setupCatalog.shapes}
          layoutIds={layoutIdsOfTargets(assets.multiTargetSelection.targets)}
          layouts={catalog.setupCatalog.layouts}
        />
      </ContextBar>
      {/* プリレンダーされたページはハイドレーション完了まで操作を効かせない。 */}
      <fieldset disabled={!assetsReady} style={{ display: 'contents', border: 0, padding: 0, margin: 0, minWidth: 0 }}>
        <div className="standalone-stage">
          <SetAnalyzerPane
            analyzer={analyzer}
            env={env}
            chrome={chrome}
            selection={assets.multiTargetSelection}
            colorSlots={colorSlots}
            onTargetsChange={(next) => dispatch(setMultiTargetsCommand(next))}
            onBaselineChange={(next) => dispatch(setMultiBaselineCommand(next))}
            options={optionsDraft}
            onOptionsChange={changeOptions}
            linkNotices={[...urlOptionsNotices(urlDiagnostics), ...targetNotices, ...textNotices]}
          />
        </div>
      </fieldset>
    </div>
  );
}
