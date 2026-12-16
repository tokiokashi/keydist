import assert from 'node:assert/strict';
import test from 'node:test';
import { LAYOUT_BY_ID } from '#input/layouts/index.ts';
import { LOADED_LAYOUT_BY_ID } from '../../../test/kanji-direct-tables.ts';
import { PHYSICAL_SHAPES, type PhysicalShape } from '#input/shapes/geometry.ts';
import {
  filterTargetChoiceGroups,
  normalizeSearchText,
  selectedVisibleTargetKeys,
  sortTargetsByChoices,
  targetChoiceGroups,
  targetSummaryText,
  unselectedVisibleTargets,
  type TargetChoiceSource,
} from './target-choices.ts';
import type { UserLayout } from '#input/layouts/user-layouts.ts';
import { analysisTargetKey, type AnalysisTarget, type Setup } from '#input/setup/index.ts';

const SHAPES = new Map<string, PhysicalShape>(Object.values(PHYSICAL_SHAPES).map((shape) => [shape.id, shape]));

function source(overrides: Partial<TargetChoiceSource> = {}): TargetChoiceSource {
  return { layouts: LOADED_LAYOUT_BY_ID, userLayouts: new Map(), shapes: SHAPES, setups: [], selected: [], ...overrides };
}

const USER_ALPHA: UserLayout = { kind: 'alpha', id: 'dvorak', name: 'Dvorak', rows: ['', '', '', ''] };

const SETUPS: readonly Setup[] = [
  { id: 'a', number: 1, layoutId: 'qwerty', shapeId: 'row-staggered' },
  { id: 'b', number: 2, layoutId: 'tsuki-2-263', shapeId: 'row-staggered', label: '会社の月配列' },
];

test('組み込みの配列をローマ字配列・かな配列・漢直に分け、空の区分は出さない', () => {
  const groups = targetChoiceGroups(source());
  assert.deepEqual(
    groups.map((group) => group.id),
    ['builtin-romaji', 'builtin-kana', 'builtin-kanji-direct'],
  );
  const [romaji, kana, kanjiDirect] = groups;
  assert.equal(romaji!.choices[0]!.key, 'layout:qwerty');
  assert.ok(romaji!.choices.some((choice) => choice.name === 'Colemak-DH'));
  assert.ok(kana!.choices.some((choice) => choice.key === 'layout:naginata-v18'));
  assert.ok(!kana!.choices.some((choice) => choice.key === 'layout:qwerty'));
  assert.deepEqual(
    kanjiDirect!.choices.map((choice) => choice.key),
    ['layout:tcode', 'layout:tut-code', 'layout:secca'],
  );
  assert.ok(!kana!.choices.some((choice) => ['layout:tcode', 'layout:tut-code', 'layout:secca'].includes(choice.key)));
});

test('漢直の分類は、表を取得する前の配列でも同じ', () => {
  const pending = targetChoiceGroups(source({ layouts: LAYOUT_BY_ID }));
  const loaded = targetChoiceGroups(source());
  const keys = (groups: ReturnType<typeof targetChoiceGroups>) => groups.map((group) => [group.id, group.choices.map((choice) => choice.key)]);
  assert.deepEqual(keys(pending), keys(loaded));
});

test('自作の配列とSetupはそれぞれの区分に入り、Setupには番号を添える', () => {
  const groups = targetChoiceGroups(source({ userLayouts: new Map([['dvorak', USER_ALPHA]]), setups: SETUPS }));
  assert.deepEqual(
    groups.map((group) => group.id),
    ['builtin-romaji', 'builtin-kana', 'builtin-kanji-direct', 'user', 'setup'],
  );
  assert.deepEqual(
    groups[3]!.choices.map((choice) => choice.key),
    ['layout:dvorak'],
  );
  assert.ok(!groups[0]!.choices.some((choice) => choice.key === 'layout:dvorak'));
  const [plain, labeled] = groups[4]!.choices;
  assert.equal(plain!.tag, 'Setup 1');
  assert.equal(labeled!.tag, 'Setup 2');
  assert.match(plain!.name, /QWERTY/);
  assert.equal(labeled!.name, '会社の月配列');
  assert.match(labeled!.fullName!, /月配列2-263式/);
});

test('選んでいるのに候補に無い対象は「見つからない」区分に先頭で出す', () => {
  const groups = targetChoiceGroups(
    source({
      selected: [
        { kind: 'setup', setupId: 'gone' },
        { kind: 'layout', layoutId: 'qwerty' },
      ],
    }),
  );
  assert.equal(groups[0]!.id, 'missing');
  assert.deepEqual(
    groups[0]!.choices.map((choice) => [choice.key, choice.name]),
    [['setup:gone', '削除されたSetup']],
  );
});

test('絞り込みは全角半角・大文字小文字を区別せず、名前・フル名・番号に当て、空の区分を落とす', () => {
  const groups = targetChoiceGroups(source({ setups: SETUPS }));
  const colemak = filterTargetChoiceGroups(groups, 'ＣＯＬＥＭＡＫ');
  assert.deepEqual(
    colemak.map((group) => group.id),
    ['builtin-romaji'],
  );
  assert.deepEqual(
    colemak[0]!.choices.map((choice) => choice.name),
    ['Colemak', 'Colemak-DH', 'Colemak-DH（ANSI）'],
  );

  // 空白で区切った語はすべて含むものだけ残す。
  assert.deepEqual(
    filterTargetChoiceGroups(groups, 'colemak dh')[0]!.choices.map((choice) => choice.name),
    ['Colemak-DH', 'Colemak-DH（ANSI）'],
  );
  // ラベル付きのSetupも配列名（フル名）で見つかる。
  assert.deepEqual(
    filterTargetChoiceGroups(groups, '2-263').flatMap((group) => group.choices.map((choice) => choice.key)),
    ['layout:tsuki-2-263', 'setup:b'],
  );
  assert.deepEqual(
    filterTargetChoiceGroups(groups, 'setup 2').flatMap((group) => group.choices.map((choice) => choice.key)),
    ['setup:b'],
  );
  assert.deepEqual(filterTargetChoiceGroups(groups, 'そんな配列は無い'), []);
  assert.equal(filterTargetChoiceGroups(groups, '  '), groups);
});

test('見出しの名前は、入れば全部、入らなければ先頭と「他N件」', () => {
  assert.deepEqual(targetSummaryText([], true), { text: '未選択' });
  assert.deepEqual(targetSummaryText(['QWERTY', 'Colemak'], true), { text: 'QWERTY、Colemak' });
  assert.deepEqual(targetSummaryText(['QWERTY', 'Colemak', 'Dvorak'], false), { text: 'QWERTY', more: '他2件' });
  // 1件なら畳みようが無い（省略記号で切る）。
  assert.deepEqual(targetSummaryText(['とても長い名前'], false), { text: 'とても長い名前' });
});

test('集合の並びは付けた順によらず一覧の順（組み込みの定義順 → Setup）で、候補に無いものは末尾', () => {
  const selected: AnalysisTarget[] = [
    { kind: 'setup', setupId: 'b' },
    { kind: 'setup', setupId: 'gone' },
    { kind: 'layout', layoutId: 'naginata-v18' },
    { kind: 'setup', setupId: 'a' },
    { kind: 'layout', layoutId: 'dvorak' },
    { kind: 'layout', layoutId: 'qwerty' },
  ];
  const groups = targetChoiceGroups(source({ setups: SETUPS, selected }));
  assert.deepEqual(sortTargetsByChoices(selected, groups).map(analysisTargetKey), [
    'layout:qwerty',
    'layout:dvorak',
    'layout:naginata-v18',
    'setup:a',
    'setup:b',
    'setup:gone',
  ]);
  // 既に並んでいれば同じ参照を返す（依存配列に入れても再計算が続かないように）。
  const sorted = [
    { kind: 'layout', layoutId: 'qwerty' },
    { kind: 'setup', setupId: 'a' },
  ] as const;
  assert.equal(sortTargetsByChoices(sorted, groups), sorted);
});

test('絞り込みの正規化は、ひらがな・カタカナ・半角カナ・全角半角・大文字小文字を揃える', () => {
  assert.equal(normalizeSearchText('カワセミ'), normalizeSearchText('かわせみ'));
  assert.equal(normalizeSearchText('ｶﾜｾﾐ'), normalizeSearchText('かわせみ'));
  assert.equal(normalizeSearchText('ヴ'), normalizeSearchText('ゔ'));
  assert.equal(normalizeSearchText('ＣＯＬＥＭＡＫ'), 'colemak');
  assert.equal(normalizeSearchText('ー'), 'ー');
});

test('絞り込みはひらがな・カタカナを区別せず、読み・別名でも当たる', () => {
  const groups = targetChoiceGroups(source({ setups: SETUPS }));
  const keys = (query: string) => filterTargetChoiceGroups(groups, query).flatMap((group) => group.choices.map((choice) => choice.key));
  assert.deepEqual(keys('かわせみ'), ['layout:kawasemi-plus']);
  assert.deepEqual(keys('カワセミ'), keys('かわせみ'));
  assert.deepEqual(keys('なぎなた'), ['layout:naginata-v18', 'layout:naginata-private']);
  assert.deepEqual(keys('ナギナタ'), keys('なぎなた'));
  assert.ok(keys('にこら').includes('layout:nicola'));
  assert.ok(keys('つき').includes('layout:tsuki-2-263'));
  assert.ok(keys('くわーてぃ').includes('layout:qwerty'));
  assert.deepEqual(keys('nicola'), ['layout:nicola']);
  assert.deepEqual(keys('NICOLA'), ['layout:nicola']);
  assert.deepEqual(keys('おやゆびしふと'), ['layout:nicola']);
  assert.ok(keys('どぼらっく').includes('layout:dvorak'));
  assert.ok(keys('どヴぉらっく').includes('layout:dvorak'));
  assert.ok(keys('くうぇるてぃ').includes('layout:qwerty'));
  assert.ok(keys('くあーてぃ').includes('layout:qwerty'));
});

test('別名は絞り込みにだけ効き、名前や区分の並びは変えない', () => {
  const groups = targetChoiceGroups(source());
  const naginata = groups.flatMap((group) => group.choices).find((choice) => choice.key === 'layout:naginata-v18')!;
  assert.equal(naginata.name, '薙刀式v18');
  assert.equal(naginata.fullName, undefined);
});

test('分類の切り替えは名前の絞り込みと同時に使え、自作の配列・Setupも分類で分かれる', () => {
  const kanaMine: UserLayout = {
    kind: 'kana',
    id: 'mine-kana',
    name: USER_ALPHA.name,
    faces: [{ trigger: [], inputRole: 'layer', outputs: { a: 'あ' } }],
    composition: { dakuten: false, handakuten: false },
  };
  // 面に漢字を出力として置いた自作のかな配列。漢直ではなく保存した種類で分かれる
  const kanjiMine: UserLayout = { ...kanaMine, id: 'mine-kanji', name: '自作漢字' };
  const layouts = new Map(LOADED_LAYOUT_BY_ID);
  layouts.set('mine-kana', { ...LOADED_LAYOUT_BY_ID.get('qwerty')!, id: 'mine-kana', name: '自作かな' });
  layouts.set('mine-kanji', { ...LOADED_LAYOUT_BY_ID.get('tcode')!, id: 'mine-kanji', name: '自作漢字' });
  const setups: Setup[] = [
    ...SETUPS,
    { id: 'c', number: 3, layoutId: 'mine-kana', shapeId: 'row-staggered' },
    { id: 'd', number: 4, layoutId: 'no-such-layout', shapeId: 'row-staggered' },
    { id: 'e', number: 5, layoutId: 'tcode', shapeId: 'row-staggered' },
  ];
  const groups = targetChoiceGroups(
    source({
      layouts,
      userLayouts: new Map<string, UserLayout>([
        ['dvorak', USER_ALPHA],
        ['mine-kana', kanaMine],
        ['mine-kanji', kanjiMine],
      ]),
      setups,
      selected: [{ kind: 'setup', setupId: 'gone' }],
    }),
  );
  const keys = (query: string, kind: 'all' | 'romaji' | 'kana' | 'kanji-direct') =>
    filterTargetChoiceGroups(groups, query, kind).flatMap((group) => group.choices.map((choice) => choice.key));

  const kana = keys('', 'kana');
  assert.ok(
    kana.includes('layout:naginata-v18') &&
      kana.includes('layout:mine-kana') &&
      kana.includes('layout:mine-kanji') &&
      kana.includes('setup:b') &&
      kana.includes('setup:c'),
  );
  assert.ok(!kana.includes('layout:qwerty') && !kana.includes('layout:dvorak') && !kana.includes('setup:a'));
  assert.ok(!kana.includes('layout:tcode') && !kana.includes('layout:tut-code') && !kana.includes('layout:secca') && !kana.includes('setup:e'));

  const romaji = keys('', 'romaji');
  assert.ok(romaji.includes('layout:qwerty') && romaji.includes('layout:dvorak') && romaji.includes('setup:a'));
  assert.ok(
    !romaji.includes('layout:naginata-v18') && !romaji.includes('layout:mine-kana') && !romaji.includes('setup:b') && !romaji.includes('setup:c'),
  );
  assert.ok(!romaji.includes('layout:tcode') && !romaji.includes('setup:e'));

  const kanjiDirect = keys('', 'kanji-direct');
  assert.ok(['layout:tcode', 'layout:tut-code', 'layout:secca', 'setup:e'].every((key) => kanjiDirect.includes(key)));
  assert.ok(
    !kanjiDirect.includes('layout:mine-kanji') &&
      !kanjiDirect.includes('layout:qwerty') &&
      !kanjiDirect.includes('layout:naginata-v18') &&
      !kanjiDirect.includes('setup:a'),
  );

  // 種類を決められない候補（配列が見つからないSetup・見つからない対象）はどの種類でも残る。
  for (const kind of ['all', 'romaji', 'kana', 'kanji-direct'] as const) {
    assert.ok(keys('', kind).includes('setup:d'));
    assert.ok(keys('', kind).includes('setup:gone'));
  }

  // 名前の語とは両方を満たすものだけ残る。
  assert.deepEqual(keys('自作', 'kana'), ['layout:mine-kana', 'layout:mine-kanji', 'setup:c']);
  assert.deepEqual(keys('自作', 'romaji'), []);
  assert.deepEqual(keys('会社', 'kana'), ['setup:b']);
  assert.deepEqual(keys('会社', 'romaji'), []);
  // 「すべて」は種類を問わない。
  assert.equal(filterTargetChoiceGroups(groups, '', 'all'), groups);
});

test('表示中をすべて解除で外す対象は、一覧に出ていて選んでいる候補だけ', () => {
  const groups = targetChoiceGroups(
    source({
      setups: SETUPS,
      selected: [
        { kind: 'layout', layoutId: 'qwerty' },
        { kind: 'setup', setupId: 'gone' },
      ],
    }),
  );
  const selected = new Set(['layout:qwerty', 'setup:gone']);
  const keys = (visible: ReturnType<typeof filterTargetChoiceGroups>) => [...selectedVisibleTargetKeys(visible, selected)];

  // 絞り込まない時は、候補に無い対象も「見つからない」区分に出るので、選んでいる両方が外す対象になる
  assert.deepEqual(keys(groups), ['setup:gone', 'layout:qwerty']);

  // 絞り込み欄で語を絞ると、語に当たらない選択中の対象は一覧から消えるので外さない
  assert.deepEqual(keys(filterTargetChoiceGroups(groups, 'qwerty')), ['layout:qwerty']);

  // 当てはまる候補が1つも無い時は空
  assert.deepEqual(keys(filterTargetChoiceGroups(groups, '該当しない名前')), []);
});

test('表示中をすべて選択で足す対象は、一覧に出ている未選択の候補だけを一覧の順に返す', () => {
  const groups = targetChoiceGroups(
    source({
      setups: SETUPS,
      selected: [
        { kind: 'layout', layoutId: 'qwerty' },
        { kind: 'setup', setupId: 'gone' },
      ],
    }),
  );
  const keys = (visible: ReturnType<typeof filterTargetChoiceGroups>, selected: readonly string[]) =>
    unselectedVisibleTargets(visible, new Set(selected)).map((target) => analysisTargetKey(target));
  const selected = ['layout:qwerty', 'setup:gone'];

  // かな配列に絞る: かな配列の候補だけが一覧の順に出て、選んでいる英字の配列（QWERTY）は含まれない
  const kana = filterTargetChoiceGroups(groups, '', 'kana');
  const kanaKeys = kana.flatMap((group) => group.choices.map((choice) => choice.key));
  assert.ok(kanaKeys.length > 0);
  assert.deepEqual(
    keys(kana, selected),
    kanaKeys.filter((key) => !selected.includes(key)),
  );
  assert.ok(!keys(kana, selected).includes('layout:qwerty'));

  // 絞り込み欄で絞る: 一覧に出ている未選択だけ。見つからない対象（setup:gone）は一覧に残っていても選んでいるので含まれない
  const colemak = filterTargetChoiceGroups(groups, 'colemak');
  assert.deepEqual(
    keys(colemak, selected),
    colemak.flatMap((group) => group.choices.map((choice) => choice.key)),
  );

  // 出ている候補が全て選ばれている時と、候補が0件の時は空
  assert.deepEqual(keys(colemak, [...selected, ...keys(colemak, selected)]), []);
  assert.deepEqual(keys(filterTargetChoiceGroups(groups, '該当しない名前'), selected), []);
});
