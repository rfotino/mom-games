import { expect, test } from '@playwright/test';
import { newMatch, restored, type Match } from '../../src/games/columns/rules';

function lastFlip(): Match {
  const match = newMatch('browser-final-flip');
  const cards = [...match.stock, ...match.discard, ...match.grids.flat().map(cell => cell!.value)];
  const values = [
    [-2, -2, -1, -1, 0, 0, 1, 1, 0, 1, 1, 1],
    [0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 0],
    [8, 8, 8, 8, 9, 9, 9, 9, 8, 8, 8, 8],
    [0, 0, 0, 0, 2, 2, 2, 2, 0, 0, 0, 4],
  ];
  const grids = values.map((row, seat) => row.map((value, i) => {
    const index = cards.indexOf(value);
    expect(index).toBeGreaterThanOrEqual(0);
    cards.splice(index, 1);
    return { value, up: seat !== 0 || i !== 8 };
  }));
  return {
    ...match, revision: 132, grids, stock: cards.slice(0, 45), discard: cards.slice(45),
    phase: 'reveal', turn: 0, closer: 1,
    last: { type: 'discard', seat: 0, index: null, cleared: [] },
  };
}

test('Fly Low scores the final flip on the table, keeps one result and deals a new match', async ({ page }) => {
  const state = lastFlip();
  expect(restored(state)).toBe(true);
  await page.goto('./');
  await expect(page.getByRole('heading', { name: 'Game room' })).toBeVisible();
  await page.evaluate(async state => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open('parlor-games');
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    const tx = db.transaction('saves', 'readwrite');
    tx.objectStore('saves').put({
      version: 2, game: 'columns', slot: 'columns', revision: 1, runId: state.runId,
      state, completed: false, summary: 'Round 1 · Final turn',
    });
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
    db.close();
  }, state);
  await page.reload();
  await page.locator('a.game-card[href="#/columns"]').click();
  const hand = page.getByRole('region', { name: 'Your grid' });
  await hand.getByRole('button', { name: 'Row 3, column 1, face down' }).click();

  const scoring = page.getByRole('region', { name: 'Round scoring' });
  await expect(scoring.getByRole('heading', { name: 'You win the match' })).toBeVisible();
  await expect(scoring.getByRole('row', { name: 'You −1 −1' })).toBeVisible();
  await expect(scoring.getByRole('row', { name: 'Wren 10 × 2 = 20 20' })).toBeVisible();
  await expect(scoring.getByRole('row', { name: 'Jules 100 100' })).toBeVisible();
  await expect(scoring.getByRole('row', { name: 'Mira 12 12' })).toBeVisible();
  for (const name of ['Your grid', 'Wren’s grid', 'Jules’s grid', 'Mira’s grid']) {
    await expect(page.getByRole('region', { name })).toBeInViewport();
  }
  await expect(hand.getByRole('button', { name: 'Row 3, column 1, 0' })).toBeVisible();

  await page.reload();
  await expect(scoring.getByRole('heading', { name: 'You win the match' })).toBeVisible();
  await page.getByRole('link', { name: 'Statistics' }).click();
  const results = page.locator('.results li');
  await expect(results).toHaveCount(1);
  await expect(results).toContainText('You win the match · -1 points');
  await page.goBack();
  await scoring.getByRole('button', { name: 'Play again' }).click();
  await expect(page.getByRole('heading', { name: 'Reveal two of your cards' })).toBeVisible();
  await expect(hand.getByRole('button', { name: /face down/ })).toHaveCount(12);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Reveal two of your cards' })).toBeVisible();
  await page.getByRole('link', { name: 'Statistics' }).click();
  await expect(results).toHaveCount(1);
  await expect(results).toContainText('You win the match · -1 points');
});
