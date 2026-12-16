import type { PhysicalKeyboardStandard } from '../shapes/geometry.ts';
import { physicalKeyDisplayLabel } from '../shapes/key-labels.ts';
import { DAKUTEN, DAKUTEN_MARK, HANDAKUTEN, HANDAKUTEN_MARK } from './kana-composition.ts';
import { faceLabel, type FaceLayoutProblem, type KanaFaceBody, type UserFace } from './face-layout.ts';

/**
 * かなの種類の面の形の配列を、Google日本語入力のローマ字テーブル（1行1規則のタブ区切り）へ書き出す。
 *
 * テーブルの入力は、キーが送る文字の並びである。打った文字の並びが規則の入力の先頭と一致する間は次の打鍵を待ち、
 * 一致する規則が無くなった時点で、最も長く一致した規則の出力を出す。
 * キーを押した時刻・離した時刻・押し続けていることはテーブルに届かないので、書き出せる面は次に限る。
 *
 * - 単打の面
 * - 前置・後置の面のうち、切り替えのキーが文字を送る1キーで、持続が単発の面
 *
 * 濁点・半濁点の合成は、元のかなの打鍵の並びに濁点・半濁点の打鍵の並びを続けた規則にする。
 * 書き出せない面が1つでもある配列は書き出さず、その面を誤りとして返す。
 */

/** 書き出した規則1つ。`input` はキーが送る文字の並び。 */
export interface GoogleImeRomajiRule {
  readonly input: string;
  readonly output: string;
}

export type GoogleImeRomajiTableResult =
  | { readonly ok: true; readonly rules: readonly GoogleImeRomajiRule[]; readonly text: string }
  | { readonly ok: false; readonly problems: readonly FaceLayoutProblem[] };

/** キーの規格ごとに、QWERTY刻印の位置のキーが送る文字のうち、刻印と違うもの。 */
const JIS_CHARACTER_OF: Readonly<Record<string, string>> = {
  '=': '^',
  '[': '@',
  ']': '[',
  "'": ':',
  // JISのホーム段の右端（ANSIに無い位置）
  r2c11: ']',
};

const ANSI_EXTRA_CHARACTER_OF: Readonly<Record<string, string>> = { backquote: '`' };

const QWERTY_CHARACTERS = new Set("1234567890-=qwertyuiop[]asdfghjkl;'zxcvbnm,./");

/** キーが送る文字。文字を送らないキーと、規格に無いキーは `undefined`。 */
export function googleImeKeyCharacter(key: string, standard: PhysicalKeyboardStandard): string | undefined {
  if (standard === 'jis') return JIS_CHARACTER_OF[key] ?? (QWERTY_CHARACTERS.has(key) ? key : undefined);
  return ANSI_EXTRA_CHARACTER_OF[key] ?? (QWERTY_CHARACTERS.has(key) ? key : undefined);
}

const keyNames = (keys: readonly string[], standard: PhysicalKeyboardStandard): string =>
  keys.map((key) => `「${physicalKeyDisplayLabel(key, standard)}」`).join('');

interface Stroke {
  readonly input: string;
  readonly output: string;
}

/** 1つの面の打鍵。書き出せない面は誤りを積んで `undefined` を返す。 */
function strokesOfFace(face: UserFace, index: number, standard: PhysicalKeyboardStandard, problems: FaceLayoutProblem[]): Stroke[] | undefined {
  const path = `faces[${index}]`;
  const label = faceLabel(index);
  const before = problems.length;
  let triggerCharacter = '';
  if (face.trigger.length > 0) {
    if (face.mode === 'simultaneous') {
      problems.push({ path, message: `${label}は同時押しの面です。同時押しはこの形式で表せません` });
    } else if (face.trigger.length > 1) {
      problems.push({ path, message: `${label}は切り替えのキーが2つ以上あります。この形式で表せるのは切り替えのキーが1つの面です` });
    } else if (face.triggerPersistence !== 'single') {
      problems.push({ path, message: `${label}は切り替えのキーを押し続けて使う面です。押し続けていることはこの形式で表せません` });
    } else {
      const character = googleImeKeyCharacter(face.trigger[0], standard);
      if (character === undefined) {
        problems.push({
          path,
          message: `${label}の切り替えのキー${keyNames(face.trigger, standard)}は、文字を送らないキーです。この形式で表せません`,
        });
      } else {
        triggerCharacter = character;
      }
    }
  }
  const silentKeys = Object.keys(face.outputs).filter((key) => googleImeKeyCharacter(key, standard) === undefined);
  if (silentKeys.length > 0) {
    problems.push({ path, message: `${label}の${keyNames(silentKeys, standard)}のキーは、文字を送らないキーです。この形式で表せません` });
  }
  if (problems.length > before) return undefined;

  return Object.entries(face.outputs).map(([key, output]) => {
    const character = googleImeKeyCharacter(key, standard) as string;
    if (face.trigger.length === 0) return { input: character, output };
    return { input: face.mode === 'prefix' ? triggerCharacter + character : character + triggerCharacter, output };
  });
}

/** 濁点・半濁点の合成の打鍵。元のかなの打鍵の後に、合成の記号の打鍵を続ける。 */
function composedStrokes(strokes: readonly Stroke[], table: Readonly<Record<string, string>>, mark: string): Stroke[] {
  const marks = strokes.filter((stroke) => stroke.output === mark);
  return strokes.flatMap((stroke) => {
    const composed = table[stroke.output];
    return composed === undefined ? [] : marks.map((markStroke) => ({ input: stroke.input + markStroke.input, output: composed }));
  });
}

const displayInput = (input: string): string => `「${input}」`;

/**
 * かなの種類の面の形の配列を、Google日本語入力のローマ字テーブルにする。
 * キーが送る文字はキーボードの規格で決まるので、規格を受ける。
 */
export function googleImeRomajiTable(body: KanaFaceBody, standard: PhysicalKeyboardStandard): GoogleImeRomajiTableResult {
  const problems: FaceLayoutProblem[] = [];
  const strokes: Stroke[] = [];
  body.faces.forEach((face, index) => {
    strokes.push(...(strokesOfFace(face, index, standard, problems) ?? []));
  });
  if (problems.length > 0) return { ok: false, problems };

  if (body.composition.dakuten) strokes.push(...composedStrokes(strokes, DAKUTEN, DAKUTEN_MARK));
  if (body.composition.handakuten) strokes.push(...composedStrokes(strokes, HANDAKUTEN, HANDAKUTEN_MARK));

  const outputOf = new Map<string, string>();
  const rules: GoogleImeRomajiRule[] = [];
  for (const stroke of strokes) {
    const existing = outputOf.get(stroke.input);
    if (existing === undefined) {
      outputOf.set(stroke.input, stroke.output);
      rules.push(stroke);
    } else if (existing !== stroke.output) {
      problems.push({
        path: 'faces',
        message: `同じ文字の並び${displayInput(stroke.input)}で「${existing}」と「${stroke.output}」の2つを打ちます。この形式では1つの並びに1つの出力しか置けません`,
      });
    }
  }
  if (problems.length > 0) return { ok: false, problems };
  return { ok: true, rules, text: rules.map((rule) => `${rule.input}\t${rule.output}\n`).join('') };
}
