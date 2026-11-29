import { expect, test } from '@playwright/test';
import certificates from '../../data/klondike/certificates.json' with {type: 'json'};
import { replay } from '../../tools/klondike/certificates';
import { newGame } from '../../src/games/solitaire/session';
import type { Transfer } from '../../src/games/solitaire/board';
import freecell from './freecell-deal.json' with {type: 'json'};
import { restoreSolitaire } from './solitaire-save';

for (const game of ['solitaire', 'freecell'] as const) {
  test(`${game} keeps the foundations and result together through win, undo, and next deal`, async ({ page }) => {
    const klondike = game === 'solitaire';
    const deal = certificates[3][0];
    const state = newGame(
      klondike ? 'klondike' : 'freecell',
      klondike ? deal.seed : freecell.seed,
      klondike ? 3 : 1,
      'last-card',
    );
    const solution = klondike
      ? replay(deal.seed, 3, deal.certificate)
      : freecell.moves as Transfer[];
    state.actions = solution.slice(0, -1);
    state.cursor = state.actions.length;
    if (klondike) state.dealBook = { collection: 'verified', seen: { 1: '', 3: '1' } };
    await page.setViewportSize({ width: 667, height: 375 });
    await restoreSolitaire(page, game, state);
    await expect(page.locator('.pat-score')).toContainText('51/52');
    const foundations = page.locator('.pat-upper');
    const before = (await foundations.boundingBox())!;
    await page.getByRole('button', { name: 'Auto-finish', exact: true }).click();
    const win = page.getByRole('heading', { name: 'All four suits collected!' });
    await expect(win).toBeVisible();
    await expect(page.locator('.pat-home button[aria-label^="King"]')).toHaveCount(4);
    const after = (await foundations.boundingBox())!;
    const message = (await win.boundingBox())!;
    expect(Math.abs(after.x - before.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(after.y - before.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(after.width - before.width)).toBeLessThanOrEqual(1);
    expect(message.y + message.height).toBeLessThanOrEqual(375);
    expect(await page.evaluate(() => scrollY)).toBe(0);
    await page.getByRole('button', { name: /Undo/ }).click();
    await expect(win).toHaveCount(0);
    await expect(page.locator('.pat-score')).toContainText('51/52');
    await page.getByRole('button', { name: /Redo/ }).click();
    await expect(win).toBeVisible();
    await page.setViewportSize({ width: 360, height: 600 });
    await page.reload();
    const again = page.getByRole('button', { name: 'Deal again' });
    await expect(again).toBeInViewport();
    if (klondike) {
      await page.getByRole('button', { name: 'Deal settings', exact: true }).click();
      await page.getByLabel('Draw', { exact: true }).selectOption('1');
      await page.getByLabel('Collection', { exact: true }).selectOption('any');
      await page.getByRole('button', { name: 'Cancel' }).click();
    }
    await again.click();
    await expect(page.locator('.pat-score')).toContainText('0 moves');
    await expect(page.locator('.pat-setup')).toHaveCount(0);
    await expect(page.locator('.pat-score > span').first()).not.toHaveText(new RegExp('Deal #' + state.seed + '$'));
    if (klondike) {
      await expect(page.locator('.pat-score')).toContainText('Draw 3');
      await page.getByRole('button', { name: 'Deal settings', exact: true }).click();
      await expect(page.getByLabel('Collection', { exact: true })).toHaveValue('verified');
      await expect(page.locator('.pat-deal-detail')).toContainText('1,022 unplayed');
      await page.getByRole('button', { name: 'Cancel' }).click();
    }
    await page.getByRole('link', { name: 'Statistics', exact: true }).click();
    await expect(page.locator('.results li')).toHaveCount(1);
  });
}
