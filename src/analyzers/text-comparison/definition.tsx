import { useMemo, useRef } from 'react';
import { PopoverSelect } from '#ui/primitives/popover-select.tsx';
import { bindOption, SelectOptionField } from '#ui/primitives/option-fields.tsx';
import { SeriesMark } from '#ui/charts/series-mark.tsx';
import { TARGET_DASH_ARRAY, targetMark, type TargetMark } from '#ui/theme/target-marks.ts';
import { CONTROL_COLUMN_IDS } from '../comparison-column-values.ts';
import { CopyImageControl } from '../copy-image-control.tsx';
import { FigureTable } from '../figure-table-view.tsx';
import { FIGURE_INSET, FONT_SIZE } from '../figure-text.ts';
import type { AnalyzerSettingsProps, FigureImageSource, SetAnalyzerPaneParts, SetBodyProps } from '../pane-parts.tsx';
import { useSharedScale } from '../shared-scale.tsx';
import { useElementWidth } from '../use-element-width.tsx';
import { textComparisonDefinition, type TextComparisonExtracted } from './extract.ts';
import { TEXT_COMPARISON_TEXTS } from './texts.ts';
import {
  LEGEND_SWATCH_WIDTH,
  ownRangeOf,
  textColumnLabels,
  textComparisonCaption,
  textComparisonFigure,
  textComparisonRows,
  textComparisonTableModel,
  valueAxis,
  type TextColumnLabel,
  type TextComparisonFigure,
  type TextComparisonLine,
  VERTICAL_LABEL_STEP,
} from './figure-model.ts';
import { DEFAULT_TEXT_COMPARISON_OPTIONS, textComparisonOptions, type TextComparisonOptions } from './options.ts';
import { TEXT_COMPARISON_PANE_META, TEXT_COMPARISON_QUANTITY_NAME, textComparisonValueText } from './pane-meta.ts';
import './text-comparison-view.css';

/**
 * テキスト別の比較の可視化。
 *
 * 抽出の結果（`extract.ts`）の値を、`figure-model.ts`が決めた座標に置くだけで、計算し直さない。
 * 横軸にテキスト、縦軸に選んだ量を取り、配列ごとに点を線でつなぐ。図の下に、行が配列・列がテキストの値の表を置く。
 * 大小が入れ替わったかの判定の文や印・順位・テキストをまとめた値は出さない。系列の色と印はホストが集合の中で配ったもの。
 */

export interface TextComparisonRowContext {
  readonly targetKey: string;
  readonly label: string;
  /** 集合によらない完全な名前。hover（`title`属性）に出す。 */
  readonly fullName: string;
  readonly color: string;
  readonly mark: TargetMark;
}

export type TextComparisonBodyProps = SetBodyProps<TextComparisonExtracted, TextComparisonOptions, TextComparisonRowContext>;

/** まだ幅を測っていない間に描く幅 [px]。 */
const FALLBACK_WIDTH = 640;
const FALLBACK_CONTEXT = { label: '—', fullName: '', color: 'var(--text-muted)', mark: targetMark(0) };

const FAILURE_TEXT = {
  body: '本文を取得できなかったので、値を出していないテキスト',
  reading: '読みに直せなかったので、値を出していないテキスト',
} as const;

function TextComparisonChart({
  figure,
  columns,
  lines,
  contexts,
  quantity,
}: {
  readonly figure: TextComparisonFigure;
  readonly columns: readonly TextColumnLabel[];
  readonly lines: readonly TextComparisonLine[];
  readonly contexts: ReadonlyMap<string, { readonly label: string; readonly fullName: string; readonly color: string; readonly mark: TargetMark }>;
  readonly quantity: TextComparisonOptions['quantity'];
}) {
  const { plot } = figure;
  const contextOf = (targetKey: string) => contexts.get(targetKey) ?? FALLBACK_CONTEXT;
  return (
    <svg
      className="text-comparison-svg"
      viewBox={`0 0 ${figure.width} ${figure.height}`}
      width={figure.width}
      height={figure.height}
      role="img"
      aria-label={`${textComparisonCaption(quantity)}の図: ${lines.map((line) => contextOf(line.targetKey).label).join('、')}`}
    >
      {figure.yTicks.map((tick) => (
        <g key={tick.value}>
          <line className="text-comparison-grid-line" x1={plot.left} x2={plot.right} y1={tick.y} y2={tick.y} />
          <text className="text-comparison-tick" x={plot.left - 6} y={tick.y} textAnchor="end" dominantBaseline="middle">
            {tick.text}
          </text>
        </g>
      ))}
      <text className="text-comparison-y-title" x={FIGURE_INSET} y={plot.top - 10} data-text-comparison-y-title="">
        {figure.yTitle}
      </text>
      {columns.map((column, index) => {
        const x = figure.columnXs[index] ?? plot.left;
        const failed = column.failure !== undefined;
        return (
          <g key={column.id} data-text-comparison-column={column.id} data-failed={failed || undefined}>
            <line className="text-comparison-column-line" x1={x} x2={x} y1={plot.top} y2={plot.bottom} />
            <text
              className="text-comparison-column-label"
              x={x}
              y={figure.labelTop}
              textAnchor="middle"
              dominantBaseline={figure.labelOrientation === 'horizontal' ? 'hanging' : undefined}
              fontSize={FONT_SIZE}
            >
              <title>{failed ? `${column.name}（${FAILURE_TEXT[column.failure]}）` : column.name}</title>
              {figure.labelOrientation === 'horizontal'
                ? column.short
                : // SVGの縦書きの指定（writing-mode）ではChromiumが字を重ねて描くので、1字ずつ行を送って縦に積む
                  [...column.short].map((char, index) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: 字の順が同一性
                    <tspan key={index} x={x} dy={VERTICAL_LABEL_STEP}>
                      {char}
                    </tspan>
                  ))}
            </text>
          </g>
        );
      })}
      {figure.groups.map((group) => (
        <g key={`${group.label}:${group.x1}`} className="text-comparison-group">
          <line className="text-comparison-group-line" x1={group.x1} x2={group.x2} y1={group.y} y2={group.y} />
          <text className="text-comparison-group-label" x={(group.x1 + group.x2) / 2} y={group.y + 15} textAnchor="middle" fontSize={FONT_SIZE}>
            {group.label}
          </text>
        </g>
      ))}
      {figure.lines.map((line) => {
        const context = contextOf(line.targetKey);
        return (
          <g key={line.targetKey} data-text-comparison-series={line.targetKey}>
            {line.segments.map((segment) => (
              <path
                key={segment[0]?.column}
                className="text-comparison-line"
                d={segment.map((point, index) => `${index === 0 ? 'M' : 'L'}${point.x},${point.y}`).join(' ')}
                style={{ stroke: context.color }}
                fill="none"
                strokeDasharray={context.mark.dashed ? TARGET_DASH_ARRAY : undefined}
              />
            ))}
            {line.points.map((point) => (
              <SeriesMark key={point.column} className="text-comparison-point" mark={context.mark} color={context.color} x={point.x} y={point.y}>
                <title>{`${context.label} ${columns[point.column]?.name ?? ''}: ${textComparisonValueText(quantity, point.value)}`}</title>
              </SeriesMark>
            ))}
          </g>
        );
      })}
      {figure.legend.map((item) => {
        const context = contextOf(item.targetKey);
        return (
          <g
            key={item.targetKey}
            className="text-comparison-legend"
            transform={`translate(${item.x},${item.y})`}
            data-text-comparison-legend={item.targetKey}
          >
            <title>{context.fullName || context.label}</title>
            <line
              className="text-comparison-line"
              x1={0}
              x2={LEGEND_SWATCH_WIDTH}
              style={{ stroke: context.color }}
              strokeDasharray={context.mark.dashed ? TARGET_DASH_ARRAY : undefined}
            />
            <SeriesMark className="text-comparison-point" mark={context.mark} color={context.color} x={LEGEND_SWATCH_WIDTH / 2} y={0} />
            <text className="text-comparison-legend-label" x={LEGEND_SWATCH_WIDTH + 6} dominantBaseline="middle" fontSize={FONT_SIZE}>
              {context.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/**
 * テキスト別の比較の本体。対象が空の時はホストが選ぶボタンを出し、本体は呼ばれない。
 * 配列ごとの失敗・計算中（抽出の値として届くメンバー単位の状態）は図の下に行で出し、テキストの失敗は列の名前とまとめた知らせで出す。
 */
export function TextComparisonBody({ extracted, order, rowContext, options, copyFigureImage }: TextComparisonBodyProps) {
  const quantity = options.quantity;
  const measureRef = useRef<HTMLDivElement>(null);
  const figureRef = useRef<HTMLElement>(null);
  const [measured, measureFigure] = useElementWidth(measureRef);
  const width = measured === undefined || measured <= 0 ? FALLBACK_WIDTH : measured;

  const columns = useMemo(() => textColumnLabels(extracted.columns), [extracted.columns]);
  const rows = useMemo(() => textComparisonRows(extracted, order, quantity), [extracted, order, quantity]);
  const lines = useMemo(() => rows.flatMap((row) => (row.kind === 'line' ? [row.line] : [])), [rows]);
  const contexts = useMemo(
    () => new Map(order.map((targetKey) => [targetKey, rowContext.get(targetKey) ?? FALLBACK_CONTEXT] as const)),
    [order, rowContext],
  );
  const range = useSharedScale(`text-comparison:${quantity}`, ownRangeOf(lines));
  const figure = useMemo(
    () =>
      range === undefined
        ? undefined
        : textComparisonFigure({
            width,
            columns,
            lines,
            legendLabels: lines.map((line) => contexts.get(line.targetKey)?.label ?? '—'),
            axis: valueAxis(range),
            quantity,
          }),
    [range, width, columns, lines, contexts, quantity],
  );
  const table = useMemo(() => textComparisonTableModel(columns, lines, contexts, quantity), [columns, lines, contexts, quantity]);

  const imageSource = (): FigureImageSource | undefined => {
    const svg = figureRef.current?.querySelector<SVGSVGElement>('.text-comparison-svg');
    const caption = figureRef.current?.querySelector('figcaption');
    return svg == null || caption == null ? undefined : { svg, caption };
  };

  const failedColumns = (['body', 'reading'] as const).flatMap((stage) => {
    const names = columns.filter((column) => column.failure === stage).map((column) => column.name);
    return names.length === 0 ? [] : [{ stage, names }];
  });
  const failedRows = rows.flatMap((row) => (row.kind === 'failed' ? [row] : []));
  const pendingRows = rows.flatMap((row) => (row.kind === 'pending' ? [row] : []));

  return (
    <section className="text-comparison-feature" data-react-feature="text-comparison">
      {failedColumns.map(({ stage, names }) => (
        <p key={stage} className="text-comparison-notice" role="alert" data-text-comparison-failed-texts={stage}>
          {FAILURE_TEXT[stage]}: {names.join('、')}
        </p>
      ))}

      {figure === undefined ? (
        <p className="text-comparison-notice" data-text-comparison-empty="">
          値を出せる対象がありません。
        </p>
      ) : (
        <>
          <div className="text-comparison-heading">
            {copyFigureImage === undefined ? null : <CopyImageControl copyFigureImage={copyFigureImage} source={imageSource} />}
          </div>
          <figure className="text-comparison-figure" ref={figureRef}>
            <div ref={measureFigure} className="text-comparison-figure-wrap">
              <TextComparisonChart figure={figure} columns={columns} lines={lines} contexts={contexts} quantity={quantity} />
            </div>
            <figcaption className="text-comparison-caption">{textComparisonCaption(quantity)}</figcaption>
          </figure>
          <FigureTable model={table} />
        </>
      )}

      {failedRows.length > 0 || pendingRows.length > 0 ? (
        <ul className="text-comparison-rows">
          {failedRows.map((row) => (
            <li key={row.targetKey} data-text-comparison-row="failed">
              <span title={contexts.get(row.targetKey)?.fullName}>{contexts.get(row.targetKey)?.label ?? '—'}</span>
              <span role="alert">{row.message}</span>
            </li>
          ))}
          {pendingRows.map((row) => (
            <li key={row.targetKey} data-text-comparison-row="pending">
              <span title={contexts.get(row.targetKey)?.fullName}>{contexts.get(row.targetKey)?.label ?? '—'}</span>
              <span aria-busy="true">計算中…</span>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

const QUANTITY_CHOICES = CONTROL_COLUMN_IDS.map((id) => ({ value: id, label: TEXT_COMPARISON_QUANTITY_NAME[id] }));

/** 図と表に出す量の選択。 */
export function TextComparisonSettings({ options, onOptionsChange }: AnalyzerSettingsProps<TextComparisonOptions>) {
  return (
    <div className="option-groups">
      <SelectOptionField
        label="量"
        binding={bindOption(options, DEFAULT_TEXT_COMPARISON_OPTIONS, onOptionsChange, 'quantity')}
        choices={QUANTITY_CHOICES}
      />
    </div>
  );
}

/** ペインの見出しの行に置く量の選択。項目名は画面に出さず、読み上げ名にだけ使う。解析設定の小窓の「量」と同じ値を読み書きする。 */
export function TextComparisonHeaderControl({ options, onOptionsChange }: AnalyzerSettingsProps<TextComparisonOptions>) {
  return (
    <PopoverSelect label="量" value={options.quantity} choices={QUANTITY_CHOICES} onChange={(quantity) => onOptionsChange({ ...options, quantity })} />
  );
}

/** ペインに渡すもの（`analyzers/pane-parts.tsx`）。 */
export const textComparisonAnalyzer = {
  definition: textComparisonDefinition,
  ...TEXT_COMPARISON_PANE_META,
  Body: TextComparisonBody,
  Settings: TextComparisonSettings,
  HeaderControl: TextComparisonHeaderControl,
  defaultOptions: DEFAULT_TEXT_COMPARISON_OPTIONS,
  urlOptions: textComparisonOptions,
  rowContext: ({ targetKey, label, fullName, color, mark }) => {
    if (color === undefined || mark === undefined) return undefined;
    return { targetKey, label, fullName, color, mark };
  },
  textSet: TEXT_COMPARISON_TEXTS,
  // 配列の数 × 13本のテキストでTraceを作るので、Workspaceでは画面に入るまで計算しない
  computeOnlyWhenOnScreen: true,
} satisfies SetAnalyzerPaneParts<TextComparisonOptions, TextComparisonExtracted, TextComparisonRowContext>;
