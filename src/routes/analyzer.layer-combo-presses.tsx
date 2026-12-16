import { createFileRoute } from '@tanstack/react-router';
import { LAYER_COMBO_PRESSES_PANE_META } from '#analyzers/layer-combo-presses/pane-meta.ts';
import { layerComboPressesAnalyzer } from '#analyzers/layer-combo-presses/definition.tsx';
import { StandaloneSingleAnalyzerApp } from '#app/standalone/StandaloneSingleAnalyzerApp.tsx';

/**
 * レイヤーとコンボのキー数の単体ページのroute。pathは `/analyzer/<Analyzerのid>` で、他の単体ページと揃える。
 * route自体は `createFileRoute` だけの薄いファイルにし、実体は `app` が組み立てる
 * （`hosts/standalone` はTanStack Routerを知らない）。
 */
export const Route = createFileRoute('/analyzer/layer-combo-presses')({
  staticData: { contextBar: true },
  head: () => ({
    meta: [
      { title: `${LAYER_COMBO_PRESSES_PANE_META.name} | keydist` },
      {
        name: 'description',
        content: '配列やSetupを1つ選んで、選んだテキストを打った時のキー数を、レイヤーとコンボごとに表で見ます。',
      },
    ],
  }),
  component: () => <StandaloneSingleAnalyzerApp analyzer={layerComboPressesAnalyzer} />,
});
