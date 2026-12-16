import { createFileRoute } from '@tanstack/react-router';
import { TEXT_COMPARISON_PANE_META } from '#analyzers/text-comparison/pane-meta.ts';
import { textComparisonAnalyzer } from '#analyzers/text-comparison/definition.tsx';
import { StandaloneSetAnalyzerApp } from '#app/standalone/StandaloneSetAnalyzerApp.tsx';

/**
 * テキスト別の比較の単体ページのroute。`analyzer.bunsetsu-stats.tsx`と同じ形
 * （route自体は`createFileRoute`だけの薄いファイルにする。AGENTS.md）。
 */
export const Route = createFileRoute('/analyzer/text-comparison')({
  staticData: { contextBar: true },
  head: () => ({
    meta: [
      { title: `${TEXT_COMPARISON_PANE_META.name} | keydist` },
      {
        name: 'description',
        content: '同梱の分野別のテキスト13本を1本ずつ、配列やSetupごとに同じ条件で測った値を、図と表に並べます。',
      },
    ],
  }),
  component: () => <StandaloneSetAnalyzerApp analyzer={textComparisonAnalyzer} />,
});
