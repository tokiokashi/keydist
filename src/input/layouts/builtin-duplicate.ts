import { recommendedRomajiRuleId } from '../romaji/rules.ts';
import { canonicalInputAlternativeIdentity } from '../semantics/index.ts';
import { faceCells } from './face-geometry.ts';
import { FaceLayoutBuildError, readFaceBody } from './face-layout.ts';
import type { FaceLayoutContent } from './face-layout-file.ts';
import { LAYOUT_BY_ID } from './index.ts';
import { DAKUTEN_MARK, HANDAKUTEN_MARK } from './kana-composition.ts';
import { builtInLayoutKind } from './kind.ts';
import { layoutCategory } from './layout-category.ts';
import type { Face, Layout } from './types.ts';
import { toLayout, type UserLayout } from './user-layouts.ts';

/**
 * 組み込みの配列を、自作の面の形の配列として複製する。
 *
 * 複製できるのは、写した中身から組み立て直した配列が、元の配列と同じになる配列だけにする。
 * 自作の面で表せない項目を落とした部分的な複製は作らない。
 * 何を写せるかは、自作の面の読み込み（`readFaceBody`）と、組み立て直した配列と元の配列の比較だけで決める。
 */

/** 複製した中身か、複製できない時の、元の配列と食い違う項目（`faces[2].suffixTrigger` など）。 */
export type BuiltInLayoutContent =
  | { readonly ok: true; readonly content: FaceLayoutContent }
  | { readonly ok: false; readonly differences: readonly string[] };

/**
 * 比べない項目。名前と別名は複製で変わる。キーの刻印・トリガーの文字・層の畳み方は表示だけに使う。
 * ローマ字の表は、条件の解決が推奨の規則（複製では `romaji`）から引き直す。
 */
const NOT_COMPARED: ReadonlySet<string> = new Set<keyof Layout>([
  'id',
  'name',
  'aliases',
  'legends',
  'triggerMeanings',
  'layerViewPresentation',
  'romajiTable',
]);

/** 組み込みの面を、自作の面の書き方（JSONの貼り付けと同じ形）にする。自作の面が持てない項目は残し、読み込みに弾かせる。 */
function userFaceSource(face: Face): Record<string, unknown> {
  const { rows: _rows, extraCells: _extraCells, mode, ...rest } = face;
  return {
    ...Object.fromEntries(Object.entries(rest).filter(([, value]) => value !== undefined)),
    // 単打の面の打鍵の順序は打鍵に使われず、自作の単打の面は持てない
    ...(face.trigger.length === 0 ? {} : { mode }),
    outputs: Object.fromEntries(faceCells(face)),
  };
}

/** 後置の合成記号で合成した出力を持つか。 */
const composesWith = (layout: Layout, mark: string): boolean =>
  [...layout.canonicalInputs.values()].some((alternatives) =>
    alternatives.some((alternative) => alternative.origin === 'composed' && alternative.semanticInputs.at(-1)?.output === mark),
  );

/** Mapを見出しの順の組の列に、オブジェクトを項目の名前の順にする。見出しの並びは打鍵に使われない。 */
function sortedValue(value: unknown): unknown {
  if (value instanceof Map) {
    return [...value].sort(([left], [right]) => (String(left) < String(right) ? -1 : 1)).map(([key, item]) => [key, sortedValue(item)]);
  }
  if (Array.isArray(value)) return value.map(sortedValue);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, sortedValue((value as Record<string, unknown>)[key])]),
    );
  }
  return value;
}

/** 値のままでは比べられない項目の読み方。面のオブジェクトを鍵に持つ表は、面の並びで読む。 */
const COMPARED_AS: Partial<Record<keyof Layout, (layout: Layout) => unknown>> = {
  canonicalInputs: (layout) =>
    sortedValue(new Map([...layout.canonicalInputs].map(([output, alternatives]) => [output, alternatives.map(canonicalInputAlternativeIdentity)]))),
  faces: (layout) => sortedValue(layout.faces?.map(userFaceSource)),
  faceLayerIds: (layout) => layout.faces?.map((face) => layout.faceLayerIds?.get(face)),
};

function comparable(layout: Layout, key: keyof Layout): string | undefined {
  const read = COMPARED_AS[key];
  return JSON.stringify(read === undefined ? sortedValue(layout[key]) : read(layout));
}

/** 元の配列と組み立て直した配列で食い違う項目。 */
function differingItems(original: Layout, rebuilt: Layout): string[] {
  const keys = new Set([...Object.keys(original), ...Object.keys(rebuilt)] as (keyof Layout)[]);
  return [...keys].filter((key) => !NOT_COMPARED.has(key) && comparable(original, key) !== comparable(rebuilt, key));
}

/**
 * 組み込みの配列から、自作の配列として保存する中身を作る。名前は元の配列の名前のまま返す。
 * 面を持たない配列、自作の面で表せない項目を持つ配列、面の外の打ち方の規則や数値に関わる項目を持つ配列は、複製できない。
 */
export function contentOfBuiltInLayout(layout: Layout): BuiltInLayoutContent {
  if (layout.faces === undefined) return { ok: false, differences: ['faces'] };
  const kind = builtInLayoutKind(layout.id);
  const romaji = kind === 'alpha' ? recommendedRomajiRuleId(layout.id) : undefined;
  const { body, problems } = readFaceBody({
    kind,
    faces: layout.faces.map(userFaceSource),
    ...(kind === 'kana' ? { composition: { dakuten: composesWith(layout, DAKUTEN_MARK), handakuten: composesWith(layout, HANDAKUTEN_MARK) } } : {}),
    ...(romaji === undefined ? {} : { romaji }),
  });
  if (body === undefined) return { ok: false, differences: [...new Set(problems.map((problem) => problem.path))] };

  const content: FaceLayoutContent = { name: layout.name, ...body, ...(layout.homeKeys === undefined ? {} : { homeKeys: { ...layout.homeKeys } }) };
  let rebuilt: Layout;
  try {
    rebuilt = toLayout({ id: layout.id, ...content });
  } catch (error) {
    // 組み立て直せない配列は、どの段で失敗しても複製できない配列として扱う
    return { ok: false, differences: error instanceof FaceLayoutBuildError ? error.problems.map((problem) => problem.path) : ['faces'] };
  }
  const differences = differingItems(layout, rebuilt);
  return differences.length === 0 ? { ok: true, content } : { ok: false, differences };
}

const NO_USER_LAYOUTS: ReadonlyMap<string, UserLayout> = new Map();

/** 画面の分類（かな配列・ローマ字配列）ごとの組み込みの配列。漢直の配列はどちらにも入らない。 */
export const builtInLayoutsOf = (category: 'kana' | 'romaji'): readonly Layout[] =>
  [...LAYOUT_BY_ID.values()].filter((layout) => layoutCategory(layout, NO_USER_LAYOUTS) === category);
