import { expect, test, type Page } from '@playwright/test';
import {
  collect,
  legalCards,
  newMatch,
  pass,
  play,
  type Match,
} from '../../src/games/hearts/rules';
import {
  layout,
  neighbors,
  newBoard,
  presets,
  reveal,
  type Board,
} from '../../src/games/mines/rules';

test.use({
  viewport: { width: 360, height: 600 },
  hasTouch: true,
  reducedMotion: 'reduce',
});
async function stage(
  page: Page,
  game: 'hearts' | 'mines',
  state: Match | Board,
) {
  await page.goto('./');
  await expect(page.getByRole('heading', { name: 'Game room' })).toBeVisible();
  await page.evaluate(
    async ({ game, state }) => {
      const db = await new Promise<IDBDatabase>((resolve) => {
        const q = indexedDB.open('parlor-games');
        q.onsuccess = () => resolve(q.result);
      });
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('saves', 'readwrite');
        tx.objectStore('saves').put({
          version: 2,
          slot: game,
          game,
          revision: 1,
          state,
          summary: 'Review',
          runId: state.runId,
          completed: false,
        });
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
      });
      db.close();
    },
    { game, state },
  );
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Game room' })).toBeVisible();
  await page.goto('./#/' + game);
}
test('the pass tray mirrors the hand, and reviewing earlier tricks pauses the match', async ({
  page,
}) => {
  const deal = newMatch('open hand', 'review', 'refinement');
  await stage(page, 'hearts', deal);
  const hand = page.locator('.ht-hand button');
  await expect(hand).toHaveCount(13);
  const box = await hand.last().boundingBox();
  expect(box!.y + box!.height).toBeLessThanOrEqual(600);
  await page.setViewportSize({width: 320, height: 568});
  const shortHand = await hand.last().boundingBox();
  expect(shortHand!.height).toBeGreaterThanOrEqual(44);
  expect(shortHand!.y + shortHand!.height).toBeLessThanOrEqual(568);
  await expect(page.locator('.ht-arena .ht-pass-tray')).toBeInViewport();
  await page.setViewportSize({width: 360, height: 600});
  for (let i = 0; i < 3; i++) await hand.nth(i).tap();
  await expect(page.locator('.ht-pass-slot button')).toHaveCount(3);
  await page.locator('.ht-pass-slot button').nth(1).tap();
  await expect(hand.nth(1)).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('button', { name: 'Pass 2/3' })).toBeDisabled();
  let m = deal;
  for (let seat = 0; seat < 4; seat++)
    m = pass(m, seat, m.hands[seat].slice(0, 3));
  for (
    let n = 0;
    n < 30 && !(m.history.length >= 2 && m.turn === 0 && m.trick.length < 3);
    n++
  ) {
    m = play(
      m,
      m.turn,
      legalCards(m.hands[m.turn], m.trick, m.history.length === 0, m.broken)[0],
    );
    if (m.phase === 'trick') m = collect(m);
  }
  expect(m.history.length).toBeGreaterThanOrEqual(2);
  expect(m.turn).toBe(0);
  await stage(page, 'hearts', m);
  await page.locator('.ht-hand button:enabled').first().tap();
  await page.getByRole('button', { name: 'Review last trick' }).tap();
  const sheet = page.getByRole('dialog');
  await expect(sheet.locator('.ht-review-cards [role="img"]')).toHaveCount(4);
  await sheet.getByRole('button', { name: 'Previous trick' }).click();
  await expect(sheet).toHaveAccessibleName(
    'Trick ' + (m.history.length - 1) + ' of ' + m.history.length,
  );
  const cardCount = await page.locator('.ht-played').count();
  await page.waitForTimeout(750);
  expect(await page.locator('.ht-played').count()).toBe(cardCount);
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect
    .poll(() => page.locator('.ht-played').count())
    .not.toBe(cardCount);
});
test('a flagged-tool tap on a clue explains missing flags then chords through the same control', async ({
  page,
}) => {
  const config = presets.Beginner,
    seed = 'chord-inspect';
  const b = reveal(
    newBoard(config, seed, 'inspect'),
    40,
    layout(config, seed, 40),
  );
  const i = b.marks.findIndex(
    (m, i) =>
      m === 1 &&
      b.cells[i] > 0 &&
      neighbors(i, config).some((n) => b.cells[n] >= 0 && b.marks[n] === 0),
  );
  expect(i).toBeGreaterThanOrEqual(0);
  await stage(page, 'mines', b);
  await page.getByRole('button', { name: /Flag$/ }).tap();
  const clue = page.locator('[data-cell="' + i + '"]');
  await clue.tap();
  await expect(page.locator('.mine-status')).toContainText('more flag');
  await expect(clue).toHaveClass(/clue-center/);
  expect(await page.locator('.clue-neighbor').count()).toBeGreaterThan(0);
  const hidden = neighbors(i, config).find(
    (n) => b.cells[n] >= 0 && b.marks[n] === 0,
  )!;
  for (const n of neighbors(i, config).filter((n) => b.cells[n] < 0))
    await page.locator('[data-cell="' + n + '"]').tap();
  await clue.tap();
  await expect(
    page.locator('[data-cell="' + hidden + '"]'),
  ).toHaveAccessibleName(/adjacent mines/);
  await expect(page.locator('.mine-cell.blast')).toHaveCount(0);
});
test('a finger hold flags once, panning cancels it, and the map changes only the viewport', async ({
  page,
}) => {
  const config = presets.Expert,
    b = newBoard(config, 'explore', 'explore');
  await stage(page, 'mines', b);
  const cell = page.locator('[data-cell="0"]');
  const touch = {
    pointerType: 'touch',
    pointerId: 7,
    isPrimary: true,
    button: 0,
    clientX: 20,
    clientY: 20,
  };
  await cell.dispatchEvent('pointerdown', touch);
  await cell.dispatchEvent('pointermove', { ...touch, clientX: 40 });
  await page.waitForTimeout(500);
  await cell.dispatchEvent('pointerup', touch);
  await expect(page.locator('.mine-cell.flagged')).toHaveCount(0);
  await cell.dispatchEvent('pointerdown', touch);
  await expect(cell).toHaveAccessibleName(/flagged/);
  await cell.dispatchEvent('pointerup', touch);
  await cell.dispatchEvent('click', { detail: 1 });
  await expect(cell).toHaveAccessibleName(/flagged/);
  await expect(page.locator('.mine-cell.open')).toHaveCount(0);
  await page.getByRole('button', { name: 'Board overview' }).click();
  const map = page.getByRole('button', { name: 'Choose an area of the field' });
  await expect(map.locator('rect')).toHaveCount(2);
  await map.press('ArrowRight');
  await map.press('ArrowDown');
  await map.press('Enter');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const scroll = await page
    .locator('.mine-scroll')
    .evaluate((e) => [e.scrollLeft, e.scrollTop]);
  expect(scroll[0]).toBeGreaterThan(0);
  expect(scroll[1]).toBeGreaterThan(0);
  await expect(page.locator('.mine-cell.open')).toHaveCount(0);
  await expect(page.locator('.mine-cell.flagged')).toHaveCount(1);
});

test('landscape keeps the pass, live trick and all playable cards within a short dark viewport', async ({
  page,
}) => {
  await page.setViewportSize({ width: 667, height: 375 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await stage(page, 'hearts', newMatch('landscape', 'landscape', 'landscape'));
  const hand = page.locator('.ht-hand button');
  await expect(hand).toHaveCount(13);
  async function checkHand() {
    const rects = await hand.evaluateAll((cards) =>
      cards.map((card) => card.getBoundingClientRect().toJSON()),
    );
    expect(
      rects.every(
        (r) =>
          r.y >= 0 &&
          r.bottom <= 375 &&
          r.x >= 0 &&
          r.right <= 667 &&
          r.height >= 44,
      ),
    ).toBe(true);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  }
  await checkHand();
  const arena = page.locator('.ht-arena');
  const north = await arena.locator('.ht-north').elementHandle();
  const handY = (await hand.first().boundingBox())!.y;
  await expect(arena.locator('.ht-pass-address')).toContainText('To Wren');
  await expect(arena.locator('.ht-seat[data-receiving]')).toContainText('Wren');
  for (const viewport of [{ width: 568, height: 320 }, { width: 667, height: 375 }]) {
    await page.setViewportSize(viewport);
    const passTray = (await arena.locator('.ht-pass-tray').boundingBox())!;
    expect(passTray.y + passTray.height).toBeLessThanOrEqual(viewport.height);
    for (const seat of await arena.locator('.ht-seat').all()) {
      const player = (await seat.boundingBox())!;
      expect(player.x + player.width <= passTray.x || player.x >= passTray.x + passTray.width ||
        player.y + player.height <= passTray.y || player.y >= passTray.y + passTray.height).toBe(true);
    }
  }
  for (let i = 0; i < 3; i++) await hand.nth(i).tap();
  await page.getByRole('button', { name: 'Pass 3/3' }).tap();
  await expect(page.locator('.ht-status')).toContainText('Your turn');
  await checkHand();
  expect(await north!.evaluate(node => node.isConnected)).toBe(true);
  expect(Math.abs((await hand.first().boundingBox())!.y - handY)).toBeLessThan(8);
  await page.locator('.ht-hand button:enabled').first().tap();
  await expect(hand).toHaveCount(12);
});
