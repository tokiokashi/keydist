import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type RefObject } from 'react';
import type { Geometry, GeometrySplit, Key, Point } from '#input/shapes/geometry.ts';
import { drawnKeyX, drawnPointX } from '#input/shapes/drawn-key-spans.ts';
import type { Layout } from '#input/layouts/types.ts';
import { keyboardStandardForGeometryId } from '#input/shapes/key-labels.ts';
import type { KeyDetails } from '#interpretation/key-detail.ts';
import type { TraceSummary } from '#trace/generate.ts';
import type { BigramVector, FingerClass, RelativeVector } from '../bigram-vectors.ts';
import {
  edgeKind,
  FLOW_COLORS,
  FLOW_GRADIENT_END_OPACITY,
  FLOW_GRADIENT_START_OPACITY,
  flowEdgePath,
  flowLineWidth,
  scaleKeyboardFlowWeight,
  type KeyboardFlowWeightScale,
} from '../keyboard-flow-lines.ts';
import { bigramFlowDefinition, type BigramFlowExtracted, type BigramFlowHandProfile } from './extract.ts';
import { MIN_POLAR_BANDWIDTH_DEGREES, movementPlotScale } from './movement-profile-scale.ts';
import {
  computeOutgoingMaxWeight,
  bigramFlowOptions,
  DEFAULT_BIGRAM_FLOW_OPTIONS,
  orderKeyboardFlowVectors,
  resolveKeyboardFlowMaxWeight,
  type BigramFlowOptions,
  type KeyboardFlowHoverScale,
  type KeyboardFlowLayerOrder,
} from './options.ts';
import {
  bindOption,
  CheckboxOptionField,
  OptionField,
  OptionGroup,
  RangeOptionField,
  SegmentedOptionField,
  SelectOptionField,
  type OptionBinding,
} from '#ui/primitives/option-fields.tsx';
import { useFigureSettings } from '#ui/primitives/figure-settings.tsx';
import { InfoButton } from '#ui/primitives/info-button.tsx';
import { AREA_HEIGHT, AREA_WIDTH, fitKeyboardToArea, KEY_PITCH, repeatLabelScale } from './keyboard-flow-area.ts';
import { BIGRAM_FLOW_PANE_META } from './pane-meta.ts';
import { keyDetailTooltip, keyName } from '../key-detail-view.ts';
import type { AnalyzerSettingsProps, KeySelectionProps, SingleAnalyzerPaneParts } from '../pane-parts.tsx';
import { useSharedScale } from '../shared-scale.tsx';
import { skippedCharsText } from './skipped-text.ts';
import {
  flowEdgeLabel,
  formatMeanDistance,
  formatMagnitude,
  formatRollRate,
  keyboardFlowTableModel,
  KEYBOARD_FLOW_TABLE_CAPTION,
  RELATIVE_VECTORS_TABLE_CAPTION,
  relativeVectorsTableModel,
  rollRates,
} from './table-model.ts';
import { FigureTable, FigureTableSwitch } from '../figure-table-view.tsx';
import './bigram-vector-view.css';

/**
 * Bigram Flowの可視化（definition.tsx。docs/architecture.md「Analyzerの契約は
 * 純粋な部分だけをanalyzers/contract.tsに置く。可視化のcomponentとの結び付けは
 * 各Analyzerのdefinition.tsxで行う」）。
 *
 * ここのcomponentは`BigramFlowExtracted`（`extract.ts`が計算した結果）と
 * 見た目だけの設定を受け取って描くだけで、`bigram-vectors.ts`の集計関数を
 * 呼び返さない。例外は次の、抽出結果の数値を変えない軽い表示変換だけ:
 * - pixel座標への変換（`chartPoint` `edgePath` `polarPoint` `smoothClosedPath`）
 * - 重ね順の並べ替え（`orderKeyboardFlowVectors`。`layerOrder`は見た目だけの設定）
 * - 線幅のスケール変換（`scaleKeyboardFlowWeight` `weightScale`）
 * - ホバー中のキー限定強調（`hoveredKeyId`はephemeralなUI状態で抽出に含められない）
 * - `polarGain`によるpolar plotの表示倍率（KDE密度の値自体は変えない。
 *   `movement-profile-scale.ts`のコメント参照）
 *
 * 本体（`BigramFlowBody`）と解析設定（`BigramFlowSettings`）は置かれる場所を知らない。
 * 見出し・説明・配列名・戻す操作・URLはホストが持つ（docs/architecture.md「Analyzerがペインに渡すもの」）。
 */

const FINGER_OPTIONS: readonly { id: FingerClass; label: string }[] = [
  { id: 'index', label: '人' },
  { id: 'middle', label: '中' },
  { id: 'ring', label: '薬' },
  { id: 'pinky', label: '小' },
];

function bounds(keys: readonly Key[], split: GeometrySplit | undefined) {
  const xs = keys.map((key) => drawnKeyX(key, split));
  const ys = keys.map((key) => key.y);
  return {
    minX: Math.min(...xs),
    maxX: Math.max(...xs),
    minY: Math.min(...ys),
    maxY: Math.max(...ys),
  };
}

/**
 * minX/minYは「エリアの左上(0,0)に対応する物理座標」。キー中心の最小値からエリア中央へ寄せる
 * ぶんだけずらした値を渡す（`KeyboardFlow`の`origin`）。縮尺は全物理配列で共通。
 * 分割する物理配列は、`split` を渡すと左右の手の間を詰めて描く。
 */
interface ChartOrigin {
  readonly minX: number;
  readonly minY: number;
  readonly split: GeometrySplit | undefined;
  /** 打鍵のキーidから、そのキーの列を引く。分割する物理配列の左右を、キーの列で決めるため（`drawnKeyX`）。 */
  readonly colOf: (keyIds: readonly string[]) => number | undefined;
}

/**
 * 物理座標を図の座標へ直す。`col`を渡した点はキーの位置なので左右をキーの列で決め、
 * 渡さない点（物理配列に無いキーを打った打鍵など、キーを引けない点）だけは座標で決める。
 */
function chartPoint(point: Point, origin: ChartOrigin, col?: number | undefined) {
  const x = col === undefined ? drawnPointX(point.x, origin.split) : drawnKeyX({ x: point.x, col }, origin.split);
  return {
    x: (x - origin.minX) * KEY_PITCH,
    y: (point.y - origin.minY) * KEY_PITCH,
  };
}

function edgePath(vector: BigramVector, origin: ChartOrigin): string {
  return flowEdgePath(chartPoint(vector.from, origin, origin.colOf(vector.fromKeyIds)), chartPoint(vector.to, origin, origin.colOf(vector.toKeyIds)));
}

function weightScale(weight: number, maxWeight: number): number {
  if (maxWeight <= 1) return 1;
  return Math.log1p(weight) / Math.log1p(maxWeight);
}

/** hoveredKeyIdはephemeralなUI状態（抽出options.tsに含まれない）なので、ここでその場で数える。 */
function outgoingCounts(
  vectors: readonly BigramVector[],
  hoveredKeyId: string | null,
): { readonly total: number; readonly destinations: ReadonlyMap<string, number> } {
  const destinations = new Map<string, number>();
  if (hoveredKeyId === null) return { total: 0, destinations };

  let total = 0;
  for (const vector of vectors) {
    if (!vector.fromKeyIds.includes(hoveredKeyId)) continue;
    total += vector.weight;
    for (const keyId of vector.toKeyIds) {
      destinations.set(keyId, (destinations.get(keyId) ?? 0) + vector.weight);
    }
  }
  return { total, destinations };
}

function badgeWidth(text: string): number {
  return Math.max(18, 8 + text.length * 6);
}

/**
 * 図の描かれる幅（px。0は未計測）と、連打ラベルの拡大率の上限。
 * 上限は図の置き場がCSSで決める（`--flow-repeat-label-max-scale`。無ければ上限なし）。
 * 置き場が高さに合わせて図を縮める時（Workspaceのペイン）だけ宣言されるので、ここでは置き場を知らずに済む。
 */
function useKeyboardFigureSize(): [RefObject<SVGSVGElement | null>, number, number] {
  const ref = useRef<SVGSVGElement | null>(null);
  const [width, setWidth] = useState(0);
  const [maxScale, setMaxScale] = useState(Number.POSITIVE_INFINITY);
  // 初回の描画前に幅を測る（測る前の1フレームだけ線が細く出るのを避ける）。
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    // 高さに合わせて縮む置き場（Workspaceのペイン）では、図は要素の枠より小さく描かれる（縦横比を保って枠の中に収まる）。
    // 線の太さを決める倍率は実際に描かれる幅で測る。幅で決まる置き場では枠の幅と一致する。
    const update = () => {
      const rect = el.getBoundingClientRect();
      setWidth(Math.min(rect.width, (rect.height * AREA_WIDTH) / AREA_HEIGHT));
      const declared = Number.parseFloat(getComputedStyle(el).getPropertyValue('--flow-repeat-label-max-scale'));
      setMaxScale(declared > 0 ? declared : Number.POSITIVE_INFINITY);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width, maxScale];
}

function KeyboardFlow({
  geometry,
  layout,
  vectors,
  repeatCounts,
  maxWeight,
  selectedFingers,
  lineScale,
  layerOrder,
  hoverScale,
  showRepeatBadge,
  keyDetails,
  keySelection,
}: {
  geometry: Geometry;
  layout: Layout;
  /** キーのツールチップの値。面をまたいだ合算 */
  keyDetails: KeyDetails;
  /** キーの選択。渡さなければ、キーは押せない */
  keySelection?: KeySelectionProps | undefined;
  vectors: readonly BigramVector[];
  repeatCounts: ReadonlyMap<string, number>;
  maxWeight: number;
  selectedFingers: readonly FingerClass[];
  lineScale: KeyboardFlowWeightScale;
  layerOrder: KeyboardFlowLayerOrder;
  hoverScale: KeyboardFlowHoverScale;
  showRepeatBadge: boolean;
}) {
  const reduceMotion = useReducedMotion();
  const keys = useMemo(() => geometry.grid.flat(), [geometry]);
  const keyBounds = useMemo(() => bounds(keys, geometry.split), [keys, geometry.split]);
  const [hoveredKeyId, setHoveredKeyId] = useState<string | null>(null);
  // 描画エリアは物理配列によらず固定。キーボードは中央に置き、自作の物理配列が収まらない時だけ縮める。
  const fit = useMemo(() => fitKeyboardToArea(keyBounds.maxX - keyBounds.minX, keyBounds.maxY - keyBounds.minY), [keyBounds]);
  const origin = useMemo(
    (): ChartOrigin => ({
      minX: keyBounds.minX - fit.originX / KEY_PITCH,
      minY: keyBounds.minY - fit.originY / KEY_PITCH,
      split: geometry.split,
      colOf: (keyIds) => {
        for (const keyId of keyIds) {
          const key = geometry.keys.get(keyId);
          if (key !== undefined) return key.col;
        }
        return undefined;
      },
    }),
    [keyBounds, fit, geometry],
  );
  const [stageRef, stageWidth, labelMaxScale] = useKeyboardFigureSize();
  // 画面上のSVG幅 / ユーザー座標の幅（自作配列を縮めた分も含める）。縮んだ時に線と連打ラベルだけを読める大きさに保つのに使う。
  const zoom = stageWidth > 0 ? (stageWidth / AREA_WIDTH) * fit.shrink : fit.shrink;
  const badgeScale = repeatLabelScale(zoom, labelMaxScale);
  const areaCenterX = AREA_WIDTH / 2;
  const areaCenterY = AREA_HEIGHT / 2;
  // 重ね順（layerOrder）は見た目だけの設定なので、抽出済みvectorをここで並べ替える。
  const allFlowVectors = useMemo(() => orderKeyboardFlowVectors(vectors, layerOrder), [vectors, layerOrder]);
  const hoverCounts = useMemo(() => outgoingCounts(allFlowVectors, hoveredKeyId), [allFlowVectors, hoveredKeyId]);
  const keyMaxWeight = useMemo(() => computeOutgoingMaxWeight(allFlowVectors, hoveredKeyId), [allFlowVectors, hoveredKeyId]);
  // グラデーションのidは文書全体で一意でなければならない。Workspaceで同じ図を複数並べると、
  // 固定のid（`flow-gradient-0`等）では後のペインの線が先頭のペインの定義を参照してしまい、
  // 別の配列の色と座標で塗られる。useIdの`:`はurl(#...)で扱いにくいので落とす。
  const gradientScope = useId().replace(/:/g, '');
  const gradientId = (index: number) => `flow-gradient-${gradientScope}-${index}`;
  const gradientIndexById = useMemo(() => new Map(allFlowVectors.map((vector, index) => [vector.id, index] as const)), [allFlowVectors]);
  const showRollDirection = selectedFingers.length === 2;
  const standard = keyboardStandardForGeometryId(geometry.id);

  return (
    <div className="flow-stage">
      <svg
        ref={stageRef}
        className="flow-keyboard-svg"
        viewBox={`0 0 ${AREA_WIDTH} ${AREA_HEIGHT}`}
        role={keySelection === undefined ? 'img' : 'group'}
        aria-label={KEYBOARD_FLOW_TABLE_CAPTION}
      >
        {/* 自作の物理配列がエリアに収まらない時だけshrinkが1未満。エリアの中心を軸に縮める。 */}
        <g
          data-flow-shrink={fit.shrink}
          transform={
            fit.shrink === 1 ? undefined : `translate(${areaCenterX} ${areaCenterY}) scale(${fit.shrink}) translate(${-areaCenterX} ${-areaCenterY})`
          }
        >
          <g className="flow-key-layer">
            {keys.map((key) => {
              const point = chartPoint(key, origin, key.col);
              const keyClass =
                key.finger[1] === 'P'
                  ? 'pinky'
                  : key.finger[1] === 'R'
                    ? 'ring'
                    : key.finger[1] === 'M'
                      ? 'middle'
                      : key.finger[1] === 'I'
                        ? 'index'
                        : undefined;
              const selected = keyClass !== undefined && selectedFingers.includes(keyClass);
              const label = layout.legends.get(key.id) ?? key.id;
              const tooltip = keyDetailTooltip(keyName(key.id, layout.legends.get(key.id), standard), keyDetails.merged.get(key.id));
              const chosen = keySelection?.selectedKeyId === key.id;
              const interactive =
                keySelection === undefined
                  ? {}
                  : {
                      role: 'button',
                      tabIndex: 0,
                      'aria-pressed': chosen,
                      'aria-label': tooltip.split('\n')[0],
                      onClick: (event: MouseEvent<SVGGElement>) => keySelection.onKeyPress(key.id, event.currentTarget),
                      onKeyDown: (event: KeyboardEvent<SVGGElement>) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          keySelection.onKeyPress(key.id, event.currentTarget);
                        } else if (event.key === 'Escape' && keySelection.selectedKeyId !== undefined) {
                          event.stopPropagation();
                          keySelection.onClear();
                        }
                      },
                    };
              return (
                <g
                  className="flow-key"
                  data-key-id={key.id}
                  data-selected={selected || undefined}
                  data-key-selected={chosen || undefined}
                  data-hovered={hoveredKeyId === key.id || undefined}
                  key={key.id}
                  transform={`translate(${point.x} ${point.y})`}
                  onPointerEnter={() => setHoveredKeyId(key.id)}
                  onPointerLeave={() => setHoveredKeyId((current) => (current === key.id ? null : current))}
                  {...interactive}
                >
                  <title>{tooltip}</title>
                  <rect x="-21" y="-19" width="42" height="38" rx="8" />
                  <text y="1" textAnchor="middle" dominantBaseline="middle">
                    {label.length > 3 ? label.slice(0, 3) : label}
                  </text>
                  <text className="flow-key-id" y="13" textAnchor="middle">
                    {key.id}
                  </text>
                </g>
              );
            })}
          </g>

          <defs>
            {allFlowVectors.map((vector, index) => {
              const from = chartPoint(vector.from, origin, origin.colOf(vector.fromKeyIds));
              const to = chartPoint(vector.to, origin, origin.colOf(vector.toKeyIds));
              const color = FLOW_COLORS[edgeKind(vector, showRollDirection)];
              return (
                <linearGradient
                  id={gradientId(index)}
                  key={`gradient-${vector.id}`}
                  gradientUnits="userSpaceOnUse"
                  x1={from.x}
                  y1={from.y}
                  x2={to.x}
                  y2={to.y}
                >
                  <stop offset="0%" stopColor={color} stopOpacity={FLOW_GRADIENT_START_OPACITY} />
                  <stop offset="100%" stopColor={color} stopOpacity={FLOW_GRADIENT_END_OPACITY} />
                </linearGradient>
              );
            })}
          </defs>

          <g className="flow-vector-layer">
            <AnimatePresence initial={false}>
              {allFlowVectors.map((vector) => {
                const effectiveMaxWeight = resolveKeyboardFlowMaxWeight(vector, maxWeight, keyMaxWeight, hoverScale, hoveredKeyId);
                const strength = scaleKeyboardFlowWeight(vector.weight, effectiveMaxWeight, lineScale);
                const gradientIndex = gradientIndexById.get(vector.id);
                const hoverVisible = hoveredKeyId === null || vector.fromKeyIds.includes(hoveredKeyId);
                return (
                  <motion.path
                    key={vector.id}
                    className="flow-edge"
                    data-flow-edge="true"
                    data-flow-hand={vector.hand}
                    data-flow-weight={vector.weight}
                    data-from-keys={vector.fromKeyIds.join('+')}
                    data-to-keys={vector.toKeyIds.join('+')}
                    d={edgePath(vector, origin)}
                    fill="none"
                    stroke={gradientIndex === undefined ? FLOW_COLORS.cross : `url(#${gradientId(gradientIndex)})`}
                    strokeWidth={flowLineWidth(0.45 + 6.1 * strength, zoom)}
                    initial={reduceMotion ? false : { opacity: 0, pathLength: 0 }}
                    animate={{ opacity: hoverVisible ? (hoveredKeyId === null ? 0.72 : 0.96) : 0.035, pathLength: 1 }}
                    transition={reduceMotion ? { duration: 0 } : { type: 'spring', stiffness: 210, damping: 28, mass: 0.7 }}
                  >
                    <title>{`${flowEdgeLabel(vector)} · ${vector.weight}回`}</title>
                  </motion.path>
                );
              })}
            </AnimatePresence>
          </g>

          {/* biome-ignore lint/a11y/noAriaHiddenOnFocusable: SVGのgは焦点を受けない。規則がSVGの要素を焦点の対象外と判別できない */}
          <g className="flow-overlay-layer" aria-hidden="true">
            {keys.map((key) => {
              const point = chartPoint(key, origin, key.col);
              // 数字の意味は常に「ホバー元 → そのキー」の回数に揃える。
              // ホバー元自身は線が無い（repeatは線から除外済み）ので、repeat回数を出す。
              // 出発の合計はここに出さず、下部の「このキーから出る打鍵」で読ませる。
              const repeatCount = showRepeatBadge ? repeatCounts.get(key.id) : undefined;
              const count = hoveredKeyId === null || hoveredKeyId === key.id ? repeatCount : hoverCounts.destinations.get(key.id);
              const isRepeatBadge = hoveredKeyId === null || hoveredKeyId === key.id;
              const badgeText = count === undefined || count === 0 ? undefined : String(count);
              if (badgeText === undefined) return null;
              const width = badgeWidth(badgeText);
              return (
                <g
                  className={hoveredKeyId === null || hoveredKeyId === key.id ? 'flow-key-badge flow-repeat-badge' : 'flow-key-badge'}
                  key={`badge-${key.id}`}
                  // 縮んでも読めるまま残すのは同キー連打のラベルだけ。行き先の件数は拡大せず、線と行き先のキーを覆わない。
                  transform={`translate(${point.x + 15} ${point.y - 18}) scale(${isRepeatBadge ? badgeScale : 1}) translate(${-width / 2} 0)`}
                >
                  <rect x="0" y="-8" width={width} height="15" rx="7.5" />
                  <text x={width / 2} y="0" dominantBaseline="middle" textAnchor="middle">
                    {badgeText}
                  </text>
                </g>
              );
            })}
          </g>
        </g>
      </svg>
      <div className="flow-legend" aria-hidden="true">
        {showRollDirection ? (
          <>
            <span>
              <i className="flow-dot flow-dot-inward" /> inward
            </span>
            <span>
              <i className="flow-dot flow-dot-outward" /> outward
            </span>
            <span>
              <i className="flow-dot flow-dot-cross" /> Cross-hand
            </span>
          </>
        ) : (
          <>
            <span>
              <i className="flow-dot flow-dot-left" /> Left
            </span>
            <span>
              <i className="flow-dot flow-dot-right" /> Right
            </span>
            <span>
              <i className="flow-dot flow-dot-cross" /> Cross-hand
            </span>
          </>
        )}
        <span className="flow-coverage">
          線 {allFlowVectors.length}本 · 同じキーの連打 {repeatCounts.size}キー
          {hoveredKeyId === null ? '' : ` · このキーから出る打鍵 ${hoverCounts.total}回`}
        </span>
      </div>
    </div>
  );
}

function polarPoint(cx: number, cy: number, radius: number, angle: number) {
  return {
    x: cx + Math.cos(angle) * radius,
    y: cy + Math.sin(angle) * radius,
  };
}

function smoothClosedPath(points: readonly Point[]): string {
  if (points.length < 3) return '';
  const count = points.length;
  const point = (index: number) => points[(index + count) % count];
  let path = `M ${points[0].x} ${points[0].y}`;

  for (let index = 0; index < count; index++) {
    const p0 = point(index - 1);
    const p1 = point(index);
    const p2 = point(index + 1);
    const p3 = point(index + 2);
    const c1 = {
      x: p1.x + (p2.x - p0.x) / 6,
      y: p1.y + (p2.y - p0.y) / 6,
    };
    const c2 = {
      x: p2.x - (p3.x - p1.x) / 6,
      y: p2.y - (p3.y - p1.y) / 6,
    };
    path += ` C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${p2.x} ${p2.y}`;
  }
  return `${path} Z`;
}

function MovementProfilePlot({
  hand,
  profile,
  maxDistance,
  maxVectorWeight,
  polarGain,
}: {
  hand: 'left' | 'right';
  profile: BigramFlowHandProfile;
  maxDistance: number;
  maxVectorWeight: number;
  polarGain: number;
}) {
  const reduceMotion = useReducedMotion();
  const { relative, summary, mean, density } = profile;
  const scale = movementPlotScale(maxDistance);
  const { scaleMax, unitsPerSvgUnit, plotRadius, polarBaseRadius, polarAmplitude } = scale;
  const halfSize = scale.halfSize;
  const viewSize = halfSize * 2;
  const originX = 0;
  const originY = 0;
  const meanEnd = {
    x: mean.x * unitsPerSvgUnit,
    y: mean.y * unitsPerSvgUnit,
  };
  const polarPoints = density.samples.map((sample) =>
    polarPoint(originX, originY, polarBaseRadius + sample.density * polarAmplitude * polarGain, sample.angle),
  );
  const polarPath = smoothClosedPath(polarPoints);
  const { inward: inwardRate, outward: outwardRate } = rollRates(summary);

  const rateSpan = (kind: 'inward' | 'outward', rate: number) => (
    <span key={kind} role="img" aria-label={`${kind === 'inward' ? '内向き' : '外向き'} ${formatRollRate(rate)}`}>
      <i className={`flow-dot flow-dot-${kind}`} /> {formatRollRate(rate)}
    </span>
  );
  const inwardSpan = rateSpan('inward', inwardRate);
  const outwardSpan = rateSpan('outward', outwardRate);

  return (
    <div className="flow-mini-panel flow-profile-panel">
      <header>
        <strong>{hand === 'left' ? 'Left' : 'Right'}</strong>
        <span className="flow-profile-stats">
          <span>{relative.length}件</span>
          <span>平均移動 {formatMeanDistance(mean)}u</span>
          <span>まとまり {formatMagnitude(summary)}</span>
        </span>
      </header>
      <div className="flow-profile-viewport">
        <div className="flow-profile-stage" style={{ maxWidth: viewSize }}>
          <svg
            className="flow-profile-svg"
            width={viewSize}
            height={viewSize}
            viewBox={`${-halfSize} ${-halfSize} ${viewSize} ${viewSize}`}
            role="img"
            aria-label={`${hand === 'left' ? '左手' : '右手'}の移動の向きと距離`}
          >
            <circle className="direction-polar-baseline" cx={originX} cy={originY} r={polarBaseRadius} />
            {polarPath ? <path className="direction-polar-shape" d={polarPath} /> : null}

            {Array.from({ length: scaleMax }, (_, index) => index + 1).map((unit) => {
              const ringRadius = unit * unitsPerSvgUnit;
              return (
                <g key={unit}>
                  <circle className="flow-axis-ring" cx={originX} cy={originY} r={ringRadius} />
                  <text className="flow-axis-ring-label" x={originX + 4} y={originY - ringRadius + 11}>
                    {unit}u
                  </text>
                </g>
              );
            })}
            <line className="flow-axis" x1={originX - plotRadius - 12} y1={originY} x2={originX + plotRadius + 12} y2={originY} />
            <line className="flow-axis" x1={originX} y1={originY - plotRadius - 12} x2={originX} y2={originY + plotRadius + 12} />

            <g className="actual-vector-layer">
              <AnimatePresence initial={false}>
                {relative.map((vector: RelativeVector) => {
                  const direction = vector.fingerDirection ?? 'same';
                  const strength = weightScale(vector.weight, maxVectorWeight);
                  return (
                    <motion.line
                      key={vector.id}
                      className={`relative-vector relative-vector-${direction}`}
                      x1={originX}
                      y1={originY}
                      initial={reduceMotion ? false : { x2: originX, y2: originY, opacity: 0 }}
                      animate={{
                        x2: vector.dx * unitsPerSvgUnit,
                        y2: vector.dy * unitsPerSvgUnit,
                        opacity: 0.24 + 0.7 * strength,
                      }}
                      {...(reduceMotion ? {} : { exit: { opacity: 0 } })}
                      strokeWidth={0.85 + 2.45 * strength}
                      transition={reduceMotion ? { duration: 0 } : { type: 'spring', stiffness: 240, damping: 27 }}
                    >
                      <title>
                        {`${vector.fromFingerClass} → ${vector.toFingerClass} · ${direction} · dx ${vector.dx.toFixed(2)}, dy ${vector.dy.toFixed(2)} · ${vector.weight}回`}
                      </title>
                    </motion.line>
                  );
                })}
              </AnimatePresence>
            </g>

            <motion.line
              className="mean-displacement"
              x1={originX}
              y1={originY}
              animate={{
                x2: meanEnd.x,
                y2: meanEnd.y,
                opacity: mean.totalWeight === 0 ? 0 : 1,
              }}
              transition={reduceMotion ? { duration: 0 } : { type: 'spring', stiffness: 170, damping: 22 }}
            />
            <motion.circle
              className="mean-endpoint"
              r="3.2"
              animate={{
                cx: meanEnd.x,
                cy: meanEnd.y,
                opacity: mean.totalWeight === 0 ? 0 : 1,
              }}
              transition={reduceMotion ? { duration: 0 } : { type: 'spring', stiffness: 170, damping: 22 }}
            />
            <circle className="flow-origin" cx={originX} cy={originY} r="4" />
          </svg>
        </div>
      </div>

      <div className="roll-summary">
        <div className="roll-bar">
          {hand === 'left' ? (
            <>
              <motion.span
                className="roll-outward"
                animate={{ width: `${outwardRate * 100}%` }}
                transition={reduceMotion ? { duration: 0 } : { type: 'spring', stiffness: 190, damping: 24 }}
              />
              <motion.span
                className="roll-inward"
                animate={{ width: `${inwardRate * 100}%` }}
                transition={reduceMotion ? { duration: 0 } : { type: 'spring', stiffness: 190, damping: 24 }}
              />
            </>
          ) : (
            <>
              <motion.span
                className="roll-inward"
                animate={{ width: `${inwardRate * 100}%` }}
                transition={reduceMotion ? { duration: 0 } : { type: 'spring', stiffness: 190, damping: 24 }}
              />
              <motion.span
                className="roll-outward"
                animate={{ width: `${outwardRate * 100}%` }}
                transition={reduceMotion ? { duration: 0 } : { type: 'spring', stiffness: 190, damping: 24 }}
              />
            </>
          )}
        </div>
        <div>{hand === 'left' ? [outwardSpan, inwardSpan] : [inwardSpan, outwardSpan]}</div>
      </div>
    </div>
  );
}

function fingerSetLabel(selectedFingers: readonly FingerClass[]): string {
  if (selectedFingers.length === 0) return '全指';
  return selectedFingers.map((selected) => FINGER_OPTIONS.find((finger) => finger.id === selected)?.label).join(' + ');
}

export interface BigramFlowBodyProps {
  readonly layout: Layout;
  readonly geometry: Geometry;
  readonly trace: TraceSummary;
  readonly extracted: BigramFlowExtracted;
  readonly options: BigramFlowOptions;
  /**
   * 図のそばで開く表示の調整（線の太さ等）の書き込み先。省略すると調整のボタンを出さない。
   * 値の持ち主は解析設定と同じ1つの`AnalyzerOptions`で、ここは開く場所が増えるだけ。
   */
  readonly onOptionsChange?: (next: BigramFlowOptions) => void;
  /** 図のキーの選択。省略すると、キーは押せない */
  readonly keySelection?: KeySelectionProps;
}

/**
 * 図の読み方。図ごとの小見出しの横のⓘで出す。常に出す凡例にはしない（狭いペインで図を覆うため）。
 * 操作すれば分かること（キーにポインタを乗せると線を強調する等）は書かない。
 */
const SOURCE_READING = '2打鍵の取り方がActualなら実際に続けて打った2打鍵を、Within-handなら反対の手の打鍵を飛ばして同じ手で続けた2打鍵を描きます。';
const FINGER_SET_READING =
  '指を選ばない時は、同じ指の移動と指をまたいだ打鍵位置の移動をまとめて描きます。1指の時は、その指自身のキー間移動だけを描きます。2指の時は、押し順を固定せず両方向の指間移動を描きます。';
const KEYBOARD_FLOW_READING = `キーからキーへの移動を線で描きます。太さが回数で、線は始点が薄く終点が濃いです。${SOURCE_READING}${FINGER_SET_READING}`;
const RELATIVE_VECTORS_READING =
  '打鍵ごとの移動の向きと距離を、打ち始めのキーを中心に重ねて描きます。外周は移動方向の分布、白い線は平均の移動を表します。点線の円は1uごとの距離。件数は描いた線の数（指の組と移動が同じものはまとめて1本）、平均移動は平均の移動の長さ、まとまりは0に近いほど方向が分散し1に近いほど同じ方向へ集中します。下の割合は内向きと外向きの比。' +
  SOURCE_READING +
  FINGER_SET_READING;

/**
 * 左右の手をまたぐ2打鍵の扱い。図の下に常に置くと縦の高さを取るので、該当する時だけⓘの読み方に足す
 * （Relative vectorsから除いた2打鍵がある時だけ。Keyboard Flowの側は除かない）。
 */
const CROSS_HAND_NOTE = '左右の手をまたぐ2打鍵は、Keyboard Flowには含めますが、Relative vectorsからは除きます。';

/**
 * Bigram Flowの本体（図）。`extracted`（`extract.ts`の計算結果）と見た目だけの設定を描くだけで、
 * Trace・vectorそのものからの再計算はしない。両方の図に効く解析設定の入力部品は持たない
 * （`BigramFlowSettings`）。図ごとにしか効かない項目だけは、図の見出し行のボタンから小窓で開く。
 */
export function BigramFlowBody({ layout, geometry, trace, extracted, options, onOptionsChange, keySelection }: BigramFlowBodyProps) {
  const { source, selectedFingers, lineScale, layerOrder, hoverScale, repeatBadge, polarBandwidth, polarGain } = options;
  const skippedText = skippedCharsText(trace);

  // 小窓の開閉は保存しない（再読み込みで閉じる）。閉じるまで開いたまま。小窓は指の選択で作り直される
  // 図のブロックの外に置くので、指を選んでも閉じず、動かした位置も保たれる
  const keyboardFlowSettings = useFigureSettings('Keyboard Flow');
  const relativeVectorsSettings = useFigureSettings('Relative vectors');
  // 図と表の切り替えは保存しない（再読み込みで図に戻る）
  const [flowAsTable, setFlowAsTable] = useState(false);
  const [relativeAsTable, setRelativeAsTable] = useState(false);
  const keyNameOf = useMemo(() => {
    const standard = keyboardStandardForGeometryId(geometry.id);
    return (keyId: string) => keyName(keyId, layout.legends.get(keyId), standard);
  }, [geometry.id, layout]);
  // Relative vectorsの半径は、並んだペイン全部の最長ベクトルまで（配るものが無ければ自分の最長）
  const relativeMaxDistance = useSharedScale('bigram-flow:relative-radius', { min: 0, max: extracted.relativeMaxDistance }).max;

  return (
    <section
      className="flow-feature"
      data-react-feature="bigram-flow"
      data-layout-id={layout.id}
      data-geometry-id={geometry.id}
      data-line-scale={lineScale}
      data-layer-order={layerOrder}
      data-hover-scale={hoverScale}
      data-repeat-badge={repeatBadge}
      data-polar-bandwidth={polarBandwidth}
      data-polar-gain={polarGain}
    >
      {/*
        飛ばした文字は出る時だけ1行を使う（普段は行を使わない）。何組を描いたかは、行を増やさずに済む
        Keyboard Flowの見出しの行に置く。
      */}
      {skippedText !== undefined ? (
        <p className="flow-status">
          <span>{skippedText}</span>
        </p>
      ) : null}

      <section className="flow-block flow-keyboard-block" aria-label="Keyboard Flow">
        <div className="flow-block-heading">
          {/* 組の数は見出しの一部として読み上げる（Relative vectorsの指の表示と同じ形）。 */}
          <h3 className="flow-block-title">
            Keyboard Flow <span className="flow-block-subject flow-block-count">2打鍵 {extracted.rawCount.toLocaleString()}組</span>
          </h3>
          <InfoButton name="Keyboard Flow" description={KEYBOARD_FLOW_READING} />
          <FigureTableSwitch pressed={flowAsTable} onToggle={() => setFlowAsTable((current) => !current)} target={KEYBOARD_FLOW_TABLE_CAPTION} />
          {onOptionsChange !== undefined ? keyboardFlowSettings.toggle : null}
        </div>
        {flowAsTable ? (
          <FigureTable model={keyboardFlowTableModel(extracted.keyboardFlow.vectors, extracted.keyboardFlow.repeatCounts, repeatBadge, keyNameOf)} />
        ) : (
          <KeyboardFlow
            geometry={geometry}
            layout={layout}
            vectors={extracted.keyboardFlow.vectors}
            repeatCounts={extracted.keyboardFlow.repeatCounts}
            maxWeight={extracted.keyboardFlow.maxWeight}
            selectedFingers={selectedFingers}
            lineScale={lineScale}
            layerOrder={layerOrder}
            hoverScale={hoverScale}
            showRepeatBadge={repeatBadge}
            keyDetails={extracted.keyDetails}
            keySelection={keySelection}
          />
        )}
      </section>

      <AnimatePresence initial={false}>
        <motion.section
          className="flow-block flow-analysis"
          aria-label="Relative vectors"
          key={selectedFingers.length === 0 ? 'all' : selectedFingers.slice().sort().join('-')}
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 10 }}
          transition={{ type: 'spring', stiffness: 180, damping: 24 }}
        >
          <div className="flow-block-heading">
            <h3 className="flow-block-title">
              Relative vectors <span className="flow-block-subject">{fingerSetLabel(selectedFingers)}</span>
            </h3>
            <InfoButton
              name="Relative vectors"
              description={
                source === 'actual' && extracted.hasCrossHandInAnalysis ? `${RELATIVE_VECTORS_READING}${CROSS_HAND_NOTE}` : RELATIVE_VECTORS_READING
              }
            />
            <FigureTableSwitch
              pressed={relativeAsTable}
              onToggle={() => setRelativeAsTable((current) => !current)}
              target={RELATIVE_VECTORS_TABLE_CAPTION}
            />
            {onOptionsChange !== undefined ? relativeVectorsSettings.toggle : null}
          </div>
          {relativeAsTable ? (
            <FigureTable model={relativeVectorsTableModel(extracted.hands)} />
          ) : (
            <>
              <div className="flow-two-up">
                <MovementProfilePlot
                  hand="left"
                  profile={extracted.hands.left}
                  maxDistance={relativeMaxDistance}
                  maxVectorWeight={extracted.relativeMaxWeight}
                  polarGain={polarGain}
                />
                <MovementProfilePlot
                  hand="right"
                  profile={extracted.hands.right}
                  maxDistance={relativeMaxDistance}
                  maxVectorWeight={extracted.relativeMaxWeight}
                  polarGain={polarGain}
                />
              </div>
              <div className="flow-roll-legend" aria-hidden="true">
                <span>
                  <i className="flow-dot flow-dot-inward" /> 内向き
                </span>
                <span>
                  <i className="flow-dot flow-dot-outward" /> 外向き
                </span>
                <span className="flow-profile-scale-summary">
                  最大{movementPlotScale(relativeMaxDistance).scaleMax}u · ±{polarBandwidth}°
                </span>
              </div>
            </>
          )}
        </motion.section>
      </AnimatePresence>
      {onOptionsChange === undefined ? null : (
        <>
          {keyboardFlowSettings.renderWindow(<KeyboardFlowFigureSettings options={options} onOptionsChange={onOptionsChange} />)}
          {relativeVectorsSettings.renderWindow(<RelativeVectorsFigureSettings options={options} onOptionsChange={onOptionsChange} />)}
        </>
      )}
    </section>
  );
}

/** 指の組み合わせ（0〜2本）。3本目は選べないので、2本選んだら残りを押せなくする。 */
function FingerOptionField({ binding }: { binding: OptionBinding<readonly FingerClass[]> }) {
  const selected = binding.value;
  const toggle = (finger: FingerClass) => {
    if (selected.includes(finger)) {
      binding.onChange(selected.filter((candidate) => candidate !== finger));
    } else if (selected.length < 2) {
      binding.onChange([...selected, finger]);
    }
  };
  return (
    <OptionField label="指の組み合わせ" binding={binding}>
      {(id) => (
        <fieldset className="plain-group option-segmented flow-finger-buttons" id={id} aria-labelledby={`${id}-label`}>
          {FINGER_OPTIONS.map((finger) => {
            const active = selected.includes(finger.id);
            return (
              <button type="button" key={finger.id} aria-pressed={active} disabled={selected.length >= 2 && !active} onClick={() => toggle(finger.id)}>
                {finger.label}
              </button>
            );
          })}
        </fieldset>
      )}
    </OptionField>
  );
}

const bindBigramFlowOption = <K extends keyof BigramFlowOptions>(
  options: BigramFlowOptions,
  onOptionsChange: (next: BigramFlowOptions) => void,
  key: K,
) => bindOption(options, DEFAULT_BIGRAM_FLOW_OPTIONS, onOptionsChange, key);

/**
 * Bigram Flowのペインの解析設定。両方の図に効く入力（2打鍵の取り方・指）だけを置く。
 * 図ごとにしか効かない項目は、その図の見出し行のボタンから小窓で開く（`useFigureSettings`）。
 */
export function BigramFlowSettings({ options, onOptionsChange }: AnalyzerSettingsProps<BigramFlowOptions>) {
  const bind = <K extends keyof BigramFlowOptions>(key: K) => bindBigramFlowOption(options, onOptionsChange, key);
  return (
    <div className="option-groups">
      <OptionGroup title="描く2打鍵">
        <SegmentedOptionField
          label="2打鍵の取り方"
          binding={bind('source')}
          choices={[
            { value: 'actual', label: 'Actual' },
            { value: 'within-hand', label: 'Within-hand' },
          ]}
        />
        <FingerOptionField binding={bind('selectedFingers')} />
      </OptionGroup>
    </div>
  );
}

interface FigureSettingsProps {
  readonly options: BigramFlowOptions;
  readonly onOptionsChange: (next: BigramFlowOptions) => void;
}

function KeyboardFlowFigureSettings({ options, onOptionsChange }: FigureSettingsProps) {
  const bind = <K extends keyof BigramFlowOptions>(key: K) => bindBigramFlowOption(options, onOptionsChange, key);
  return (
    <>
      <SelectOptionField
        label="線の太さ"
        binding={bind('lineScale')}
        choices={[
          { value: 'linear', label: '線形' },
          { value: 'sqrt', label: '平方根' },
          { value: 'log', label: '対数' },
        ]}
      />
      <SelectOptionField
        label="重ね順"
        binding={bind('layerOrder')}
        choices={[
          { value: 'weight', label: '重みの順' },
          { value: 'same-hand-top', label: '同手を上' },
          { value: 'cross-hand-top', label: '逆手を上' },
        ]}
      />
      <CheckboxOptionField
        label="ホバー中はそのキーの線だけで太さを決める"
        binding={{
          value: options.hoverScale === 'key',
          defaultValue: DEFAULT_BIGRAM_FLOW_OPTIONS.hoverScale === 'key',
          onChange: (checked) => onOptionsChange({ ...options, hoverScale: checked ? 'key' : 'global' }),
        }}
      />
      <CheckboxOptionField label="同じキーの連打の回数を表示する" binding={bind('repeatBadge')} />
    </>
  );
}

function RelativeVectorsFigureSettings({ options, onOptionsChange }: FigureSettingsProps) {
  const bind = <K extends keyof BigramFlowOptions>(key: K) => bindBigramFlowOption(options, onOptionsChange, key);
  return (
    <>
      <RangeOptionField
        label="方向の広がり"
        binding={bind('polarBandwidth')}
        min={MIN_POLAR_BANDWIDTH_DEGREES}
        max={45}
        step={1}
        format={(value) => `±${value}°`}
      />
      <RangeOptionField
        label="方向分布の表示倍率"
        binding={bind('polarGain')}
        min={0.25}
        max={3}
        step={0.05}
        format={(value) => `${value.toFixed(1)}×`}
      />
    </>
  );
}

/**
 * ペインに渡すもの（`analyzers/pane-parts.tsx`）。名前・短い説明はここが正で、
 * ペインの見出し・個別画面のh1・routeの`<title>`はここから読む。
 */
export const bigramFlowAnalyzer = {
  definition: bigramFlowDefinition,
  ...BIGRAM_FLOW_PANE_META,
  Body: BigramFlowBody,
  Settings: BigramFlowSettings,
  defaultOptions: DEFAULT_BIGRAM_FLOW_OPTIONS,
  urlOptions: bigramFlowOptions,
  keyDetailsOf: (extracted) => extracted.keyDetails,
} satisfies SingleAnalyzerPaneParts<BigramFlowOptions, BigramFlowExtracted>;
