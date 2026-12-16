import type { Geometry } from '#input/shapes/geometry.ts';
import type { ParticipationRole, Trace } from '#trace/generate.ts';

/**
 * キーの詳細（仕様§11.11）。キーボード図のキーごとに、使われ方を整数の回数で集計する。
 *
 * 集計の単位は「面 × 物理キーid」。面はTraceの `aggregationGroupId` の値で、コンボの面
 * （`COMBO_LAYER_ID`）も1つの面に含める。用語集の「レイヤー」はコンボを含まないので別の語。
 * 面をまたいで物理キーidごとに合算した値も出す。値は1つの対象（配列 × 物理配列 × テキスト × 条件）の
 * Traceから出るので、対象ごとに別の値になる。
 *
 * どの量も、`Press.keys` の1キーを1回として数える。1つのPressが複数のキーを持つ時は、
 * 各キーに1回ずつ数え、距離などを按分しない。割合は表示側で求める。
 */

/** 起点の位置と距離を丸める単位（小数第3位）。 */
const ROUND_FACTOR = 1000;
const round3 = (value: number): number => Math.round(value * ROUND_FACTOR) / ROUND_FACTOR;

/** 押し方の内訳で、役が1つも無い押下を数える値。 */
export const NO_ROLE = 'none';

const ROLE_ORDER: readonly ParticipationRole[] = ['output', 'trigger', 'held-trigger'];

/**
 * 役の組を並べ替えて1つの文字列にする（例: `output`、`output+trigger`）。
 * 役が1つも無ければ `NO_ROLE`。
 */
export function roleSetId(roles: readonly ParticipationRole[]): string {
  const sorted = ROLE_ORDER.filter((role) => roles.includes(role));
  return sorted.length === 0 ? NO_ROLE : sorted.join('+');
}

/** 移動の起点1か所ぶんの回数。 */
export interface KeyOriginCount {
  /** 起点の位置（小数第3位で丸めた値） */
  readonly x: number;
  readonly y: number;
  /**
   * 位置が一致する物理キーのid（物理配列の全キーのうち、小数第3位で丸めた座標が同じもの。昇順）。
   * 同じ座標に複数のキーがあれば全部を持つ。一致するキーが無ければ空（同時押しの後の重心など）。
   */
  readonly keyIds: readonly string[];
  /** 直前の位置から来た回数 */
  readonly fromPrevious: number;
  /** ホームから来た回数 */
  readonly fromHome: number;
}

/** 同指連続の組1種類ぶんの回数。 */
export interface SameFingerPair {
  /** 相手の文字（同指連続になった押下の1つ前のStrokeの `inputChar`） */
  readonly from: string;
  /** そのキーを押したStrokeの `inputChar` */
  readonly to: string;
  /** 1つ前のStrokeが同じ入力単位に入る時は真。この時 `from` と `to` は同じ文字になる */
  readonly withinInput: boolean;
  readonly count: number;
}

/** 1つの対象（面 × 物理キー、または物理キー合算）の詳細。 */
export interface KeyDetail {
  /** 押下数 */
  readonly presses: number;
  /** 押し方（役の組。`roleSetId` の値）→ 回数 */
  readonly roles: ReadonlyMap<string, number>;
  /** 前の文字（直前の入力単位の `inputChar`）→ 回数 */
  readonly previousChars: ReadonlyMap<string, number>;
  /** 先頭の入力単位で、前の文字が無い押下の回数 */
  readonly noPreviousChar: number;
  /**
   * 同指連続の組（`sameFingerPairId` の値）→ 組と回数。
   * 回数の和が、そのキーの押下のうち同指連続になった数
   */
  readonly sameFingerPairs: ReadonlyMap<string, SameFingerPair>;
  /** 移動の起点（位置ごと） */
  readonly origins: readonly KeyOriginCount[];
  /** 距離（小数第3位で丸めた値）→ 回数 */
  readonly distances: ReadonlyMap<number, number>;
}

export interface KeyDetails {
  /** 面のid → 物理キーid → 詳細。面はTraceに現れた順 */
  readonly faces: ReadonlyMap<string, ReadonlyMap<string, KeyDetail>>;
  /** 面をまたいで合算した、物理キーid → 詳細 */
  readonly merged: ReadonlyMap<string, KeyDetail>;
}

interface OriginEntry {
  x: number;
  y: number;
  fromPrevious: number;
  fromHome: number;
}

interface Accumulator {
  presses: number;
  roles: Map<string, number>;
  previousChars: Map<string, number>;
  noPreviousChar: number;
  sameFingerPairs: Map<string, SameFingerPair>;
  origins: Map<string, OriginEntry>;
  distances: Map<number, number>;
}

const newAccumulator = (): Accumulator => ({
  presses: 0,
  roles: new Map(),
  previousChars: new Map(),
  noPreviousChar: 0,
  sameFingerPairs: new Map(),
  origins: new Map(),
  distances: new Map(),
});

const increment = <K>(map: Map<K, number>, key: K): void => {
  map.set(key, (map.get(key) ?? 0) + 1);
};

const pointId = (x: number, y: number): string => `${x},${y}`;

/** 同指連続の組を区別する値。同じ入力単位の中の組は、相手の文字と打った文字が同じなので印を変える。 */
export const sameFingerPairId = (pair: Pick<SameFingerPair, 'from' | 'to' | 'withinInput'>): string =>
  pair.withinInput ? `within\u0000${pair.to}` : `across\u0000${pair.from}\u0000${pair.to}`;

function addPair(map: Map<string, SameFingerPair>, pair: SameFingerPair): void {
  const id = sameFingerPairId(pair);
  const existing = map.get(id);
  map.set(id, existing === undefined ? pair : { ...existing, count: existing.count + pair.count });
}

interface RoundedOrigin {
  x: number;
  y: number;
  from: 'previous' | 'home';
}

function accumulate(
  target: Accumulator,
  role: string,
  previousChar: string | undefined,
  pair: SameFingerPair | undefined,
  origin: RoundedOrigin,
  distance: number,
): void {
  target.presses++;
  increment(target.roles, role);
  if (previousChar === undefined) target.noPreviousChar++;
  else increment(target.previousChars, previousChar);
  if (pair !== undefined) addPair(target.sameFingerPairs, pair);
  const id = pointId(origin.x, origin.y);
  const entry = target.origins.get(id) ?? { x: origin.x, y: origin.y, fromPrevious: 0, fromHome: 0 };
  if (origin.from === 'previous') entry.fromPrevious++;
  else entry.fromHome++;
  target.origins.set(id, entry);
  increment(target.distances, distance);
}

export function computeKeyDetails(trace: Trace, geometry: Geometry): KeyDetails {
  // 起点の位置が物理キーに当たるかの判定に使う、物理配列の全キー（親指を含む）の座標 → キーid
  const keyIdsByPoint = new Map<string, Set<string>>();
  for (const key of geometry.keys.values()) {
    const id = pointId(round3(key.x), round3(key.y));
    const ids = keyIdsByPoint.get(id);
    if (ids) ids.add(key.id);
    else keyIdsByPoint.set(id, new Set([key.id]));
  }

  const faces = new Map<string, Map<string, Accumulator>>();
  const merged = new Map<string, Accumulator>();
  const entryOf = (map: Map<string, Accumulator>, key: string): Accumulator => {
    const existing = map.get(key);
    if (existing) return existing;
    const created = newAccumulator();
    map.set(key, created);
    return created;
  };

  // 入力単位は `inputIndex` が同じStrokeのまとまり。直前の単位の最後のStrokeの `inputChar` が前の文字
  let currentInputIndex: number | undefined;
  let currentInputChar: string | undefined;
  let previousChar: string | undefined;
  // 同指連続はその指が1つ前のStrokeでも使われた時（gap=0）だけ起きるので、相手は1つ前のStroke
  let previousStroke: (typeof trace.strokes)[number] | undefined;
  for (const stroke of trace.strokes) {
    if (stroke.inputIndex !== currentInputIndex) {
      previousChar = currentInputChar;
      currentInputIndex = stroke.inputIndex;
    }
    currentInputChar = stroke.inputChar;

    let faceMap = faces.get(stroke.aggregationGroupId);
    if (!faceMap) {
      faceMap = new Map();
      faces.set(stroke.aggregationGroupId, faceMap);
    }
    for (const press of stroke.presses) {
      const participation = stroke.participations.find((candidate) => candidate.finger === press.finger);
      const role = roleSetId(participation?.roles ?? []);
      const origin: RoundedOrigin = {
        x: round3(press.origin.at.x),
        y: round3(press.origin.at.y),
        from: press.origin.from,
      };
      const distance = round3(press.distance);
      const pair: SameFingerPair | undefined =
        press.sfb && previousStroke !== undefined
          ? {
              from: previousStroke.inputChar,
              to: stroke.inputChar,
              withinInput: previousStroke.inputIndex === stroke.inputIndex,
              count: 1,
            }
          : undefined;
      for (const key of press.keys) {
        accumulate(entryOf(faceMap, key.id), role, previousChar, pair, origin, distance);
        accumulate(entryOf(merged, key.id), role, previousChar, pair, origin, distance);
      }
    }
    previousStroke = stroke;
  }

  const freeze = (value: Accumulator): KeyDetail => ({
    presses: value.presses,
    roles: value.roles,
    previousChars: value.previousChars,
    noPreviousChar: value.noPreviousChar,
    sameFingerPairs: value.sameFingerPairs,
    origins: [...value.origins.values()].map((entry) => ({
      ...entry,
      keyIds: [...(keyIdsByPoint.get(pointId(entry.x, entry.y)) ?? [])].sort(),
    })),
    distances: value.distances,
  });
  const freezeAll = (map: Map<string, Accumulator>): Map<string, KeyDetail> => new Map([...map].map(([id, value]) => [id, freeze(value)]));

  return {
    faces: new Map([...faces].map(([face, map]) => [face, freezeAll(map)])),
    merged: freezeAll(merged),
  };
}

const addCounts = <K>(target: Map<K, number>, source: ReadonlyMap<K, number>): void => {
  for (const [key, count] of source) target.set(key, (target.get(key) ?? 0) + count);
};

/**
 * 複数の面（または面と面の合算）の詳細を、量ごとに足して1つにする（仕様 §11.11「複数の面の合算」）。
 * 移動の起点は位置が同じものの回数を足す。同じ位置の `keyIds` は物理配列で決まるので、どの部分でも同じ値になる。
 * 部分が無ければ、押下数0の詳細を返す。
 */
export function mergeKeyDetails(parts: readonly KeyDetail[]): KeyDetail {
  let presses = 0;
  let noPreviousChar = 0;
  const roles = new Map<string, number>();
  const previousChars = new Map<string, number>();
  const sameFingerPairs = new Map<string, SameFingerPair>();
  const distances = new Map<number, number>();
  const origins = new Map<string, { x: number; y: number; keyIds: readonly string[]; fromPrevious: number; fromHome: number }>();
  for (const part of parts) {
    presses += part.presses;
    noPreviousChar += part.noPreviousChar;
    addCounts(roles, part.roles);
    addCounts(previousChars, part.previousChars);
    for (const pair of part.sameFingerPairs.values()) addPair(sameFingerPairs, pair);
    addCounts(distances, part.distances);
    for (const origin of part.origins) {
      const id = pointId(origin.x, origin.y);
      const entry = origins.get(id);
      if (entry === undefined) origins.set(id, { ...origin });
      else {
        entry.fromPrevious += origin.fromPrevious;
        entry.fromHome += origin.fromHome;
      }
    }
  }
  return { presses, roles, previousChars, noPreviousChar, sameFingerPairs, origins: [...origins.values()], distances };
}
