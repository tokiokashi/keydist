import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { assertKanaLayout } from '../../../test/kana-layout-helpers.ts';
import { computeKeyDetails } from '../../interpretation/key-detail.ts';
import { computeMetrics } from '../../interpretation/metrics.ts';
import { generateTrace } from '../../trace/generate.ts';
import { buildGeometry } from '../shapes/geometry.ts';
import { LAYOUT_BY_ID } from './index.ts';
import { uncoveredKana } from './kana-coverage.ts';

const layout = LAYOUT_BY_ID.get('tsukuyomi')!;

/** 出典のエンジンの表をかなに直した写し。 */
const source = JSON.parse(readFileSync(new URL('../../../test/fixtures/sources/tsukuyomi.json', import.meta.url), 'utf8')) as {
  front: Record<string, string>;
  back: Record<string, string>;
  dakuten: Record<string, string>;
  handakuten: Record<string, string>;
  iRow: string[];
  small: string[];
  onchokuLetters: string;
  gairai: Record<string, string>;
  clusters: Record<string, string>;
  vowelChords: Record<string, string>;
};

const KEYS = 'qwertyuiopasdfghjkl;zxcvbnm,./';
const LEFT = new Set([...'qwertasdfgzxcvb']);
const SMALL_OF: Record<string, string> = {
  あ: 'ぁ',
  い: 'ぃ',
  う: 'ぅ',
  え: 'ぇ',
  お: 'ぉ',
  か: 'ヵ',
  け: 'ヶ',
  わ: 'ゎ',
  つ: 'っ',
  や: 'ゃ',
  ゆ: 'ゅ',
  よ: 'ょ',
};

/** 打鍵列を、ステップごとにキーを並べ替えた文字列にする。 */
const sequenceText = (steps: readonly (readonly string[])[]): string => steps.map((step) => [...step].sort().join('+')).join(' ');

/** 配列が出力ごとに持つ打ち方。 */
function routes(output: string): string[] {
  return (layout.canonicalInputs.get(output) ?? []).map((alternative) =>
    sequenceText(alternative.baseRealizations.flatMap((realization) => realization.actions)),
  );
}

/** 表か裏のうち、表で変換できる方を変換したかな。表を優先する。 */
function converted(key: string, table: Record<string, string>): string | undefined {
  for (const kana of [source.front[key], source.back[key]]) {
    if (kana !== undefined && table[kana] !== undefined) return table[kana];
  }
  return undefined;
}

test('標準的なかなをすべて打てる', () => {
  // 出典は ゔ を出し、ヴ を出さない
  assertKanaLayout(layout, ['ヴ']);
  assert.deepEqual(uncoveredKana(layout), []);
});

test('単打と1打の前置は、出典の表・裏・濁音・半濁音と一致する', () => {
  const expected: Array<[string, string]> = [];
  for (const key of KEYS) {
    const front = source.front[key];
    const back = source.back[key];
    if (front !== undefined) expected.push([front, key]);
    // dは右手、kは左手の裏を出す。同じ手のキーは っ と表
    if (back !== undefined && key !== 'p') expected.push([back, `${LEFT.has(key) ? 'k' : 'd'} ${key}`]);
    if (front !== undefined) expected.push([`っ${front}`, `${LEFT.has(key) ? 'd' : 'k'} ${key}`]);
    const voiced = key === 'l' || key === 'p' ? undefined : converted(key, source.dakuten);
    if (voiced !== undefined) expected.push([voiced, `l ${key}`]);
    const half = converted(key, source.handakuten);
    if (half !== undefined) expected.push([half, `p ${key}`]);
  }
  for (const [output, route] of expected) assert.ok(routes(output).includes(route), `${output} を ${route} で打てない`);
});

test('前置を重ねる打ち方は、出典の っ と裏・小書きと一致する', () => {
  for (const key of KEYS) {
    const back = source.back[key];
    if (back !== undefined && key !== 'p') {
      const route = LEFT.has(key) ? `k k ${key}` : `d d ${key}`;
      assert.ok(routes(`っ${back}`).includes(route), `っ${back} を ${route} で打てない`);
    }
    const small = key === 'd' || key === 'n' ? undefined : converted(key, SMALL_OF);
    if (small !== undefined) {
      assert.ok(source.small.some((kana) => SMALL_OF[kana] === small));
      assert.ok(routes(small).includes(`l l ${key}`), `${small} を l l ${key} で打てない`);
    }
  }
  assert.deepEqual(routes('ゎ'), ['l l d u']);
  // っ は d n だけで打つ
  assert.deepEqual(routes('っ'), ['d n']);
});

test('前置を重ねた っふ（k k s）は、前置の2打をトリガーに、sを出力に数え、3打とも同じ層に計上する', () => {
  const geometry = buildGeometry('row-staggered');
  const trace = generateTrace('っふ', layout, geometry, { windowSize: 3, sfbHomeCost: true });
  const used = computeMetrics(trace, geometry).layers.filter((stat) => stat.presses > 0);
  assert.equal(used.length, 1);
  const stat = used[0]!;
  assert.notEqual(stat.id, 'single');
  assert.equal(stat.presses, 3);
  assert.deepEqual(Object.fromEntries(stat.triggerKeyCounts), { k: 2 });
  const keys = computeKeyDetails(trace, geometry).faces.get(stat.id)!;
  assert.deepEqual(Object.fromEntries(keys.get('k')!.roles), { trigger: 2 });
  assert.deepEqual(Object.fromEntries(keys.get('s')!.roles), { output: 1 });
});

test('拗音は、い段のかなを持つキーと、や・ゆ・よ・う・おのキーの同時押しで打つ', () => {
  const tails: Record<string, string> = { z: 'ゃ', b: 'ゅ', c: 'ょ', u: 'ゅう', r: 'ょう' };
  for (const key of KEYS) {
    const iRow = [source.front[key], source.back[key]].find((kana) => kana !== undefined && source.iRow.includes(kana));
    if (iRow === undefined) continue;
    for (const [tailKey, tail] of Object.entries(tails)) {
      assert.deepEqual(routes(iRow + tail), [sequenceText([[key, tailKey]])], `${iRow}${tail}`);
    }
  }
  assert.deepEqual(routes('ぎゃ'), ['l /+z']);
  assert.deepEqual(routes('ぴゃ'), ['p h+z']);
  assert.deepEqual(routes('じゃ'), ['l i+z']);
});

test('外来音は、pの後にTK音直入力法の位置で子音と母音のキーを押し、出典が同じ綴りにする外来音を出す', () => {
  const letterOf = new Map([...source.onchokuLetters].map((letter, index) => [KEYS[index]!, letter]));
  const clusters = new Map(Object.entries(source.clusters));
  const vowels = new Map(Object.entries(source.vowelChords));
  const isVowel = (letter: string) => 'aiueo'.includes(letter);
  let count = 0;
  for (const [output, alternatives] of layout.canonicalInputs) {
    for (const alternative of alternatives) {
      const steps = alternative.baseRealizations.flatMap((realization) => realization.actions);
      if (steps.length !== 2 || steps[0]!.join() !== 'p' || steps[1]!.length < 2) continue;
      // pの後のい段の拗音（ぴゃ等）は、拗音のテストで確かめる
      if (steps[1]!.includes('h') && steps[1]!.length === 2) continue;
      const letters = steps[1]!.map((key) => letterOf.get(key)!);
      const consonants = letters
        .filter((letter) => !isVowel(letter))
        .sort()
        .join('');
      const vowelKeys = letters.filter(isVowel).sort().join('');
      const consonant = consonants.length === 1 ? consonants : clusters.get(consonants);
      const vowel = [...vowels].find(([keys]) => [...keys].sort().join('') === vowelKeys)?.[1];
      assert.ok(consonant !== undefined && vowel !== undefined, `${output} の ${steps[1]!.join('+')}`);
      // 出典は、子音1つとyで始まる母音の組を、gairaiの一覧に無くても外来音にする。IMEは zye を じぇ にする
      const spelling = consonant + vowel;
      assert.equal(source.gairai[spelling] ?? { zye: 'じぇ' }[spelling], output, `${output} の綴り ${spelling}`);
      count++;
    }
  }
  assert.equal(count, 34);
});

test('同じかなの2つ目の打ち方と、文字を出さない入力は持たない', () => {
  assert.deepEqual(routes('！'), ['k t']);
  assert.deepEqual(routes('？'), ['d y']);
  assert.deepEqual(routes('ぁ'), ['l l v']);
  assert.deepEqual(routes('ゔ'), ['l u']);
  assert.deepEqual(routes('ひゃ'), ['h+z']);
  // 母音のコンボを延ばした外来音（ふぁん等）は持たない
  assert.equal(layout.canonicalInputs.get('ふぁん'), undefined);
});
