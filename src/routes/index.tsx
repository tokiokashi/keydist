import { Link, createFileRoute } from '@tanstack/react-router';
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
import { WORKSPACE_EMPTY_TEXT } from '../app/shell/Sidebar.tsx';
import { TopTargetPick } from '../app/top/TopTargetPick.tsx';
import { SAMPLE_KINDS, sampleLabel } from '#engine/sample-workspace.ts';
import { useCreateSampleWorkspace } from '../app/workspace/use-create-sample-workspace.ts';

export const Route = createFileRoute('/')({
  component: Home,
});

/**
 * サイドバーの Analyze / Workspace の区分の見本。見出しと名前は実物と同じ定義から取り、
 * 名前は各画面へのリンクにする。見た目はサイドバーの部品のCSSをそのまま使う。
 */
function SidebarSample() {
  return (
    <fieldset className="plain-group top-sample" aria-label="サイドバーの見本">
      <section className="sidebar-group">
        <p className="sidebar-heading">Analyze</p>
        <p className="sidebar-subheading">Single</p>
        <Link className="sidebar-link" to="/analyzer/bigram-flow">
          {BIGRAM_FLOW_PANE_META.name}
        </Link>
        <Link className="sidebar-link" to="/analyzer/finger-distance">
          {FINGER_DISTANCE_PANE_META.name}
        </Link>
        <Link className="sidebar-link" to="/analyzer/hand-rhythm">
          {HAND_RHYTHM_PANE_META.name}
        </Link>
        <Link className="sidebar-link" to="/analyzer/structure">
          {STRUCTURE_PANE_META.name}
        </Link>
        <Link className="sidebar-link" to="/analyzer/heatmap">
          {HEATMAP_PANE_META.name}
        </Link>
        <Link className="sidebar-link" to="/analyzer/heatmap-layers">
          {HEATMAP_LAYERS_PANE_META.name}
        </Link>
        <Link className="sidebar-link" to="/analyzer/layer-combo-presses">
          {LAYER_COMBO_PRESSES_PANE_META.name}
        </Link>
        <Link className="sidebar-link" to="/analyzer/keymap">
          {KEYMAP_PANE_META.name}
        </Link>
        <Link className="sidebar-link" to="/analyzer/playback">
          {PLAYBACK_PANE_META.name}
        </Link>
        <p className="sidebar-subheading">Multi</p>
        <Link className="sidebar-link" to="/analyzer/comparison">
          {COMPARISON_PANE_META.name}
        </Link>
        <Link className="sidebar-link" to="/analyzer/finger-matrix">
          {FINGER_MATRIX_PANE_META.name}
        </Link>
        <Link className="sidebar-link" to="/analyzer/n-sensitivity">
          {N_SENSITIVITY_PANE_META.name}
        </Link>
        <Link className="sidebar-link" to="/analyzer/run-chart">
          {RUN_CHART_PANE_META.name}
        </Link>
        <Link className="sidebar-link" to="/analyzer/bunsetsu-stats">
          {BUNSETSU_STATS_PANE_META.name}
        </Link>
        <Link className="sidebar-link" to="/analyzer/control-texts">
          {CONTROL_TEXTS_PANE_META.name}
        </Link>
        <Link className="sidebar-link" to="/analyzer/text-comparison">
          {TEXT_COMPARISON_PANE_META.name}
        </Link>
        <Link className="sidebar-link" to="/analyzer/scatter">
          {SCATTER_PANE_META.name}
        </Link>
        <Link className="sidebar-link" to="/analyzer/band-chart">
          {BAND_CHART_PANE_META.name}
        </Link>
        <Link className="sidebar-link" to="/analyzer/box-plot">
          {BOX_PLOT_PANE_META.name}
        </Link>
        <Link className="sidebar-link" to="/analyzer/ngram-table">
          {NGRAM_TABLE_PANE_META.name}
        </Link>
      </section>
      <section className="sidebar-group">
        <p className="sidebar-heading">Workspace</p>
        <p className="sidebar-empty">{WORKSPACE_EMPTY_TEXT}</p>
      </section>
    </fieldset>
  );
}

function Home() {
  const createSample = useCreateSampleWorkspace();
  return (
    <section className="hero">
      <p className="eyebrow">keyboard layout laboratory</p>
      <h1>keydist</h1>
      <p>キーボードの配列を、文章を打った時に押すキーから調べるツールです。配列の良し悪しを決めるのではなく、性質を数値で眺めるために使います。</p>
      {/*
        トップは道具の全体像を説明するページ（docs/architecture.md「画面の構成」）。
        サイドバーの Analyze / Workspace の見本（スマホ幅だけ）を描き、その下に縦1列で4点（Analyzer・SingleとMulti・配列の選択・Workspace）を説明する。
        操作の細部（元に戻す・共有など）は書かない。
      */}
      <div className="top-guide">
        <SidebarSample />
        <ol className="top-points">
          <li>
            <h2>Analyzer</h2>
            <p>配列でテキストを打った時に押すキーについて、特定の切り口で情報を見せる画面です。</p>
          </li>
          <li>
            <h2>SingleとMulti</h2>
            <p>Singleは1つの配列の情報を見せ、Multiは複数の配列の情報を比較します。</p>
          </li>
          <li>
            <h2>配列の選択</h2>
            <p>選んだ配列のAnalyzerを開きます。</p>
            <TopTargetPick />
            <p className="top-note">※テキスト・物理配列・条件は、Analyzerを移っても引き継がれます。</p>
          </li>
          <li>
            <h2>Workspace</h2>
            <p>複数のAnalyzerを並べて表示する画面です。</p>
            <div className="top-sample-workspaces">
              {SAMPLE_KINDS.map((kind) => (
                <button key={kind} type="button" className="top-sample-workspace" onClick={() => createSample(kind)}>
                  {sampleLabel(kind)}を新規作成
                </button>
              ))}
            </div>
          </li>
        </ol>
      </div>
      {/*
        観測値の注記はトップにだけ置く（docs/architecture.md「画面の構成」）。
        各ペイン・各Analyzerには出さない。
      */}
      <p className="hero-note">数値は観測値であり、配列の優劣を判定するスコアではありません。</p>
    </section>
  );
}
