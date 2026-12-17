import { useMemo, useState } from 'react';
import { playbackAnalyzer } from '#analyzers/playback/definition.tsx';
import type { PlaybackOptions } from '#analyzers/playback/options.ts';
import { setTargetForSingleAndMultiCommand } from '#engine/commands.ts';
import { effectiveSingleTarget } from '#engine/single-target-selection.ts';
import { decodeStoredAnalyzerOptions } from '#hosts/shared/decode-analyzer-options.ts';
import { SingleAnalyzerPane } from '#hosts/shared/panes/SingleAnalyzerPane.tsx';
import type { PaneChrome, PaneEnvironment } from '#hosts/shared/panes/pane-environment.ts';
import { useStableResolvedText } from '#hosts/shared/stable-resolved-text.ts';
import { useReadingEvaluation } from '#hosts/shared/use-reading-evaluation.ts';
import { useHeldEvaluation, useResolvedTextSelection } from '#hosts/shared/use-resolved-text-selection.ts';
import { sharedBunsetsuSource } from '../standalone/bunsetsu-source.ts';
import { sharedEngineComputer } from '../standalone/engine-computer.ts';
import { generatePresetId } from '../standalone/id-generator.ts';
import { sharedReadingSource } from '../standalone/reading-source.ts';
import { useKeydistAssets } from '../standalone/use-keydist-assets.ts';
import { usePaneCatalog } from '../standalone/use-pane-catalog.ts';

/**
 * トップの「配列の選択」の節の中に置くので、見出しは節の見出し（h2）の下の段にする。対象はトップの選択が持つ。
 * トップは履歴を持たないので、条件の要約は読むだけにする。
 */
const TOP_CHROME: PaneChrome = { headingLevel: 3, withoutTargetSelection: true, withoutSettings: true, conditionsReadOnly: true };

/**
 * トップで配列を選んだ後に出す、その配列の打鍵再生のペイン。トップの部品から遅延読み込みする
 * （選ぶ操作の前に、打鍵再生と読みの辞書のコードを取得しないため）。
 *
 * 対象とテキストは個別画面と同じ資産（Singleの対象・最後に使ったテキスト）を読む。解析設定は個別画面の保存値を読むだけで、
 * 本体の表示の調整はこの部品の中だけで持ち、保存しない（トップは履歴を持たず、書いた値を戻せないため）。
 */
export function TopPlayback() {
  const { assets, ready, dispatch, undo } = useKeydistAssets({ history: false });
  const catalog = usePaneCatalog(assets);
  const target = effectiveSingleTarget(assets.singleTargetSelection);

  const { resolved, body: textBody } = useResolvedTextSelection(assets.standaloneTextSelection, assets.textLibrary);
  const resolvedText = useStableResolvedText(resolved);
  const evaluation = useHeldEvaluation(useReadingEvaluation(resolvedText, sharedReadingSource, ready), textBody);

  const storedOptionsRaw = assets.standaloneAnalyzerOptions[playbackAnalyzer.definition.id];
  const stored = useMemo(() => decodeStoredAnalyzerOptions(playbackAnalyzer.definition, storedOptionsRaw), [storedOptionsRaw]);
  // 表示の調整を受けた値。個別画面の保存値が変わったら、そちらに合わせ直す
  const [adjusted, setAdjusted] = useState<{ readonly base: PlaybackOptions; readonly options: PlaybackOptions } | undefined>(undefined);
  const options = adjusted !== undefined && adjusted.base === stored ? adjusted.options : stored;

  const env: PaneEnvironment = useMemo(
    () => ({
      setups: assets.setupLibrary.setups,
      overrides: assets.setupLibrary.overrides,
      catalog,
      resolvedText: evaluation.text,
      reading: evaluation.state,
      bunsetsu: sharedBunsetsuSource,
      cache: sharedEngineComputer,
      dispatch,
      presetLibrary: assets.presetLibrary,
      generatePresetId,
      undo,
      assetsReady: ready,
    }),
    [assets.setupLibrary, assets.presetLibrary, catalog, evaluation, dispatch, undo, ready],
  );

  return (
    <div className="top-playback">
      <SingleAnalyzerPane
        analyzer={playbackAnalyzer}
        env={env}
        chrome={TOP_CHROME}
        target={target}
        onTargetChange={(next) => dispatch(setTargetForSingleAndMultiCommand(next))}
        options={options}
        onOptionsChange={(next) => setAdjusted({ base: stored, options: next })}
      />
    </div>
  );
}
