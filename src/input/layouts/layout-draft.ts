import { createUserFaceLayout, updateUserFaceLayout } from './face-layout-edit.ts';
import type { FaceLayoutContent } from './face-layout-file.ts';
import { createUserLayout, updateUserLayout, type UserLayoutContent, type UserLayoutEditResult } from './layout-edit.ts';
import type { UserLayout } from './user-layouts.ts';

/**
 * 編集画面の、保存していない下書き。段の形は段の文字の欄の値、面の形は誤りの無い下書きから取り出した保存する中身。
 * どちらも保存のコマンドへそのまま渡せる値である。
 */
export type UserLayoutDraft =
  | { readonly form: 'stage'; readonly content: UserLayoutContent }
  | { readonly form: 'face'; readonly content: FaceLayoutContent };

/** 編集画面が、下書きを測る部品へ渡す値。 */
export interface LayoutDraftMeasureRequest {
  /** 編集している保存済みの配列のid。保存していない新しい配列は持たない。 */
  readonly savedLayoutId: string | undefined;
  /** 保存を止める誤りが無い時の下書き。誤りがある間は持たない。 */
  readonly draft: UserLayoutDraft | undefined;
}

/** 下書きを足した自作の配列の一覧と、下書きの配列のid。 */
export interface LayoutsWithDraft {
  readonly layouts: readonly UserLayout[];
  readonly layoutId: string;
}

/** 新しい配列の下書きに当てるidの元。保存しないので、手持ちのidと重ならなければよい。 */
const DRAFT_LAYOUT_ID = 'user-draft';

function unusedDraftId(layouts: readonly UserLayout[]): string {
  const taken = new Set(layouts.map((layout) => layout.id));
  let id = DRAFT_LAYOUT_ID;
  for (let suffix = 2; taken.has(id); suffix += 1) id = `${DRAFT_LAYOUT_ID}-${suffix}`;
  return id;
}

/**
 * 下書きを保存した後の自作の配列の一覧を、保存せずに作る。保存のコマンドと同じ関数で中身を差し替えるので、
 * この一覧で測った値は、下書きを保存してから測った値と同じになる。
 * 保存済みの配列の下書きはidを変えずに中身だけを差し替えるので、配列のレベルの条件の上書きが保存済みの版と同じに当たる。
 * 新しい配列の下書きは、手持ちと重ならない一時のidで足す。保存のコマンドが拒む下書きは `undefined`。
 */
export function layoutsWithDraft(
  layouts: readonly UserLayout[],
  savedLayoutId: string | undefined,
  draft: UserLayoutDraft,
): LayoutsWithDraft | undefined {
  const layoutId = savedLayoutId ?? unusedDraftId(layouts);
  const result = saved(layouts, savedLayoutId, layoutId, draft);
  return result.ok ? { layouts: result.layouts, layoutId } : undefined;
}

function saved(layouts: readonly UserLayout[], savedLayoutId: string | undefined, layoutId: string, draft: UserLayoutDraft): UserLayoutEditResult {
  if (savedLayoutId === undefined) {
    return draft.form === 'face'
      ? createUserFaceLayout(layouts, () => layoutId, draft.content)
      : createUserLayout(layouts, () => layoutId, draft.content);
  }
  return draft.form === 'face' ? updateUserFaceLayout(layouts, layoutId, draft.content) : updateUserLayout(layouts, layoutId, draft.content);
}
