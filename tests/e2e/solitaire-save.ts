import { expect, type Page } from '@playwright/test';
import type { Session } from '../../src/games/solitaire/session';

export async function restoreSolitaire(page: Page, game: string, state: Session) {
  await page.goto('./');
  await expect(page.getByRole('heading', { name: 'Game room' })).toBeVisible();
  await page.evaluate(async ({ game, state }) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('parlor-games');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const tx = db.transaction('saves', 'readwrite');
    tx.objectStore('saves').put({
      version: 2,
      slot: game,
      game,
      state,
      runId: state.runId,
      revision: 1,
      summary: 'Saved deal',
      completed: false,
    });
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
    db.close();
  }, { game, state });
  await page.reload();
  await page.goto('./#/' + game);
}
