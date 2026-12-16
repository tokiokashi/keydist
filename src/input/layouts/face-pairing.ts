import { resolveKeyId } from '../shapes/geometry.ts';
import type { Face } from './types.ts';

/**
 * 2つの配列の面を対応づける印。切り替えのキー・後置の切り替えのキー・打鍵の順序が同じ面は、同じ印になる。
 * 同じ印の面が複数ある時の区別は、呼び出し側が宣言の順に付ける。
 */
export function facePairingKey(face: Face): string {
  const keys = (list: readonly string[] | undefined) => [...new Set((list ?? []).map(resolveKeyId))].sort().join('+');
  const order = face.triggerOrder ?? (face.mode === 'simultaneous' ? 'simultaneous' : face.mode);
  return `${keys(face.trigger)}|${keys(face.suffixTrigger)}|${order}`;
}

/** 切り替えのキーを持たない面（基本の面）か。 */
export function isBaseFace(face: Face): boolean {
  return face.trigger.length === 0;
}
