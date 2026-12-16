import { isThumb, THUMB_ROW, type GeometrySplit, type Key } from './geometry.ts';

/** 親指のキーを描く幅 [u]。キーに幅の指定が無い時に使う。 */
export const THUMB_DRAW_WIDTH = 1.9;

/**
 * 分割する物理配列を図に描く時に、左右の手の間に空ける量 [u]。距離の計算に使う間隔より狭く描き、
 * 図を並べた時に1つの図の左右の間が図と図の間より狭く見えるようにする。
 */
export const DRAWN_SPLIT_GAP = 1;

/**
 * キーが右手側か。距離の計算が使う左右の判定（`geometry.ts`の`fingerCandidates`）と同じく、キーの列で決める。
 * `buildGeometry`が左右の手の間の間隔をxへ足すのもこの判定なので、図でその間隔を詰める側と、足された側が必ず一致する。
 * 段ごとのずれが左右の手の間隔の半分より大きい物理配列でも、左手のキーを右手側に描かない。
 */
export function isRightSideKey(key: Pick<Key, 'col'>, split: GeometrySplit | undefined): boolean {
  return split !== undefined && key.col >= split.at;
}

/** 右手側のキーを左へ寄せる量 [u]。 */
const splitShift = (split: GeometrySplit): number => Math.max(0, split.gap - DRAWN_SPLIT_GAP);

/**
 * キーの座標のxを、図に描くxに直す。分割する物理配列の右手側は、左右の手の間を `DRAWN_SPLIT_GAP` に詰めた分だけ左へ寄せる。
 * 距離の計算に使う座標は変えず、描く位置だけを変える。
 */
export function drawnKeyX(key: Pick<Key, 'x' | 'col'>, split: GeometrySplit | undefined): number {
  if (split === undefined || !isRightSideKey(key, split)) return key.x;
  return key.x - splitShift(split);
}

/**
 * どのキーの位置か分からない点（指の位置など）のxを、図に描くxに直す。
 * 右手側かを列で決められないので、分割の間隔の中央より右にあるかで決める。
 * キーの位置は`drawnKeyX`で直す。
 */
export function drawnPointX(x: number, split: GeometrySplit | undefined): number {
  if (split === undefined || x < split.at + split.gap / 2) return x;
  return x - splitShift(split);
}

/** キーを図に描く横の範囲。単位は文字キー1個分の幅（u）。 */
export interface DrawnKeySpan {
  /** 左端 */
  readonly left: number;
  readonly width: number;
}

function isThumbKey(key: Key): boolean {
  return key.row === THUMB_ROW || isThumb(key.finger);
}

/** 実寸の幅 [u]。親指のキーで幅の指定が無ければ既定の親指の幅。 */
function actualWidth(key: Key): number {
  return key.width ?? (isThumbKey(key) ? THUMB_DRAW_WIDTH : 1);
}

export interface DrawnKeySpanOptions {
  /**
   * 段の左端のキーを実寸の幅で描き、段の右端の幅の広いキーを、ほかの段の右端を越えない幅へ詰める。
   * 実寸の幅で左端が揃うのは、段ずれが修飾キーの実寸から決まっている組み込みのrow-staggeredだけなので、
   * その物理配列の図だけが指定する。
   */
  readonly actualRowStart?: boolean;
  /** キーを持つ物理配列の分割。渡すと、左右の手の間を `DRAWN_SPLIT_GAP` に詰めて描く */
  readonly split?: GeometrySplit | undefined;
}

/**
 * 図に描くキーの横の範囲を返す。
 * `key.x` は文字キー1個分を基準にした左端で、幅の広いキーは中心を保って左右へ広がる。
 * 段の端にある幅の広いキー（Shift・Tab・Backspaceなど）は、図を狭くするため、段の中で隣のキーの外側に詰めて1uで描く。
 * 分割する物理配列は、`split` を渡すと左右の手の間を詰めて描く（`drawnKeyX`）。
 * 距離の計算に使う座標は変えず、描く範囲だけを変える。
 * 親指のキー、段の端でない位置の幅の広いキー、幅が1u以下のキーは実寸のまま描く。
 * 段に描くキーが1個しか無ければ、詰める隣のキーが無いので実寸のまま描く。
 */
export function drawnKeySpans(keys: readonly Key[], options: DrawnKeySpanOptions = {}): ReadonlyMap<string, DrawnKeySpan> {
  const actual = new Map<string, DrawnKeySpan>();
  for (const key of keys) {
    const width = actualWidth(key);
    actual.set(key.id, { left: drawnKeyX(key, options.split) + 0.5 - width / 2, width });
  }
  const spans = new Map(actual);

  const rows = new Map<number, Key[]>();
  for (const key of keys) {
    if (isThumbKey(key)) continue;
    const row = rows.get(key.row);
    if (row === undefined) rows.set(key.row, [key]);
    else row.push(key);
  }

  for (const row of rows.values()) {
    if (row.length < 2) continue;
    // 並べるのは描く位置の順。分割する物理配列では、段ずれを足した座標の順と描く順が食い違いうる
    const sorted = [...row].sort((a, b) => actual.get(a.id)!.left - actual.get(b.id)!.left);
    const first = sorted[0]!;
    const second = sorted[1]!;
    const last = sorted[sorted.length - 1]!;
    const beforeLast = sorted[sorted.length - 2]!;
    const firstSpan = actual.get(first.id)!;
    const lastSpan = actual.get(last.id)!;
    // 詰める先は、隣のキーの実寸の範囲
    const secondSpan = actual.get(second.id)!;
    const beforeLastSpan = actual.get(beforeLast.id)!;
    if (firstSpan.width > 1 && options.actualRowStart !== true) spans.set(first.id, { left: secondSpan.left - 1, width: 1 });
    if (lastSpan.width > 1) {
      const left = beforeLastSpan.left + beforeLastSpan.width;
      spans.set(last.id, { left, width: options.actualRowStart === true ? rightEdgeLimitWidth(rows, row, actual, left, lastSpan.width) : 1 });
    }
  }
  return spans;
}

/**
 * 段の右端の幅の広いキーを、`left` から描く時の幅。ほかの段の右端のうち最も右にあるものを越えない幅にし、
 * 実寸より広くはしない。ほかの段が無ければ1uにする。
 */
function rightEdgeLimitWidth(
  rows: ReadonlyMap<number, Key[]>,
  row: readonly Key[],
  actual: ReadonlyMap<string, DrawnKeySpan>,
  left: number,
  actualWidth: number,
): number {
  let limit = -Infinity;
  for (const other of rows.values()) {
    if (other === row) continue;
    for (const key of other) {
      const span = actual.get(key.id)!;
      limit = Math.max(limit, span.left + span.width);
    }
  }
  return limit === -Infinity ? 1 : Math.min(actualWidth, limit - left);
}
