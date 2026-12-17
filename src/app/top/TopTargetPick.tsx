import { lazy, Suspense, useMemo, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { BIGRAM_FLOW_PANE_META } from '#analyzers/bigram-flow/pane-meta.ts';
import { FINGER_DISTANCE_PANE_META } from '#analyzers/finger-distance/pane-meta.ts';
import { HAND_RHYTHM_PANE_META } from '#analyzers/hand-rhythm/pane-meta.ts';
import { STRUCTURE_PANE_META } from '#analyzers/structure/pane-meta.ts';
import { HEATMAP_PANE_META } from '#analyzers/heatmap/pane-meta.ts';
import { HEATMAP_LAYERS_PANE_META } from '#analyzers/heatmap-layers/pane-meta.ts';
import { KEYMAP_PANE_META } from '#analyzers/keymap/pane-meta.ts';
import { PLAYBACK_PANE_META } from '#analyzers/playback/pane-meta.ts';
import { LAYER_COMBO_PRESSES_PANE_META } from '#analyzers/layer-combo-presses/pane-meta.ts';
import { COMPARISON_PANE_META } from '#analyzers/comparison/pane-meta.ts';
import { FINGER_MATRIX_PANE_META } from '#analyzers/finger-matrix/pane-meta.ts';
import { N_SENSITIVITY_PANE_META } from '#analyzers/n-sensitivity/pane-meta.ts';
import { RUN_CHART_PANE_META } from '#analyzers/run-chart/pane-meta.ts';
import { BUNSETSU_STATS_PANE_META } from '#analyzers/bunsetsu-stats/pane-meta.ts';
import { CONTROL_TEXTS_PANE_META } from '#analyzers/control-texts/pane-meta.ts';
import { TEXT_COMPARISON_PANE_META } from '#analyzers/text-comparison/pane-meta.ts';
import { SCATTER_PANE_META } from '#analyzers/scatter/pane-meta.ts';
import { BAND_CHART_PANE_META } from '#analyzers/band-chart/pane-meta.ts';
import { BOX_PLOT_PANE_META } from '#analyzers/box-plot/pane-meta.ts';
import { NGRAM_TABLE_PANE_META } from '#analyzers/ngram-table/pane-meta.ts';
import { setTargetForSingleAndMultiCommand } from '#engine/commands.ts';
import { effectiveSingleTarget } from '#engine/single-target-selection.ts';
import { PaneErrorBoundary, setupNumbersOf, targetChoiceGroups, TargetSelection } from '#hosts/shared/index.ts';
import { textInapplicableIdsOf } from '#hosts/shared/condition-summary.ts';
import { targetNameSource } from '#hosts/shared/target-name-source.ts';
import { resolvePaneInput } from '#hosts/shared/resolve-pane-input.ts';
import { nameTargets } from '#input/setup/index.ts';
import { resolveTextSelection } from '#input/text/resolve.ts';
import { useKeydistAssets } from '../standalone/use-keydist-assets.ts';
import { usePaneCatalog } from '../standalone/use-pane-catalog.ts';

// 打鍵再生と読みの辞書のコードは、選ぶ操作をするまで取得しない
const TopPlayback = lazy(() => import('./TopPlayback.tsx').then((module) => ({ default: module.TopPlayback })));

/**
 * トップで気になる配列を1つ選ぶ部品。選んだ配列は Single の対象になり、Multi の組にも入る
 * （`setTargetForSingleAndMultiCommand`）。
 *
 * 選ぶ部品は各画面の見出しと同じ`TargetSelection`（単一選択）。資産の読み書きも各画面と同じ
 * `useKeydistAssets`を通すので、他のタブへの反映は同じ形で乗る。トップは履歴を持たず、
 * 元に戻す操作も無いので、この書き込みを戻す手段は無い（選び直す）。他の画面で積んだ項目は、
 * 対象の選択に触れていれば、戻せない扱いになる。
 * 資産にはこの部品が書き込むまで Single の対象が無い。無い間は各画面と同じく既定の配列を
 * 選択中として見せ、Analyzerへのリンクは「選んだ後」にだけ出す。
 * このページで選ぶ操作をした時だけ、リンクの上に選んだ配列の打鍵再生を出す。保存済みの対象で開いた時は出さない。
 */
export function TopTargetPick() {
  const { assets, ready, dispatch } = useKeydistAssets({ history: false });
  const catalog = usePaneCatalog(assets);
  const setups = assets.setupLibrary.setups;
  const target = effectiveSingleTarget(assets.singleTargetSelection);

  // 名前は各画面の見出しと同じ手順で作る（解決した入力を渡す）。解決結果が無いとSetupの名前だけが
  // 「配列/物理配列」の形になり、見出しの名前（集合が1件なら名前だけ）と食い違う。
  const resolvedText = useMemo(
    () => resolveTextSelection(assets.standaloneTextSelection, assets.textLibrary),
    [assets.standaloneTextSelection, assets.textLibrary],
  );
  const named = useMemo(() => {
    const setupsById = new Map(setups.map((setup) => [setup.id, setup] as const));
    const resolution = resolvePaneInput(target, setupsById, catalog, assets.setupLibrary.overrides, resolvedText);
    return nameTargets([
      targetNameSource(target, resolution, setupsById, setupNumbersOf(setups), catalog.setupCatalog, [], {
        textInapplicableIds: textInapplicableIdsOf(resolvedText.language),
      }),
    ])[0];
  }, [target, setups, catalog, assets.setupLibrary.overrides, resolvedText]);

  const groups = useMemo(
    () =>
      targetChoiceGroups({
        layouts: catalog.setupCatalog.layouts,
        userLayouts: catalog.userLayouts,
        shapes: catalog.setupCatalog.shapes,
        comboSets: catalog.comboSets,
        setups,
        selected: [target],
      }),
    [catalog, setups, target],
  );

  const picked = assets.singleTargetSelection.target !== undefined;
  const [pickedHere, setPickedHere] = useState(false);

  return (
    <div className="top-pick">
      {/* 読み込み前は操作を受け付けない（プリレンダーのHTMLへの操作が消えないように。各画面と同じ） */}
      <fieldset disabled={!ready} className="top-pick-field">
        <TargetSelection
          mode="single"
          groups={groups}
          selected={[target]}
          summary={named === undefined ? [] : [{ key: named.key, label: named.displayName, fullName: named.fullName }]}
          onChange={(next) => {
            if (next[0] === undefined) return;
            dispatch(setTargetForSingleAndMultiCommand(next[0]));
            setPickedHere(true);
          }}
        />
      </fieldset>
      {pickedHere ? (
        // 遅延読み込みに失敗しても、トップの他の部分は残す
        <PaneErrorBoundary>
          <Suspense fallback={<p className="top-playback-loading">読み込み中…</p>}>
            <TopPlayback />
          </Suspense>
        </PaneErrorBoundary>
      ) : null}
      {picked ? (
        <p className="top-pick-links">
          <Link className="top-pick-link" to="/analyzer/bigram-flow">
            {BIGRAM_FLOW_PANE_META.name}
          </Link>
          <Link className="top-pick-link" to="/analyzer/finger-distance">
            {FINGER_DISTANCE_PANE_META.name}
          </Link>
          <Link className="top-pick-link" to="/analyzer/hand-rhythm">
            {HAND_RHYTHM_PANE_META.name}
          </Link>
          <Link className="top-pick-link" to="/analyzer/structure">
            {STRUCTURE_PANE_META.name}
          </Link>
          <Link className="top-pick-link" to="/analyzer/heatmap">
            {HEATMAP_PANE_META.name}
          </Link>
          <Link className="top-pick-link" to="/analyzer/heatmap-layers">
            {HEATMAP_LAYERS_PANE_META.name}
          </Link>
          <Link className="top-pick-link" to="/analyzer/layer-combo-presses">
            {LAYER_COMBO_PRESSES_PANE_META.name}
          </Link>
          <Link className="top-pick-link" to="/analyzer/keymap">
            {KEYMAP_PANE_META.name}
          </Link>
          <Link className="top-pick-link" to="/analyzer/playback">
            {PLAYBACK_PANE_META.name}
          </Link>
          <Link className="top-pick-link" to="/analyzer/comparison">
            {COMPARISON_PANE_META.name}
          </Link>
          <Link className="top-pick-link" to="/analyzer/finger-matrix">
            {FINGER_MATRIX_PANE_META.name}
          </Link>
          <Link className="top-pick-link" to="/analyzer/n-sensitivity">
            {N_SENSITIVITY_PANE_META.name}
          </Link>
          <Link className="top-pick-link" to="/analyzer/run-chart">
            {RUN_CHART_PANE_META.name}
          </Link>
          <Link className="top-pick-link" to="/analyzer/bunsetsu-stats">
            {BUNSETSU_STATS_PANE_META.name}
          </Link>
          <Link className="top-pick-link" to="/analyzer/control-texts">
            {CONTROL_TEXTS_PANE_META.name}
          </Link>
          <Link className="top-pick-link" to="/analyzer/text-comparison">
            {TEXT_COMPARISON_PANE_META.name}
          </Link>
          <Link className="top-pick-link" to="/analyzer/scatter">
            {SCATTER_PANE_META.name}
          </Link>
          <Link className="top-pick-link" to="/analyzer/band-chart">
            {BAND_CHART_PANE_META.name}
          </Link>
          <Link className="top-pick-link" to="/analyzer/box-plot">
            {BOX_PLOT_PANE_META.name}
          </Link>
          <Link className="top-pick-link" to="/analyzer/ngram-table">
            {NGRAM_TABLE_PANE_META.name}
          </Link>
        </p>
      ) : null}
    </div>
  );
}
