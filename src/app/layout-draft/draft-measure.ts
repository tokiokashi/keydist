import type { KeydistAssets } from '#engine/commands.ts';
import type { EngineSetMemberInput } from '#engine/request.ts';
import type { SettingsCascadeOverrides } from '#engine/settings-items.ts';
import { layoutsWithDraft, type UserLayoutDraft } from '#input/layouts/layout-draft.ts';
import type { Setup } from '#input/setup/index.ts';
import type { PaneText } from '#hosts/shared/reading-evaluation.ts';
import { resolvePaneInput, type PaneCatalog } from '#hosts/shared/resolve-pane-input.ts';
import { paneCatalog } from '../standalone/catalog.ts';

/** 下書きを入れたカタログを組むのに読む資産。単体ページのカタログ（`use-pane-catalog.ts`）と同じ項目。 */
export type DraftMeasureAssets = Pick<
  KeydistAssets,
  'userLayouts' | 'userRomajiRules' | 'userShapes' | 'fingerAssignments' | 'comboSets' | 'personalSpeed' | 'keystrokeRecords'
>;

/** 配列を対象にした解決はSetupを引かない。 */
const NO_SETUPS: ReadonlyMap<string, Setup> = new Map();

/**
 * 配列を対象にした計算の依頼1件。単体ページの比較表が配列を対象にした時と同じ解決（`resolvePaneInput`）を通すので、
 * 同じカタログ・条件・テキストなら比較表と同じ値になる。
 */
export function layoutMember(layoutId: string, catalog: PaneCatalog, overrides: SettingsCascadeOverrides, text: PaneText): EngineSetMemberInput {
  const target = { kind: 'layout', layoutId } as const;
  return { target, resolution: resolvePaneInput(target, NO_SETUPS, catalog, overrides, text) };
}

/**
 * 下書きを保存した後の手持ちで組んだカタログと、下書きの配列のid。保存済みの配列の下書きは保存済みと同じidで、
 * 中身だけが下書きになる。Traceのキーは自作の配列の中身から作るので、同じidでも保存済みの版の結果とは混ざらない。
 * 保存のコマンドが拒む下書きは `undefined`。
 */
export function draftCatalog(
  assets: DraftMeasureAssets,
  savedLayoutId: string | undefined,
  draft: UserLayoutDraft,
): { readonly catalog: PaneCatalog; readonly layoutId: string } | undefined {
  const next = layoutsWithDraft(assets.userLayouts, savedLayoutId, draft);
  if (next === undefined) return undefined;
  return { catalog: paneCatalog({ ...assets, userLayouts: next.layouts }), layoutId: next.layoutId };
}
