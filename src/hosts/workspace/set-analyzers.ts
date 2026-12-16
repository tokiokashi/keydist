import { bunsetsuStatsAnalyzer } from '#analyzers/bunsetsu-stats/definition.tsx';
import { controlTextsAnalyzer } from '#analyzers/control-texts/definition.tsx';
import { textComparisonAnalyzer } from '#analyzers/text-comparison/definition.tsx';
import { comparisonAnalyzer } from '#analyzers/comparison/definition.tsx';
import { fingerMatrixAnalyzer } from '#analyzers/finger-matrix/definition.tsx';
import { nSensitivityAnalyzer } from '#analyzers/n-sensitivity/definition.tsx';
import type { SetAnalyzerPaneParts } from '#analyzers/pane-parts.tsx';
import { runChartAnalyzer } from '#analyzers/run-chart/definition.tsx';
import { scatterAnalyzer } from '#analyzers/scatter/definition.tsx';
import { bandChartAnalyzer } from '#analyzers/band-chart/definition.tsx';
import { boxPlotAnalyzer } from '#analyzers/box-plot/definition.tsx';
import { ngramTableAnalyzer } from '#analyzers/ngram-table/definition.tsx';

/**
 * Workspaceのペインに載せる、対象の集合を見るAnalyzer（Set）のペインに渡すもの。Setを足す時は、
 * ここに1行足せば、`SetAnalyzerWorkspacePane`がそのAnalyzerのペインとして組み立てる。
 *
 * `analyzer-registry.ts`は名前と説明だけの軽い一覧で、可視化のcomponentを読み込まない。
 * こちらは可視化まで読み込むので、ペインを描く側（`WorkspacePaneView.tsx`）だけが使う。
 * 型引数は消してある（保存したペインのidから引くため、Analyzerごとの型は呼び出し側から見えない）。
 */
// biome-ignore lint/suspicious/noExplicitAny: ペインの部品は型引数ごとに反変の位置を持ち、unknownでは個々のAnalyzerの部品を代入できない
type AnyPaneParts = SetAnalyzerPaneParts<any, any, any>;

export const SET_ANALYZER_PANE_PARTS: readonly AnyPaneParts[] = [
  comparisonAnalyzer,
  fingerMatrixAnalyzer,
  nSensitivityAnalyzer,
  runChartAnalyzer,
  bunsetsuStatsAnalyzer,
  controlTextsAnalyzer,
  textComparisonAnalyzer,
  scatterAnalyzer,
  bandChartAnalyzer,
  boxPlotAnalyzer,
  ngramTableAnalyzer,
];

export function findSetAnalyzer(analyzerId: string): AnyPaneParts | undefined {
  return SET_ANALYZER_PANE_PARTS.find((entry) => entry.definition.id === analyzerId);
}
