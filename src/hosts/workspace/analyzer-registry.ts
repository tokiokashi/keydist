import type { PaneHelp } from '#analyzers/pane-help.tsx';
import { BLANK_PANE_ID } from '#engine/workspace.ts';
import { bigramFlowDefinition } from '#analyzers/bigram-flow/extract.ts';
import { BIGRAM_FLOW_PANE_META } from '#analyzers/bigram-flow/pane-meta.ts';
import { comparisonDefinition } from '#analyzers/comparison/extract.ts';
import { COMPARISON_PANE_META } from '#analyzers/comparison/pane-meta.ts';
import { fingerMatrixDefinition } from '#analyzers/finger-matrix/extract.ts';
import { FINGER_MATRIX_PANE_META } from '#analyzers/finger-matrix/pane-meta.ts';
import { fingerDistanceDefinition } from '#analyzers/finger-distance/extract.ts';
import { handRhythmDefinition } from '#analyzers/hand-rhythm/extract.ts';
import { HAND_RHYTHM_PANE_META } from '#analyzers/hand-rhythm/pane-meta.ts';
import { structureDefinition } from '#analyzers/structure/extract.ts';
import { STRUCTURE_PANE_META } from '#analyzers/structure/pane-meta.ts';
import { FINGER_DISTANCE_PANE_META } from '#analyzers/finger-distance/pane-meta.ts';
import { heatmapDefinition } from '#analyzers/heatmap/extract.ts';
import { HEATMAP_PANE_META } from '#analyzers/heatmap/pane-meta.ts';
import { heatmapLayersDefinition } from '#analyzers/heatmap-layers/extract.ts';
import { HEATMAP_LAYERS_PANE_META } from '#analyzers/heatmap-layers/pane-meta.ts';
import { keymapDefinition } from '#analyzers/keymap/extract.ts';
import { KEYMAP_PANE_META } from '#analyzers/keymap/pane-meta.ts';
import { layerComboPressesDefinition } from '#analyzers/layer-combo-presses/extract.ts';
import { LAYER_COMBO_PRESSES_PANE_META } from '#analyzers/layer-combo-presses/pane-meta.ts';
import { playbackDefinition } from '#analyzers/playback/extract.ts';
import { PLAYBACK_PANE_META } from '#analyzers/playback/pane-meta.ts';
import { nSensitivityDefinition } from '#analyzers/n-sensitivity/extract.ts';
import { N_SENSITIVITY_PANE_META } from '#analyzers/n-sensitivity/pane-meta.ts';
import { runChartDefinition } from '#analyzers/run-chart/extract.ts';
import { RUN_CHART_PANE_META } from '#analyzers/run-chart/pane-meta.ts';
import { bunsetsuStatsDefinition } from '#analyzers/bunsetsu-stats/extract.ts';
import { BUNSETSU_STATS_PANE_META } from '#analyzers/bunsetsu-stats/pane-meta.ts';
import { controlTextsDefinition } from '#analyzers/control-texts/extract.ts';
import { CONTROL_TEXTS_PANE_META } from '#analyzers/control-texts/pane-meta.ts';
import { textComparisonDefinition } from '#analyzers/text-comparison/extract.ts';
import { TEXT_COMPARISON_PANE_META } from '#analyzers/text-comparison/pane-meta.ts';
import { scatterDefinition } from '#analyzers/scatter/extract.ts';
import { SCATTER_PANE_META } from '#analyzers/scatter/pane-meta.ts';
import { bandChartDefinition } from '#analyzers/band-chart/extract.ts';
import { BAND_CHART_PANE_META } from '#analyzers/band-chart/pane-meta.ts';
import { boxPlotDefinition } from '#analyzers/box-plot/extract.ts';
import { ngramTableDefinition } from '#analyzers/ngram-table/extract.ts';
import { NGRAM_TABLE_PANE_META } from '#analyzers/ngram-table/pane-meta.ts';
import { BOX_PLOT_PANE_META } from '#analyzers/box-plot/pane-meta.ts';

/**
 * Workspaceのペインに置けるAnalyzer。ペインの追加（Analyzerを選ぶ）と、保存したペインの
 * AnalyzerのidからAnalyzerを引くのに使う。Analyzerを足す時は、ここに1行足す。Singleなら、さらに`single-analyzers.ts`に
 * そのAnalyzerのペインに渡すもの（`definition.tsx`）を1行足す（足し忘れは`single-analyzers.test.ts`が落とす）。Multiは
 * `set-analyzers.ts`に同じものを1行足す（足し忘れは`set-analyzers.test.ts`が落とす）。
 *
 * idは各Analyzerの`definition.id`（純粋な部分）から取る。名前と短い説明は、Reactに依存しない
 * `pane-meta.ts`から読む（個別画面のサイドバー・見出しと同じ出どころ）。
 */
export interface WorkspaceAnalyzerEntry {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  /** 短い説明に収まらない説明。あれば見出しのⓘはモーダルを開く。 */
  readonly help?: PaneHelp;
  /** 対象を1つ見るか、集合を見るか。ペインが持つ対象の形を決める。 */
  readonly cardinality: 'single' | 'set';
  /** 本体の縦の下限 [rem]（`analyzers/min-body-height.ts`）。宣言しないAnalyzerは既定。 */
  readonly minBodyHeightRem?: number;
}

export const WORKSPACE_ANALYZERS: readonly WorkspaceAnalyzerEntry[] = [
  { id: bigramFlowDefinition.id, ...BIGRAM_FLOW_PANE_META, cardinality: 'single' },
  { id: fingerDistanceDefinition.id, ...FINGER_DISTANCE_PANE_META, cardinality: 'single' },
  { id: handRhythmDefinition.id, ...HAND_RHYTHM_PANE_META, cardinality: 'single' },
  { id: structureDefinition.id, ...STRUCTURE_PANE_META, cardinality: 'single' },
  { id: heatmapDefinition.id, ...HEATMAP_PANE_META, cardinality: 'single' },
  { id: heatmapLayersDefinition.id, ...HEATMAP_LAYERS_PANE_META, cardinality: 'single' },
  { id: layerComboPressesDefinition.id, ...LAYER_COMBO_PRESSES_PANE_META, cardinality: 'single' },
  { id: keymapDefinition.id, ...KEYMAP_PANE_META, cardinality: 'single' },
  { id: playbackDefinition.id, ...PLAYBACK_PANE_META, cardinality: 'single' },
  { id: comparisonDefinition.id, ...COMPARISON_PANE_META, cardinality: 'set' },
  { id: fingerMatrixDefinition.id, ...FINGER_MATRIX_PANE_META, cardinality: 'set' },
  { id: nSensitivityDefinition.id, ...N_SENSITIVITY_PANE_META, cardinality: 'set' },
  { id: runChartDefinition.id, ...RUN_CHART_PANE_META, cardinality: 'set' },
  { id: bunsetsuStatsDefinition.id, ...BUNSETSU_STATS_PANE_META, cardinality: 'set' },
  { id: controlTextsDefinition.id, ...CONTROL_TEXTS_PANE_META, cardinality: 'set' },
  { id: textComparisonDefinition.id, ...TEXT_COMPARISON_PANE_META, cardinality: 'set' },
  { id: scatterDefinition.id, ...SCATTER_PANE_META, cardinality: 'set' },
  { id: bandChartDefinition.id, ...BAND_CHART_PANE_META, cardinality: 'set' },
  { id: boxPlotDefinition.id, ...BOX_PLOT_PANE_META, cardinality: 'set' },
  { id: ngramTableDefinition.id, ...NGRAM_TABLE_PANE_META, cardinality: 'set' },
];

export function findWorkspaceAnalyzer(analyzerId: string): WorkspaceAnalyzerEntry | undefined {
  return WORKSPACE_ANALYZERS.find((entry) => entry.id === analyzerId);
}

/**
 * Analyzerではないペイン（画面の名前は「余白」）。何も表示せず、並びの空きを埋めるだけ（対象も解析設定も持たない）。
 * 追加のメニューには、Analyzerの後ろに並べる。
 */
export const BLANK_PANE_META = {
  id: BLANK_PANE_ID,
  name: '余白',
  description: '何も表示しません。並びの空きを埋めます',
} as const;

export function isBlankPane(analyzerId: string): boolean {
  return analyzerId === BLANK_PANE_ID;
}

/** 見出しの先頭の名前とⓘの説明。Analyzerでも余白のペインでもない（今のアプリが知らない）idは`undefined`。 */
export function findWorkspacePaneMeta(analyzerId: string): { readonly name: string; readonly description: string; readonly help?: PaneHelp } | undefined {
  return isBlankPane(analyzerId) ? BLANK_PANE_META : findWorkspaceAnalyzer(analyzerId);
}
