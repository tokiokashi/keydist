import * as v from 'valibot';
import { defineOption, defineOptions, picklistUrlCodec } from '#analyzers/options.ts';
import { CONTROL_COLUMN_IDS, type ControlColumnId } from '../comparison-column-values.ts';

/**
 * テキスト別の比較の解析設定。
 *
 * `quantity` は図と表に出す量で、対照テキストとの比較と同じ5つ（`CONTROL_COLUMN_IDS`）から1つを選ぶ。
 * 身体・好みで割れる設定ではなく、同じ図で見る量の切り替えで、このAnalyzerだけが読むので、置き場は解析設定にする（AGENTS.md「置き場」）。
 * 抽出は5つの量を全部求めるので、切り替えても計算し直さない（`affects: 'view'`）。
 * 並べるテキストは定義で固定し、数値を変える条件（N・ローマ字の綴り・物理配列・指割り当て）は、対象の条件としてペインの見出しの条件から変える。
 */
export const DEFAULT_TEXT_COMPARISON_QUANTITY: ControlColumnId = 'perCharUnits';

export const textComparisonOptions = defineOptions({
  quantity: defineOption<ControlColumnId>({
    schema: v.picklist(CONTROL_COLUMN_IDS),
    default: DEFAULT_TEXT_COMPARISON_QUANTITY,
    affects: 'view',
    url: picklistUrlCodec('quantity', CONTROL_COLUMN_IDS),
    label: '量',
  }),
});

export type TextComparisonOptions = typeof textComparisonOptions.defaultOptions;

export const DEFAULT_TEXT_COMPARISON_OPTIONS: TextComparisonOptions = textComparisonOptions.defaultOptions;

/** 入れ忘れ防止テスト（`optionsDiscipline`）用の、既定値と異なる妥当な値の組。 */
export const ALTERNATE_TEXT_COMPARISON_OPTIONS: TextComparisonOptions = { quantity: 'sameFingerRate' };
