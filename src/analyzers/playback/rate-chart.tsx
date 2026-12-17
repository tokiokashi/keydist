import { useMemo, useState, type MouseEvent } from 'react';
import type { PlaybackRateChartPoint } from '#interpretation/timing/playback.ts';
import {
  RATE_CHART_HEIGHT,
  RATE_CHART_LEGEND_LABEL_GAP,
  RATE_CHART_LEGEND_SWATCH_WIDTH,
  RATE_CHART_MARGIN,
  RATE_CHART_WIDTH,
  rateChartLegend,
  rateChartModel,
  rateChartOwnRange,
  rateChartPositionAt,
  rateChartReadout,
  rateChartX,
  type RateChartSpan,
} from './rate-chart-model.ts';
import { viewXFromClient } from '../chart-frame.ts';
import { useSharedScale } from '../shared-scale.tsx';
import { useTextLanguage } from '../text-language-context.tsx';
import { kanaUnitOf } from '../unit-words.ts';
import { FigureTable } from '../figure-table-view.tsx';
import { rateChartTableModel } from './table-model.ts';

/** 縦軸の単位（1秒あたりの数）はペインの設定で変わらないので、キーは1つ */
const PLAYBACK_RATE_SCALE_KEY = 'playback:rate';

/**
 * かな毎秒・アクション毎秒の平均の推移。値は抽出が出した点を並べるだけで、ここでは計算しない。
 * グラフを押すと、その位置へ再生位置を移す。ChainとArpeggioの区間は、配列図の表示の小窓で表示を選んだものだけを帯で示す。
 * ステップの時間が延びた理由（同指の移動・全指の移動・待機）は、図の下端に細い帯で常に示す。
 */
export interface PlaybackRateChartProps {
  readonly points: readonly PlaybackRateChartPoint[];
  readonly cursor: number;
  readonly showChain: boolean;
  readonly showArpeggio: boolean;
  /** 図に出す再生位置の区間。渡さなければ全体を出す */
  readonly span?: RateChartSpan;
  /** 図の代わりに、同じ値の表を出す。図は隠すだけで消さない（縦軸を揃える報告を、並んだペインに出し続けるため） */
  readonly asTable?: boolean;
  readonly onSeek: (cursor: number) => void;
}

const PLOT_HEIGHT = RATE_CHART_HEIGHT - RATE_CHART_MARGIN.top - RATE_CHART_MARGIN.bottom;
const PLOT_RIGHT = RATE_CHART_WIDTH - RATE_CHART_MARGIN.right;

export function PlaybackRateChart({ points, cursor, showChain, showArpeggio, span, asTable = false, onSeek }: PlaybackRateChartProps) {
  const [hovered, setHovered] = useState<number | undefined>(undefined);
  const language = useTextLanguage();
  const kana = kanaUnitOf(language);
  // 縦軸は、並んだ打鍵再生のペイン全部を含む範囲（配るものが無ければ自分の範囲）
  const sharedRange = useSharedScale(PLAYBACK_RATE_SCALE_KEY, rateChartOwnRange(points));
  const display = { chain: showChain, arpeggio: showArpeggio };
  const model = rateChartModel(points, display, sharedRange, span);
  const legend = rateChartLegend(display, kana);
  // 表の中身は再生位置に依らない。再生中は毎ステップ描画し直すので、区間と表示が変わった時だけ作り直す
  const spanStart = span?.start;
  const spanEnd = span?.end;
  const table = useMemo(() => {
    if (!asTable) return undefined;
    const tableSpan = spanStart === undefined || spanEnd === undefined ? undefined : { start: spanStart, end: spanEnd };
    return rateChartTableModel(points, { chain: showChain, arpeggio: showArpeggio }, language, tableSpan);
  }, [asTable, points, showChain, showArpeggio, language, spanStart, spanEnd]);
  if (model === undefined) {
    return <p className="playback-empty">打てる文字がありません。</p>;
  }

  const positionOf = (event: MouseEvent<SVGRectElement>) => {
    const svg = event.currentTarget.ownerSVGElement;
    if (svg === null) return 0;
    const bounds = svg.getBoundingClientRect();
    if (bounds.width === 0) return 0;
    return rateChartPositionAt(viewXFromClient(event.clientX, bounds.left, bounds.width), model.total, model.start);
  };

  const shown = points[hovered ?? cursor] ?? points[0];
  const cursorX = rateChartX(Math.min(Math.max(cursor - model.start, 0), model.total), model.total);

  return (
    <>
      {table === undefined ? null : <FigureTable model={table} />}
      <div className="playback-rate-chart" data-playback-rate-chart hidden={asTable}>
        <svg
          viewBox={`0 0 ${RATE_CHART_WIDTH} ${RATE_CHART_HEIGHT}`}
          role="img"
          aria-label={`${kana}毎秒とアクション毎秒の推移`}
          data-playback-rate-total={model.total}
        >
          <g aria-label="凡例" className="playback-rate-legend">
            {legend.map((item) => (
              <g key={item.kind}>
                {item.kind === 'kana' || item.kind === 'action' ? (
                  <line x1={item.x} y1={14} x2={item.x + RATE_CHART_LEGEND_SWATCH_WIDTH} y2={14} className={`playback-rate-line-${item.kind}`} />
                ) : (
                  <rect x={item.x} y={8} width={RATE_CHART_LEGEND_SWATCH_WIDTH} height={12} className={`playback-rate-band-${item.kind}`} />
                )}
                <text x={item.x + RATE_CHART_LEGEND_SWATCH_WIDTH + RATE_CHART_LEGEND_LABEL_GAP} y={18}>
                  {item.label}
                </text>
              </g>
            ))}
          </g>

          {model.yTicks.map((tick) => (
            <g key={tick.value}>
              <line x1={RATE_CHART_MARGIN.left} y1={tick.position} x2={PLOT_RIGHT} y2={tick.position} className="playback-rate-grid" />
              <text x={RATE_CHART_MARGIN.left - 8} y={tick.position + 4} textAnchor="end" className="playback-rate-tick">
                {tick.value.toFixed(1)}
              </text>
            </g>
          ))}

          {model.bands.map((band) => (
            <rect
              key={`${band.kind}-${band.x}`}
              x={band.x}
              y={band.y}
              width={band.width}
              height={band.height}
              className={`playback-rate-band-${band.kind}`}
              data-playback-rate-band={band.kind}
            />
          ))}

          {model.kanaPath === '' ? null : <path d={model.kanaPath} className="playback-rate-line-kana" fill="none" />}
          {model.actionPath === '' ? null : <path d={model.actionPath} className="playback-rate-line-action" fill="none" />}
          {model.kanaDots.map((dot) => (
            <circle key={`k-${dot.x}`} cx={dot.x} cy={dot.y} r={2.5} className="playback-rate-dot-kana" />
          ))}
          {model.actionDots.map((dot) => (
            <circle key={`a-${dot.x}`} cx={dot.x} cy={dot.y} r={2.5} className="playback-rate-dot-action" />
          ))}

          <line
            data-playback-rate-cursor-line
            x1={cursorX}
            y1={RATE_CHART_MARGIN.top}
            x2={cursorX}
            y2={RATE_CHART_HEIGHT - RATE_CHART_MARGIN.bottom}
            className="playback-rate-cursor"
          />

          {model.xTicks.map((tick) => (
            <text key={tick.value} x={tick.position} y={RATE_CHART_HEIGHT - 8} textAnchor="middle" className="playback-rate-tick">
              {tick.value}
            </text>
          ))}

          {/* biome-ignore lint/a11y/noStaticElementInteractions: 図の上のポインタ操作で位置を選ぶ補助。キーボードでは同じ位置を再生位置のスライダーで動かせる */}
          <rect
            data-playback-rate-hit
            x={RATE_CHART_MARGIN.left}
            y={RATE_CHART_MARGIN.top}
            width={PLOT_RIGHT - RATE_CHART_MARGIN.left}
            height={PLOT_HEIGHT}
            fill="transparent"
            onPointerMove={(event) => setHovered(positionOf(event))}
            onPointerLeave={() => setHovered(undefined)}
            onClick={(event) => onSeek(positionOf(event))}
          />
        </svg>
        <p className="playback-rate-readout" data-playback-rate-readout aria-live="off">
          {rateChartReadout(shown, language)}
        </p>
      </div>
    </>
  );
}
