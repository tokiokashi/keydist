import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { QWERTY_LEGEND } from '../shapes/geometry.ts';
import { checkFaceLayout, draftOf } from './face-layout-edit.ts';
import type { KanaFaceBody, UserFace } from './face-layout.ts';
import { googleImeRomajiTable } from './google-ime-romaji-table.ts';
import { TSUKI_EX_FACES } from './tsuki-ex.ts';
import { TSUKIMISOU_EXTRACT_FACES } from './tsukimisou-extract.ts';
import type { Face } from './types.ts';

interface Rule {
  readonly output: string;
  readonly pending: string;
}

/** タブ区切りのテーブルを読む。列は入力・出力・次の入力。 */
function parseTable(text: string): Map<string, Rule> {
  const table = new Map<string, Rule>();
  for (const line of text.replace(/^﻿/, '').split(/\r?\n/)) {
    if (line === '') continue;
    const [input = '', output = '', pending = ''] = line.split('\t');
    table.set(input, { output, pending });
  }
  return table;
}

interface Typing {
  /** 出した文字 */
  readonly result: string;
  /** 未確定の並び */
  readonly pending: string;
}

/**
 * Google日本語入力（Mozc）がテーブルで文字の並びを読む処理を、1つの未確定の並びで写したもの。
 * https://github.com/google/mozc/blob/777d74052f210f307ebab08d7ae052cdba36da19/src/composer/char_chunk.cc#L302-L418
 * 並びが規則の入力の先頭と一致する間は待ち、一致しなくなったら、待っていた並びの規則の出力を出して次の入力を読み、
 * その規則の次の入力を未確定の並びにする。規則に無い並びは、そのまま出す。最後に未確定の並びを同じ規則で確定する。
 */
class Typist {
  private readonly table: ReadonlyMap<string, Rule>;
  /** 規則の入力の、入力そのものより短い先頭の部分 */
  private readonly prefixes: ReadonlySet<string>;

  constructor(table: ReadonlyMap<string, Rule>) {
    this.table = table;
    this.prefixes = new Set(
      [...table.keys()].flatMap((input) => {
        const characters = [...input];
        return characters.slice(1).map((_, end) => characters.slice(0, end + 1).join(''));
      }),
    );
  }

  private resolve({ result, pending }: Typing): Typing {
    const rule = this.table.get(pending);
    return rule === undefined ? { result: result + pending, pending: '' } : { result: result + rule.output, pending: rule.pending };
  }

  step(typing: Typing, character: string): Typing {
    let current = typing;
    for (;;) {
      const key = current.pending + character;
      if (this.prefixes.has(key)) return { result: current.result, pending: key };
      const rule = this.table.get(key);
      if (rule !== undefined) return { result: current.result + rule.output, pending: rule.pending };
      if (current.pending === '') return { result: current.result + character, pending: '' };
      current = this.resolve(current);
    }
  }

  finish(typing: Typing): string {
    let current = typing;
    for (let guard = 0; current.pending !== '' && guard < 8; guard += 1) current = this.resolve(current);
    return current.result + current.pending;
  }

  type(keys: string): string {
    return this.finish([...keys].reduce((typing, character) => this.step(typing, character), { result: '', pending: '' }));
  }
}

/** 組み込みの面を、利用者が書く面の形に写す。 */
function userFaceOf(face: Face): UserFace {
  const outputs: Record<string, string> = {};
  QWERTY_LEGEND.forEach((legend, row) => {
    const cells = face.rows[row] ?? '';
    [...legend].forEach((key, col) => {
      const cell = typeof cells === 'string' ? ([...cells][col] ?? '') : (cells[col] ?? '');
      if (cell !== '') outputs[key] = cell;
    });
  });
  if (face.trigger.length === 0) return { trigger: [], inputRole: 'layer', outputs };
  return {
    trigger: [...face.trigger],
    mode: face.mode,
    triggerPersistence: face.triggerPersistence ?? 'single',
    inputRole: face.inputRole ?? 'layer',
    outputs,
  };
}

const kanaBody = (faces: readonly Face[]): KanaFaceBody => ({
  kind: 'kana',
  faces: faces.map(userFaceOf),
  composition: { dakuten: false, handakuten: false },
});

/** 出典のテーブル。配列のmanifestが記録した出典のsha256と同じファイルかも確かめる。 */
const sourceText = (layoutId: string): string => {
  const fixtures = new URL('../../../test/fixtures/sources/', import.meta.url);
  const manifest = JSON.parse(readFileSync(new URL(`${layoutId}.json`, fixtures), 'utf8')) as { readonly source: { readonly sha: string } };
  const bytes = readFileSync(new URL(`google-ime/${layoutId}.txt`, fixtures));
  assert.equal(`sha256:${createHash('sha256').update(bytes).digest('hex')}`, manifest.source.sha, `${layoutId}のテーブルが出典のファイルと違います`);
  return bytes.toString('utf8');
};

/** 1〜3打の全部の並びを、2つのテーブルで打った結果が同じか。打鍵の途中の状態を共有して並びをたどる。 */
function assertSameTyping(exported: string, source: string, alphabet: readonly string[]): void {
  const typists = [new Typist(parseTable(exported)), new Typist(parseTable(source))] as const;
  const visit = (keys: string, states: readonly [Typing, Typing]): void => {
    assert.equal(typists[0].finish(states[0]), typists[1].finish(states[1]), `「${keys}」を打った結果`);
    if ([...keys].length === 3) return;
    for (const character of alphabet) visit(keys + character, [typists[0].step(states[0], character), typists[1].step(states[1], character)]);
  };
  const start: Typing = { result: '', pending: '' };
  for (const character of alphabet) visit(character, [typists[0].step(start, character), typists[1].step(start, character)]);
}

const ANSI_KEYS = [...QWERTY_LEGEND.join('')];

describe('Google日本語入力のローマ字テーブルの書き出し', () => {
  it('月配列E-Xと同じ中身の配列は、出典のテーブルと同じ打ち方になる', () => {
    const body = kanaBody(TSUKI_EX_FACES);
    assert.equal(checkFaceLayout(draftOf({ name: '月配列E-X', ...body })).problems.length, 0);
    const result = googleImeRomajiTable(body, 'ansi');
    assert.ok(result.ok);
    // 出典のUS用の表は、ANSIの「'」のキーの入力を「‘」と書いている（test/fixtures/sources/tsuki-ex.json の transform）
    const source = sourceText('tsuki-ex').replaceAll('‘', "'");
    assertSameTyping(result.text, source, ANSI_KEYS);
  });

  it('月見草エキス配列と同じ中身の配列は、出典のテーブルと同じ打ち方になる', () => {
    const body = kanaBody(TSUKIMISOU_EXTRACT_FACES);
    assert.equal(checkFaceLayout(draftOf({ name: '月見草エキス配列', ...body })).problems.length, 0);
    const result = googleImeRomajiTable(body, 'ansi');
    assert.ok(result.ok);
    const source = sourceText('tsukimisou-extract');
    assertSameTyping(result.text, source, ANSI_KEYS);
  });

  it('JISキーボードでは、キーの位置にJISのキーが送る文字を書く', () => {
    const body: KanaFaceBody = {
      kind: 'kana',
      faces: [
        { trigger: [], inputRole: 'layer', outputs: { '=': 'あ', '[': 'い', ']': 'う', "'": 'え', r2c11: 'お', q: 'か' } },
        { trigger: ['['], mode: 'prefix', triggerPersistence: 'single', inputRole: 'layer', outputs: { q: 'き' } },
      ],
      composition: { dakuten: false, handakuten: false },
    };
    const result = googleImeRomajiTable(body, 'jis');
    assert.ok(result.ok);
    assert.deepEqual(
      new Map(result.rules.map((rule) => [rule.input, rule.output])),
      new Map([
        ['^', 'あ'],
        ['@', 'い'],
        ['[', 'う'],
        [':', 'え'],
        [']', 'お'],
        ['q', 'か'],
        ['@q', 'き'],
      ]),
    );
  });

  it('濁点・半濁点の合成は、元のかなの打鍵の後に記号の打鍵を続けた並びで打てる', () => {
    const body: KanaFaceBody = {
      kind: 'kana',
      faces: [
        { trigger: [], inputRole: 'layer', outputs: { q: 'か', w: 'は', e: '゛', r: '゜' } },
        { trigger: ['d'], mode: 'prefix', triggerPersistence: 'single', inputRole: 'layer', outputs: { q: 'ふ' } },
      ],
      composition: { dakuten: true, handakuten: true },
    };
    const result = googleImeRomajiTable(body, 'ansi');
    assert.ok(result.ok);
    const typist = new Typist(parseTable(result.text));
    assert.equal(typist.type('qe'), 'が');
    assert.equal(typist.type('we'), 'ば');
    assert.equal(typist.type('wr'), 'ぱ');
    assert.equal(typist.type('dqr'), 'ぷ');
    assert.equal(typist.type('qw'), 'かは');
  });

  it('続けて打つと前のかなが消える配列は書き出さない', () => {
    // 半濁点が前置の面にあると、「は」の後に切り替えのキーを打った時点で「は」が出なくなる
    const body: KanaFaceBody = {
      kind: 'kana',
      faces: [
        { trigger: [], inputRole: 'layer', outputs: { q: 'か', w: 'は' } },
        { trigger: ['d'], mode: 'prefix', triggerPersistence: 'single', inputRole: 'layer', outputs: { e: '゜' } },
      ],
      composition: { dakuten: false, handakuten: true },
    };
    const result = googleImeRomajiTable(body, 'ansi');
    assert.equal(result.ok, false);
  });

  it('この形式で表せない面を持つ配列は書き出さない', () => {
    const base: UserFace = { trigger: [], inputRole: 'layer', outputs: { q: 'か', w: 'き' } };
    const unsupported: readonly UserFace[] = [
      { trigger: ['d'], mode: 'simultaneous', triggerPersistence: 'single', inputRole: 'layer', outputs: { q: 'さ' } },
      { trigger: ['d', 'k'], mode: 'prefix', triggerPersistence: 'single', inputRole: 'layer', outputs: { q: 'さ' } },
      { trigger: ['d'], mode: 'prefix', triggerPersistence: 'hold-capable', inputRole: 'layer', outputs: { q: 'さ' } },
      { trigger: ['thumb-r'], mode: 'prefix', triggerPersistence: 'single', inputRole: 'layer', outputs: { q: 'さ' } },
      { trigger: ['d'], mode: 'prefix', triggerPersistence: 'single', inputRole: 'layer', outputs: { tab: 'さ' } },
    ];
    for (const face of unsupported) {
      const result = googleImeRomajiTable({ kind: 'kana', faces: [base, face], composition: { dakuten: false, handakuten: false } }, 'ansi');
      if (result.ok) assert.fail(JSON.stringify(face));
      assert.deepEqual(
        result.problems.map((problem) => problem.path),
        ['faces[1]'],
      );
    }
  });

  it('同じ文字の並びに2つの出力がある配列は書き出さない', () => {
    const body: KanaFaceBody = {
      kind: 'kana',
      faces: [
        { trigger: [], inputRole: 'layer', outputs: { d: 'か', j: 'き' } },
        { trigger: ['d'], mode: 'prefix', triggerPersistence: 'single', inputRole: 'layer', outputs: { j: 'さ' } },
        { trigger: ['j'], mode: 'suffix', triggerPersistence: 'single', inputRole: 'layer', outputs: { d: 'し' } },
      ],
      composition: { dakuten: false, handakuten: false },
    };
    const result = googleImeRomajiTable(body, 'ansi');
    assert.equal(result.ok, false);
  });
});
