/**
 * 読みの辞書（IPADIC）の版と取得元。
 *
 * ビルドは `upstreamUrl` から取り、`sha256` が合わなければ止まる。ブラウザは公開物の
 * `fileName` を取り、保存のキーに `version` を含める。版を上げる時は、この欄と
 * `package.json` の `lindera-wasm` の版を一緒に変える（テストが版の一致を確かめる）。
 */
export const DICTIONARY_SPEC = {
  /** 画面に出す辞書の名前 */
  name: 'IPADIC',
  /** 辞書の版。`lindera-wasm` の版と同じ */
  version: '7.4.2',
  /** 公開物に置くzipのファイル名 */
  fileName: 'lindera-ipadic-7.4.2.zip',
  /** 公開物に置く告知文のファイル名 */
  noticeFileName: 'lindera-ipadic-NOTICE.txt',
  upstreamUrl: 'https://github.com/lindera/lindera/releases/download/v7.4.2/lindera-ipadic-7.4.2.zip',
  sha256: '351e03fb1b03381e61c44166dfb1b6b496c016a69d8c261b2cfe19d3a30b6446',
} as const;

/** 辞書を読んで解析する解析器。数値の条件には名前と版を記録する（画面には出さない）。 */
export const LIBRARY_SPEC = {
  name: 'lindera-wasm',
  /** `package.json` の `lindera-wasm` の版と同じ */
  version: '7.4.2',
} as const;

/** zipの中の告知文のファイル名（ディレクトリを除いた名前） */
export const DICTIONARY_NOTICE_ENTRY = 'NOTICE.txt';

/** `lindera-wasm` の `loadDictionaryFromBytes` が受け取る9ファイル（引数の順） */
export const DICTIONARY_ENTRY_NAMES = [
  'metadata.json',
  'dict.trie',
  'dict.valsidx',
  'dict.vals',
  'dict.wordsidx',
  'dict.words',
  'matrix.mtx',
  'char_def.bin',
  'unk.bin',
] as const;
