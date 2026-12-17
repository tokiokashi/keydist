import { expect, PAGE_TAG, test } from './fixtures.ts';
import { waitForHydration } from './hydration-helper.ts';
import { expectTargetNames } from './pane-helper.ts';

/**
 * トップで気になる配列を1つ選ぶと、その場に打鍵再生が出て、Single（Bigram Flow）の対象になる。
 */

/** 開発サーバー（`/src/app/top/TopPlayback.tsx`）と公開物（`TopPlayback-<ハッシュ>.js`）のどちらでも当たる。 */
const TOP_PLAYBACK_MODULE = /TopPlayback[^/]*\.(?:tsx|js)/;

test('トップで選んだ配列を、その場で打鍵再生でき、Bigram Flowに出る', { tag: PAGE_TAG }, async ({ page }) => {
  const requested: string[] = [];
  page.on('request', (request) => {
    if (TOP_PLAYBACK_MODULE.test(request.url())) requested.push(request.url());
  });
  await page.goto('/');
  await waitForHydration(page);

  // 選ぶまでは Analyzer へのリンクも打鍵再生も出さず、打鍵再生のコードを取得しない
  const hero = page.locator('.hero');
  await expect(hero.locator('.top-pick-links')).toHaveCount(0);
  await expect(hero.locator('[data-react-feature="playback"]')).toHaveCount(0);
  expect(requested).toEqual([]);

  await hero.getByRole('button', { name: /^対象: / }).click();
  await page.getByRole('dialog', { name: '対象の選択' }).locator('input[value="layout:colemak-dh"]').click();
  await page.keyboard.press('Escape');
  await expect(hero.locator('.top-pick-links')).toBeVisible();
  expect(requested.length).toBeGreaterThan(0);

  // 再生は利用者が始める。始めるまで再生位置は0のまま
  const playback = hero.locator('[data-react-feature="playback"]');
  await expect(playback).toBeVisible({ timeout: 15_000 });
  const position = playback.locator('[data-playback-position]');
  await expect(position).toHaveText(/^0 \/ \d+ステップ$/);
  await playback.locator('[data-playback-action="toggle"]').click();
  await expect(position).not.toHaveText(/^0 \//, { timeout: 10_000 });

  await hero.locator('.top-pick-links').getByRole('link', { name: 'Bigram Flow', exact: true }).click();
  await expect(page).toHaveURL(/\/analyzer\/bigram-flow$/);
  await expect(page.getByRole('heading', { name: 'Bigram Flow', level: 1, exact: true })).toBeVisible();
  await expectTargetNames(page, ['Colemak-DH']);
});
