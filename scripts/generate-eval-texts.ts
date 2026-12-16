// 同梱する評価テキスト（src/input/text/corpus/）を、青空文庫とProject Gutenbergの作品と、Wikipediaの記事から作る。
//
//   日本語: 青空文庫から小説・童話・随筆・講演の4本、Wikipedia日本語版から9分野の9本、13の出どころから均等に取った分野を混ぜた1本。
//   英語: Project Gutenbergから小説・童話・随筆・講演の4本、Wikipedia英語版から8分野の8本、12の出どころから均等に取った分野を混ぜた1本。
//   どれも、既定の条件で評価に渡す字数が約1万字になるように、文の単位で取る（規則はscripts/eval-text-core.ts）。
//
//   node --experimental-strip-types scripts/generate-eval-texts.ts           本文・出典の一覧・出典の表示用のJSONを作り直して書く
//   node --experimental-strip-types scripts/generate-eval-texts.ts --check   置いてあるファイルが、固定した原文から作れるものと同じかを確かめる
//
// 原文は .cache/aozora/（zip）、.cache/gutenberg/（作品のテキスト）、.cache/wikipedia/ と .cache/wikipedia-en/（記事ごとの本文）に置く（追跡しない）。sha256が合わなければ止まる。
// ビルドとnpm testでは取りに行かない（作った本文をリポジトリに置く）。
import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { TextLanguage } from '../src/input/text/language.ts';
import type { TextLicenseId, TextSource, TextSourceItem } from '../src/input/text/text-source.ts';
import { extractZip } from '../src/platform/reading/zip.ts';
import { convertAozora, extractBody } from './aozora-core.ts';
import { createNodeToReading } from './eval-text-reading.ts';
import { corpusBodyText } from '#input/text/corpus-bodies.ts';
import {
  aozoraParagraphs,
  defaultEvalChars,
  englishEvalChars,
  englishWikipediaParagraphs,
  gutenbergParagraphs,
  splitEnglishSentences,
  splitSentences,
  takePassage,
  wikipediaParagraphs,
  type Passage,
} from './eval-text-core.ts';
import {
  AOZORA_WORKS,
  CATEGORY_TARGET_EVAL_CHARS,
  GUTENBERG_SOURCE,
  GUTENBERG_WORKS,
  MIXED_CHUNKS_PER_SOURCE,
  MIXED_TEXT,
  MIXED_TEXT_EN,
  WIKIPEDIA_CATEGORIES,
  WIKIPEDIA_EN_CATEGORIES,
  WIKIPEDIA_EN_SOURCE,
  WIKIPEDIA_SOURCE,
  type AozoraWork,
  type GutenbergWork,
  type WikipediaArticle,
  type WikipediaCategory,
  type WikipediaSource,
} from './eval-text-spec.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CACHE_AOZORA = join(ROOT, '.cache', 'aozora');
const CACHE_GUTENBERG = join(ROOT, '.cache', 'gutenberg');
export const CORPUS_DIR = join(ROOT, 'src', 'input', 'text', 'corpus');

function sha256Of(bytes: Uint8Array | string): string {
  return createHash('sha256').update(bytes).digest('hex');
}

async function writeAtomically(path: string, bytes: Uint8Array | string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.${process.pid}.tmp`;
  await writeFile(temporary, bytes);
  await rename(temporary, path);
}

/** 青空文庫の作品のzipを返す。置き場にsha256の合うzipがあればそれを使う。無ければ取得する。 */
async function aozoraArchive(work: AozoraWork): Promise<Uint8Array> {
  const path = join(CACHE_AOZORA, work.fileName);
  const stored = await readFile(path).catch(() => undefined);
  if (stored !== undefined && sha256Of(stored) === work.sha256) return stored;
  const response = await fetch(work.url);
  if (!response.ok) throw new Error(`${work.url} を取得できなかった（応答 ${response.status}）`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  const actual = sha256Of(bytes);
  if (actual !== work.sha256) throw new Error(`sha256が固定した値と違う: ${work.url}\n  期待 ${work.sha256}\n  実際 ${actual}`);
  await writeAtomically(path, bytes);
  return bytes;
}

/** 青空文庫の作品の本文（記法を取り除いた後）。 */
async function aozoraText(work: AozoraWork): Promise<string> {
  const entries = await extractZip(await aozoraArchive(work));
  const bytes = entries.get(work.entryName);
  if (bytes === undefined) throw new Error(`zipに ${work.entryName} が無い`);
  return convertAozora(extractBody(new TextDecoder('shift_jis', { fatal: true }).decode(bytes))).text;
}

/** Project Gutenbergの作品のテキストを返す。置き場にsha256の合うテキストがあればそれを使う。無ければ取得する。 */
async function gutenbergText(work: GutenbergWork): Promise<string> {
  const path = join(CACHE_GUTENBERG, `pg${work.ebook}.txt`);
  const stored = await readFile(path).catch(() => undefined);
  if (stored !== undefined && sha256Of(stored) === work.sha256) return new TextDecoder('utf-8', { fatal: true }).decode(stored);
  const url = GUTENBERG_SOURCE.textUrl(work.ebook);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} を取得できなかった（応答 ${response.status}）`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  const actual = sha256Of(bytes);
  if (actual !== work.sha256) throw new Error(`sha256が固定した値と違う: ${url}\n  期待 ${work.sha256}\n  実際 ${actual}`);
  await writeAtomically(path, bytes);
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

async function fetchWikipediaRow(source: WikipediaSource, article: WikipediaArticle): Promise<string> {
  const query = new URLSearchParams({
    dataset: source.dataset,
    config: source.config,
    split: 'train',
    offset: String(article.rowOffset),
    length: '1',
  });
  const url = `${source.rowsUrl}?${query}`;
  let lastError = '';
  for (let attempt = 0; attempt < 5; attempt++) {
    const response = await fetch(url).catch((error: unknown) => String(error));
    if (typeof response === 'string') {
      lastError = response;
    } else if (!response.ok) {
      lastError = `応答 ${response.status}`;
    } else {
      const body = (await response.json()) as { rows: { row: { id: string; title: string; text: string }; truncated_cells?: string[] }[] };
      const entry = body.rows[0];
      if (entry === undefined) throw new Error(`${url} に行が無い`);
      if (entry.row.title !== article.title || entry.row.id !== String(article.pageId)) {
        throw new Error(`行の位置 ${article.rowOffset} が記事 ${article.title}（${article.pageId}）と違う: ${entry.row.title}（${entry.row.id}）`);
      }
      if ((entry.truncated_cells ?? []).length > 0) throw new Error(`${article.title} の本文が切り詰められて返った`);
      return entry.row.text;
    }
    await new Promise((done) => setTimeout(done, 2000 * (attempt + 1)));
  }
  throw new Error(`${url} を取得できなかった（${lastError}）`);
}

/** Wikipediaの記事の本文を返す。置き場にsha256の合う本文があればそれを使う。無ければ取得する。 */
async function wikipediaText(source: WikipediaSource, article: WikipediaArticle): Promise<string> {
  const path = join(ROOT, '.cache', source.cacheDir, `${article.pageId}.txt`);
  const stored = await readFile(path, 'utf8').catch(() => undefined);
  if (stored !== undefined && sha256Of(stored) === article.sha256) return stored;
  const text = await fetchWikipediaRow(source, article);
  const actual = sha256Of(text);
  if (actual !== article.sha256) throw new Error(`記事 ${article.title} のsha256が固定した値と違う\n  期待 ${article.sha256}\n  実際 ${actual}`);
  await writeAtomically(path, text);
  return text;
}

export interface CatalogEntry {
  readonly sampleId: string;
  readonly language: TextLanguage;
  readonly name: string;
  readonly fileName: string;
  readonly license: TextLicenseId;
  readonly items: readonly TextSourceItem[];
}

export interface BuiltText {
  readonly entry: CatalogEntry;
  readonly body: string;
  /** 出どころごとに取った範囲の記録（オーナー向けの一覧に使う）。 */
  readonly takes: readonly TakeRecord[];
}

export interface TakeRecord {
  readonly source: string;
  readonly from: number;
  readonly sentences: number;
  readonly evalChars: number;
  readonly sourceChars: number;
}

function aozoraItem(work: AozoraWork): TextSourceItem {
  return {
    label: `『${work.title}』`,
    note: `${work.author}（没年${work.authorDeathYear}）。青空文庫。${work.colophon}ルビと入力者注を取り除き、一部の文を抜粋しました`,
    url: work.cardUrl,
  };
}

function gutenbergItem(work: GutenbergWork): TextSourceItem {
  return {
    label: work.title,
    note: `${work.author}（没年${work.authorDeathYear}）、${work.published}年。Project GutenbergのeBook #${work.ebook}。見出しと挿絵の印を取り除き、記号をASCIIの文字に直して、一部の文を抜粋しました`,
    url: GUTENBERG_SOURCE.pageUrl(work.ebook),
  };
}

function wikipediaItem(source: WikipediaSource, article: WikipediaArticle): TextSourceItem {
  return {
    label: article.title,
    url: source.articleUrl(article.title),
    historyUrl: source.historyUrl(article.title),
  };
}

export interface Originals {
  readonly aozora: ReadonlyMap<string, string>;
  readonly wikipedia: ReadonlyMap<string, string>;
  readonly gutenberg: ReadonlyMap<string, string>;
  readonly wikipediaEn: ReadonlyMap<string, string>;
}

/** 1つの作品から取るテキストの材料。 */
interface WorkInput {
  readonly id: string;
  readonly name: string;
  readonly item: TextSourceItem;
  readonly label: string;
  readonly paragraphs: readonly string[];
}

/** 1つの言語の同梱のテキストの材料。 */
interface LanguageInput {
  readonly language: TextLanguage;
  readonly works: readonly WorkInput[];
  readonly categories: readonly WikipediaCategory[];
  readonly wikipediaSource: WikipediaSource;
  readonly wikipediaNamePrefix: string;
  readonly articleParagraphs: (article: WikipediaArticle) => readonly string[];
  readonly mixed: { readonly id: string; readonly name: string };
  readonly evalChars: (sentence: string) => number;
  readonly split: (paragraph: string) => string[];
}

/** 原文から、日本語の14本と英語の13本のテキストを作る。 */
export function buildTexts(originals: Originals, toReading: (text: string) => string): BuiltText[] {
  const cache = new Map<string, number>();
  const japaneseEvalChars = (sentence: string): number => {
    let value = cache.get(sentence);
    if (value === undefined) {
      value = defaultEvalChars(toReading(corpusBodyText(sentence, 'ja')));
      cache.set(sentence, value);
    }
    return value;
  };
  const japanese: LanguageInput = {
    language: 'ja',
    works: AOZORA_WORKS.map((work) => ({
      id: work.id,
      name: `青空文庫・${work.kind}（${work.title}）`,
      item: aozoraItem(work),
      label: `『${work.title}』`,
      paragraphs: aozoraParagraphs(originals.aozora.get(work.id)!),
    })),
    categories: WIKIPEDIA_CATEGORIES,
    wikipediaSource: WIKIPEDIA_SOURCE,
    wikipediaNamePrefix: 'Wikipedia・',
    articleParagraphs: (article) => wikipediaParagraphs(originals.wikipedia.get(article.title)!),
    mixed: MIXED_TEXT,
    evalChars: japaneseEvalChars,
    split: splitSentences,
  };
  const english: LanguageInput = {
    language: 'en',
    works: GUTENBERG_WORKS.map((work) => ({
      id: work.id,
      name: `英文・${work.kind}（${work.title}）`,
      item: gutenbergItem(work),
      label: work.title,
      paragraphs: gutenbergParagraphs(originals.gutenberg.get(work.id)!, work.start),
    })),
    categories: WIKIPEDIA_EN_CATEGORIES,
    wikipediaSource: WIKIPEDIA_EN_SOURCE,
    wikipediaNamePrefix: '英文・Wikipedia・',
    articleParagraphs: (article) => englishWikipediaParagraphs(originals.wikipediaEn.get(article.title)!),
    mixed: MIXED_TEXT_EN,
    evalChars: englishEvalChars,
    split: splitEnglishSentences,
  };
  return [...buildLanguage(japanese), ...buildLanguage(english)];
}

function buildLanguage(input: LanguageInput): BuiltText[] {
  const { language, evalChars, split } = input;
  const built: BuiltText[] = [];
  /** 分野別のテキストで取った後の位置。分野を混ぜたテキストが続きから取る。 */
  const nextAfterCategory = new Map<string, number>();
  const paragraphsOf = new Map<string, readonly string[]>();
  const license: TextLicenseId = 'public-domain';

  for (const work of input.works) {
    paragraphsOf.set(work.id, work.paragraphs);
    const passage = takePassage(work.paragraphs, 0, CATEGORY_TARGET_EVAL_CHARS, evalChars, split);
    nextAfterCategory.set(work.id, passage.next);
    built.push({
      entry: { sampleId: work.id, language, name: work.name, fileName: `${work.id}.txt`, license, items: [work.item] },
      body: `${passage.text}\n`,
      takes: [record(work.label, 0, passage, passage.text, language)],
    });
  }

  for (const category of input.categories) {
    const parts: string[] = [];
    const takes: TakeRecord[] = [];
    let taken = 0;
    category.articles.forEach((article, index) => {
      const paragraphs = input.articleParagraphs(article);
      paragraphsOf.set(`${category.id}/${article.title}`, paragraphs);
      const budget = (CATEGORY_TARGET_EVAL_CHARS - taken) / (category.articles.length - index);
      const passage = takePassage(paragraphs, 0, budget, evalChars, split);
      nextAfterCategory.set(`${category.id}/${article.title}`, passage.next);
      taken += passage.evalChars;
      parts.push(passage.text);
      takes.push(record(article.title, 0, passage, passage.text, language));
    });
    built.push({
      entry: {
        sampleId: category.id,
        language,
        name: `${input.wikipediaNamePrefix}${category.name}`,
        fileName: `${category.id}.txt`,
        license: 'cc-by-sa-4.0',
        items: category.articles.map((article) => wikipediaItem(input.wikipediaSource, article)),
      },
      body: `${parts.join('\n')}\n`,
      takes,
    });
  }

  // 分野を混ぜたテキスト: 作品と分野の出どころから均等に取る。分野別のテキストで取った文の続きから取るので、同じ文は入らない。
  // 出どころを順に回って塊を並べる。取る順も並べる順と同じにし、残りの字数を残りの塊の数で割って予算にする（文の単位で取るので、
  // 予算との差が積もらないようにする）
  interface MixedSource {
    readonly paragraphs: (chunk: number) => readonly string[];
    /** 塊ごとに続きを取る位置。 */
    readonly cursor: (chunk: number) => number;
    readonly label: (chunk: number) => string;
    readonly setCursor: (chunk: number, next: number) => void;
  }
  const sources: MixedSource[] = [];
  const mixedItems: TextSourceItem[] = [];
  for (const work of input.works) {
    const paragraphs = paragraphsOf.get(work.id)!;
    let cursor = nextAfterCategory.get(work.id)!;
    sources.push({
      paragraphs: () => paragraphs,
      cursor: () => cursor,
      label: () => work.label,
      setCursor: (_chunk, next) => {
        cursor = next;
      },
    });
    mixedItems.push(work.item);
  }
  for (const category of input.categories) {
    const cursors = category.articles.map((article) => nextAfterCategory.get(`${category.id}/${article.title}`)!);
    sources.push({
      paragraphs: (chunk) => paragraphsOf.get(`${category.id}/${category.articles[chunk]!.title}`)!,
      cursor: (chunk) => cursors[chunk]!,
      label: (chunk) => category.articles[chunk]!.title,
      setCursor: (chunk, next) => {
        cursors[chunk] = next;
      },
    });
    for (let k = 0; k < MIXED_CHUNKS_PER_SOURCE; k++) mixedItems.push(wikipediaItem(input.wikipediaSource, category.articles[k]!));
  }
  const mixedTarget = Math.round(CATEGORY_TARGET_EVAL_CHARS / sources.length) * sources.length;
  const mixedParts: string[] = [];
  const mixedTakes: TakeRecord[] = [];
  let mixedTaken = 0;
  let remainingChunks = sources.length * MIXED_CHUNKS_PER_SOURCE;
  for (let k = 0; k < MIXED_CHUNKS_PER_SOURCE; k++) {
    for (const source of sources) {
      const from = source.cursor(k);
      const passage = takePassage(source.paragraphs(k), from, (mixedTarget - mixedTaken) / remainingChunks, evalChars, split);
      source.setCursor(k, passage.next);
      mixedParts.push(passage.text);
      mixedTakes.push(record(source.label(k), from, passage, passage.text, language));
      mixedTaken += passage.evalChars;
      remainingChunks--;
    }
  }
  built.push({
    entry: { sampleId: input.mixed.id, language, name: input.mixed.name, fileName: `${input.mixed.id}.txt`, license: 'cc-by-sa-4.0', items: mixedItems },
    body: `${mixedParts.join('\n')}\n`,
    takes: mixedTakes,
  });
  return built;
}

function record(source: string, from: number, passage: Passage, text: string, language: TextLanguage): TakeRecord {
  return { source, from, sentences: passage.sentences, evalChars: passage.evalChars, sourceChars: [...corpusBodyText(text, language)].length };
}

/** 選択肢の並び。言語ごとに、分野を混ぜた1本、作品、Wikipediaの分野の順。日本語を先に置く。 */
export function orderedEntries(built: readonly BuiltText[]): BuiltText[] {
  const mixedIds: ReadonlySet<string> = new Set([MIXED_TEXT.id, MIXED_TEXT_EN.id]);
  return (['ja', 'en'] as const).flatMap((language) => {
    const own = built.filter((text) => text.entry.language === language);
    return [...own.filter((text) => mixedIds.has(text.entry.sampleId)), ...own.filter((text) => !mixedIds.has(text.entry.sampleId))];
  });
}

/** Wikipediaの記事の出典に添える説明。記事のURLの言語版で選ぶ。 */
function wikipediaItemNote(item: TextSourceItem): string {
  return item.url.startsWith('https://en.wikipedia.org/')
    ? 'Wikipedia英語版の記事から一部の文を抜粋した（段落を除き、記号をASCIIの文字に直した。文の順は変えていない）'
    : 'Wikipedia日本語版の記事から一部の文を抜粋した（行を除き、文の順は変えていない）';
}

const SOURCES_HEADER = `# 同梱するテキストの出典とライセンス

このディレクトリのテキスト（\`*.txt\`）は \`scripts/generate-eval-texts.ts\` が作る。手で直さない。
原文の取得元とsha256は \`scripts/eval-text-spec.ts\` に固定してある。

## ライセンス

- 青空文庫の作品の本文（\`aozora-*.txt\`）: 作者の没後70年を過ぎ、著作権の保護期間が満了している。
  [青空文庫収録ファイルの取り扱い規準](https://www.aozora.gr.jp/guide/kijyunn.html)に従い、ルビと入力者注を取り除いて抜粋した。
- Project Gutenbergの作品の本文（\`gutenberg-*.txt\`）: 作者の没後70年を過ぎ、著作権の保護期間が満了している。翻訳でない英語の原文だけを使う。
  [Project Gutenberg License](https://www.gutenberg.org/policy/license.html)に従い、Project Gutenbergのライセンスの文と、Project Gutenbergへの言及を含む前後の部分を取り除いた。
  この一覧で作品の取得元として挙げることは、同じページが商標の使用に当たらない例として挙げる「出典の節での言及」に当たる。
- Wikipediaの文を含む本文（\`wiki-*.txt\`・\`mixed.txt\`・\`en-wiki-*.txt\`・\`en-mixed.txt\`）: [Creative Commons表示-継承4.0国際（CC BY-SA 4.0）](https://creativecommons.org/licenses/by-sa/4.0/deed.ja)で配る。
  Wikipediaの記事の本文は、Wikimedia Foundationの[利用規約](https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use)第7条により、CC BY-SA 4.0とGFDLで許諾されている。日本語版と英語版で同じ規約である。
  取得元のデータセットの表記はCC BY-SA 3.0だが、改変した文は「4.0以降」で許諾できる（[Wikipedia:Copyrights](https://en.wikipedia.org/wiki/Wikipedia:Copyrights)の「Reusers' rights and obligations」）。
  CC BY-SA 4.0になるのはこれらのテキストのファイルだけで、リポジトリのほかのファイルはApache-2.0のままである。
  \`mixed.txt\` と \`en-mixed.txt\` は著作権の保護期間が満了した作品の文も含むが、Wikipediaの文と並べた改変物なので、全体をCC BY-SA 4.0で配る。
- 日本語の改変: 記事ごとに、地の文の段落（40字以上で句点を含む行）だけを残し、脚注や関連項目の節から後ろを捨てた。
  取得元のデータで中身が欠けた空の括弧を取り除き、先頭の語や括弧の中の語が欠けた段落は除いた。残した段落から文の単位で抜粋した。
  英字と数字は原文のまま残し、文の順は変えていない。
- 英語の改変: 曲がった引用符をまっすぐな引用符に、ハイフンと範囲のダッシュを \`-\` に、語と語の間に挟むダッシュを前後に空白を置いた \`-\` に、\`…\` を \`...\` に直し、アクセント記号の付いた英字は記号を外した。
  直した後もASCIIの外の文字が残る段落と、見出し・挿絵の印・斜体の印は取り除いた。
  Wikipediaの記事は、地の文の段落（80字以上で文の終わりの句読点で終わる行）だけを残し、参考文献や関連項目の節から後ろを捨て、語が欠けた跡のある段落を除いた。
  大文字と小文字、句読点、数字は原文のまま残し、残した段落から文の単位で抜粋した。文の順は変えていない。
- 出典の記事の執筆者は、各記事の履歴のページ（下の「履歴」）で辿れる。
- 画面に出す時、日本語のテキストは改行と空白を取り除き、英数字に挟まれた空白だけを1つ残す。英語のテキストは空白と改行の連なりを1つの空白に畳む（\`src/input/text/corpus-bodies.ts\` の \`corpusBodyText\`）。

## 取得元

- Wikipedia日本語版: [${WIKIPEDIA_SOURCE.dataset}](${WIKIPEDIA_SOURCE.datasetUrl}) の \`${WIKIPEDIA_SOURCE.config}\`（版 \`${WIKIPEDIA_SOURCE.datasetRevision}\`）。記事ごとの本文のsha256は \`scripts/eval-text-spec.ts\` にある。
- Wikipedia英語版: 同じデータセットの同じ版の \`${WIKIPEDIA_EN_SOURCE.config}\`。記事ごとの本文のsha256は \`scripts/eval-text-spec.ts\` にある。
- 青空文庫: 作品ごとのzip。sha256は \`scripts/eval-text-spec.ts\` にある。
- Project Gutenberg: 作品ごとのテキスト（UTF-8）。sha256は \`scripts/eval-text-spec.ts\` にある。
`;

function sourcesMarkdown(built: readonly BuiltText[]): string {
  const parts = [SOURCES_HEADER];
  const sections: { title: string; language: TextLanguage; license: TextLicenseId }[] = [
    { title: '青空文庫（著作権の保護期間が満了）', language: 'ja', license: 'public-domain' },
    { title: 'CC BY-SA 4.0', language: 'ja', license: 'cc-by-sa-4.0' },
    { title: 'Project Gutenberg（著作権の保護期間が満了）', language: 'en', license: 'public-domain' },
    { title: 'CC BY-SA 4.0（英語）', language: 'en', license: 'cc-by-sa-4.0' },
  ];
  for (const section of sections) {
    parts.push(`\n## ${section.title}\n`);
    for (const text of built.filter((candidate) => candidate.entry.language === section.language && candidate.entry.license === section.license)) {
      parts.push(`\n### ${text.entry.name}（\`${text.entry.fileName}\`）\n\n`);
      for (const item of text.entry.items) {
        const history = item.historyUrl === undefined ? '' : `、[履歴](${item.historyUrl})`;
        parts.push(`- [${item.label}](${item.url})${history}: ${item.note ?? wikipediaItemNote(item)}\n`);
      }
    }
  }
  return parts.join('');
}

export interface OutputFile {
  readonly path: string;
  readonly content: string;
}

export function outputFiles(built: readonly BuiltText[]): OutputFile[] {
  const ordered = orderedEntries(built);
  return [
    ...ordered.map((text) => ({ path: join(CORPUS_DIR, text.entry.fileName), content: text.body })),
    { path: join(CORPUS_DIR, 'SOURCES.md'), content: sourcesMarkdown(ordered) },
    {
      path: join(CORPUS_DIR, 'catalog.json'),
      content: `${JSON.stringify(
        ordered.map((text) => text.entry),
        null,
        2,
      )}\n`,
    },
  ];
}

export async function loadOriginals(): Promise<Originals> {
  const aozora = new Map<string, string>();
  for (const work of AOZORA_WORKS) aozora.set(work.id, await aozoraText(work));
  const gutenberg = new Map<string, string>();
  for (const work of GUTENBERG_WORKS) gutenberg.set(work.id, await gutenbergText(work));
  return {
    aozora,
    wikipedia: await wikipediaTexts(WIKIPEDIA_SOURCE, WIKIPEDIA_CATEGORIES),
    gutenberg,
    wikipediaEn: await wikipediaTexts(WIKIPEDIA_EN_SOURCE, WIKIPEDIA_EN_CATEGORIES),
  };
}

async function wikipediaTexts(source: WikipediaSource, categories: readonly WikipediaCategory[]): Promise<Map<string, string>> {
  const texts = new Map<string, string>();
  for (const category of categories) {
    for (const article of category.articles) texts.set(article.title, await wikipediaText(source, article));
  }
  return texts;
}

export type { TextSource };

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes('--check');
  const built = buildTexts(await loadOriginals(), await createNodeToReading());
  const files = outputFiles(built);
  for (const text of orderedEntries(built)) {
    const total = text.takes.reduce((sum, take) => sum + take.evalChars, 0);
    console.log(`  ${text.entry.sampleId}: 評価に渡す字数の見積もり ${total}、${text.takes.length}箇所`);
  }
  if (check) {
    const mismatched: string[] = [];
    for (const file of files) {
      const stored = await readFile(file.path, 'utf8').catch(() => undefined);
      if (stored !== file.content) mismatched.push(file.path);
    }
    if (mismatched.length > 0) {
      for (const path of mismatched) console.error(`[eval-texts] 不一致: ${path}`);
      console.error(`[eval-texts] 置いてある${files.length}ファイルのうち${mismatched.length}ファイルが、固定した原文から作ったものと違う`);
      process.exit(1);
    }
    console.log(`[eval-texts] 一致: 置いてある${files.length}ファイルすべてが、固定した原文から作ったものと同じ`);
  } else {
    for (const file of files) await writeAtomically(file.path, file.content);
    console.log(`[eval-texts] ${files.length}ファイルを書いた`);
  }
}
