import { THUMB_KEY } from '../shapes/geometry.ts';
import {
  SINGLE_LAYER_ID,
  faceFromEntries,
  fromFaces,
  withAliases,
  charMeaning as char,
  modifierKeyMeaning as modifierKey,
  type Face,
  type Layout,
  type TriggerMeanings,
} from './types.ts';
import { SAME_HAND_LAYER } from './gekkou.ts';
import { TWO_LAYER_COMPACT_LABELS } from './naginata.ts';
import { CHUU, DAKU_LAYER, DAKU_SAME, HANDAKU_LAYER, HANDAKU_SAME } from './naginata-private.ts';

/**
 * 時置式（作: tokiokashi）。
 * 定義の出典は、tokiokashi/vial-qmkのコミットbc0b0783のかなのエンジン`users/tokioka/naginata.c`である。
 * https://github.com/tokiokashi/vial-qmk/blob/bc0b0783b54bd4bf6e393d57d95f24c9275c07d6/users/tokioka/naginata.c
 * 出典の表を写したものは`test/fixtures/sources/tokiokashiki.json`にある。
 *
 * キーを離した時にかなが決まる同時押しの配列で、中指シフトはd・k、濁音はf・j、半濁音はr・u、小書きはqを押しながら打つ。
 * どのシフトも左右のどちらのキーでも同じ出力になるので、かなのキーと反対の手のシフトを既定の打ち方にする。
 * 反対の手の面を先に、同じ手の面を後に並べると、同じかなを2通りで打てるセルは先に並べた面が打鍵の既定になる。
 * 拗音は、い段のキーとや・ゆ・よのキーの同時押しで、シフトは要らない。外来音は、子音のキーと母音のキーの同時押しである。
 * 濁音の拗音と外来音は、子音のキーと反対の手のfかjを足す。半濁音の拗音は、子音のキーと反対の手のuを足す。
 *
 * 出典が文字を出さない入力は面に入れない。qの単打のEsc、j+hとf+gのIMEの切り替え、中指シフトとtの後の矢印とリーダー、
 * dとkとzの後の【】である。j+hとf+gがIMEの切り替えになるので、「ぼ」はfとh、「ぶ」はjとgの組だけで打つ。
 * qとaか、qとzの「っ」は、単打のaの「っ」と同じかなを出す別の打ち方なので入れない。
 */

const LEFT_KEYS = new Set([...'qwertasdfgzxcvb']);

const pick = (entries: Record<string, string>, left: boolean, except: readonly string[] = []): Record<string, string> =>
  Object.fromEntries(Object.entries(entries).filter(([key]) => LEFT_KEYS.has(key) === left && !except.includes(key)));

type FaceOptions = Pick<
  Face,
  'layer' | 'role' | 'modifierGroups' | 'triggerOrder' | 'presentationLabel' | 'inputRole' | 'compositionAggregation' | 'triggerPersistence'
>;

const face = (trigger: string[], entries: Record<string, string>, options: FaceOptions): Face => ({
  ...faceFromEntries(trigger, 'simultaneous', entries),
  ...options,
});

/** 修飾の面。シフトを押したまま続けて打てる。 */
const modifierFace = (trigger: string[], entries: Record<string, string>, groups: Record<string, string>, layer?: string): Face =>
  face(trigger, entries, {
    ...(layer === undefined ? {} : { layer }),
    modifierGroups: groups,
    role: 'modifier',
    inputRole: 'modifier',
    triggerPersistence: 'hold-capable',
  });

const BASE: Record<string, string> = {
  w: 'く',
  e: 'た',
  r: 'り',
  t: '、',
  y: '。',
  u: 'は',
  i: 'て',
  o: 'ら',
  p: 'れ',
  a: 'っ',
  s: 'し',
  d: 'ん',
  f: 'の',
  g: 'ー',
  h: 'あ',
  j: 'か',
  k: 'な',
  l: 'い',
  ';': 'さ',
  z: 'つ',
  x: 'き',
  c: 'る',
  v: 'す',
  b: 'に',
  n: 'け',
  m: 'こ',
  ',': 'う',
  '.': 'と',
  '/': 'お',
};

/** dかkを押しながら打つ面。dとkの同時押しは ろ になる。 */
const SHIFT: Record<string, string> = {
  w: 'み',
  r: 'そ',
  y: '・',
  u: 'む',
  i: 'や',
  o: 'へ',
  p: 'ぬ',
  a: 'ひ',
  s: 'も',
  d: 'ろ',
  g: 'ふ',
  h: 'ほ',
  j: 'ま',
  l: 'せ',
  ';': 'え',
  x: 'め',
  c: 'ち',
  v: 'わ',
  m: 'よ',
  '.': 'ゆ',
  '/': 'ね',
};

/** fかjを押しながら打つ面。単打か中指シフトのかなのうち、濁音を持つものが濁音になる。fとjの同時押しは が。 */
const DAKU: Record<string, string> = {
  w: 'ぐ',
  e: 'だ',
  r: 'ぞ',
  u: 'ば',
  i: 'で',
  o: 'べ',
  a: 'び',
  s: 'じ',
  g: 'ぶ',
  h: 'ぼ',
  j: 'が',
  l: 'ぜ',
  ';': 'ざ',
  z: 'づ',
  x: 'ぎ',
  c: 'ぢ',
  v: 'ず',
  n: 'げ',
  m: 'ご',
  ',': 'ゔ',
  '.': 'ど',
  '/': 'を',
};

/** rかuを押しながら打つ面。rとuの同時押しは ぱ。tとの同時押しは ！ になる。 */
const HANDAKU: Record<string, string> = { t: '！', u: 'ぱ', o: 'ぺ', a: 'ぴ', g: 'ぷ', h: 'ぽ' };

/** qを先に押し、押したまま打つ面。 */
const SMALL: Record<string, string> = {
  i: 'ゃ',
  h: 'ぁ',
  j: 'ヵ',
  l: 'ぃ',
  ';': 'ぇ',
  v: 'ゎ',
  n: 'ヶ',
  m: 'ょ',
  ',': 'ぅ',
  '.': 'ゅ',
  '/': 'ぉ',
};

/** 拗音の行のキー。iでゃ、.でゅ、mでょ。濁音・半濁音の行は印のキーを足して打つ。 */
const YOUON_ROWS: Array<{ key: string; plain: string; daku?: string; handaku?: string }> = [
  { key: 'x', plain: 'き', daku: 'ぎ' },
  { key: 's', plain: 'し', daku: 'じ' },
  { key: 'c', plain: 'ち', daku: 'ぢ' },
  { key: 'a', plain: 'ひ', daku: 'び', handaku: 'ぴ' },
  { key: 'w', plain: 'み' },
  { key: 'r', plain: 'り' },
  { key: 'b', plain: 'に' },
];
const YOUON_VOWELS: Record<string, string> = { i: 'ゃ', '.': 'ゅ', m: 'ょ' };

/** 印・子音・母音のキーの組。印は濁音のfかjで、持たない組は2キーの同時押しになる。 */
const GAIRAI: Array<{ daku: boolean; consonant: string; vowel: string; output: string }> = [
  { daku: false, consonant: 'i', vowel: 'l', output: 'てぃ' },
  { daku: false, consonant: 'i', vowel: '.', output: 'てゅ' },
  { daku: false, consonant: '.', vowel: ',', output: 'とぅ' },
  { daku: false, consonant: ',', vowel: 'l', output: 'うぃ' },
  { daku: false, consonant: ',', vowel: ';', output: 'うぇ' },
  { daku: false, consonant: ',', vowel: '/', output: 'うぉ' },
  { daku: false, consonant: 'g', vowel: 'h', output: 'ふぁ' },
  { daku: false, consonant: 'g', vowel: 'l', output: 'ふぃ' },
  { daku: false, consonant: 'g', vowel: ';', output: 'ふぇ' },
  { daku: false, consonant: 'g', vowel: '/', output: 'ふぉ' },
  { daku: false, consonant: 'g', vowel: '.', output: 'ふゅ' },
  { daku: false, consonant: 'c', vowel: ';', output: 'ちぇ' },
  { daku: false, consonant: 's', vowel: ';', output: 'しぇ' },
  { daku: false, consonant: 'l', vowel: ';', output: 'いぇ' },
  { daku: false, consonant: 'z', vowel: 'h', output: 'つぁ' },
  { daku: false, consonant: 'z', vowel: 'l', output: 'つぃ' },
  { daku: false, consonant: 'z', vowel: ';', output: 'つぇ' },
  { daku: false, consonant: 'z', vowel: '/', output: 'つぉ' },
  { daku: false, consonant: 'w', vowel: 'h', output: 'くぁ' },
  { daku: false, consonant: 'v', vowel: 'l', output: 'すぃ' },
  { daku: true, consonant: 'i', vowel: 'l', output: 'でぃ' },
  { daku: true, consonant: 'i', vowel: '.', output: 'でゅ' },
  { daku: true, consonant: '.', vowel: ',', output: 'どぅ' },
  { daku: true, consonant: ',', vowel: 'h', output: 'ゔぁ' },
  { daku: true, consonant: ',', vowel: 'l', output: 'ゔぃ' },
  { daku: true, consonant: ',', vowel: ';', output: 'ゔぇ' },
  { daku: true, consonant: ',', vowel: '/', output: 'ゔぉ' },
  { daku: true, consonant: 's', vowel: ';', output: 'じぇ' },
  { daku: true, consonant: 'w', vowel: 'h', output: 'ぐぁ' },
  { daku: true, consonant: 'v', vowel: 'l', output: 'ずぃ' },
];

/**
 * 拗音と外来音の面。面のトリガーは印と母音のキー、セルはい段か子音のキーにする。
 * 拗音と外来音でトリガーが同じ組（.の「ゅ」）は、1つの面にまとめる。
 */
function youonAndGairaiFaces(): Face[] {
  const byTrigger = new Map<string, { trigger: string[]; entries: Record<string, string>; groups: Record<string, string> }>();
  const put = (marker: { key: string; group: string } | undefined, vowel: string, cell: string, output: string) => {
    const trigger = (marker === undefined ? [vowel] : [marker.key, vowel]).sort();
    const id = trigger.join(' ');
    const group = byTrigger.get(id) ?? {
      trigger,
      entries: {},
      groups: { [vowel]: vowel in YOUON_VOWELS ? '拗音' : '外来音', ...(marker === undefined ? {} : { [marker.key]: marker.group }) },
    };
    if (group.entries[cell] !== undefined) throw new Error(`拗音・外来音の面 ${id} のセル ${cell} が重なる`);
    group.entries[cell] = output;
    byTrigger.set(id, group);
  };
  for (const [vowel, small] of Object.entries(YOUON_VOWELS)) {
    for (const row of YOUON_ROWS) {
      put(undefined, vowel, row.key, row.plain + small);
      // い段のキーは全部左手なので、印は右手のjとuにする
      if (row.daku !== undefined) put({ key: 'j', group: '濁音' }, vowel, row.key, row.daku + small);
      if (row.handaku !== undefined) put({ key: 'u', group: '半濁音' }, vowel, row.key, row.handaku + small);
    }
  }
  for (const { daku, consonant, vowel, output } of GAIRAI) {
    const marker = daku ? { key: LEFT_KEYS.has(consonant) ? 'j' : 'f', group: '濁音' } : undefined;
    put(marker, vowel, consonant, output);
  }
  return [...byTrigger.values()].map(({ trigger, entries, groups }) => modifierFace(trigger, entries, groups));
}

const CHUU_SAME = SAME_HAND_LAYER;

export const TOKIOKASHIKI_FACES: Face[] = [
  face([], BASE, { inputRole: 'layer' }),

  // 反対の手のシフト（既定の打ち方）
  modifierFace(['k'], pick(SHIFT, true), { k: CHUU }, CHUU),
  modifierFace(['d'], pick(SHIFT, false), { d: CHUU }, CHUU),
  modifierFace(['j'], pick(DAKU, true), { j: '濁音' }, DAKU_LAYER),
  // f+hは「ぼ」。j+hはIMEの切り替えになるので、「ぼ」はこの面だけにある
  modifierFace(['f'], pick(DAKU, false), { f: '濁音' }, DAKU_LAYER),
  modifierFace(['u'], pick(HANDAKU, true), { u: '半濁音' }, HANDAKU_LAYER),
  modifierFace(['r'], pick(HANDAKU, false), { r: '半濁音' }, HANDAKU_LAYER),
  face(['q'], SMALL, {
    modifierGroups: { q: '小書き' },
    role: 'modifier',
    inputRole: 'modifier',
    triggerPersistence: 'hold-capable',
    triggerOrder: 'prefix',
  }),

  ...youonAndGairaiFaces(),

  // ？ は.と/の同時押し。打鍵はコンボ枠に数える
  face(['.'], { '/': '？' }, { inputRole: 'composition', compositionAggregation: 'combo', triggerPersistence: 'single' }),

  // 同じ手のシフト。d+kの「ろ」とf+jの「が」は反対の手の面にあるので、シフトのキー自身のセルは置かない
  modifierFace(['d'], pick(SHIFT, true, ['d']), { d: CHUU }, CHUU_SAME),
  modifierFace(['k'], pick(SHIFT, false), { k: CHUU }, CHUU_SAME),
  // f+gはIMEの切り替えになるので、「ぶ」はjの面だけにある
  modifierFace(['f'], pick(DAKU, true, ['g']), { f: '濁音' }, DAKU_SAME),
  modifierFace(['j'], pick(DAKU, false, ['h', 'j']), { j: '濁音' }, DAKU_SAME),
  modifierFace(['r'], pick(HANDAKU, true), { r: '半濁音' }, HANDAKU_SAME),
  modifierFace(['u'], pick(HANDAKU, false, ['u']), { u: '半濁音' }, HANDAKU_SAME),
];

/**
 * 修飾のトリガーのキーが、修飾の組の中で持つ意味。
 * 拗音は中指シフトの面の「や」「ゆ」「よ」の位置を押す。外来音は母音の位置を押す。
 * hは単打の「あ」、lは単打の「い」、,は単打の「う」、;は中指シフトの「え」、/は単打の「お」の位置である。
 */
const TOKIOKASHIKI_TRIGGER_MEANINGS: TriggerMeanings = {
  拗音: { i: char('や'), '.': char('ゆ'), m: char('よ') },
  外来音: { h: char('あ'), l: char('い'), ',': char('う'), ';': char('え'), '/': char('お') },
  濁音: { f: modifierKey('濁音'), j: modifierKey('濁音') },
  半濁音: { r: modifierKey('半濁音'), u: modifierKey('半濁音') },
  中指シフト: { d: modifierKey('中指シフト'), k: modifierKey('中指シフト') },
};

export const TOKIOKASHIKI: Layout = withAliases(
  {
    ...fromFaces('tokiokashiki', '時置式', TOKIOKASHIKI_FACES),
    triggerMeanings: TOKIOKASHIKI_TRIGGER_MEANINGS,
    // 中指シフトは、反対の手のキーが前後のかなと同じ指になる時に同じ手のキーで押す。
    // 濁音・半濁音のシフトは前後によらず反対の手で押す
    sameFingerAvoidingShiftKeys: ['d', 'k'],
    layerViewPresentation: {
      compact: {
        keepLayerIds: [SINGLE_LAYER_ID, `layer:${CHUU}`],
        mergeIntoLayerId: SINGLE_LAYER_ID,
        ...TWO_LAYER_COMPACT_LABELS,
        controlLabel: '時置式の表示',
      },
    },
  },
  ['ときおかしき'],
);
// 親指のキーは何も出さないので、刻印を出さない
TOKIOKASHIKI.legends.delete(THUMB_KEY.LT);
TOKIOKASHIKI.legends.delete(THUMB_KEY.RT);
