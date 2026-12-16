import * as v from 'valibot';
import {
  defineAssetCodec,
  isRecord,
  decodeDroppingInvalid,
  droppedDuplicateId,
  droppedNotArray,
  type AssetCodec,
  type CodecDiagnostic,
} from '#input/codec/index.ts';
import {
  ALL_FINGERS,
  buildGeometry,
  FINGERS,
  keyId,
  makeFingerAssignment,
  type Finger,
  type FingerAssignment,
  type NonThumb,
  type PhysicalShape,
  type ThumbKeySpec,
} from './geometry.ts';

/**
 * 自作の物理配列。
 *
 * `PhysicalShape`（`geometry.ts`）をそのまま資産として持つ。組み込みの物理配列
 * （`PHYSICAL_SHAPES`）と同じ型なので、カタログへ混ぜるだけで対象の解決・条件の選択・図の描画が
 * そのまま動く。自作分のidは組み込みと衝突しない名前空間（`shape-`）にする。
 *
 * 作るのは組み込みか自作の複製だけで、キーの数とキーのidは複製元から写したまま変えない
 * （`rowWidths`・`extraKeys`・親指のキーのid）。変えられるのは、名前・段ごとのずれ・列ごとのずれ・
 * 分割の位置と間隔・親指のキーの位置である。
 */
export const USER_SHAPE_ID_PREFIX = 'shape-';

export const newShapeId = (): string => `${USER_SHAPE_ID_PREFIX}${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/** 自作の物理配列のidか。組み込みのidは`isPresetGeometryKind`で見分ける。 */
export const isUserShapeId = (id: string): boolean => id.startsWith(USER_SHAPE_ID_PREFIX);

/**
 * 値の上下限 [u]。実在のキーボードの値（段ずれは最大1.25u、分割の間隔は2u前後）より広く取り、
 * 図が読めなくなる桁の値と、座標の計算が壊れる値（`Infinity`・`NaN`）だけを境界で断る。
 */
export const SHAPE_LIMITS = {
  stagger: 6,
  splitAt: 64,
  splitGap: 24,
  thumbCol: 64,
  thumbY: 24,
} as const;

const finiteNumber = (limit: number, min = -limit) => v.pipe(v.number(), v.finite(), v.minValue(min), v.maxValue(limit));

const staggerSchema = v.array(finiteNumber(SHAPE_LIMITS.stagger));

const thumbSchema = v.strictObject({
  id: v.pipe(v.string(), v.minLength(1)),
  finger: v.picklist(['LT', 'RT'] as const),
  col: finiteNumber(SHAPE_LIMITS.thumbCol),
  y: finiteNumber(SHAPE_LIMITS.thumbY),
}) satisfies v.BaseSchema<unknown, ThumbKeySpec, v.BaseIssue<unknown>>;

const extraKeySchema = v.strictObject({
  id: v.pipe(v.string(), v.minLength(1)),
  row: finiteNumber(SHAPE_LIMITS.splitAt),
  col: finiteNumber(SHAPE_LIMITS.splitAt),
  x: finiteNumber(SHAPE_LIMITS.thumbCol),
  y: finiteNumber(SHAPE_LIMITS.thumbY),
  width: v.exactOptional(v.pipe(v.number(), v.finite(), v.minValue(0.25), v.maxValue(12))),
});

/**
 * 物理配列の全キーを1本の指で担当する割り当て。`buildGeometry`が組めるかを確かめるためだけに使う
 * （組めるかの判定に指の割り当てを混ぜないよう、どのキーにも指がある割り当てで試す）。
 */
function probeAssignment(shape: PhysicalShape): FingerAssignment | undefined {
  const gridKeys = shape.rowWidths.flatMap((width, row) => Array.from({ length: width }, (_, col) => keyId(row, col)));
  const home = gridKeys[0];
  if (home === undefined) return undefined;
  const baseFinger = Object.fromEntries([...gridKeys, ...(shape.extraKeys ?? []).map((spec) => spec.id)].map((id) => [id, 'LP' as const]));
  const homeKey = Object.fromEntries(FINGERS.map((finger) => [finger, home])) as Record<NonThumb, string>;
  const extra = Object.fromEntries([[home, ALL_FINGERS as readonly Finger[]]]);
  return makeFingerAssignment('probe', 'probe', baseFinger, homeKey, extra);
}

/**
 * `buildGeometry`が組めない物理配列の、組めない理由。組めるなら`undefined`。
 * 段・親指のキー・追加のキーの整合は`buildGeometry`自身が投げる例外で判定し、同じ規則を書き写さない。
 */
export function physicalShapeBuildProblem(shape: PhysicalShape): string | undefined {
  const assignment = probeAssignment(shape);
  if (assignment === undefined) return '段にキーがありません';
  try {
    buildGeometry(shape, assignment);
    return undefined;
  } catch (error) {
    return error instanceof Error ? error.message : '物理配列を組めません';
  }
}

const userShapeSchema = v.pipe(
  v.strictObject({
    id: v.pipe(v.string(), v.minLength(1), v.startsWith(USER_SHAPE_ID_PREFIX)),
    name: v.pipe(v.string(), v.minLength(1)),
    pitchMm: v.pipe(v.number(), v.finite(), v.minValue(1), v.maxValue(40)),
    rowWidths: v.pipe(v.array(v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(SHAPE_LIMITS.splitAt))), v.minLength(1), v.maxLength(12)),
    rowStagger: v.exactOptional(staggerSchema),
    columnStagger: v.exactOptional(staggerSchema),
    splitAt: v.exactOptional(v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(SHAPE_LIMITS.splitAt))),
    splitGap: v.exactOptional(finiteNumber(SHAPE_LIMITS.splitGap, 0)),
    extraKeys: v.exactOptional(v.array(extraKeySchema)),
    thumbs: v.pipe(v.array(thumbSchema), v.minLength(2)),
    thumbHome: v.exactOptional(
      v.strictObject({ LT: v.exactOptional(v.pipe(v.string(), v.minLength(1))), RT: v.exactOptional(v.pipe(v.string(), v.minLength(1))) }),
    ),
  }),
  v.check((value) => physicalShapeBuildProblem(value) === undefined, '物理配列を組めない値です'),
) satisfies v.BaseSchema<unknown, PhysicalShape, v.BaseIssue<unknown>>;

/**
 * `raw`から自作の物理配列の配列を読み取る。壊れた要素・id重複は捨てて診断を積む
 * （`decodeUserFingerAssignments`と同じ「壊れた要素だけ捨てて残りを読む」方針）。
 */
export function decodeUserShapes(raw: unknown, path: string, diagnostics: CodecDiagnostic[]): PhysicalShape[] {
  if (!Array.isArray(raw)) {
    if (raw !== undefined) diagnostics.push({ path, message: droppedNotArray('物理配列') });
    return [];
  }
  const seen = new Set<string>();
  const shapes: PhysicalShape[] = [];
  raw.forEach((candidate, index) => {
    const decoded = decodeDroppingInvalid(userShapeSchema, candidate, `${path}[${index}]`, diagnostics);
    if (decoded === undefined) return;
    if (seen.has(decoded.id)) {
      diagnostics.push({ path: `${path}[${index}]`, message: droppedDuplicateId(decoded.id) });
      return;
    }
    seen.add(decoded.id);
    shapes.push(decoded);
  });
  return shapes;
}

/** 自作の物理配列の手持ちのcodec（版1）。中身は`PhysicalShape`だけの配列なので、`platform`から直接importしてよい。 */
export const USER_SHAPES_CODEC: AssetCodec<readonly PhysicalShape[]> = defineAssetCodec({
  currentVersion: 1,
  decodePayload: (payload, diagnostics) => {
    if (!isRecord(payload)) return undefined;
    return decodeUserShapes(payload.shapes, 'shapes', diagnostics);
  },
  encodePayload: (value) => ({ shapes: value.map((shape) => structuredClone(shape)) }),
});

/**
 * 自作の物理配列の手持ちを操作する純関数。`user-finger-assignments.ts`と同じ規約に揃える:
 * **変化が無ければ同一の配列参照を返す**（コマンド層がこの参照の一致でno-opを判定する）。
 */

/** 複製。複製元が組み込みにも手持ちにも無ければ何もしない。 */
export function duplicateUserShape(
  shapes: readonly PhysicalShape[],
  source: PhysicalShape | undefined,
  generateId: () => string,
  name?: string,
): readonly PhysicalShape[] {
  if (source === undefined) return shapes;
  const duplicated: PhysicalShape = {
    ...structuredClone(source),
    id: generateId(),
    name: name ?? `${source.name}のコピー`,
  };
  return [...shapes, duplicated];
}

/**
 * 削除。対象が無ければそのまま返す。
 *
 * **このidを指すカスケードの上書き（`defaultShapeId`）はここでは触らない。**
 * 指の割り当て（`deleteUserFingerAssignment`）と同じ理由で、値は残し、解決側のfallbackに一本化する:
 * 物理配列のidはカスケードの**項目の値**でしかなく、削除後にそれを指す上書きがあっても
 * `resolveShapeForLayout`（`engine/target-resolution.ts`）が既定の物理配列へ戻し、
 * `SETTINGS_ITEMS.defaultShapeId`の`validate`が診断を積む。
 */
export function deleteUserShape(shapes: readonly PhysicalShape[], id: string): readonly PhysicalShape[] {
  if (!shapes.some((shape) => shape.id === id)) return shapes;
  return shapes.filter((shape) => shape.id !== id);
}

/** 改名。対象が無い、または既に同じ名前ならそのまま返す。 */
export function renameUserShape(shapes: readonly PhysicalShape[], id: string, name: string): readonly PhysicalShape[] {
  const target = shapes.find((shape) => shape.id === id);
  if (target === undefined || target.name === name) return shapes;
  return shapes.map((shape) => (shape.id === id ? { ...shape, name } : shape));
}

/**
 * 編集できる値。キーの数・キーのid・ピッチは複製元から写したまま変えない。
 * 持たない項目も欄として持ち（値は`undefined`）、物理配列へ戻す時に項目ごと落とす。
 */
export interface PhysicalShapeContent {
  readonly rowStagger: readonly number[] | undefined;
  readonly columnStagger: readonly number[] | undefined;
  readonly splitAt: number | undefined;
  readonly splitGap: number | undefined;
  readonly thumbs: readonly ThumbKeySpec[];
  readonly thumbHome: Partial<Record<'LT' | 'RT', string>> | undefined;
}

/** 物理配列から編集できる値を取り出す。 */
export function physicalShapeContent(shape: PhysicalShape): PhysicalShapeContent {
  return {
    rowStagger: shape.rowStagger,
    columnStagger: shape.columnStagger,
    splitAt: shape.splitAt,
    splitGap: shape.splitGap,
    thumbs: shape.thumbs,
    thumbHome: shape.thumbHome,
  };
}

/** 編集できる値を当てた物理配列。値を持たない項目は、項目ごと持たない形にする。 */
export function withPhysicalShapeContent(shape: PhysicalShape, content: PhysicalShapeContent): PhysicalShape {
  const { rowStagger: _a, columnStagger: _b, splitAt: _c, splitGap: _d, thumbHome: _e, ...rest } = shape;
  return {
    ...rest,
    ...(content.rowStagger === undefined ? {} : { rowStagger: [...content.rowStagger] }),
    ...(content.columnStagger === undefined ? {} : { columnStagger: [...content.columnStagger] }),
    ...(content.splitAt === undefined ? {} : { splitAt: content.splitAt }),
    ...(content.splitGap === undefined ? {} : { splitGap: content.splitGap }),
    thumbs: content.thumbs.map((thumb) => ({ ...thumb })),
    ...(content.thumbHome === undefined ? {} : { thumbHome: { ...content.thumbHome } }),
  };
}

/** 中身の書き換え。対象が無い、または中身が変わらないならそのまま返す。idと名前は変えない。 */
export function updateUserShape(shapes: readonly PhysicalShape[], id: string, content: PhysicalShapeContent): readonly PhysicalShape[] {
  const target = shapes.find((shape) => shape.id === id);
  if (target === undefined) return shapes;
  const next = withPhysicalShapeContent(target, content);
  if (sameShapeContent(target, next)) return shapes;
  return shapes.map((shape) => (shape.id === id ? next : shape));
}

const numbers = (values: readonly number[] | undefined): string => (values === undefined ? '-' : values.join(','));

/** 数値に関わる中身が同じか。idと名前は比べない。 */
export function sameShapeContent(a: PhysicalShape, b: PhysicalShape): boolean {
  return shapeContentKey(a) === shapeContentKey(b);
}

/** 数値に関わる中身の見分け。書き出したファイルの突き合わせ（`engine/user-assets-file.ts`）と編集のno-op判定が共有する。 */
export function shapeContentKey(shape: PhysicalShape): string {
  return [
    shape.pitchMm,
    numbers(shape.rowWidths),
    numbers(shape.rowStagger),
    numbers(shape.columnStagger),
    shape.splitAt ?? '-',
    shape.splitGap ?? '-',
    (shape.extraKeys ?? []).map((spec) => [spec.id, spec.row, spec.col, spec.x, spec.y, spec.width ?? '-'].join(':')).join('/'),
    shape.thumbs.map((thumb) => [thumb.id, thumb.finger, thumb.col, thumb.y].join(':')).join('/'),
    `${shape.thumbHome?.LT ?? '-'}:${shape.thumbHome?.RT ?? '-'}`,
  ].join('|');
}

/**
 * 物理配列の列の数。段によって列数が違う時は、最も長い段に合わせる。
 * 列ごとのずれを並べる欄と、図の列の指定が同じ数で揃うように1か所で求める。
 */
export function shapeColumnCount(shape: PhysicalShape): number {
  return Math.max(0, ...shape.rowWidths);
}

/** 段ごとのずれ（持たない段は0）。欄に並べる値。 */
export function rowStaggerValues(shape: PhysicalShape): readonly number[] {
  return shape.rowWidths.map((_width, row) => shape.rowStagger?.[row] ?? 0);
}

/** 列ごとのずれ（持たない列は、`buildGeometry`と同じく最後の値、無ければ0）。欄に並べる値。 */
export function columnStaggerValues(shape: PhysicalShape): readonly number[] {
  const stagger = shape.columnStagger;
  return Array.from({ length: shapeColumnCount(shape) }, (_value, col) =>
    stagger === undefined ? 0 : (stagger[Math.min(col, stagger.length - 1)] ?? 0),
  );
}

export type { PhysicalShape, ThumbKeySpec };
