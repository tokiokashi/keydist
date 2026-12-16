import { expect, PAGE_TAG, test, type Page } from './fixtures.ts';

/**
 * テキスト別の比較のe2e。値の定義と図の座標はunit testで固定しているので、ここでは画面の配線
 * （同梱のテキストを用意して配列ごとの線と表が出て、見出しで量を切り替えると図と表が替わる）だけを見る。
 */

const feature = (page: Page) => page.locator('[data-react-feature="text-comparison"]');

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    if (localStorage.getItem('keydist:multi-target-selection') === null) {
      localStorage.setItem(
        'keydist:multi-target-selection',
        JSON.stringify({
          version: 1,
          targets: [
            { kind: 'layout', layoutId: 'qwerty' },
            { kind: 'layout', layoutId: 'jis-kana' },
          ],
        }),
      );
    }
  });
});

test('配列ごとの線と値の表が13本のテキストで出て、見出しで量を切り替えると縦軸と表が替わる', { tag: PAGE_TAG }, async ({ page }) => {
  await page.goto('/analyzer/text-comparison');
  // 本文の取得と読みの直しを待ってから計算するので、待ちの上限を長く取る
  await expect(feature(page).locator('[data-text-comparison-series]')).toHaveCount(2, { timeout: 120_000 });
  await expect(feature(page).locator('[data-text-comparison-column]')).toHaveCount(13);
  await expect(feature(page).locator('[data-text-comparison-failed-texts]')).toHaveCount(0);
  const table = feature(page).locator('[data-figure-table] table');
  await expect(table.locator('tbody tr')).toHaveCount(2);
  await expect(table.locator('tbody tr').first().locator('td')).toHaveCount(13);
  await expect(feature(page).locator('[data-text-comparison-y-title]')).toHaveText('距離/かな（u）');

  // 同じラベルが解析設定の小窓にも出るので、ペインの見出しの欄に絞る
  const quantity = page.locator('.pane-frame-target-extra').getByRole('button', { name: /^量: / });
  await quantity.click();
  await page.getByRole('option', { name: '同指率' }).click();
  await expect(quantity).toHaveAccessibleName('量: 同指率');
  await expect(feature(page).locator('[data-text-comparison-y-title]')).toHaveText('同指率（%）');
  await expect(table.locator('tbody tr').first().locator('td').first()).toContainText('%');
});
