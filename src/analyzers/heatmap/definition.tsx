import { Fragment, useState } from 'react';
import { useFigureSettings } from '#ui/primitives/figure-settings.tsx';
import { OptionGroup } from '#ui/primitives/option-fields.tsx';
import { keyboardStandardForGeometryId } from '#input/shapes/key-labels.ts';
import type { Geometry } from '#input/shapes/geometry.ts';
import type { Layout } from '#input/layouts/types.ts';
import { isStrokeOnlyMark, TARGET_DASH_ARRAY, targetMarkPath, type TargetMark } from '#ui/theme/target-marks.ts';
import { FigureTable, FigureTableSwitch } from '../figure-table-view.tsx';
import { HeatmapDiagram, type HeatmapDiagramFlow, type HeatmapShiftStyle } from '../heatmap-diagram.tsx';
import { baseLayerLegends, type HeatmapDrawStyle, type HeatmapPalette } from '../heatmap-figure.ts';
import { heatmapBounds, heatmapDrawnKeys, sharedHeatmapBounds } from '../heatmap-keys.ts';
import type { AnalyzerSettingsProps, SingleAnalyzerPaneParts, SingleBodyProps } from '../pane-parts.tsx';
import { heatmapDefinition, heatmapScales, type HeatmapExtracted, type HeatmapScales } from './extract.ts';
import { HeatmapFlowLegend } from './flow-legend.tsx';
import { HeatmapPaletteLegend } from './palette-legend.tsx';
import { DEFAULT_HEATMAP_OPTIONS, HEATMAP_FLOW_SOURCE_LABELS, heatmapOptions, type HeatmapOptions } from './options.ts';
import { heatmapDistanceTableModel, heatmapFlowTableModel, heatmapTableModel } from './table-model.ts';
import { useHeatmapFields } from './option-fields.tsx';
import { HEATMAP_FIGURE_GROUPS } from './settings-sections.ts';
import { HEATMAP_PANE_META, HEATMAP_STANDALONE_SET_TARGETS_WIDTH_REM } from './pane-meta.ts';

/**
 * 全部のレイヤーを合わせた、キーごとの押下数のヒートマップ。
 *
 * `extracted`（`extract.ts` の計算結果）を色にして描くだけで、押下数は数え直さない
 * （docs/architecture.md「可視化は計算しない」）。色は常に線形で、シフトキーの枠は描かない。
 * キーのツールチップは面をまたいだ合算の値を出す。キーを選ぶ操作はホストが持つ。
 * 優劣を示す色・強調・順位は出さない。
 *
 * 単体の画面では、Singleの対象の図の下に、Multiの集合の対象の図を格子に並べる（`setTargets`）。
 * 格子に並べる対象を選ぶ操作は、一番上の図と格子の間に置く（`setTargetPicker`）。
 * 一番上の図の色の尺度は、その図の値だけで決める。格子の図の色の尺度は格子の図の全部で共通にし、
 * 格子の図どうしでは同じ押下数のキーが同じ濃さになる。格子の図のキーは押せず、
 * ツールチップは押下数だけを出す。
 */

const NO_SHIFT_STYLES: ReadonlyMap<string, HeatmapShiftStyle> = new Map();

/** 対象の色と点の形（と線種）の見本。色だけに頼らず、形で対象を区別できる。 */
function TargetSwatch({ color, mark }: { readonly color: string | undefined; readonly mark: TargetMark | undefined }) {
  if (color === undefined || mark === undefined) return null;
  const strokeOnly = isStrokeOnlyMark(mark.shape);
  return (
    <svg className="heatmap-set-swatch" viewBox="-10 -5 20 10" aria-hidden="true" data-mark={mark.shape}>
      <line x1={-10} x2={10} y1={0} y2={0} style={{ stroke: color }} strokeWidth={1.5} strokeDasharray={mark.dashed ? TARGET_DASH_ARRAY : undefined} />
      <path
        d={targetMarkPath(mark.shape, 3.4)}
        style={strokeOnly ? { fill: 'none', stroke: color } : { fill: color }}
        strokeWidth={strokeOnly ? 1.8 : undefined}
      />
    </svg>
  );
}

/** 図の見出し行のボタンから開く小窓の中身。表示だけが変わる項目を、グループごとに並べる。 */
function HeatmapFigureSettings({
  options,
  onOptionsChange,
}: {
  readonly options: HeatmapOptions;
  readonly onOptionsChange: (next: HeatmapOptions) => void;
}) {
  const fields = useHeatmapFields(options, onOptionsChange);
  return (
    <>
      {HEATMAP_FIGURE_GROUPS.map((group) => (
        <OptionGroup key={group.id} title={group.title}>
          {group.keys.map((key) => (
            <Fragment key={key}>{fields[key]}</Fragment>
          ))}
        </OptionGroup>
      ))}
    </>
  );
}

function figureProps(layout: Layout, geometry: Geometry, drawStyle: HeatmapDrawStyle, palette: HeatmapPalette) {
  return {
    drawStyle,
    palette,
    layout,
    geometry,
    legends: baseLayerLegends(layout),
    scale: 'linear' as const,
    shiftStyles: NO_SHIFT_STYLES,
    standard: keyboardStandardForGeometryId(geometry.id),
  };
}

/** 線が無い時は属性ごと渡さない（`exactOptionalPropertyTypes`）。 */
function flowProp(flow: HeatmapDiagramFlow | undefined): { readonly flow?: HeatmapDiagramFlow } {
  return flow === undefined ? {} : { flow };
}

/**
 * 図1枚の値の表。押下数の表と、2打鍵の線を出している時はその線の表を、図の代わりに出す。
 * 値は図に渡しているもの（キーの詳細・線の組）から作る。
 */
function HeatmapTables({
  layout,
  geometry,
  extracted,
  title,
  flowSource,
  showFlow,
  quantity,
}: {
  readonly quantity: HeatmapOptions['quantity'];
  readonly layout: Layout;
  readonly geometry: Geometry;
  readonly extracted: HeatmapExtracted;
  readonly title?: string;
  readonly flowSource: HeatmapOptions['flowLineSource'];
  readonly showFlow: boolean;
}) {
  const source = {
    title,
    drawnKeys: heatmapDrawnKeys(layout, geometry),
    legends: baseLayerLegends(layout),
    standard: keyboardStandardForGeometryId(geometry.id),
  };
  return (
    <div className="heatmap-tables">
      <FigureTable
        model={
          quantity === 'distance'
            ? heatmapDistanceTableModel({
                ...source,
                distanceOf: (keyId) => extracted.keyDistance.get(keyId) ?? 0,
                totalDistance: extracted.totalDistance,
              })
            : heatmapTableModel({ ...source, detailOf: (keyId) => extracted.keyDetails.merged.get(keyId), totalPresses: extracted.presses })
        }
      />
      {showFlow ? (
        <FigureTable
          model={heatmapFlowTableModel({
            ...source,
            vectors: extracted.flowLines[flowSource].vectors,
            sourceLabel: HEATMAP_FLOW_SOURCE_LABELS[flowSource],
          })}
        />
      ) : null}
    </div>
  );
}

export function HeatmapBody({
  layout,
  geometry,
  extracted,
  keySelection,
  setTargets,
  setTargetPicker,
  options,
  onOptionsChange,
}: SingleBodyProps<HeatmapExtracted, HeatmapOptions>) {
  const quantityName = options.quantity === 'distance' ? '移動距離' : '打鍵頻度';
  const figureSettings = useFigureSettings(quantityName);
  /** 図の値を表で読む表示にしているか。保存しない */
  const [asTable, setAsTable] = useState(false);
  const tableSwitch = <FigureTableSwitch pressed={asTable} onToggle={() => setAsTable((current) => !current)} target={quantityName} />;
  const flowSource = options.flowLineSource;
  const byDistance = options.quantity === 'distance';
  /** 図に渡す、色にする量・尺度の最大値・距離の指定。色にする量が押下数なら距離の指定は渡さない */
  const quantityProps = (figureExtracted: HeatmapExtracted, maxes: HeatmapScales) =>
    byDistance
      ? { colorCounts: figureExtracted.keyDistance, maxCount: maxes.maxDistance, distance: { totalDistance: figureExtracted.totalDistance } }
      : { colorCounts: figureExtracted.keyCounts, maxCount: maxes.maxCount };
  // 線の太さの尺度は、色の尺度と同じ組で決める。一番上の図は自身の値、格子の図は計算できた格子の図の全部
  const scales = heatmapScales(
    extracted,
    flowSource,
    (setTargets ?? []).map((figure) => figure.state),
  );
  const flowOf = (figureExtracted: HeatmapExtracted, flowMaxWeight: number): HeatmapDiagramFlow | undefined =>
    options.flowLines ? { vectors: figureExtracted.flowLines[flowSource].vectors, maxWeight: flowMaxWeight } : undefined;
  // 格子の図は、描く範囲を全部で共通にする。キーの大きさと位置が図ごとに変わらない
  const setBounds = sharedHeatmapBounds(
    (setTargets ?? []).flatMap((figure) =>
      figure.state.status === 'ready' ? [heatmapBounds(heatmapDrawnKeys(figure.state.layout, figure.state.geometry))] : [],
    ),
  );
  // 凡例は、描いているものだけを並べる。色の帯は、色を塗る描き方（キーの塗り・サーモグラフィ）の多色の時だけ出す
  const legendItems = [
    options.palette === 'multi' && options.drawStyle !== 'none' ? <HeatmapPaletteLegend key="palette" /> : null,
    options.flowLines ? <HeatmapFlowLegend key="flow" source={flowSource} /> : null,
  ].filter((item) => item !== null);
  const legends = legendItems.length === 0 ? undefined : <div className="heatmap-legends">{legendItems}</div>;
  return (
    <div className="heatmap-feature" data-react-feature="heatmap">
      {figureSettings.renderWindow(<HeatmapFigureSettings options={options} onOptionsChange={onOptionsChange} />)}
      {asTable ? (
        <>
          <div className="figure-table-heading">
            <h3 className="heatmap-table-heading">{quantityName}</h3>
            {tableSwitch}
            {figureSettings.toggle}
          </div>
          <HeatmapTables
            layout={layout}
            geometry={geometry}
            extracted={extracted}
            flowSource={flowSource}
            showFlow={options.flowLines}
            quantity={options.quantity}
          />
        </>
      ) : (
        <div className="heatmap-diagrams">
          <HeatmapDiagram
            {...figureProps(layout, geometry, options.drawStyle, options.palette)}
            diagramId="integrated"
            captionAction={
              <>
                {tableSwitch}
                {figureSettings.toggle}
              </>
            }
            {...(legends === undefined ? {} : { captionNote: legends })}
            {...flowProp(flowOf(extracted, scales.top.flowMaxWeight))}
            detailOf={(keyId) => extracted.keyDetails.merged.get(keyId)}
            {...quantityProps(extracted, scales.top)}
            ariaSuffix="（全レイヤー合算・線形）"
            {...(keySelection === undefined ? {} : { keySelection })}
          />
        </div>
      )}
      {setTargetPicker ?? null}
      {setTargets === undefined ? null : (
        <ul className="heatmap-set-grid" aria-label={`他の対象の${quantityName}`}>
          {setTargets.map((figure) => (
            <li key={figure.key} className="heatmap-set-cell" data-heatmap-set-target={figure.key} data-state={figure.state.status}>
              <p className="heatmap-set-name" title={figure.fullName}>
                <TargetSwatch color={figure.color} mark={figure.mark} />
                <span>{figure.label}</span>
              </p>
              {figure.differences.length === 0 ? null : <p className="heatmap-set-diff">{figure.differences.join(' ・ ')}</p>}
              {figure.state.status === 'ready' && asTable ? (
                <HeatmapTables
                  layout={figure.state.layout}
                  geometry={figure.state.geometry}
                  extracted={figure.state.extracted}
                  title={figure.label}
                  flowSource={flowSource}
                  showFlow={options.flowLines}
                  quantity={options.quantity}
                />
              ) : figure.state.status === 'ready' ? (
                <HeatmapDiagram
                  {...figureProps(figure.state.layout, figure.state.geometry, options.drawStyle, options.palette)}
                  title={figure.label}
                  {...flowProp(flowOf(figure.state.extracted, scales.set.flowMaxWeight))}
                  diagramId={`set-${figure.key}`}
                  detailOf={(keyId) => (figure.state.status === 'ready' ? figure.state.extracted.keyDetails.merged.get(keyId) : undefined)}
                  {...quantityProps(figure.state.extracted, scales.set)}
                  ariaSuffix="（全レイヤー合算・線形）"
                  fill
                  countOnlyTooltip
                  {...(setBounds === undefined ? {} : { bounds: setBounds })}
                />
              ) : (
                <p className="heatmap-empty">{figure.state.status === 'failed' ? figure.state.message : '計算中…'}</p>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** 解析設定の小窓に置く項目は無い（描き方は図の表示の小窓）。 */
export function HeatmapSettings(_props: AnalyzerSettingsProps<HeatmapOptions>) {
  return <p className="heatmap-empty">このAnalyzerに解析設定はありません。</p>;
}

/** ペインに渡すもの（`analyzers/pane-parts.tsx`）。 */
export const heatmapAnalyzer = {
  definition: heatmapDefinition,
  ...HEATMAP_PANE_META,
  Body: HeatmapBody,
  Settings: HeatmapSettings,
  defaultOptions: DEFAULT_HEATMAP_OPTIONS,
  urlOptions: heatmapOptions,
  keyDetailsOf: (extracted) => extracted.keyDetails,
  standaloneSetTargets: {
    recommendedWidthRem: HEATMAP_STANDALONE_SET_TARGETS_WIDTH_REM,
  },
} satisfies SingleAnalyzerPaneParts<HeatmapOptions, HeatmapExtracted>;
