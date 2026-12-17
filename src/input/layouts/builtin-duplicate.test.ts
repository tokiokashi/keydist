import assert from 'node:assert/strict';
import test from 'node:test';
import { comparisonDefinition, type ComparisonRowValues } from '#analyzers/comparison/extract.ts';
import { DEFAULT_COMPARISON_OPTIONS } from '#analyzers/comparison/options.ts';
import { paneCatalog } from '#app/standalone/catalog.ts';
import { createEngineCache } from '#engine/cache.ts';
import { createUserFaceLayoutCommand, type KeydistAssets } from '#engine/commands.ts';
import { EMPTY_SETTINGS_OVERRIDES } from '#engine/settings-items.ts';
import type { PaneText } from '#hosts/shared/reading-evaluation.ts';
import { resolvePaneInput } from '#hosts/shared/resolve-pane-input.ts';
import { PRACTICE_TEXT_JA } from '#tester/practice-text-ja.ts';
import { applyCommand, emptyCommandHistory } from '../commands/index.ts';
import { sampleText, type TextLanguage } from '../text/samples.ts';
import { NO_READING_CORRECTIONS } from '../text/reading.ts';
import { NO_WORD_READING_CORRECTIONS } from '../text/word-reading.ts';
import { builtInLayoutsOf, contentOfBuiltInLayout } from './builtin-duplicate.ts';
import { builtInLayoutKind } from './kind.ts';
import type { Layout } from './types.ts';

/**
 * 組み込みの配列の複製。複製した自作の配列を、比較表と同じ経路（資産からカタログを組み、配列を対象に解決する）で測り、
 * 元の組み込みの配列と同じ値が出ることを確かめる。日本語は、読みに直す段（辞書）を通さずに打てるかな文で測る。
 */

const COPY_ID = 'user-copy';

const textOf = (language: TextLanguage): PaneText => ({
  ref: { kind: 'user', id: language },
  name: language,
  text: language === 'ja' ? PRACTICE_TEXT_JA : sampleText('en', 'default'),
  language,
  languageOverride: undefined,
  isBuiltin: false,
  readingCorrections: NO_READING_CORRECTIONS,
  wordReadingCorrections: NO_WORD_READING_CORRECTIONS,
});

const EMPTY_ASSETS = {
  userLayouts: [],
  userRomajiRules: [],
  fingerAssignments: [],
  comboSets: [],
  keystrokeRecords: [],
} as unknown as KeydistAssets;

function measure(assets: KeydistAssets, layoutId: string, text: PaneText): ComparisonRowValues {
  const target = { kind: 'layout', layoutId } as const;
  const resolution = resolvePaneInput(target, new Map(), paneCatalog(assets), EMPTY_SETTINGS_OVERRIDES, text);
  const row = createEngineCache().getSetExtraction([{ target, resolution }], comparisonDefinition, DEFAULT_COMPARISON_OPTIONS).extracted.rows[0];
  assert.equal(row?.kind, 'ok', row?.kind === 'failed' ? `${layoutId}: ${row.message}` : `${layoutId}: 行がない`);
  if (row?.kind !== 'ok') throw new Error('unreachable');
  return row.values;
}

const duplicable: readonly Layout[] = [...builtInLayoutsOf('kana'), ...builtInLayoutsOf('romaji')].filter((layout) => contentOfBuiltInLayout(layout).ok);

test('面だけで定義した組み込みのかな配列は複製できる', () => {
  assert.ok(duplicable.some((layout) => layout.id === 'nicola'));
});

for (const layout of duplicable) {
  // かな配列は英語のテキストに使えないので、日本語だけで測る
  const languages: readonly TextLanguage[] = builtInLayoutKind(layout.id) === 'kana' ? ['ja'] : ['ja', 'en'];
  for (const language of languages) {
    test(`複製した${layout.name}は、元の配列と同じ比較表の値を出す（${language}）`, () => {
      const result = contentOfBuiltInLayout(layout);
      assert.ok(result.ok);
      const applied = applyCommand(
        EMPTY_ASSETS,
        emptyCommandHistory<KeydistAssets>(),
        createUserFaceLayoutCommand(() => COPY_ID, result.content),
      );
      assert.equal(applied.outcome.kind, 'applied');
      const text = textOf(language);
      assert.deepEqual(measure(applied.assets, COPY_ID, text), measure(applied.assets, layout.id, text));
    });
  }
}
