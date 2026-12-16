import { useMemo } from 'react';
import type { KeydistAssets } from '#engine/commands.ts';
import type { SettingsCascadeOverrides } from '#engine/settings-items.ts';
import type { ReadingEvaluation } from '#hosts/shared/reading-evaluation.ts';
import type { PaneCatalog } from '#hosts/shared/resolve-pane-input.ts';
import { useStableResolvedText } from '#hosts/shared/stable-resolved-text.ts';
import { useReadingEvaluation } from '#hosts/shared/use-reading-evaluation.ts';
import { useHeldEvaluation, useResolvedTextSelection } from '#hosts/shared/use-resolved-text-selection.ts';
import { sharedReadingSource } from '../standalone/reading-source.ts';
import { usePaneCatalog } from '../standalone/use-pane-catalog.ts';
import type { DraftMeasureAssets } from './draft-measure.ts';

/** 下書きを測る部品が、編集画面の外から受け取る値。テキストと条件は単体ページと同じ選び方をする。 */
export interface DraftMeasureEnvironment {
  readonly ready: boolean;
  readonly assets: DraftMeasureAssets;
  /** 保存済みの手持ちで組んだカタログ。単体ページのカタログと同じ値。 */
  readonly catalog: PaneCatalog;
  /** 全体の条件。単体ページと同じく、Workspaceのレベルを持たない。 */
  readonly overrides: SettingsCascadeOverrides;
  /** 単体ページで選んでいるテキストを、単体ページと同じく読みに直した値と状態。 */
  readonly evaluation: ReadingEvaluation;
}

/**
 * 編集画面の組み立てが1度だけ作る、下書きを測る部品の環境。保存のたびに作り直される編集欄の外で持ち、
 * 保存しても読みの変換をやり直さない。
 */
export function useDraftMeasureEnvironment(assets: KeydistAssets, ready: boolean): DraftMeasureEnvironment {
  const catalog = usePaneCatalog(assets);
  const { resolved, body } = useResolvedTextSelection(assets.standaloneTextSelection, assets.textLibrary);
  const resolvedText = useStableResolvedText(resolved);
  const evaluation = useHeldEvaluation(useReadingEvaluation(resolvedText, sharedReadingSource, ready), body);
  const { userLayouts, userRomajiRules, userShapes, fingerAssignments, comboSets, personalSpeed, keystrokeRecords } = assets;
  const catalogAssets = useMemo(
    () => ({ userLayouts, userRomajiRules, userShapes, fingerAssignments, comboSets, personalSpeed, keystrokeRecords }),
    [userLayouts, userRomajiRules, userShapes, fingerAssignments, comboSets, personalSpeed, keystrokeRecords],
  );
  const overrides = assets.setupLibrary.overrides;
  return useMemo(() => ({ ready, assets: catalogAssets, catalog, overrides, evaluation }), [ready, catalogAssets, catalog, overrides, evaluation]);
}
