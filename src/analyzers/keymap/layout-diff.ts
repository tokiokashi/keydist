import { faceDisplayCells } from '#input/layouts/layers.ts';
import { facePairingKey, isBaseFace } from '#input/layouts/face-pairing.ts';
import { resolveKeyId, type PhysicalKeyboardStandard } from '#input/shapes/geometry.ts';
import type { Layout } from '#input/layouts/types.ts';
import { faceTriggerText } from './layout-breakdown.ts';

/**
 * 2つの配列の定義の違いを、面ごとに出す材料（純粋な計算）。
 *
 * 面は、切り替えのキーと打鍵の順序の組で対応づける。同じ組の面が複数ある時は、宣言の順に1つずつ対応づける。
 * 面を持たない配列は、キーの刻印を、切り替えのキーを持たない1つの面として扱う。
 * コンボ・順次打鍵の定義は、面の出力ではないので比べない。
 */

/** 比べる面で、キー1つぶんの出力。持たない側は `undefined`。 */
export interface FaceDiffCell {
  /** 見ている配列の出力 */
  readonly own: string | undefined;
  /** 比べる相手の配列の出力 */
  readonly other: string | undefined;
}

export interface FaceDiff {
  /** 面の見出し。見ている配列の面があればその面、無ければ相手の面の名前 */
  readonly label: string;
  /** 面がどちらの配列にあるか */
  readonly presence: 'both' | 'own-only' | 'other-only';
  /** 物理キーid → 両方の出力。どちらかが出力を持つキーだけ */
  readonly cells: ReadonlyMap<string, FaceDiffCell>;
  /**
   * 出力が違うキー。面が片方にしか無い時は、面そのものが違うので空にする。
   */
  readonly differingKeys: ReadonlySet<string>;
}

interface FaceView {
  readonly pairing: string;
  readonly label: string;
  readonly cells: ReadonlyMap<string, string>;
}

function resolvedCells(cells: ReadonlyMap<string, string>): ReadonlyMap<string, string> {
  return new Map([...cells].map(([key, output]) => [resolveKeyId(key), output] as const));
}

function faceViews(layout: Layout, standard: PhysicalKeyboardStandard | undefined): readonly FaceView[] {
  const faces = layout.faces ?? [];
  if (faces.length === 0) {
    return [{ pairing: 'base#0', label: '基本', cells: resolvedCells(layout.legends) }];
  }
  const seen = new Map<string, number>();
  return faces.map((face): FaceView => {
    const base = isBaseFace(face) ? 'base' : facePairingKey(face);
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    const label = isBaseFace(face) && face.presentationLabel === undefined ? '基本' : (face.presentationLabel ?? faceTriggerText(layout, face, standard));
    return { pairing: `${base}#${count}`, label, cells: resolvedCells(faceDisplayCells(face)) };
  });
}

/** 見ている配列を基準に、相手の配列との違いを面ごとに並べる。見ている配列の面の順で、相手にだけある面を最後に足す。 */
export function layoutFaceDiffs(own: Layout, other: Layout, standard: PhysicalKeyboardStandard | undefined): readonly FaceDiff[] {
  const ownViews = faceViews(own, standard);
  const otherViews = faceViews(other, standard);
  const otherByPairing = new Map(otherViews.map((view) => [view.pairing, view] as const));
  const matched = new Set<string>();
  const diffs: FaceDiff[] = [];
  for (const view of ownViews) {
    const key = view.pairing;
    const counterpart = otherByPairing.get(key);
    if (counterpart === undefined) {
      diffs.push({
        label: view.label,
        presence: 'own-only',
        cells: new Map([...view.cells].map(([id, output]) => [id, { own: output, other: undefined }] as const)),
        differingKeys: new Set(),
      });
      continue;
    }
    matched.add(key);
    const ids = new Set([...view.cells.keys(), ...counterpart.cells.keys()]);
    const cells = new Map<string, FaceDiffCell>();
    const differing = new Set<string>();
    for (const id of ids) {
      const cell = { own: view.cells.get(id), other: counterpart.cells.get(id) };
      cells.set(id, cell);
      if (cell.own !== cell.other) differing.add(id);
    }
    diffs.push({ label: view.label, presence: 'both', cells, differingKeys: differing });
  }
  for (const view of otherViews) {
    if (matched.has(view.pairing)) continue;
    diffs.push({
      label: view.label,
      presence: 'other-only',
      cells: new Map([...view.cells].map(([id, output]) => [id, { own: undefined, other: output }] as const)),
      differingKeys: new Set(),
    });
  }
  return diffs;
}
