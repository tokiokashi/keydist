import { useContext, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { BuiltinText } from '#input/text/builtin.ts';
import { corpusBodiesVersion, corpusBodyStatus, requestCorpusBody, subscribeCorpusBodies } from '#input/text/corpus-bodies.ts';
import type { TextLibrary } from '#input/text/library.ts';
import { needsReading, type ReadingConditions } from '#input/text/reading.ts';
import { resolveTextSelection, type ResolvedText } from '#input/text/resolve.ts';
import { readyTextSetEntry, type TextSetEntry } from '#interpretation/text-set.ts';
import {
  analyzeForEvaluation,
  evaluationText,
  readingProvenance,
  type ConditionProvenanceItem,
  type ReadingOutcome,
  type ReadingSource,
} from './reading-evaluation.ts';
import { CorpusBodyLoaderContext } from './use-resolved-text-selection.ts';

/**
 * 評価に渡すテキストとは別に測る、組み込みのテキストの組（テキスト別の比較）を器が用意する。
 *
 * 1本ずつ、文脈バーで選んだ時と同じ経路を通す。本文は`corpus-bodies.ts`の置き場から取得し、
 * `resolveTextSelection`で利用者の読みの修正を引き、`analyzeForEvaluation`と`evaluationText`で読みに直す。
 * 組の1本は読みに直した後・前処理の前の値（`SourceText`）で、前処理は抽出がメンバーの条件で行う。
 */

/** 組を用意するのに要る器の値。`app`が注入する読みの入口と、組み込みのテキストの読みの修正を持つ手持ち。 */
export interface TextSetSource {
  readonly reading: ReadingSource;
  readonly library: TextLibrary;
}

/**
 * 組の用意の状態。`loading`は、どれかのテキストの本文を取得中（`body`）か、読みに直している（`reading`）間。
 * 本文を取得できなかった・読みに直せなかったテキストは、`ready`の組の中で失敗の1本になる。
 */
export type TextSetState =
  | { readonly status: 'idle' }
  | { readonly status: 'loading'; readonly stage: 'body' | 'reading' }
  | { readonly status: 'ready'; readonly entries: readonly TextSetEntry[]; readonly provenance: readonly ConditionProvenanceItem[] };

/**
 * 読みの解析の結果を、読みの入口とテキストごとに1回だけ求める。同じテキストを測るペインが複数あっても、開き直しても解析し直さない。
 * 失敗した結果は覚えず、次に求められた時に解析し直す。
 */
const analyses = new WeakMap<ReadingSource, Map<string, Promise<ReadingOutcome>>>();

function analyzeOnce(source: ReadingSource, text: string): Promise<ReadingOutcome> {
  let known = analyses.get(source);
  if (known === undefined) {
    known = new Map();
    analyses.set(source, known);
  }
  const running = known.get(text);
  if (running !== undefined) return running;
  const owner = known;
  const task = analyzeForEvaluation(source, text).then((outcome) => {
    if (outcome.kind === 'failed') owner.delete(text);
    return outcome;
  });
  owner.set(text, task);
  return task;
}

/** 1本ぶんの用意の状態。 */
type TextProgress =
  | { readonly kind: 'pending'; readonly stage: 'body' | 'reading' }
  | { readonly kind: 'entry'; readonly entry: TextSetEntry; readonly reading: ReadingConditions | null | undefined };

/** 読みに直したテキストの組の1本。解析の結果と読みの修正が同じ間は作り直さない（直しを変えたテキストだけを作り直す）。 */
const converted = new WeakMap<
  ReadingOutcome,
  { readonly resolved: Pick<ResolvedText, 'readingCorrections' | 'wordReadingCorrections'>; readonly progress: TextProgress }
>();

function convertedEntry(id: string, resolved: ResolvedText, source: ReadingSource, outcome: ReadingOutcome): TextProgress {
  const known = converted.get(outcome);
  if (
    known !== undefined &&
    known.resolved.readingCorrections === resolved.readingCorrections &&
    known.resolved.wordReadingCorrections === resolved.wordReadingCorrections
  ) {
    return known.progress;
  }
  const { text } = evaluationText(resolved, source, outcome);
  const progress: TextProgress =
    outcome.kind === 'failed'
      ? { kind: 'entry', entry: { id, status: 'failed', stage: 'reading' }, reading: undefined }
      : {
          kind: 'entry',
          entry: readyTextSetEntry(id, { text: text.text, comboBarriers: text.comboBarriers, notationWords: text.notationWords }),
          reading: text.reading,
        };
  converted.set(outcome, { resolved, progress });
  return progress;
}

function progressOf(text: BuiltinText, source: TextSetSource, outcomes: ReadonlyMap<string, ReadingOutcome>): TextProgress {
  const lazy = text.lazyBody;
  if (lazy !== undefined) {
    const status = corpusBodyStatus(lazy.sampleId);
    if (status === 'failed') return { kind: 'entry', entry: { id: text.id, status: 'failed', stage: 'body' }, reading: undefined };
    if (status !== 'loaded') return { kind: 'pending', stage: 'body' };
  }
  const resolved = resolveTextSelection({ ref: { kind: 'builtin', id: text.id } }, source.library);
  if (!needsReading(resolved.text, resolved.language))
    return { kind: 'entry', entry: readyTextSetEntry(text.id, { text: resolved.text }), reading: undefined };
  const outcome = outcomes.get(resolved.text);
  if (outcome === undefined) return { kind: 'pending', stage: 'reading' };
  return convertedEntry(text.id, resolved, source.reading, outcome);
}

/** 組の読みの変換を、条件の要約に出す項目にする。直しは組の全部のテキストで数える。 */
function textSetProvenance(readings: readonly (ReadingConditions | null | undefined)[]): readonly ConditionProvenanceItem[] {
  const used = readings.filter((reading): reading is ReadingConditions => reading?.status === 'converted');
  const first = used[0];
  if (first === undefined) return [];
  const wordCorrections = used.flatMap((reading) => reading.wordCorrections ?? []);
  return readingProvenance({
    ...first,
    corrections: used.flatMap((reading) => reading.corrections),
    ...(wordCorrections.length === 0 ? {} : { wordCorrections }),
  });
}

/**
 * `texts`の本文を取得して読みに直し、組にする。`texts`が`undefined`の間は何もしない（`idle`）。
 * 本文の取得は、まだ取得していないテキストだけを始める。取得に失敗したテキストは、文脈バーで選び直して取得し直すまで失敗のまま。
 * `source`が無い（読みの入口を渡されない）器では、どのテキストも本文を取得できないものとして扱う。
 */
export function useTextSet(texts: readonly BuiltinText[] | undefined, source: TextSetSource | undefined): TextSetState {
  const loader = useContext(CorpusBodyLoaderContext);
  const version = useSyncExternalStore(subscribeCorpusBodies, corpusBodiesVersion, corpusBodiesVersion);
  const [outcomes, setOutcomes] = useState<ReadonlyMap<string, ReadingOutcome>>(() => new Map());
  const active = texts !== undefined && source !== undefined && loader !== undefined;

  useEffect(() => {
    if (!active) return;
    for (const text of texts) {
      const lazy = text.lazyBody;
      if (lazy !== undefined && corpusBodyStatus(lazy.sampleId) === 'idle') void requestCorpusBody(lazy.sampleId, lazy.fileName, text.language, loader);
    }
  }, [active, texts, loader]);

  // 本文を取得したテキストから、読みに直す。読み込みの状態が変わるたびに、まだ解析していないテキストを探す
  const reading = source?.reading;
  const library = source?.library;
  // biome-ignore lint/correctness/useExhaustiveDependencies: 取得した本文は外部の置き場（`corpus-bodies.ts`）にあり、取得が済んだら読み直すため、`version`を依存に入れる
  const pendingTexts = useMemo(() => {
    if (!active || library === undefined) return [];
    return texts.flatMap((text) => {
      if (text.lazyBody !== undefined && corpusBodyStatus(text.lazyBody.sampleId) !== 'loaded') return [];
      const resolved = resolveTextSelection({ ref: { kind: 'builtin', id: text.id } }, library);
      return needsReading(resolved.text, resolved.language) ? [resolved.text] : [];
    });
  }, [active, texts, library, version]);

  useEffect(() => {
    if (reading === undefined) return undefined;
    let cancelled = false;
    for (const text of pendingTexts) {
      void analyzeOnce(reading, text).then((outcome) => {
        if (cancelled) return;
        setOutcomes((current) => (current.get(text) === outcome ? current : new Map(current).set(text, outcome)));
      });
    }
    return () => {
      cancelled = true;
    };
  }, [reading, pendingTexts]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `version`は上と同じ理由で依存に入れる
  return useMemo((): TextSetState => {
    if (texts === undefined) return { status: 'idle' };
    if (source === undefined || loader === undefined) {
      return {
        status: 'ready',
        entries: texts.map((text) =>
          text.lazyBody === undefined ? readyTextSetEntry(text.id, { text: text.text }) : { id: text.id, status: 'failed', stage: 'body' },
        ),
        provenance: [],
      };
    }
    const progress = texts.map((text) => progressOf(text, source, outcomes));
    const pending = progress.filter((item) => item.kind === 'pending');
    if (pending.length > 0) return { status: 'loading', stage: pending.some((item) => item.stage === 'body') ? 'body' : 'reading' };
    const entries = progress.flatMap((item) => (item.kind === 'entry' ? [item] : []));
    return { status: 'ready', entries: entries.map((item) => item.entry), provenance: textSetProvenance(entries.map((item) => item.reading)) };
  }, [texts, source, loader, outcomes, version]);
}
