import { expect, PAGE_TAG, test, type Page } from './fixtures.ts';
import { expectChosenTarget, toggleTarget } from './pane-helper.ts';

/**
 * 打鍵の構造のE2E。数の定義はunit test（`view-model.test.ts`・`interpretation/structure/aggregate.test.ts`）で固定しているので、
 * ここではペインが開いて値と2つの図が出ることだけを見る。
 */

const feature = (page: Page) => page.locator('[data-react-feature="structure"]');

test('値と、構造の要素の図と遷移の向きの図が出る', { tag: PAGE_TAG }, async ({ page }) => {
  await page.goto('/analyzer/structure');
  await expect(page.getByRole('heading', { name: '打鍵の構造', exact: true, level: 1 })).toBeVisible();
  await expect(feature(page)).toBeVisible({ timeout: 10_000 });
  await toggleTarget(page, 'layout:dvorak');
  await expectChosenTarget(page, 'layout:dvorak');

  await expect(feature(page).locator('[data-structure-value="strokes"] dd')).not.toHaveText('0アクション');
  await expect(feature(page).locator('[data-structure-element="two-roll"] .structure-element-fill')).toBeVisible();
  await expect(feature(page).locator('[data-structure-transition="inward"]')).toBeVisible();
});
