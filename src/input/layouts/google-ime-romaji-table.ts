import type { PhysicalKeyboardStandard } from '../shapes/geometry.ts';
import { physicalKeyDisplayLabel, physicalKeyEngraving } from '../shapes/key-labels.ts';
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
 * 同じ文字の並びに2つの出力が付く配列と、続けて打つと前の規則の出力が消える並びを持つ配列も書き出さない。
 */

/** 書き出した規則1つ。`input` はキーが送る文字の並び。 */
export interface GoogleImeRomajiRule {
  readonly input: string;
  readonly output: string;
}

export type GoogleImeRomajiTableResult =
  | { readonly ok: true; readonly rules: readonly GoogleImeRomajiRule[]; readonly text: string }
  | { readonly ok: false; readonly problems: readonly FaceLayoutProblem[] };

/**
 * JISのキーのうち、刻印はASCIIの1文字でも、Google日本語入力がテーブルで受け取る文字を確かめていないキー。
 * 「ろ」のキーの刻印は「\\」で、このキーで受け取る文字はMozcのソースからは決まらない。
 */
const UNVERIFIED_JIS_KEYS: ReadonlySet<string> = new Set(['r3c10']);

/** ASCIIの印字できる1文字か。 */
const isPrintableAscii = (text: string): boolean => /^[!-~]$/.test(text);

/**
 * キーが送る文字。刻印がASCIIの1文字のキーは刻印の文字を送る。
 * 文字を送らないキー（親指・Shift・Tab・Caps Lock・JISの半角/全角）と、送る文字を確かめていないキーは `undefined`。
 */
function keyCharacter(key: string, standard: PhysicalKeyboardStandard): string | undefined {
  if (standard === 'jis' && UNVERIFIED_JIS_KEYS.has(key)) return undefined;
  const engraving = physicalKeyEngraving(key, standard);
  return isPrintableAscii(engraving) ? engraving : undefined;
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
      const character = keyCharacter(face.trigger[0], standard);
      if (character === undefined) {
        problems.push({
          path,
          message: `${label}の切り替えのキー${keyNames(face.trigger, standard)}は、テーブルに書く文字が決まらないキーです。この形式で表せません`,
        });
      } else {
        triggerCharacter = character;
      }
    }
  }
  const silentKeys = Object.keys(face.outputs).filter((key) => keyCharacter(key, standard) === undefined);
  if (silentKeys.length > 0) {
    problems.push({ path, message: `${label}の${keyNames(silentKeys, standard)}のキーは、テーブルに書く文字が決まらないキーです。この形式で表せません` });
  }
  const brokenOutputs = Object.values(face.outputs).filter((output) => /[\t\r\n]/.test(output));
  if (brokenOutputs.length > 0) {
    problems.push({ path, message: `${label}に、タブか改行を含む出力があります。この形式の出力には書けません` });
  }
  if (problems.length > before) return undefined;

  return Object.entries(face.outputs).map(([key, output]) => {
    const character = keyCharacter(key, standard) as string;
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
 * 続けて打つと前の規則の出力が消える並びの誤り。
 * Mozcは、規則の入力の先頭とだけ一致して規則を持たない並びまで読み進めると、それより短い規則へ戻らない。
 * そのため、規則Rの後に1文字cを打ってR+cがその並びになると、Rの出力が出ずに打った文字が残る。
 * 3打以上の規則（切り替えのキーの面にある濁点・半濁点の合成など）で起きる。
 */
function swallowedRuleProblems(rules: readonly GoogleImeRomajiRule[]): FaceLayoutProblem[] {
  const inputs = new Set(rules.map((rule) => rule.input));
  const continuations = new Set(
    rules.flatMap((rule) => {
      const characters = [...rule.input];
      return characters.slice(2).map((_, end) => characters.slice(0, end + 2).join(''));
    }),
  );
  return rules.flatMap((rule) =>
    [...continuations]
      .filter((text) => !inputs.has(text) && text.startsWith(rule.input) && [...text].length === [...rule.input].length + 1)
      .map((text) => ({
        path: 'faces',
        message: `${displayInput(rule.input)}で打つ「${rule.output}」は、続けて${displayInput(text.slice(rule.input.length))}を打つと出ません。この形式では表せない打ち方です`,
      })),
  );
}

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
  problems.push(...swallowedRuleProblems(rules));
  if (problems.length > 0) return { ok: false, problems };
  return { ok: true, rules, text: rules.map((rule) => `${rule.input}\t${rule.output}\n`).join('') };
}
