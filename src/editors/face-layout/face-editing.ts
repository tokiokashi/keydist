import type { DraftFace, FaceLayoutDraft } from '#input/layouts/face-layout-edit.ts';
import type { FaceMode, InputRole, LayerKind, TriggerOrder, TriggerPersistence } from '#input/layouts/types.ts';
import { gridPositionOf } from '#input/layouts/face-layout.ts';
import { physicalKeyDisplayLabel } from '#input/shapes/key-labels.ts';
import { THUMB_KEY, SHIFT_KEY, type PhysicalKeyboardStandard } from '#input/shapes/geometry.ts';

/**
 * 面1つの下書きを書き換える純関数。画面は値を書き換えるたびにここを通し、
 * 項目どうしの依存（単打の面は順序を持たない、など）で意味を失った項目を残さない。
 * 失う項目は、その面の定義が持てない項目だけ。利用者が選んでいない値を、ここで足すことはしない。
 */

/** 面の定義が持てない項目を落とし、triggerに無いキーの修飾の組を落とす。 */
export function normalizeFace(face: DraftFace): DraftFace {
  const next: DraftFace = { ...face };
  if (next.trigger.length === 0) {
    delete next.mode;
    delete next.triggerPersistence;
    delete next.triggerOrder;
    delete next.layer;
    delete next.modifierGroups;
  }
  if (next.inputRole !== 'composition') delete next.compositionAggregation;
  if (next.inputRole !== 'modifier') delete next.modifierGroups;
  // 先押しの指定は同時押しの面だけが持つ。前置・後置の面は順序で既に決まっている
  if (next.mode !== undefined && next.mode !== 'simultaneous') delete next.triggerOrder;
  if (next.modifierGroups !== undefined) {
    const groups = Object.fromEntries(Object.entries(next.modifierGroups).filter(([key]) => next.trigger.includes(key)));
    if (Object.keys(groups).length === 0) delete next.modifierGroups;
    else next.modifierGroups = groups;
  }
  return next;
}

/** triggerのキーを足す・外す。 */
export function toggleTriggerKey(face: DraftFace, key: string): DraftFace {
  const trigger = face.trigger.includes(key) ? face.trigger.filter((entry) => entry !== key) : [...face.trigger, key];
  return normalizeFace({ ...face, trigger });
}

/** 面の上のキーの出力を書く。空にすると、そのキーの出力を消す。 */
export function setFaceOutput(face: DraftFace, key: string, output: string): DraftFace {
  const outputs = { ...face.outputs };
  if (output === '') delete outputs[key];
  else outputs[key] = output;
  return { ...face, outputs };
}

/**
 * 出力欄でEnterを押した後に選ぶキー。図にあり面の上の位置を持つキーを、行、列の順に並べた次のキー。
 * その面の切り替えのキーは出力を置けないので飛ばす。次が無い時と、今のキーが面の上の位置を持たない時は `undefined`。
 */
export function nextOutputKey(figureKeys: readonly string[], current: string, trigger: readonly string[]): string | undefined {
  const from = gridPositionOf(current);
  if (from === undefined) return undefined;
  let best: { key: string; row: number; col: number } | undefined;
  for (const key of figureKeys) {
    const position = gridPositionOf(key);
    if (position === undefined || trigger.includes(key)) continue;
    if (position.row < from.row || (position.row === from.row && position.col <= from.col)) continue;
    if (best === undefined || position.row < best.row || (position.row === best.row && position.col < best.col)) {
      best = { key, ...position };
    }
  }
  return best?.key;
}

/** 修飾の組の名前を書く。空にすると、そのキーの分類を消す。 */
export function setModifierGroup(face: DraftFace, key: string, group: string): DraftFace {
  const groups = { ...face.modifierGroups };
  if (group === '') delete groups[key];
  else groups[key] = group;
  return normalizeFace({ ...face, modifierGroups: groups });
}

/**
 * 2つのキーの割り当てを全部の面で入れ替える。出力、切り替えのキー（並びの位置は保つ）、修飾の組を入れ替え、
 * ホームキーは入れ替えない（指が置く物理キーの指定で、キーの割り当てではない）。
 */
export function swapKeys(draft: FaceLayoutDraft, a: string, b: string): FaceLayoutDraft {
  const other = (key: string) => (key === a ? b : key === b ? a : key);
  const swapEntries = (record: Readonly<Record<string, string>>) => Object.fromEntries(Object.entries(record).map(([key, value]) => [other(key), value]));
  const faces = draft.faces.map((face) =>
    normalizeFace({
      ...face,
      trigger: face.trigger.map(other),
      outputs: swapEntries(face.outputs),
      ...(face.modifierGroups === undefined ? {} : { modifierGroups: swapEntries(face.modifierGroups) }),
    }),
  );
  return { ...draft, faces };
}

/** 面の項目を書き換える。`undefined` を渡した項目は、未選択に戻す。 */
export function patchFace(face: DraftFace, patch: Partial<DraftFace>): DraftFace {
  return normalizeFace({ ...face, ...patch });
}

export const MODE_LABEL: Readonly<Record<FaceMode, string>> = {
  simultaneous: '同時に押す',
  prefix: '切り替えのキーを先に打つ',
  suffix: '切り替えのキーを後に打つ',
};

export const PERSISTENCE_LABEL: Readonly<Record<TriggerPersistence, string>> = {
  single: '単発（1回の入力ごとに押す）',
  'hold-capable': '保持（押し続けて複数の入力に使える）',
};

export const INPUT_ROLE_LABEL: Readonly<Record<InputRole, string>> = {
  layer: 'レイヤーの切り替え',
  modifier: '修飾キー',
  composition: '合成',
};

export const AGGREGATION_LABEL: Readonly<Record<LayerKind, string>> = {
  layer: 'レイヤーに数える',
  combo: 'コンボ枠に数える',
};

export const TRIGGER_ORDER_LABEL: Readonly<Record<TriggerOrder, string>> = {
  prefix: '切り替えのキーを先に押す',
  suffix: '切り替えのキーを後に押す',
};

/** 面の一覧に出す短い名前。切り替えのキーと、打鍵の順序の組。 */
export function faceSummary(face: DraftFace, standard?: PhysicalKeyboardStandard): string {
  if (face.trigger.length === 0) return '単打';
  const keys = face.trigger.map((key) => keyLabel(key, standard)).join('+');
  return face.mode === undefined ? keys : `${keys}・${MODE_LABEL[face.mode]}`;
}

/** キーの名前。親指とShiftは図に出す名前のまま。 */
export function keyLabel(key: string, standard?: PhysicalKeyboardStandard): string {
  if (key === THUMB_KEY.LT) return '左親指';
  if (key === THUMB_KEY.RT) return '右親指';
  if (key === SHIFT_KEY.L) return '左Shift';
  if (key === SHIFT_KEY.R) return '右Shift';
  return physicalKeyDisplayLabel(key, standard);
}

/**
 * 診断の位置（`faces[2].outputs.q` など）から、面の番号（0始まり）を取り出す。
 * 面の中の位置でなければ `undefined`。
 */
export function faceIndexOfPath(path: string): number | undefined {
  const match = /^faces\[(\d+)\]/.exec(path);
  return match === null ? undefined : Number(match[1]);
}
