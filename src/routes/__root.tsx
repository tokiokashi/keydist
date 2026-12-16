/// <reference types="vite/client" />
import { HeadContent, Scripts, createRootRoute, useRouterState } from '@tanstack/react-router';
import { useLayoutEffect, type ReactNode } from 'react';
import { getAppearanceSnapshot } from '#app/theme/appearance.ts';
import { applyTheme, THEME_BOOTSTRAP_SCRIPT } from '#app/theme/theme.ts';
import { AppShell } from '#app/shell/AppShell.tsx';
import { SIDEBAR_BOOTSTRAP_SCRIPT } from '#app/shell/sidebar-preference.ts';
import '#app/shell/route-layout.ts';
import appCss from '#app/app.css?url';

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: 'keydist' },
      {
        name: 'description',
        content: 'キーボードの配列について、文章を打った時の指の移動距離の計測と、実際に打った入力の確認をするツールです。',
      },
    ],
    links: [
      { rel: 'stylesheet', href: appCss },
      // 置き場所（base）が `/` 以外でも同じファイルを指すよう、BASE_URL から組み立てる
      { rel: 'icon', href: `${import.meta.env.BASE_URL}favicon.svg`, type: 'image/svg+xml' },
    ],
  }),
  shellComponent: RootDocument,
});

function AppearanceAuthority() {
  // hydrationが失敗してReactが<html>を作り直すと、bootstrapが付けたdata-themeが消える。
  // paint前に付け直すためuseLayoutEffectで適用する。
  useLayoutEffect(() => {
    // getAppearanceSnapshotがstoreの初期化（保存の読み込み）を担う。
    // サイドバーのテーマ切替と同じstoreを共有するため、ここでも
    // 個別にstorageを読まずstore経由で取得する。
    applyTheme(getAppearanceSnapshot());
  }, []);
  return null;
}

function RootDocument({ children }: { children: ReactNode }) {
  // pathnameの文字列比較だと、GitHub Pagesが付ける末尾スラッシュ（/analyzer/）で外れ、
  // prerender済みHTMLとの不一致でhydrationが失敗する。matchしたrouteの宣言で判定する。
  const layout = useRouterState({
    select: (state): 'context-bar' | 'plain' => (state.matches.some((match) => match.staticData.contextBar === true) ? 'context-bar' : 'plain'),
  });

  return (
    <html lang="ja" suppressHydrationWarning>
      <head>
        <script
          // biome-ignore lint/security/noDangerouslySetInnerHtml: クライアントのバンドルより先にdocument rootへ配色を確定する固定の文字列で、利用者の入力を含まない
          dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP_SCRIPT }}
        />
        <script
          // biome-ignore lint/security/noDangerouslySetInnerHtml: クライアントのバンドルより先にdocument rootへサイドバーの開閉を確定する固定の文字列で、利用者の入力を含まない
          dangerouslySetInnerHTML={{ __html: SIDEBAR_BOOTSTRAP_SCRIPT }}
        />
        <HeadContent />
      </head>
      <body>
        <AppearanceAuthority />
        <AppShell hasContextBar={layout === 'context-bar'}>{children}</AppShell>
        <Scripts />
      </body>
    </html>
  );
}
