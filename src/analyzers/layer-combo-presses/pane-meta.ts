/**
 * 画面に出す名前と短い説明（docs/architecture.md「Analyzerがペインに渡すもの」）。
 * `definition.tsx` を読み込まずに名前だけ読めるよう、ReactにもCSSにも依存させない。
 */
export const LAYER_COMBO_PRESSES_PANE_META = {
  name: 'レイヤーとコンボのキー数',
  description:
    '選んだテキストを打った時のキー数を、レイヤーとコンボごとに、全体に対する割合と合わせて表で出します。切り替えのキーを使った打鍵の数と、切り替えのキーと出力が同じ手になる打鍵の数も、同じ表の形で出します。',
} as const;
