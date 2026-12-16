import { layoutKind } from '#input/layouts/kind.ts';
import { layoutCategory, LAYOUT_CATEGORY_LABELS, type LayoutCategory } from '#input/layouts/layout-category.ts';
import type { Layout } from '#input/layouts/types.ts';
import type { UserLayout } from '#input/layouts/user-layouts.ts';
import type { PhysicalShape } from '#input/shapes/geometry.ts';
import {
  analysisTargetKey,
  effectiveLabel,
  MISSING_LAYOUT_NAME,
  MISSING_SETUP_NAME,
  MISSING_SHAPE_NAME,
  nameTargets,
  type AnalysisTarget,
  type Setup,
} from '#input/setup/index.ts';
import { comboSetInUse } from '#engine/setup-combo-set.ts';
import type { ComboSet } from '#input/combo-set/combo-set.ts';
import { withComboSetSummary } from './condition-summary.ts';

/**
 * 対象の選択（docs/architecture.md「対象の選択」）に並べる候補。
 *
 * 候補は区分（組み込み・ローマ字配列 / 組み込み・かな配列 / 組み込み・漢直 / 自作の配列 / Setup）に分ける。区分と名前だけの
 * 純粋な組み立てなので、ペインの枠（個別画面・Workspace）のどちらからも同じものを使う。
 */

/** 手持ちのSetupの番号（作成時に固定した`Setup.number`）。表示名の衝突時の区別と候補の表示で揃えて使う。 */
export function setupNumbersOf(setups: readonly Setup[]): ReadonlyMap<string, number> {
  return new Map(setups.map((setup) => [setup.id, setup.number] as const));
}

export type TargetChoiceGroupId = 'missing' | 'builtin-romaji' | 'builtin-kana' | 'builtin-kanji-direct' | 'user' | 'setup';

export interface TargetChoice {
  /** `analysisTargetKey`。チェックの値にもなる。 */
  readonly key: string;
  readonly target: AnalysisTarget;
  /** 一覧に出す名前。 */
  readonly name: string;
  /** hoverに出すフルの名前（Setupの配列・物理配列等）。名前と同じなら省く。 */
  readonly fullName?: string;
  /** 名前の右に小さく添える種類（`Setup n`）。 */
  readonly tag?: string;
  /** 配列の種類。種類で絞り込む時に使う。配列が見つからない候補は決められないので持たない。 */
  readonly kind?: LayoutCategory;
  /** 絞り込みだけに効く読み・別名（`Layout.aliases`）。画面には出さない。 */
  readonly aliases?: readonly string[];
}

export interface TargetChoiceGroup {
  readonly id: TargetChoiceGroupId;
  readonly label: string;
  readonly choices: readonly TargetChoice[];
}

export interface TargetChoiceSource {
  readonly layouts: ReadonlyMap<string, Layout>;
  /** `layouts`のうち自作の配列（idから元の定義）。区分と種類の決定に使う。 */
  readonly userLayouts: ReadonlyMap<string, UserLayout>;
  readonly shapes: ReadonlyMap<string, PhysicalShape>;
  readonly setups: readonly Setup[];
  /** コンボの組。Setupが選んだ組の名前を、Setupの名前に併記する。 */
  readonly comboSets?: ReadonlyMap<string, ComboSet> | undefined;
  /**
   * 今選んでいる対象。候補に無いもの（削除されたSetup・見つからない配列）は「見つからない」区分に
   * 出し、外せるようにする（実際の状態をそのまま見せる）。
   */
  readonly selected: readonly AnalysisTarget[];
}

function missingName(target: AnalysisTarget): string {
  return target.kind === 'setup' ? MISSING_SETUP_NAME : MISSING_LAYOUT_NAME;
}

/** Setupが選んで計算に入れる組の名前。かな配列のSetupなど、組を使わない時は`undefined`。 */
function comboSetNameInUse(
  setup: Setup,
  layouts: ReadonlyMap<string, Layout>,
  userLayouts: ReadonlyMap<string, UserLayout>,
  comboSets: ReadonlyMap<string, ComboSet> | undefined,
): string | undefined {
  const layout = layouts.get(setup.layoutId);
  if (layout === undefined || setup.comboSetId === undefined) return undefined;
  return comboSetInUse(setup, layoutKind(layout, userLayouts), comboSets)?.name;
}

const overrideSummaryOf = (summary: string | undefined): { readonly overrideSummary?: string } =>
  summary === undefined ? {} : { overrideSummary: summary };

export function targetChoiceGroups({ layouts, userLayouts, shapes, setups, comboSets, selected }: TargetChoiceSource): readonly TargetChoiceGroup[] {
  const romaji: TargetChoice[] = [];
  const kana: TargetChoice[] = [];
  const kanjiDirect: TargetChoice[] = [];
  const user: TargetChoice[] = [];
  // 並びはカタログの並び（配列の定義順）のまま。名前順にすると、英字の配列の中でQWERTYが先頭に来ない。
  for (const layout of layouts.values()) {
    const target: AnalysisTarget = { kind: 'layout', layoutId: layout.id };
    const choice: TargetChoice = {
      key: analysisTargetKey(target),
      target,
      name: layout.name,
      kind: layoutCategory(layout, userLayouts),
      ...(layout.aliases === undefined || layout.aliases.length === 0 ? {} : { aliases: layout.aliases }),
    };
    if (userLayouts.has(layout.id)) user.push(choice);
    // 組み込みの区分は配列の分類（`input/layouts/layout-category.ts`）に従う。`Layout`の形からは決まらない。
    else if (choice.kind === 'kana') kana.push(choice);
    else if (choice.kind === 'kanji-direct') kanjiDirect.push(choice);
    else romaji.push(choice);
  }

  // Setupのフル名は`nameTargets`のfullName（集合によらない全部を含む名前）。一覧は「取りうる全部から
  // 探す」場なので、集合の中の共通部分を落とすdisplayNameは使わない。
  const setupNumbers = setupNumbersOf(setups);
  const namedSetups = nameTargets(
    setups.map((setup) => ({
      key: setup.id,
      kind: 'setup' as const,
      layoutName: layouts.get(setup.layoutId)?.name ?? MISSING_LAYOUT_NAME,
      shapeName: shapes.get(setup.shapeId)?.name ?? MISSING_SHAPE_NAME,
      ...overrideSummaryOf(withComboSetSummary(undefined, comboSetNameInUse(setup, layouts, userLayouts, comboSets))),
    })),
  );
  const setupChoices: TargetChoice[] = setups.map((setup, index) => {
    const target: AnalysisTarget = { kind: 'setup', setupId: setup.id };
    const fullName = namedSetups[index]!.fullName;
    const label = effectiveLabel(setup.label);
    const layout = layouts.get(setup.layoutId);
    return {
      key: analysisTargetKey(target),
      target,
      name: label ?? fullName,
      ...(label === undefined ? {} : { fullName }),
      tag: `Setup ${setupNumbers.get(setup.id)!}`,
      ...(layout === undefined ? {} : { kind: layoutCategory(layout, userLayouts) }),
    };
  });

  const known = new Set([...romaji, ...kana, ...kanjiDirect, ...user, ...setupChoices].map((choice) => choice.key));
  const missing: TargetChoice[] = selected
    .filter((target) => !known.has(analysisTargetKey(target)))
    .map((target) => ({ key: analysisTargetKey(target), target, name: missingName(target) }));

  const groups: TargetChoiceGroup[] = [
    { id: 'missing', label: '見つからない配列・Setup', choices: missing },
    { id: 'builtin-romaji', label: `組み込み・${LAYOUT_CATEGORY_LABELS.romaji}`, choices: romaji },
    { id: 'builtin-kana', label: `組み込み・${LAYOUT_CATEGORY_LABELS.kana}`, choices: kana },
    { id: 'builtin-kanji-direct', label: `組み込み・${LAYOUT_CATEGORY_LABELS['kanji-direct']}`, choices: kanjiDirect },
    { id: 'user', label: '自作の配列', choices: user },
    { id: 'setup', label: 'Setup', choices: setupChoices },
  ];
  return groups.filter((group) => group.choices.length > 0);
}

/**
 * 絞り込みの比較用に揃える。全角・半角と大文字・小文字に加え、ひらがなとカタカナも同じにする
 * （NFKCは半角カナを全角カナへ寄せるので、その後にカタカナをひらがなへ写せば半角カナも揃う）。
 */
export function normalizeSearchText(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u30A1-\u30F6]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0x60));
}

/** 配列の分類での絞り込み。`all`は絞らない。 */
export type TargetKindFilter = 'all' | LayoutCategory;

/**
 * 種類の切り替えと絞り込み欄の語で候補を絞る。
 * 種類は`kind`が一致する候補を残す。種類を決められない候補（見つからない配列・Setup、配列が見つからないSetup）は
 * 今選んでいる対象を外せるよう、どの種類でも残す。
 * 語は空白で区切り、すべて含む候補を残す（名前・フル名・種類・読みや別名のどれかに）。
 * 候補が無くなった区分は落とす。
 */
export function filterTargetChoiceGroups(
  groups: readonly TargetChoiceGroup[],
  query: string,
  kind: TargetKindFilter = 'all',
): readonly TargetChoiceGroup[] {
  const words = normalizeSearchText(query)
    .split(/\s+/)
    .filter((word) => word !== '');
  if (words.length === 0 && kind === 'all') return groups;
  return groups
    .map((group) => ({
      ...group,
      choices: group.choices.filter((choice) => {
        if (kind !== 'all' && choice.kind !== undefined && choice.kind !== kind) return false;
        const haystack = normalizeSearchText([choice.name, choice.fullName ?? '', choice.tag ?? '', ...(choice.aliases ?? [])].join(' '));
        return words.every((word) => haystack.includes(word));
      }),
    }))
    .filter((group) => group.choices.length > 0);
}

/**
 * 「表示中をすべて選択」で足す対象。絞り込んだ後の一覧（`groups`）に出ている候補のうち、まだ選んでいないものを
 * 一覧に出ている順に返す（同じ対象が複数の区分に出ても1回だけ）。一覧に出ていない対象は含めない。
 */
export function unselectedVisibleTargets(groups: readonly TargetChoiceGroup[], selectedKeys: ReadonlySet<string>): readonly AnalysisTarget[] {
  const seen = new Set<string>();
  const found: AnalysisTarget[] = [];
  for (const group of groups) {
    for (const choice of group.choices) {
      if (selectedKeys.has(choice.key) || seen.has(choice.key)) continue;
      seen.add(choice.key);
      found.push(choice.target);
    }
  }
  return found;
}

/**
 * 「表示中をすべて解除」で外す対象のキー。絞り込んだ後の一覧（`groups`）に出ている候補のうち、選んでいるもの。
 * 一覧に出ていない選択中の対象（絞り込みで隠れた対象・候補に無い対象）は含めない。
 */
export function selectedVisibleTargetKeys(groups: readonly TargetChoiceGroup[], selectedKeys: ReadonlySet<string>): ReadonlySet<string> {
  const found = new Set<string>();
  for (const group of groups) {
    for (const choice of group.choices) {
      if (selectedKeys.has(choice.key)) found.add(choice.key);
    }
  }
  return found;
}

/**
 * 見出しに出す対象の名前。全部が入るなら読点でつなぎ、入らなければ先頭と「他N件」に畳む
 * （docs/architecture.md「対象の選択」）。入るかどうかは画面の実寸で決めるので、呼び出し側が渡す。
 */
export function targetSummaryText(names: readonly string[], fits: boolean): { readonly text: string; readonly more?: string } {
  if (names.length === 0) return { text: '未選択' };
  if (fits || names.length === 1) return { text: names.join('、') };
  return { text: names[0]!, more: `他${names.length - 1}件` };
}

/**
 * 集合の対象を、候補の一覧の順（組み込みの定義順 → 自作の配列 → Setup）に並べる。表示順はこれに固定する
 * （チェックを付けた順にすると、同じ集合でも組み方によって並びが変わり、画面どうしで見比べにくい）。
 * 色は並びと別で、画面の器が加えた順に配ったもの（`colorSlots`。個別画面は集合、Workspaceは全ペインの和）を対象に付けたまま使う。
 * 候補に無い対象（削除されたSetup等）は末尾へ、元の並びのまま置く。
 */
export function sortTargetsByChoices(targets: readonly AnalysisTarget[], groups: readonly TargetChoiceGroup[]): readonly AnalysisTarget[] {
  const rank = new Map<string, number>();
  for (const group of groups) {
    if (group.id === 'missing') continue;
    for (const choice of group.choices) rank.set(choice.key, rank.size);
  }
  const ranked = targets.map((target, index) => ({ target, index, rank: rank.get(analysisTargetKey(target)) ?? Number.POSITIVE_INFINITY }));
  ranked.sort((a, b) => (a.rank === b.rank ? a.index - b.index : a.rank - b.rank));
  const sorted = ranked.map((entry) => entry.target);
  return sorted.every((target, index) => target === targets[index]) ? targets : sorted;
}
