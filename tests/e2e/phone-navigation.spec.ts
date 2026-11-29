import { test, expect } from '@playwright/test';

test.use({ viewport: { width: 360, height: 600 }, hasTouch: true });

test('a short phone can choose any game and return to the same Word Scramble rack after changing settings', async ({
  page,
}) => {
  await page.goto('./');
  const games = page.locator('.game-card');
  await expect(games).toHaveCount(7);
  await page.evaluate(() => document.fonts.ready);
  for (const card of await games.all()) {
    const box = await card.boundingBox();
    expect(box!.y).toBeGreaterThanOrEqual(0);
    expect(box!.y + box!.height).toBeLessThanOrEqual(600);
    expect(box!.height).toBeGreaterThanOrEqual(44);
  }

  await page.goto('./#/words');
  await page
    .getByRole('heading', { name: 'Word Scramble', exact: true })
    .waitFor();
  const bounds = await page.locator('main section').first().boundingBox();
  expect(bounds!.y).toBeLessThanOrEqual(55);
  await page.getByRole('button', { name: 'Mute sound', exact: true }).tap();
  await expect(
    page.getByRole('button', { name: 'Unmute sound', exact: true })
  ).toBeVisible();
  await page.getByRole('link', { name: 'Settings', exact: true }).tap();
  await page.getByLabel('Theme').selectOption('dark');
  await page.reload();
  await page.getByRole('link', { name: 'Statistics', exact: true }).tap();
  await expect(page.locator('.stat-cards')).toContainText('1 / 7');
  await page
    .getByRole('link', { name: 'Back to Word Scramble', exact: true })
    .tap();
  await expect(page).toHaveURL(/#\/words$/);
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(
    page.getByRole('heading', { name: 'Word Scramble', exact: true })
  ).toBeVisible();
});

test('rotated phone keeps the card moves and mine controls beside their boards', async ({
  page,
}) => {
  await page.setViewportSize({ width: 667, height: 375 });
  await page.emulateMedia({ colorScheme: 'dark' });
  const withinScreen = async (selector: string) => {
    const item = page.locator(selector).first();
    await expect(item).toBeVisible();
    const rect = await item.boundingBox();
    expect(rect!.y).toBeGreaterThanOrEqual(0);
    expect(rect!.y + rect!.height).toBeLessThanOrEqual(375);
    expect(rect!.x).toBeGreaterThanOrEqual(0);
    expect(rect!.x + rect!.width).toBeLessThanOrEqual(667);
  };
  for (const game of ['solitaire', 'freecell']) {
    await page.goto('./#/' + game);
    await withinScreen('.pat-tools');
    if (game === 'solitaire') {
      await page.locator('[data-stock]').tap();
    } else {
      await page.locator('[data-at="t0"][data-count="1"]').tap();
      await withinScreen('.pat-landings');
      await page.locator('[data-at="c0"]').tap();
    }
    await withinScreen('.pat-score');
    await withinScreen('.pat-notice');
    await withinScreen('.pat-tools');
    await page.getByRole('button', { name: /Undo/ }).tap();
    expect(await page.evaluate(() => scrollY)).toBe(0);
  }
  await page.goto('./#/mines');
  await withinScreen('.mine-toggle');
  await withinScreen('[data-cell="80"]');
  await page.getByRole('button', { name: /Flag$/ }).tap();
  await page.locator('[data-cell="80"]').tap();
  await expect(page.locator('[data-cell="80"]')).toHaveAccessibleName(
    /flagged/
  );
  expect(await page.evaluate(() => scrollY)).toBe(0);
});

test('a game link tapped as the room first appears opens its table', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const observer = new MutationObserver(() => {
      const link = document.querySelector<HTMLAnchorElement>(
        'a.game-card[href="#/hearts"]'
      );
      if (link) {
        observer.disconnect();
        link.click();
      }
    });
    observer.observe(document, { subtree: true, childList: true });
  });
  await page.goto('./');
  await expect(page).toHaveURL(/#\/hearts$/);
  await expect(page.locator('.ht-hand button')).toHaveCount(13, {
    timeout: 3500,
  });
});
