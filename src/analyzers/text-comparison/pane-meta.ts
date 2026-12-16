import type { TextLanguage } from '#input/text/language.ts';
import { COMPARISON_COLUMN_FORMAT, COMPARISON_UNIT_NOTE, comparisonColumnText } from '../comparison-column-text.ts';
import { CONTROL_COLUMN_IDS, type ControlColumnId } from '../comparison-column-values.ts';
import { WIDE_RECOMMENDED_WIDTH_REM } from '../recommended-width.ts';
import { sharedMetricText } from '../metric-labels.ts';

/**
 * 画面に出す名前と短い説明（docs/architecture.md「Analyzerがペインに渡すもの」）。
 * Reactにもcssにも依存させない（routeの`<title>`やサイドバーが名前だけを読むため）。
 * 並べるテキストはどれも日本語なので、量の名前と単位の語は日本語のテキストの書き方（「かな」）にする。
 */

const LANGUAGE: TextLanguage = 'ja';

/** 量の名前。選択肢と、図の見方の文に出す。他の図と同じ量は同じ名前にし、名前が列名と同じ量は比較表の列名を使う。 */
export const TEXT_COMPARISON_QUANTITY_NAME: Readonly<Record<ControlColumnId, string>> = (() => {
  const shared = sharedMetricText(LANGUAGE);
  const columns = comparisonColumnText(LANGUAGE);
  return {
    perCharUnits: shared.perCharUnits.label,
    perCharPresses: shared.perCharPresses.label,
    sameFingerRate: shared.sameFingerRate.label,
    sameHandContinuationRate: columns.sameHandContinuationRate.label,
    rightHandDistanceShare: columns.rightHandDistanceShare.label,
  };
})();

/** 量の単位。距離を測る量が`u`、値に`%`が付く率が`%`で、押下数の比は単位を付けない（散布図の軸と同じ決め方）。 */
const UNIT: Readonly<Record<ControlColumnId, string | undefined>> = {
  perCharUnits: 'u',
  perCharPresses: undefined,
  sameFingerRate: '%',
  sameHandContinuationRate: '%',
  rightHandDistanceShare: '%',
};

/** 縦軸の名前。比較表の列名に単位を添えた形（「距離/かな（u）」）で、散布図の軸の名前と同じ書き方。 */
export function textComparisonAxisTitle(quantity: ControlColumnId): string {
  const label = comparisonColumnText(LANGUAGE)[quantity].label;
  const unit = UNIT[quantity];
  return unit === undefined ? label : `${label}（${unit}）`;
}

/** 値の文字。比較表と同じ桁と書式（率は`%`付き）。 */
export function textComparisonValueText(quantity: ControlColumnId, value: number): string {
  return Number.isFinite(value) ? COMPARISON_COLUMN_FORMAT[quantity](value) : '—';
}

export const TEXT_COMPARISON_PANE_META = {
  name: 'テキスト別の比較',
  description:
    '同梱の分野別のテキスト13本を1本ずつ、配列ごとに同じ条件で測った値を並べます。配列の大小が、テキストを替えても同じかを読むための図と表です。',
  /**
   * 見出しのⓘから開く説明。並べるテキストと測り方、線の読み方、量の説明を出す。
   * 解析設定に依らない固定の文なので、Workspaceのペインの見出しからも開ける。
   */
  help: (_language: TextLanguage) => {
    const text = comparisonColumnText(LANGUAGE);
    return {
      notes: [
        COMPARISON_UNIT_NOTE,
        '並べるテキストは、同梱の日本語のテキストのうち、青空文庫の4作品とWikipediaの9分野の13本です。混合のテキストと、文脈バーで選んだテキストは使いません。',
        '各テキストは、そのテキストを選んで比較表で測った時と同じ値です。漢字を読みに直し、利用者が直した読みも当て、配列の条件で記号と英数字を取り除いてから測ります。',
        '線は、同じ配列の値をテキストの並びの順につないだものです。線が交わる所で、2つの配列の大小が入れ替わっています。テキストの並びに順序の意味は無く、線の傾きは何も表しません。',
        '本文を取得できなかったテキストと、読みに直せなかったテキストは、値を出しません。',
      ],
      listLabel: '量の説明',
      items: CONTROL_COLUMN_IDS.map((id) => ({ name: TEXT_COMPARISON_QUANTITY_NAME[id], description: text[id].description })),
    };
  },
  /** テキストの列が多く横に並ぶので、他より広く取る。 */
  recommendedWidthRem: WIDE_RECOMMENDED_WIDTH_REM,
  /**
   * 図の高さはペインの高さに合わせず、図の中身で決まる（`figure-model.ts`）。画像のコピーの行と、
   * テキストの名前を縦に積んだ時の図の全体（軸・テキストの名前・まとまり・凡例1行）が収まる高さ。
   */
  minBodyHeightRem: 26,
} as const;
