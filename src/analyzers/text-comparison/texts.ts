import { BUILTIN_TEXTS, type BuiltinText } from '#input/text/builtin.ts';
import { CORPUS_ENTRIES } from '#input/text/samples.ts';

/**
 * 並べるテキスト。組み込みのうち、選んだ時に本文を読み込むテキストから、他のテキストを混ぜた「混合」を除いた13本。
 * 並びは組み込みの一覧と同じ順で、横軸の並びになる。
 */
export const TEXT_COMPARISON_TEXTS: readonly BuiltinText[] = CORPUS_ENTRIES.filter((entry) => entry.language === 'ja' && entry.sampleId !== 'mixed').map(
  (entry) => {
    const text = BUILTIN_TEXTS.find((builtin) => builtin.lazyBody?.sampleId === entry.sampleId);
    if (text === undefined) throw new Error(`組み込みのテキストに ${entry.sampleId} が無い`);
    return text;
  },
);

export const TEXT_COMPARISON_TEXT_IDS: readonly string[] = TEXT_COMPARISON_TEXTS.map((text) => text.id);
