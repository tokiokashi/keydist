// 同梱する評価テキストを、原文から作る規則。取得や書き出しは持たない（generate-eval-texts.tsが使う）。
// 青空文庫の記法の除去はaozora-core.tsが受け持つ。ここは、Wikipediaの記事とProject Gutenbergの作品から本文の段落を選ぶ規則と、
// 評価に渡す字数を予算にして文の単位で取る規則を持つ。
import { isAlphanumericChar, isSymbolChar } from '../src/input/text/evaluation-text.ts';

/** この行から後ろは本文でない節（出典・関連項目・外部リンクなど）。Wikipediaの記事は節の見出しが1行で入っている。 */
const TAIL_HEADINGS: ReadonlySet<string> = new Set([
  '脚注',
  '注釈',
  '出典',
  '関連項目',
  '参考文献',
  '外部リンク',
  '参照',
  '脚注・出典',
  '注釈・出典',
  '脚注・参考文献',
  '参考資料',
  '文献',
  '関連文献',
  '注・出典',
  '脚注と出典',
]);

/** 段落として残す最短の字数。見出し・箇条書き・表の行を外すための下限。 */
const MIN_PARAGRAPH_CHARS = 40;

/** 数式や表の記法が残った行を外すための印。 */
const MARKUP_RESIDUE = /[\\{}|<>]/;

/** 先頭の語が欠けた段落を外すための印。取得元のデータは、記事の書式の部品を展開した時に語が欠けることがある。 */
const BROKEN_START = /^(?:は、|とは、|[がをにのへ。、）])/;

/** 中身が欠けた空の鉤括弧。この括弧を含む段落は、語が欠けているので外す。 */
const EMPTY_QUOTES = /「」|『』/;

/** 語が欠けた跡の印。空白が2つ以上続く所と、空白の直後に読点か閉じ括弧が来る所。この跡を含む段落は外す。 */
const GAP_RESIDUE = /\s{2,}|\s[、）]/;

/**
 * 記事の書式の部品を展開した時に欠けた語の跡を整える。中身が読点と空白だけの括弧を取り除き、括弧の中の読点の余りを詰める。
 * 括弧の外の文は変わらない。
 */
export function tidyWikipediaLine(line: string): string {
  return line
    .replace(/[（(][、，,\s]*[）)]/g, '')
    .replace(/、+）/g, '）')
    .replace(/（、+/g, '（')
    .replace(/、{2,}/g, '、');
}

/**
 * Wikipediaの記事の本文から、地の文の段落を選ぶ。
 *
 * 40字未満の行と句点の無い行（見出し・箇条書き・表の行）、数式や表の記法が残った行、語が欠けた行（先頭の語・鉤括弧の中身・空白の跡）を除き、
 * 脚注や関連項目などの節の見出しから後ろを捨てる。英字と数字は原文のまま残す。
 */
export function wikipediaParagraphs(raw: string): string[] {
  const paragraphs: string[] = [];
  for (const line of raw.replace(/\r\n?/g, '\n').split('\n')) {
    const trimmed = line.trim();
    if (TAIL_HEADINGS.has(trimmed)) break;
    const text = tidyWikipediaLine(trimmed);
    if ([...text].length < MIN_PARAGRAPH_CHARS || !text.includes('。')) continue;
    if (MARKUP_RESIDUE.test(text) || BROKEN_START.test(text) || EMPTY_QUOTES.test(text) || GAP_RESIDUE.test(text)) continue;
    paragraphs.push(text);
  }
  return paragraphs;
}

/** 青空文庫の本文から、空でない段落（行）を取り出す。段落の先頭の全角空白は取り除く。 */
export function aozoraParagraphs(converted: string): string[] {
  return converted
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
}

const OPENING = '「『（(〔［【';
const CLOSING = '」』）)〕］】';

/** 段落を文に分ける。句点の後で切るが、括弧や鉤括弧の中の句点では切らない。 */
export function splitSentences(paragraph: string): string[] {
  const sentences: string[] = [];
  let depth = 0;
  let current = '';
  for (const char of paragraph) {
    current += char;
    if (OPENING.includes(char)) depth++;
    else if (CLOSING.includes(char)) depth = Math.max(0, depth - 1);
    else if (char === '。' && depth === 0) {
      sentences.push(current);
      current = '';
    }
  }
  if (current !== '') sentences.push(current);
  return sentences;
}

/** 文の位置。段落の番号と、段落の中の文の番号。 */
export interface SentenceRef {
  readonly paragraph: number;
  readonly sentence: number;
}

export interface Passage {
  /** 取った文。段落の境目は `\n` で表す。 */
  readonly text: string;
  /** 取った文の数。 */
  readonly sentences: number;
  /** 取った範囲の、評価に渡す字数。 */
  readonly evalChars: number;
  /** 次に取る位置（段落ごとの文の通し番号）。続きを別の取り出しに使う。 */
  readonly next: number;
}

/**
 * 段落の列から、文の通し番号 `from` 以降を、評価に渡す字数が `budget` に近くなるまで取る。
 * 文の途中では切らない。次の文を足すと予算から遠ざかる所で止めるので、取った字数は予算を上下する。
 * 1文は必ず取る。続きが足りなければ取れた分だけを返す。
 * 段落を文に分ける規則は `split` で渡す。英語の文は、後ろの空白を含めて返すので、文をそのまま並べると段落に戻る。
 */
export function takePassage(
  paragraphs: readonly string[],
  from: number,
  budget: number,
  evalChars: (sentence: string) => number,
  split: (paragraph: string) => string[] = splitSentences,
): Passage {
  const flat: { paragraph: number; text: string }[] = [];
  paragraphs.forEach((paragraph, index) => {
    for (const text of split(paragraph)) flat.push({ paragraph: index, text });
  });
  let total = 0;
  let cursor = from;
  const chunks: string[] = [];
  let lastParagraph = -1;
  while (cursor < flat.length) {
    const item = flat[cursor]!;
    const chars = evalChars(item.text);
    if (cursor > from && total + chars / 2 >= budget) break;
    if (chunks.length > 0 && item.paragraph !== lastParagraph) chunks.push('\n');
    chunks.push(item.text);
    lastParagraph = item.paragraph;
    total += chars;
    cursor++;
  }
  return { text: chunks.join('').replace(/ +(?=\n|$)/g, ''), sentences: cursor - from, evalChars: total, next: cursor };
}

/** 読みに直した後のテキストのうち、既定の条件で評価に渡す字数。記号は `、` `。` と半角の `,` `.` だけを残し、英字と数字は取り除く。 */
export function defaultEvalChars(reading: string): number {
  let count = 0;
  for (const char of reading) {
    if (/\s/u.test(char)) {
      count++;
      continue;
    }
    if (isAlphanumericChar(char)) continue;
    if (isSymbolChar(char) && !'、。,.'.includes(char)) continue;
    count++;
  }
  return count;
}

// ここから英語のテキストの規則。

/**
 * 英文の文字を、ASCIIのキーで打つ文字に直す。曲がった引用符はまっすぐな引用符に、ハイフンと範囲のダッシュは `-` に、
 * 語と語の間に挟むダッシュ（em dash）は前後に空白を置いた ` - ` に、`…` は `...` にし、
 * アクセント記号の付いた英字は記号を外す。Project Gutenbergの斜体の印 `_` は取り除く。
 * ここで直せない文字（ASCIIの外の文字）は残るので、呼び出し側が段落ごと除く。
 */
export function toTypableEnglish(text: string): string {
  return text
    .replace(/[\u2018\u2019\u201A\u2032]/gu, "'")
    .replace(/[\u201C\u201D\u201E\u2033]/gu, '"')
    .replace(/[\u2014\u2015]/gu, ' - ')
    .replace(/[\u2010-\u2013\u2212]/gu, '-')
    .replace(/\u2026/gu, '...')
    .replace(/\u00A0/gu, ' ')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/_/g, '');
}

/** ASCIIの印字できる文字と空白だけか。 */
const TYPABLE = /^[\x20-\x7E]*$/;

/** 文の終わりの句読点（後ろの閉じ引用符と閉じ括弧を含む）で終わるか。 */
const ENDS_SENTENCE = /[.?!]["')\]]*$/;

/** Wikipediaの英語版で、この行から後ろは本文でない節。 */
const TAIL_HEADINGS_EN: ReadonlySet<string> = new Set([
  'See also',
  'Notes',
  'References',
  'Further reading',
  'External links',
  'Bibliography',
  'Sources',
  'Citations',
  'Footnotes',
  'Notes and references',
  'Works cited',
  'General and cited references',
  'General references',
]);

/** 英語版の段落として残す最短の字数。見出し・箇条書き・表の行を外すための下限。 */
const MIN_PARAGRAPH_CHARS_EN = 80;

/** 数式や表の記法が残った行を外すための印。 */
const MARKUP_RESIDUE_EN = /[\\{}|<>=^~]/;

/**
 * 語が欠けた跡の印。記事の書式の部品を展開した時に語が欠けると、句読点や閉じ括弧の前に空白が残るか、空白の括弧が残るか、
 * 冠詞の直後に動詞や前置詞が続く（`A is called a cyclist`）。
 * この跡を含む段落は外す。
 */
const GAP_RESIDUE_EN = /\s[,.;:)]|\(\s|\(\)|\(\s*[,;]|\b(?:[Aa]n?|[Tt]he) (?:is|are|was|were|has|have|had|of|and|or|in)\b/;

/**
 * Wikipedia英語版の記事の本文から、地の文の段落を選ぶ。
 *
 * 文字をASCIIのキーで打つ文字に直してから（`toTypableEnglish`）、80字未満の行と、文の終わりの句読点で終わらない行（見出し・箇条書き・表の行）、
 * ASCIIの外の文字が残った行、数式や表の記法が残った行、語が欠けた跡を含む行を除き、参考文献や関連項目などの節の見出しから後ろを捨てる。
 * 連なった空白は1つに畳む。
 */
export function englishWikipediaParagraphs(raw: string): string[] {
  const paragraphs: string[] = [];
  for (const line of raw.replace(/\r\n?/g, '\n').split('\n')) {
    const trimmed = line.trim();
    if (TAIL_HEADINGS_EN.has(trimmed)) break;
    const text = toTypableEnglish(trimmed).replace(/\s+/g, ' ');
    if (text.length < MIN_PARAGRAPH_CHARS_EN || !ENDS_SENTENCE.test(text)) continue;
    if (!TYPABLE.test(text) || MARKUP_RESIDUE_EN.test(text) || GAP_RESIDUE_EN.test(text)) continue;
    paragraphs.push(text);
  }
  return paragraphs;
}

/** Project Gutenbergの作品の段落として残す最短の字数。章の番号や短い見出しを外すための下限。 */
const MIN_PARAGRAPH_CHARS_GUTENBERG = 20;

/**
 * Project Gutenbergの作品のテキストから、本文の段落を選ぶ。
 *
 * `*** START OF` と `*** END OF` の行の間を本文とし、`start` の行の `occurrence` 回目より後ろから取る（目次と前書きを飛ばす）。
 * 空行で区切った塊を1つの段落にし、行の折り返しを空白に戻す。文字をASCIIのキーで打つ文字に直してから、
 * 20字未満の段落、小文字を含まない段落（見出し）、文の終わりの句読点で終わらない段落、ASCIIの外の文字が残った段落、
 * 角括弧で始まる段落（挿絵や注の印）を除く。
 */
export function gutenbergParagraphs(raw: string, start: { readonly line: string; readonly occurrence: number }): string[] {
  const lines = raw.replace(/\r\n?/g, '\n').split('\n');
  const begin = lines.findIndex((line) => line.startsWith('*** START OF'));
  const end = lines.findIndex((line) => line.startsWith('*** END OF'));
  if (begin < 0 || end < begin) throw new Error('Project Gutenbergの本文の始まりと終わりの行が見つからない');
  let seen = 0;
  let from = -1;
  for (let index = begin + 1; index < end; index++) {
    if (lines[index]!.trim() === start.line && ++seen === start.occurrence) {
      from = index + 1;
      break;
    }
  }
  if (from < 0) throw new Error(`本文の始まりの行「${start.line}」の${start.occurrence}回目が見つからない`);
  const blocks: string[] = [];
  let current: string[] = [];
  for (const line of lines.slice(from, end)) {
    if (line.trim() === '') {
      if (current.length > 0) blocks.push(current.join(' '));
      current = [];
    } else {
      current.push(line.trim());
    }
  }
  if (current.length > 0) blocks.push(current.join(' '));
  const paragraphs: string[] = [];
  for (const block of blocks) {
    const text = toTypableEnglish(block).replace(/\s+/g, ' ').trim();
    if (text.length < MIN_PARAGRAPH_CHARS_GUTENBERG || !/[a-z]/.test(text) || !ENDS_SENTENCE.test(text)) continue;
    if (!TYPABLE.test(text) || text.startsWith('[')) continue;
    paragraphs.push(text);
  }
  return paragraphs;
}

/** 後ろにピリオドが来ても文の終わりにしない語。敬称と、よく使う略語。 */
const ABBREVIATIONS: ReadonlySet<string> = new Set([
  'Mr',
  'Mrs',
  'Ms',
  'Dr',
  'St',
  'Mt',
  'Jr',
  'Sr',
  'Prof',
  'Gen',
  'Col',
  'Capt',
  'Lt',
  'Rev',
  'vs',
  'etc',
  'No',
  'Vol',
  'ca',
  'c',
]);

/**
 * 英文の段落を文に分ける。`.` `?` `!` と、続く閉じ引用符と閉じ括弧の後ろに空白が来る所で切る。
 * 括弧の中、略語（`Mr.`・`e.g.` など）の後ろ、大文字1字の後ろ（名前の頭文字）、後ろの語が小文字で始まる所（`"Oh!" said Alice`）では切らない。
 * 文は後ろの空白を含めて返すので、つなげると元の段落に戻る。
 */
export function splitEnglishSentences(paragraph: string): string[] {
  const sentences: string[] = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < paragraph.length; index++) {
    const char = paragraph[index]!;
    if (char === '(' || char === '[') depth++;
    else if (char === ')' || char === ']') depth = Math.max(0, depth - 1);
    if (depth > 0 || !'.?!'.includes(char)) continue;
    let end = index + 1;
    while (end < paragraph.length && `"')]`.includes(paragraph[end]!)) end++;
    if (paragraph[end] !== ' ' || /[a-z]/.test(paragraph[end + 1] ?? '')) continue;
    if (char === '.') {
      const word = /([A-Za-z.]+)$/.exec(paragraph.slice(start, index))?.[1] ?? '';
      if (ABBREVIATIONS.has(word) || /^[A-Z]$/.test(word) || word.includes('.')) continue;
    }
    sentences.push(paragraph.slice(start, end + 1));
    start = end + 1;
  }
  if (start < paragraph.length) sentences.push(paragraph.slice(start));
  return sentences;
}

/** 英文を評価に渡す時の字数。英語のテキストは前処理を当てないので、空白を畳んだ後の字数がそのまま入力の字数になる。 */
export function englishEvalChars(sentence: string): number {
  return sentence.replace(/\s+/g, ' ').length;
}
