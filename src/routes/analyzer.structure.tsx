import { createFileRoute } from '@tanstack/react-router';
import { STRUCTURE_PANE_META } from '#analyzers/structure/pane-meta.ts';
import { structureAnalyzer } from '#analyzers/structure/definition.tsx';
import { StandaloneSingleAnalyzerApp } from '#app/standalone/StandaloneSingleAnalyzerApp.tsx';

/**
 * 打鍵の構造の単体ページのroute。pathは `/analyzer/<Analyzerのid>` で、他の単体ページと揃える。
 * route自体は `createFileRoute` だけの薄いファイルにし、実体は `app` が組み立てる
 * （`hosts/standalone` はTanStack Routerを知らない）。
 */
export const Route = createFileRoute('/analyzer/structure')({
  staticData: { contextBar: true },
  head: () => ({
    meta: [
      { title: `${STRUCTURE_PANE_META.name} | keydist` },
      {
        name: 'description',
        content: '配列やSetupを1つ選んで、Roll・Arpeggio・Redirectの数と覆うアクションの割合、Chainの中の遷移の向きの内訳を見ます。',
      },
    ],
  }),
  component: () => <StandaloneSingleAnalyzerApp analyzer={structureAnalyzer} />,
});
