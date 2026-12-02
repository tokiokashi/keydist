import { THUMB_KEY } from '../shapes/geometry.ts';
import { faceFromEntries, fromFaces, withAliases, withPrefixedSequenceInputs, type Face, type Layout, type PrefixedSequence } from './types.ts';

/**
 * 月夜見配列（作: tokiokashi）。
 * 定義の出典は、tokiokashi/vial-qmkのコミットbc0b0783のかなのエンジン`users/tokioka/seqkana.c`である。
 * https://github.com/tokiokashi/vial-qmk/blob/bc0b0783b54bd4bf6e393d57d95f24c9275c07d6/users/tokioka/seqkana.c
 * 出典の表を写したものは`test/fixtures/sources/tsukuyomi.json`にある。
 *
 * 順次打鍵の配列で、`d` `k` `l` `p`は前置のキーで、単打のかなを持たない。前置は押したままでも次の1打にだけ効く。
 * - `d`か`k`の後に反対の手のキーを打つと裏のかな、同じ手のキーを打つと っ とそのキーの表のかなになる
 * - `d` `d`か`k` `k`の後に反対の手のキーを打つと、っ とそのキーの裏のかなになる
 * - `l`の後は濁音、`p`の後は半濁音、`l` `l`の後は小書きになる。`l` `l` `d` `u`は ゎ である
 * - い段のキーと、や・ゆ・よ・う・おのキーの同時押しで拗音になる。う は ゅう、お は ょう になる
 * - `p`の後に、TK音直入力法の文字の位置で子音のキーと母音のキーを同時に押すと、外来音になる
 *
 * 前置を2回重ねる打鍵と、前置の後の同時押しは面で書けないので、前置を持つ打鍵列で書く。
 * 前置のキーはトリガーに数える。前置が`l`のように1打なら、その前置の面と同じ層に、`d` `d`のように2打以上なら、前置の並びごとの層に数える。
 *
 * 同じかなを出す打ち方が複数ある時は、定義がそのかなの節に書いた打ち方1つだけを入れる。
 * 入れないのは、`r`+`t`と`y`+`u`の！？、`p`の後の`k`と`w`の くぁ（`q`の くぁ と同じかな）、`d` `d`と`k` `k`の後の同じ手の裏、`l`の後の濁音を持たない表、
 * `l` `l` `n`の っ、`p`の後に子音を1つずつ打つ外来音、`p`の後の`w`の小書き、`p`の後の じゃ・じゅ・じょ・ゔ、
 * `d`か`k`の後に裏のい段で打つ拗音である。
 * TK音直入力法の母音のコンボのうち、2文字以上を出すもの（ふぁん等）も入れない。
 * 文字を出さない入力（`q`のEsc、`h`+`j`と`f`+`g`のIMEの切り替え、`d` `p`の矢印とリーダー、`l` `p`の【】、前置の取り消し）も入れない。
 */

const LEFT_KEYS = new Set([...'qwertasdfgzxcvb']);
const KEYS = 'qwertyuiopasdfghjkl;zxcvbnm,./';

/** 表。前置のキーとEscの`q`は持たない。 */
const FRONT: Record<string, string> = {
  w: 'こ',
  e: 'の',
  r: 'お',
  t: '、',
  y: '。',
  u: 'う',
  i: 'し',
  o: 'り',
  a: 'と',
  s: 'い',
  f: 'か',
  g: 'ー',
  h: 'な',
  j: 'ん',
  ';': 'に',
  z: 'や',
  x: 'く',
  c: 'よ',
  v: 'た',
  b: 'ゆ',
  n: 'つ',
  m: 'て',
  ',': 'す',
  '.': 'る',
  '/': 'き',
};

/** 裏。左手のキーは`k`の後、右手のキーは`d`の後に打つ。 */
const BACK: Record<string, string> = {
  w: 'み',
  e: 'ほ',
  r: 'せ',
  t: '！',
  y: '？',
  u: 'わ',
  i: 'ろ',
  o: 'め',
  a: 'む',
  s: 'ふ',
  d: 'は',
  f: 'も',
  g: 'へ',
  h: 'ひ',
  j: 'さ',
  k: 'け',
  l: 'ら',
  ';': 'そ',
  z: 'ね',
  x: 'え',
  c: 'れ',
  v: 'あ',
  b: '・',
  n: 'っ',
  m: 'ま',
  ',': 'を',
  '.': 'ち',
  '/': 'ぬ',
};

/** 清音から、文字コードが1つ後の濁音を引く。う は ゔ になる。 */
const DAKUTEN: Record<string, string> = Object.fromEntries([
  ...[...'かきくけこさしすせそたちつてとはひふへほ'].map((kana) => [kana, String.fromCodePoint(kana.codePointAt(0)! + 1)]),
  ['う', 'ゔ'],
]);
const HANDAKUTEN: Record<string, string> = { は: 'ぱ', ひ: 'ぴ', ふ: 'ぷ', へ: 'ぺ', ほ: 'ぽ' };
const SMALL: Record<string, string> = {
  あ: 'ぁ',
  い: 'ぃ',
  う: 'ぅ',
  え: 'ぇ',
  お: 'ぉ',
  か: 'ヵ',
  け: 'ヶ',
  わ: 'ゎ',
  や: 'ゃ',
  ゆ: 'ゅ',
  よ: 'ょ',
};

/** 表か裏のうち、変換表にある方を変換したかな。表を優先する。 */
const converted = (key: string, table: Record<string, string>): string | undefined => {
  for (const kana of [FRONT[key], BACK[key]]) {
    if (kana !== undefined && table[kana] !== undefined) return table[kana];
  }
  return undefined;
};

const isLeft = (key: string) => LEFT_KEYS.has(key);
const sokuon = (kana: string) => `っ${kana}`;
const keysWhere = (predicate: (key: string) => boolean) => [...KEYS].filter(predicate);

/** 前置`d`の面。右手のキーは裏、左手のキーは っ と表。`p`は矢印とリーダーの入力なので置かない。 */
const AFTER_D: Record<string, string> = Object.fromEntries([
  ...keysWhere((key) => !isLeft(key) && key !== 'p' && BACK[key] !== undefined).map((key) => [key, BACK[key]!]),
  ...keysWhere((key) => isLeft(key) && FRONT[key] !== undefined).map((key) => [key, sokuon(FRONT[key]!)]),
]);

/** 前置`k`の面。左手のキーは裏、右手のキーは っ と表。 */
const AFTER_K: Record<string, string> = Object.fromEntries([
  ...keysWhere((key) => isLeft(key) && BACK[key] !== undefined).map((key) => [key, BACK[key]!]),
  ...keysWhere((key) => !isLeft(key) && FRONT[key] !== undefined).map((key) => [key, sokuon(FRONT[key]!)]),
]);

/** 前置`l`の面。表か裏のうち、濁音を持つ方の濁音。 */
const AFTER_L: Record<string, string> = Object.fromEntries(
  keysWhere((key) => key !== 'l' && key !== 'p').flatMap((key) => {
    const voiced = converted(key, DAKUTEN);
    return voiced === undefined ? [] : [[key, voiced]];
  }),
);

/** 前置`p`の面。表か裏のうち、半濁音を持つ方の半濁音。 */
const AFTER_P: Record<string, string> = Object.fromEntries(
  keysWhere((key) => key !== 'p').flatMap((key) => {
    const half = converted(key, HANDAKUTEN);
    return half === undefined ? [] : [[key, half]];
  }),
);

/** 拗音のや・ゆ・よ・う・おのキーと、い段のかなの後に出すかな。 */
const YOUON_TAILS: Record<string, string> = { z: 'ゃ', b: 'ゅ', c: 'ょ', u: 'ゅう', r: 'ょう' };

/** 前置無しの同時押しで拗音にするい段のキー。表のい段のキーと、裏だけにい段を持つキー。 */
const I_ROW: Record<string, string> = { i: 'し', o: 'り', ';': 'に', '/': 'き', w: 'み', h: 'ひ', '.': 'ち' };

/** 前置の後の拗音の、い段のキーとそのかな。`l`は濁音、`p`は半濁音。 */
const I_ROW_AFTER: Record<'l' | 'p', Record<string, string>> = {
  l: { i: 'じ', '/': 'ぎ', h: 'び', '.': 'ぢ' },
  p: { h: 'ぴ' },
};

const prefixFace = (trigger: string[], entries: Record<string, string>): Face => ({
  ...faceFromEntries(trigger, 'prefix', entries),
  inputRole: 'layer',
  ...(trigger.length > 0 ? { triggerPersistence: 'single' as const } : {}),
});

/** 拗音の面。や・ゆ・よ・う・おのキーをトリガーに、い段のキーと同時に押す。打鍵はコンボ枠に数える。 */
const youonFace = (tailKey: string): Face => ({
  ...faceFromEntries([tailKey], 'simultaneous', Object.fromEntries(Object.entries(I_ROW).map(([key, kana]) => [key, kana + YOUON_TAILS[tailKey]!]))),
  inputRole: 'composition',
  compositionAggregation: 'combo',
  triggerPersistence: 'single',
});

export const TSUKUYOMI_FACES: Face[] = [
  prefixFace([], FRONT),
  prefixFace(['d'], AFTER_D),
  prefixFace(['k'], AFTER_K),
  prefixFace(['l'], AFTER_L),
  prefixFace(['p'], AFTER_P),
  ...Object.keys(YOUON_TAILS).map(youonFace),
];

/** TK音直入力法の、キーの位置の文字。 */
const ONCHOKU_KEY: Record<string, string> = Object.fromEntries(
  [...('qlu,.fwryp' + 'eiao-ktnsh' + 'xjcv/gdmzb')].map((letter, index) => [letter, KEYS[index]!]),
);

/**
 * `p`の後の外来音。子音の綴りと、TK音直入力法の母音のコンボの綴り。
 * 母音のコンボは、a・i・u・e・oの単独のキーと、ゆのiとuの組、えのiとeの組だけを使う。
 */
const GAIRAI: Array<{ consonant: string; vowel: string; output: string }> = [
  { consonant: 'f', vowel: 'a', output: 'ふぁ' },
  { consonant: 'f', vowel: 'i', output: 'ふぃ' },
  { consonant: 'f', vowel: 'e', output: 'ふぇ' },
  { consonant: 'f', vowel: 'o', output: 'ふぉ' },
  { consonant: 'v', vowel: 'a', output: 'ゔぁ' },
  { consonant: 'v', vowel: 'i', output: 'ゔぃ' },
  { consonant: 'v', vowel: 'e', output: 'ゔぇ' },
  { consonant: 'v', vowel: 'o', output: 'ゔぉ' },
  { consonant: 'th', vowel: 'i', output: 'てぃ' },
  { consonant: 'th', vowel: 'u', output: 'てゅ' },
  { consonant: 'dh', vowel: 'i', output: 'でぃ' },
  { consonant: 'dh', vowel: 'u', output: 'でゅ' },
  { consonant: 'tw', vowel: 'u', output: 'とぅ' },
  { consonant: 'dw', vowel: 'u', output: 'どぅ' },
  { consonant: 'w', vowel: 'i', output: 'うぃ' },
  { consonant: 'w', vowel: 'e', output: 'うぇ' },
  { consonant: 'wh', vowel: 'o', output: 'うぉ' },
  { consonant: 'ts', vowel: 'a', output: 'つぁ' },
  { consonant: 'ts', vowel: 'i', output: 'つぃ' },
  { consonant: 'ts', vowel: 'e', output: 'つぇ' },
  { consonant: 'ts', vowel: 'o', output: 'つぉ' },
  { consonant: 'ch', vowel: 'e', output: 'ちぇ' },
  { consonant: 'sh', vowel: 'e', output: 'しぇ' },
  { consonant: 'z', vowel: 'ie', output: 'じぇ' },
  { consonant: 'y', vowel: 'e', output: 'いぇ' },
  { consonant: 'q', vowel: 'a', output: 'くぁ' },
  { consonant: 'q', vowel: 'i', output: 'くぃ' },
  { consonant: 'q', vowel: 'e', output: 'くぇ' },
  { consonant: 'q', vowel: 'o', output: 'くぉ' },
  { consonant: 'gw', vowel: 'a', output: 'ぐぁ' },
  { consonant: 'sw', vowel: 'i', output: 'すぃ' },
  { consonant: 'zw', vowel: 'i', output: 'ずぃ' },
  { consonant: 'f', vowel: 'iu', output: 'ふゅ' },
  { consonant: 'v', vowel: 'iu', output: 'ゔゅ' },
];

const chordKeys = (letters: string): string[] => [...letters].map((letter) => ONCHOKU_KEY[letter]!);

/** 前置の後の拗音。前置の後に、い段のキーとや・ゆ・よ・う・おのキーを同時に押す。 */
const prefixedYouon = (prefix: string[], iRow: Record<string, string>, head = ''): Array<[string, PrefixedSequence]> =>
  Object.entries(iRow).flatMap(([key, kana]) =>
    Object.entries(YOUON_TAILS).map(([tailKey, tail]): [string, PrefixedSequence] => [head + kana + tail, { prefix, body: [key, tailKey] }]),
  );

/** 前置の面で打てるかなを、前に前置を足して っ を付けたもの。 */
const withSokuon = (prefix: string[], trigger: string, entries: Record<string, string>): Array<[string, PrefixedSequence]> =>
  Object.entries(entries).map(([key, kana]): [string, PrefixedSequence] => [sokuon(kana), { prefix: [...prefix, trigger], body: [key] }]);

const SEQUENCES: Array<[string, PrefixedSequence]> = [
  // d dの後の右手、k kの後の左手は、っ と裏
  ...keysWhere((key) => !isLeft(key) && key !== 'p' && BACK[key] !== undefined).map((key): [string, PrefixedSequence] => [
    sokuon(BACK[key]!),
    { prefix: ['d', 'd'], body: [key] },
  ]),
  ...keysWhere((key) => isLeft(key) && BACK[key] !== undefined).map((key): [string, PrefixedSequence] => [
    sokuon(BACK[key]!),
    { prefix: ['k', 'k'], body: [key] },
  ]),
  // kの後のlとpは、っ の後の前置になる
  ...withSokuon(['k'], 'l', AFTER_L),
  ...withSokuon(['k'], 'p', AFTER_P),
  // l lの後は小書き。っ は d nで打つので入れない
  ...keysWhere((key) => key !== 'd' && key !== 'n').flatMap((key): Array<[string, PrefixedSequence]> => {
    const small = converted(key, SMALL);
    return small === undefined ? [] : [[small, { prefix: ['l', 'l'], body: [key] }]];
  }),
  ['ゎ', { prefix: ['l', 'l', 'd'], body: ['u'] }],
  // 前置の後の拗音。前置はい段のかなに効く
  ...prefixedYouon(['l'], I_ROW_AFTER.l),
  ...prefixedYouon(['p'], I_ROW_AFTER.p),
  // っ の後の拗音。kの後の右手の表、d dの後の右手の裏、k kの後の左手の裏のい段
  ...prefixedYouon(['k'], { i: 'し', o: 'り', ';': 'に', '/': 'き' }, 'っ'),
  ...prefixedYouon(['d', 'd'], { h: 'ひ', '.': 'ち' }, 'っ'),
  ...prefixedYouon(['k', 'k'], { w: 'み' }, 'っ'),
  ...prefixedYouon(['k', 'l'], I_ROW_AFTER.l, 'っ'),
  ...prefixedYouon(['k', 'p'], I_ROW_AFTER.p, 'っ'),
  // pの後の外来音。子音のキーと母音のキーを同時に押す
  ...GAIRAI.map(({ consonant, vowel, output }): [string, PrefixedSequence] => [output, { prefix: ['p'], body: chordKeys(consonant + vowel) }]),
];

const layout: Layout = withPrefixedSequenceInputs(fromFaces('tsukuyomi', '月夜見配列', TSUKUYOMI_FACES), SEQUENCES);
layout.legends.delete(THUMB_KEY.LT);
layout.legends.delete(THUMB_KEY.RT);
export const TSUKUYOMI = withAliases(layout, ['つくよみ', 'つくよみはいれつ']);
