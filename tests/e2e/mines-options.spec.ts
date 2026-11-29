import { expect, test, type Page } from '@playwright/test';
import { certified, restored, type Board } from '../../src/games/mines/rules';

async function savedBoard(page: Page): Promise<Board> {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const q = indexedDB.open('parlor-games');
      q.onsuccess = () => resolve(q.result);
      q.onerror = () => reject(q.error);
    });
    return new Promise<Board>((resolve, reject) => {
      const q = db.transaction('saves').objectStore('saves').get('mines');
      q.onsuccess = () => {
        resolve(q.result.state);
        db.close();
      };
      q.onerror = () => reject(q.error);
    });
  });
}
test('custom dimensions, keyboard flagging and a dense-board win survive reload with the correct record', async ({
  page,
}) => {
  await page.goto('./#/mines');
  await page.getByRole('button', { name: 'Game settings' }).click();
  await page
    .getByRole('combobox', { name: /Board size/ })
    .selectOption('Custom');
  await expect(
    page.getByRole('combobox', { name: /Generation/ }),
  ).toBeDisabled();
  await page.getByLabel('width').fill('5');
  await page.getByLabel('height').fill('5');
  await page.getByLabel('mines', { exact: true }).fill('25');
  await expect(
    page.getByRole('button', { name: 'Start new board' }),
  ).toBeDisabled();
  await page.getByLabel('mines', { exact: true }).fill('24');
  await page.getByRole('button', { name: 'Start new board' }).click();
  const start = page.locator('[data-cell="0"]'),
    square = page.locator('[data-cell="6"]');
  await start.focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowRight');
  await expect(square).toBeFocused();
  await page.keyboard.press('f');
  await expect(square).toHaveAccessibleName(/flagged/);
  await page.reload();
  await expect(square).toHaveAccessibleName(/flagged/);
  await square.focus();
  await page.keyboard.press('f');
  await page.keyboard.press('Enter');
  await expect(page.locator('.mine-status')).toHaveText(/Field cleared/);
  await expect(page.locator('.mine-console .mine-counter-label').first()).toHaveText('left');
  await expect(page.locator('.mine-console b').first()).toHaveText('0');
  await expect(page.locator('.mine-cell.flagged')).toHaveCount(24);
  await expect(page.getByRole('button',{ name: /flagged mine$/ })).toHaveCount(24);
  await page.reload();
  await expect(page.locator('.mine-cell.flagged')).toHaveCount(24);
  const board = await savedBoard(page);
  expect(restored(board)).toBe(true);
  expect(board.cells[6]).toBe(8);
  await page.getByRole('link', { name: 'Statistics', exact: true }).click();
  await expect(
    page.getByText(/Custom · classic 5×5 \/ 24 mines/).first(),
  ).toBeVisible();
  await expect(page.locator('.results li')).toHaveCount(1);
});
test('cancellation and an exhausted no-guess batch permit a real worker retry from the same opening', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const NativeWorker = Worker;
    class ControlledWorker extends NativeWorker {
      activeGenerator: boolean;
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        this.activeGenerator = String(url).includes('generator.worker');
      }
      override postMessage(data: any) {
        if (this.activeGenerator && data.batch === 0) return;
        if (this.activeGenerator && data.batch === 1) {
          queueMicrotask(() =>
            this.dispatchEvent(new MessageEvent('message', { data: null })),
          );
          return;
        }
        super.postMessage(data);
      }
    }
    window.Worker = ControlledWorker;
  });
  await page.goto('./#/mines');
  await page.getByRole('button', { name: 'Game settings' }).click();
  await page
    .getByRole('combobox', { name: /Generation/ })
    .selectOption('logic');
  await page.getByRole('button', { name: 'Start new board' }).click();
  const opening = page.locator('[data-cell="40"]');
  await opening.click();
  await page.getByRole('button', { name: 'Cancel search' }).click();
  await expect(page.locator('.mine-status')).toHaveText(/Choose an opening/);
  await expect(opening).toHaveAccessibleName(/covered/);
  await opening.click();
  await expect(page.locator('.mine-status')).toHaveText(/No certified board/);
  await expect(opening).toHaveAccessibleName(/covered/);
  await page.getByRole('button', { name: 'Retry generation' }).click();
  await expect(opening).toHaveAccessibleName(/0 adjacent mines/);
  const b = await savedBoard(page);
  expect(b.config.mode).toBe('logic');
  expect(restored(b)).toBe(true);
  expect(certified(b.config, b.cells, 40)).toBe(true);
});
test.describe('portrait minefield controls', () => {
  test.use({
    hasTouch: true,
    viewport: { width: 360, height: 740 },
    deviceScaleFactor: 2,
  });
  test('fits Beginner and holds the tool toggle in reach when Expert scrolls both ways', async ({
    page,
  }) => {
    await page.goto('./#/mines');
    const scroll = page.locator('.mine-scroll');
    const compact = await page.locator('[data-cell="0"]').boundingBox();
    expect(compact!.width).toBeGreaterThanOrEqual(31);
    expect(
      await scroll.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    ).toBe(true);
    await page.getByRole('button', { name: 'Game settings' }).tap();
    await page
      .getByRole('combobox', { name: /Board size/ })
      .selectOption('Expert');
    await page.getByRole('button', { name: 'Start new board' }).tap();
    const toggle = page.getByRole('button', { name: /Flag/ });
    const before = await toggle.boundingBox();
    expect(before!.y + before!.height).toBeLessThan(740);
    const full = await page.locator('[data-cell="0"]').boundingBox();
    expect(full!.width).toBeGreaterThanOrEqual(44);
    await scroll.evaluate((el) => el.scrollTo(el.scrollWidth, el.scrollHeight));
    const offset = await scroll.evaluate((el) => [el.scrollLeft, el.scrollTop]);
    expect(offset[0]).toBeGreaterThan(0);
    expect(offset[1]).toBeGreaterThan(0);
    expect((await toggle.boundingBox())!.y).toBeCloseTo(before!.y, 0);
    await toggle.tap();
    await page.locator('[data-cell="479"]').tap();
    await expect(page.locator('[data-cell="479"]')).toHaveAccessibleName(
      /flagged/,
    );
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  });
});

test('a lost expert field stays in place for inspection and play again returns to its opening corner', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 600 });
  await page.goto('./#/mines');
  await page.getByRole('button', { name: 'Game settings' }).click();
  await page.getByLabel('Board size').selectOption('Expert');
  await page.getByRole('button', { name: 'Start new board' }).click();
  await page.locator('[data-cell="0"]').click();
  await expect(page.locator('[data-cell="0"]')).toHaveAccessibleName(/adjacent mines/);
  await expect.poll(async () => (await savedBoard(page)).phase).toBe('playing');
  const board = await savedBoard(page);
  const bomb = board.cells.findLastIndex(v => v < 0);
  const wrong = board.cells.findIndex((v, i) => v >= 0 && !board.marks[i]);
  await page.locator('[data-cell="' + wrong + '"]').click({ button: 'right' });
  const hit = page.locator('[data-cell="' + bomb + '"]');
  await hit.scrollIntoViewIfNeeded();
  const scroller = page.locator('.mine-scroll');
  const offset = () => scroller.evaluate(el => [el.scrollLeft, el.scrollTop]);
  const atBlast = await offset();
  expect(atBlast[1]).toBeGreaterThan(0);
  await hit.click();
  await expect(hit).toHaveAccessibleName(/exploded mine/);
  await expect(page.locator('.mine-cell.wrong-flag')).toHaveCount(1);
  await expect(page.locator('.mine-cell.bomb')).toHaveCount(99);
  await expect(page.locator('dialog')).toHaveCount(0);
  expect(await offset()).toEqual(atBlast);
  await page.getByRole('button', { name: 'Board overview' }).click();
  const map = page.getByRole('dialog', { name: 'Board overview' });
  await expect(map.locator('rect.map-blast')).toHaveCount(1);
  await expect(map.locator('rect.map-mine')).toHaveCount(98);
  await expect(map.locator('rect.map-wrong-flag')).toHaveCount(1);
  await map.getByRole('button', { name: 'Back to field' }).click();
  expect(await offset()).toEqual(atBlast);
  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(page.locator('.mine-status')).toHaveText('Choose an opening square.');
  expect(await offset()).toEqual([0, 0]);
  await expect(page.locator('.mine-cell.open, .mine-cell.flagged')).toHaveCount(0);
});
