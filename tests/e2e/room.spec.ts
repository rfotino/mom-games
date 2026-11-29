import { expect, test } from '@playwright/test';
import { layout, presets } from '../../src/games/mines/rules';

test('lobby filtering, settings, navigation and responsive layout', {tag: '@smoke'}, async ({
  page,
}) => {
  await page.goto('./');
  await expect(page.getByRole('heading', { name: 'Game room' })).toBeVisible();
  await page.getByRole('button', { name: 'Cards', exact: true }).click();
  await expect(page.locator('.game-card')).toHaveCount(5);
  await expect(page.getByRole('heading', {name: 'Solitaire', exact: true})).toBeVisible();
  await expect(page.getByRole('link', {name: /Fly Low/})).toBeVisible();
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  await page.getByLabel('Theme').selectOption('dark');
  await page.getByLabel('Reduce motion').check();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByLabel('Reduce motion')).toBeChecked();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('link', { name: 'Game room', exact: true }).click();
  await expect(page).toHaveTitle('Game room · Mom Games');
  await expect(page.getByRole('link', {name:/Play daily/i})).toHaveCount(0);
  await expect(page.locator('.game-card[href="#/spades"]')).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth
    )
  ).toBe(true);
  await page
    .getByRole('link', { name: 'Credits', exact: true })
    .filter({ visible: true })
    .click();
  await page.getByRole('link', { name: /Full attributions/ }).click();
  await expect(
    page.getByRole('heading', { name: 'Credits and licenses' })
  ).toBeVisible();
});

test('Minesweeper keyboard, flags, terminal result and reload', async ({
  page,
}) => {
  await page.goto('./#/mines');
  const cell = page.locator('[data-cell="0"]');
  await cell.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('f');
  await expect(page.locator('[data-cell="1"]')).toHaveAccessibleName(/flagged/);
  await page.keyboard.press('f');
  await cell.press('Enter');
  const saved = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const q = indexedDB.open('parlor-games');
      q.onsuccess = () => resolve(q.result);
      q.onerror = () => reject(q.error);
    });
    return new Promise<any>((resolve, reject) => {
      const q = db.transaction('saves').objectStore('saves').get('mines');
      q.onsuccess = () => {
        resolve(q.result.state);
        db.close();
      };
      q.onerror = () => reject(q.error);
    });
  });
  const cells = layout(presets.Beginner, saved.seed, 0);
  expect(cells).toEqual(saved.cells);
  for (const [i, n] of cells.entries()) {
    if (n < 0) continue;
    const field = page.locator('[data-cell="' + i + '"]');
    if (
      await field.getAttribute('aria-label').then((s) => s?.includes('covered'))
    )
      await field.click();
  }
  await expect(
    page.getByRole('status').filter({ hasText: 'Field cleared' })
  ).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Play again' })).toBeVisible();
  await page.getByRole('link', { name: 'Statistics' }).click();
  await expect(page.locator('.results li')).toHaveCount(1);
  await expect(page.locator('.results li')).toContainText('Cleared');
});

test('two active tabs preserve the newer saved revision', async ({
  context,
  page,
}) => {
  await page.goto('./#/mines');
  await expect(page.locator('[data-cell="0"]')).toBeVisible();
  const second = await context.newPage();
  await second.goto('./#/mines');
  await expect(second.locator('[data-cell="0"]')).toBeVisible();
  await page.locator('[data-cell="4"]').click({ button: 'right' });
  await second.locator('[data-cell="5"]').click({ button: 'right' });
  await expect(second.getByRole('alert')).toContainText('Another tab saved');
  await second.reload();
  await expect(second.locator('[data-cell="4"]')).toHaveAccessibleName(
    /flagged/
  );
  await expect(second.locator('[data-cell="5"]')).toHaveAccessibleName(
    /covered/
  );
});
test('storage denial keeps the game playable and visible to the player', async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(window, 'indexedDB', {
      get() {
        throw new Error('blocked');
      },
    })
  );
  await page.goto('./#/mines');
  await expect(page.getByRole('alert')).toContainText('this tab only');
  await page.locator('[data-cell="3"]').click();
  await expect(page.locator('[data-cell="3"]')).toHaveAccessibleName(
    /adjacent mines/
  );
});

test('reload discards an entire stale journal from a conflicting writer', async ({
  page,
}) => {
  await page.goto('./#/mines');
  await page.locator('[data-cell="6"]').click({ button: 'right' });
  await page.waitForFunction(async () => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const r = indexedDB.open('parlor-games');
      r.onsuccess = () => resolve(r.result);
    });
    return new Promise<boolean>((resolve) => {
      const r = db.transaction('saves').objectStore('saves').get('mines');
      r.onsuccess = () => {
        db.close();
        const latest = r.result;
        if (latest?.state.marks[6] !== 2) {
          resolve(false);
          return;
        }
        for (const revision of [latest.revision, latest.revision + 1]) {
          const record = {
            ...latest,
            revision,
            writer: 'interrupted',
            summary: 'Superseded state',
            state: { ...latest.state, marks: latest.state.marks.map(() => 0) },
          };
          sessionStorage.setItem(
            'parlor.pending.interrupted.mines.' + revision,
            JSON.stringify({ record, expected: revision - 1 })
          );
        }
        resolve(true);
      };
    });
  });
  await page.reload();
  await expect(page.locator('[data-cell="6"]')).toHaveAccessibleName(/flagged/);
  await expect(page.getByRole('alert')).toContainText('latest saved position');
});
