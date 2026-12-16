import type { TextLanguage } from '#input/text/language.ts';

/**
 * 数える単位の呼び名のうち、テキストの言語で変わるもの。
 * 日本語のテキストでは、入力かな数 `C`（仕様 §4.6・§11.4）の大半をかなが占めるので「かな」と呼ぶ。
 * 英語のテキストにはかなが無く、`C` は空白と句読点を含む字の数なので「字」と呼ぶ。
 * 画面の列名・軸名・単位の表記だけを出し分け、列のid・条件・保存形式は言語に依らない。
 *
 * 日本語のテキストの単位の語は、画面ごとにひらがなの「かな」かカタカナの「カナ」で書く（`KanaScript`）。
 * 散布図はカタカナで書き、他の画面はひらがなで書く。英語のテキストではどちらも「字」。
 */
export type KanaUnit = 'かな' | 'カナ' | '字';

/** 日本語のテキストの単位の語を書く字の種類。`hiragana`は「かな」、`katakana`は「カナ」。 */
export type KanaScript = 'hiragana' | 'katakana';

export function kanaUnitOf(language: TextLanguage, script: KanaScript = 'hiragana'): KanaUnit {
  if (language !== 'ja') return '字';
  return script === 'katakana' ? 'カナ' : 'かな';
}

/**
 * 入力かな数 `C` が何を数えた量かの説明。比較表の見出しのⓘと、散布図の図の見方に出す。
 * 日本語のテキストは前処理の後の字の数で、かなのほかにも数える字がある。英語のテキストは前処理をしないので、空白と句読点も含めてそのまま数える。
 * 「大半はかなです」の「かな」は個々の字を指す語で、単位の語ではないので、`script`に依らずひらがなで書く。
 */
export function inputUnitNoteOf(language: TextLanguage, script: KanaScript = 'hiragana'): string {
  const unit = kanaUnitOf(language, script);
  return language === 'ja'
    ? `${unit}数は、漢字を読みに直し、評価しない記号と英数字を取り除いた後のテキストの字の数です。大半はかなですが、「、」「。」「ー」・空白・改行なども数えます。英数字は、日本語の英数字の評価がONの時だけ数えます。`
    : `${unit}数は、テキストの字の数です。空白と句読点も数えます。`;
}

/**
 * 量の名前で、文字数 `W`（仕様 §11.5）が数える字に付ける語。
 * 日本語のテキストでは漢字を読みに直す前の表記で数えるので「変換後の」を付け、入力かな数 `C` と区別する。
 * 英語のテキストは読みに直さず `W` と `C` が同じ数になるので何も付けない。
 */
export function textCharPrefixOf(language: TextLanguage): string {
  return language === 'ja' ? '変換後の' : '';
}

/** アクションの数を単位付きで出す。 */
export const formatActionCount = (count: number): string => `${count}アクション`;
