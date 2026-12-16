import type { NotationWord } from '#input/text/notation-words.ts';
import { textDigest } from './record/keystroke-record.ts';

/**
 * 評価に渡す前のテキスト。漢字を読みに直した後で、記号と英数字の範囲などの前処理を通す前の値。
 * コンボを止める境と表記で打つ語の範囲は、このテキストの位置で持つ（`ResolveEngineInputOptions`の同じ名前の項目と同じ値）。
 */
export interface SourceText {
  readonly text: string;
  readonly comboBarriers?: readonly number[] | undefined;
  readonly notationWords?: readonly NotationWord[] | undefined;
}

/**
 * テキストの組の1本。器が本文を取得して読みに直し、計算部へ渡す。
 * `failed`は本文を取得できなかった（`body`）か、読みに直せなかった（`reading`）テキストで、値を出さない。
 */
export type TextSetEntry =
  | {
      readonly id: string;
      readonly status: 'ready';
      readonly source: SourceText;
      /** `source`の中身を見分ける値。抽出のキーと、メンバーに覚えさせる部分結果のキーに入れる */
      readonly contentKey: string;
    }
  | { readonly id: string; readonly status: 'failed'; readonly stage: 'body' | 'reading' };

/**
 * 読みに直したテキストの組の1本。中身を見分ける値は、テキスト・境・語の非暗号の照合値と長さで作る。
 * 全文をキーに入れると、メンバーの数だけ長い文字列を組み立てることになるため。
 */
export function readyTextSetEntry(id: string, source: SourceText): TextSetEntry {
  const barriers = (source.comboBarriers ?? []).join(',');
  const words = JSON.stringify(source.notationWords ?? []);
  return {
    id,
    status: 'ready',
    source,
    contentKey: [textDigest(source.text), source.text.length, textDigest(barriers), barriers.length, textDigest(words), words.length].join('|'),
  };
}

/** 組の中身を見分ける値。抽出のキーに入れる。 */
export function textSetKey(entries: readonly TextSetEntry[]): readonly string[] {
  return entries.map((entry) => (entry.status === 'ready' ? `${entry.id}|${entry.contentKey}` : `${entry.id}|failed:${entry.stage}`));
}
