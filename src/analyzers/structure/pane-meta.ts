/**
 * 画面に出す名前と短い説明（docs/architecture.md「Analyzerがペインに渡すもの」）。
 * `definition.tsx` を読み込まずに名前だけ読めるよう、ReactにもCSSにも依存させない。
 */
export const STRUCTURE_PANE_META = {
  name: '打鍵の構造',
  description: '同じテキストを打った時の、Roll・Arpeggio・Redirectの数と覆うアクションの割合、Chainの中の遷移の向きの内訳を出します。',
  /** 値の一覧と2つの図が読める高さ [rem]（`analyzers/min-body-height.ts`）。 */
  minBodyHeightRem: 28,
} as const;
