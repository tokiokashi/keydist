import { expect, PAGE_TAG, test } from './fixtures.ts';
import { waitForHydration } from './hydration-helper.ts';

/**
 * 物理配列の画面のE2E。編集の分岐と数値の一致はunit testが持つので、
 * ここでは画面の配線を見る: 複製する・名前を変える・値を変える、保存先に反映される。
 */

const STORAGE_KEY = 'keydist:user-shapes';

test('物理配列を複製し、段ごとのずれを変えられる', { tag: PAGE_TAG }, async ({ page }) => {
  await page.goto('/physical-shape');
  await waitForHydration(page);

  await page.locator('[data-physical-shape-duplicate]').click();
  await expect(page.getByLabel('物理配列を選ぶ')).toHaveValue(/shape-/);
  const name = page.getByLabel('名前', { exact: true });
  await name.fill('私の物理配列');
  await name.press('Enter');
  await expect.poll(() => page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY)).toContain('私の物理配列');

  const stagger = page.getByLabel('2段目', { exact: true });
  await stagger.fill('1.5');
  await stagger.press('Enter');
  await expect.poll(() => page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY)).toContain('1.5');
  await expect(page.locator('.physical-keyboard svg')).toBeVisible();
});
