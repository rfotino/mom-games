import { expect, test, type Page } from '@playwright/test';

const deals = [
  { draw: 1, seed: '2', first: '6 of Spades', top: 'Ace of Diamonds', under: '6 of Spades', column: 3 },
  { draw: 3, seed: '3', first: '2 of Spades', top: '2 of Hearts', under: '4 of Hearts', column: 4 },
] as const;

async function deal(page: Page, draw: number, seed: string) {
  await page.goto('./#/solitaire');
  await page.getByRole('button', { name: 'Deal settings', exact: true }).click();
  await page.getByLabel('Draw', { exact: true }).selectOption(String(draw));
  await page.getByLabel('Collection', { exact: true }).selectOption('any');
  await page.getByLabel('Deal number').fill(seed);
  await page.getByRole('button', { name: 'Start deal' }).click();
}
async function finishMotion(page: Page) {
  await page.evaluate(() => document.getAnimations().forEach(a => a.finish()));
  await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0);
}
async function pauseCardFlights(page: Page) {
  await page.evaluate(() => {
    const animate = Element.prototype.animate;
    Element.prototype.animate = function(...args) {
      const animation = animate.apply(this, args);
      if (this.closest('.pat-board')) {
        animation.pause();
        animation.currentTime = 0;
      }
      return animation;
    };
  });
}
function interior(rect: { x: number; y: number; width: number; height: number ;}) {
  return {
    x: Math.ceil(rect.x) + 6, y: Math.ceil(rect.y) + 6,
    width: Math.floor(rect.width) - 13, height: Math.floor(rect.height) - 13,
  };
}
for (const { draw, seed, first, top, under, column } of deals) {
  test('draw ' + draw + ' keeps the previous card painted during the deal and exposes the next real card when played', async ({ page }) => {
    await deal(page, draw, seed);
    const stock = page.locator('[data-stock]');
    const waste = page.locator('button[data-at="w"]');
    await stock.click();
    await expect(waste).toHaveAccessibleName(first + ', Waste');
    await finishMotion(page);
    const clip = interior((await waste.boundingBox())!);
    const before = await page.screenshot({ clip });
    await pauseCardFlights(page);
    await stock.click();
    await expect(waste).toHaveAccessibleName(top + ', Waste');
    const inFlight = () => page.locator('.pat-waste').evaluate(el => el.getAnimations({ subtree: true }).length);
    await expect.poll(inFlight).toBeGreaterThan(0);
    expect((await page.screenshot({ clip })).equals(before)).toBe(true);
    expect(await inFlight()).toBe(draw);
    await finishMotion(page);
    await waste.press('Enter');
    await page.locator('[data-pile="t' + column + '"] button').last().press('Enter');
    await expect(waste).toHaveAccessibleName(under + ', Waste');
    const arrived = page.locator('[data-at="t' + column + '"][data-count="1"]');
    await expect(arrived).toHaveAccessibleName(top + ', Column ' + (column + 1));
    await expect.poll(() => arrived.evaluate(el => el.getAnimations({ subtree: true }).length)).toBe(1);
    await finishMotion(page);
    await page.getByRole('button', { name: /Undo/ }).click();
    await expect(waste).toHaveAccessibleName(top + ', Waste');
    await page.getByRole('button', { name: /Redo/ }).click();
    await expect(waste).toHaveAccessibleName(under + ', Waste');
  });
  test('draw ' + draw + ' reveals the undercard on drag and restores the top on cancel', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await deal(page, draw, seed);
    const stock = page.locator('[data-stock]');
    const waste = page.locator('button[data-at="w"]');
    await stock.click();
    await stock.click();
    await expect(waste).toHaveAccessibleName(top + ', Waste');
    const underneath = page.locator('.pat-waste-layer').last();
    await expect(underneath.locator('.pc-index').first()).toBeVisible();
    const rank = await underneath.getAttribute('data-waste-card');
    const transfer = await page.evaluateHandle(() => new DataTransfer());
    await waste.dispatchEvent('dragstart', { dataTransfer: transfer });
    await expect(waste).toHaveCSS('opacity', '0');
    await expect(underneath.locator('.pc-pips, .pc-court')).toBeVisible();
    const clip = interior((await underneath.boundingBox())!);
    const exposed = await page.screenshot({ clip });
    const hide = await page.addStyleTag({ content: '.pat-waste-layer:last-of-type .pc-face{visibility:hidden}' });
    await expect(underneath.locator('.pc-face')).toHaveCSS('visibility', 'hidden');
    expect((await page.screenshot({ clip })).equals(exposed)).toBe(false);
    await hide.evaluate(el => el.remove());
    await waste.dispatchEvent('dragend', { dataTransfer: transfer });
    await expect(waste).toHaveCSS('opacity', '1');
    await expect(waste).toHaveAccessibleName(top + ', Waste');
    await expect(page.locator('.pat-score')).toContainText('2 moves');
    const source = (await waste.boundingBox())!;
    const target = (await page.locator('[data-pile="t' + column + '"] button').last().boundingBox())!;
    const x = source.x + source.width / 2, y = source.y + source.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    try {
      await page.mouse.move(x + 18, y + 10, { steps: 5 });
      await page.mouse.move(x + 30, y + 20);
      await expect(waste).toHaveCSS('opacity', '0');
      await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 8 });
      await page.mouse.move(target.x + target.width / 2 + 1, target.y + target.height / 2);
    } finally {
      await page.mouse.up();
    }
    await expect(waste).toHaveAccessibleName(under + ', Waste');
    expect(await waste.getAttribute('data-card')).toBe(rank);
    const flights = await page.locator('.pat-board').evaluate(el =>
      el.getAnimations({ subtree: true }).filter(a => !('transitionProperty' in a) && !('animationName' in a)).length
    );
    expect(flights).toBe(0);
  });
}
test('the waste empties only on a real redeal and restores the correct cards on undo and a short packet', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await deal(page, 3, '3');
  const stock = page.locator('[data-stock]');
  const waste = page.locator('button[data-at="w"]');
  await stock.click();
  await stock.click();
  await waste.click();
  await page.locator('[data-pile="t4"] button').last().click();
  for (let i = 0; i < 6; i++) await stock.press('Enter');
  const finalTop = await waste.getAttribute('aria-label');
  await stock.press('Enter');
  await expect(waste).toHaveAccessibleName('Empty Waste');
  await expect(page.locator('.pat-waste .pc-face')).toHaveCount(0);
  await page.getByRole('button', { name: /Undo/ }).click();
  await expect(waste).toHaveAccessibleName(finalTop!);
  await page.getByRole('button', { name: /Redo/ }).click();
  await expect(waste).toHaveAccessibleName('Empty Waste');
  for (let i = 0; i < 7; i++) await stock.press('Enter');
  await expect(stock).toHaveAccessibleName('Draw from stock, 2 cards');
  await stock.press('Enter');
  await expect(stock).toHaveAccessibleName('Recycle waste');
  await expect(waste).toHaveAccessibleName(finalTop!);
});

test('rapid stock clicks and undo keep the current waste accessible during an unfinished deal', async ({ page }) => {
  await deal(page, 1, '2');
  await pauseCardFlights(page);
  const stock = page.locator('[data-stock]');
  const center = (await stock.boundingBox())!;
  const draw = () => page.mouse.click(center.x + center.width / 2, center.y + center.height / 2);
  const waste = page.locator('button[data-at="w"]');
  await draw();
  await expect(waste).toHaveAccessibleName('6 of Spades, Waste');
  await draw();
  await expect(waste).toHaveAccessibleName('Ace of Diamonds, Waste');
  await page.getByRole('button', { name: /Undo/ }).click();
  await expect(waste).toHaveAccessibleName('6 of Spades, Waste');
  await expect(page.locator('.pat-waste .pc-face')).toHaveCount(1);
  await page.getByRole('button', { name: /Redo/ }).click();
  await expect(waste).toHaveAccessibleName('Ace of Diamonds, Waste');
  await expect(page.locator('.pat-waste .pc-face')).toHaveCount(2);
});

test('board-key history keeps focus on replaced cards and the empty waste through undo and redo', async ({ page }) => {
  await deal(page, 1, '2');
  const stock = page.locator('[data-stock]');
  const waste = page.locator('button[data-at="w"]');
  await stock.click();
  await stock.click();
  await waste.focus();
  for (const [shortcut, name] of [
    ['Control+z', '6 of Spades, Waste'],
    ['Control+z', 'Empty Waste'],
    ['Control+Shift+z', '6 of Spades, Waste'],
    ['Control+Shift+z', 'Ace of Diamonds, Waste'],
  ]) {
    await page.keyboard.press(shortcut);
    await expect(waste).toHaveAccessibleName(name);
    await expect(waste).toBeFocused();
  }
  await stock.focus();
  await page.keyboard.press('Control+z');
  await expect(stock).toBeFocused();
  await expect(waste).toHaveAccessibleName('6 of Spades, Waste');
  const redo = page.getByRole('button', { name: /Redo/ });
  const undo = page.getByRole('button', { name: /Undo/ });
  await redo.focus();
  await page.keyboard.press('Enter');
  await undo.focus();
  await page.keyboard.press('Enter');
  await expect(undo).toBeFocused();
  await expect(waste).toHaveAccessibleName('6 of Spades, Waste');
});

test('outside and illegal native drops clear the drag so the next click cannot move its source', async ({ page }) => {
  await deal(page, 3, '3');
  const waste = page.locator('button[data-at="w"]');
  const stock = page.locator('[data-stock]');
  const column = page.locator('[data-pile="t4"] button').last();
  const shortcuts = page.getByRole('group', { name: 'Destinations for 2 of Hearts' });
  await stock.click();
  await stock.click();
  await finishMotion(page);
  for (const [target, message] of [
    [page.getByRole('heading', { name: 'Solitaire', exact: true }), /canceled/i],
    [page.locator('.pat-home button').first(), /Foundations build/],
  ] as const) {
    await waste.dragTo(target);
    await expect(waste).toHaveCSS('opacity', '1');
    await expect(waste).toHaveAttribute('aria-pressed', 'false');
    await expect(shortcuts).toHaveCount(0);
    await expect(page.locator('.pat-notice')).toContainText(message);
    await expect(waste).toHaveAccessibleName('2 of Hearts, Waste');
    await expect(column).toHaveAccessibleName('3 of Spades, Column 5');
    await column.click();
    await expect(column).toHaveAttribute('aria-pressed', 'true');
    await expect(waste).toHaveAccessibleName('2 of Hearts, Waste');
    await expect(page.locator('.pat-score')).toContainText('2 moves');
    await column.press('Escape');
  }
});
