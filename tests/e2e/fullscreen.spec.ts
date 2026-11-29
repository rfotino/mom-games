import { expect, test } from '@playwright/test';

const desktop = {width: 1920, height: 1080};

test.use({
  launchOptions: async ({browserName, launchOptions}, use) => {
    if (browserName !== 'firefox') return use(launchOptions);
    await use({...launchOptions, env: {...process.env, ...launchOptions.env,
      MOZ_HEADLESS_WIDTH: String(desktop.width), MOZ_HEADLESS_HEIGHT: String(desktop.height)}});
  },
});

const games = [
  ['hearts', '.ht-hand button'],
  ['columns', '.lc-seat[data-seat="0"] .lc-card'],
  ['solitaire', '.pat-upper [data-stock]'],
  ['freecell', '.pat-columns [data-count="1"] > .pc-face'],
  ['mines', '[data-cell="0"]'],
  ['words', '.ws-tile'],
] as const;

for (const [route, piece] of games) {
  test(route + ' grows its playing pieces in full screen and returns to the same table', async ({page}) => {
    await page.setViewportSize(desktop);
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.goto('./#/' + route);
    const toggle = page.getByRole('button', {name:'Full screen', exact:true});
    const card = page.locator(piece).first();
    await expect(card).toBeVisible();
    await expect(toggle).toHaveCount(1);
    await page.evaluate(() => document.fonts.ready);
    const before = (await card.boundingBox())!;
    const table = await page.locator('main > section').elementHandle();
    await toggle.click();
    const exit = page.getByRole('button', {name:'Exit full screen', exact:true});
    await expect(exit).toBeInViewport();
    await expect(page.locator('.layout')).toHaveClass(/game-fullscreen/);
    await expect(page.getByRole('navigation', {name:'Main navigation'})).toBeHidden();
    await expect.poll(() => page.evaluate(() => [innerWidth, innerHeight])).toEqual([desktop.width, desktop.height]);
    await expect.poll(async () => (await card.boundingBox())!.width).toBeGreaterThan(before.width * 1.15);
    const after = (await card.boundingBox())!;
    expect(after.height).toBeGreaterThan(before.height * 1.15);
    await expect(card).toBeInViewport();
    expect(after.x).toBeGreaterThanOrEqual(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await exit.press('Enter');
    await expect(toggle).toBeFocused();
    await expect(page.locator('.layout')).not.toHaveClass(/game-fullscreen/);
    expect(await table!.evaluate(el => el.isConnected)).toBe(true);
    await expect.poll(async () => Math.abs((await card.boundingBox())!.width - before.width)).toBeLessThan(1);
  });
}

for (const api of ['unavailable','denied'] as const) {
  test(api + ' native full screen keeps the expanded game usable on a short phone', async ({page}) => {
    await page.setViewportSize({width: 360, height: 600});
    await page.addInitScript(api => {
      Object.defineProperty(document, 'fullscreenEnabled', {value: api === 'denied'});
      if (api === 'denied') Object.defineProperty(Element.prototype, 'requestFullscreen', {value: () =>
        Promise.reject(new DOMException('Fullscreen is disabled by this embedding page', 'NotAllowedError'))});
    }, api);
    await page.goto('./#/words');
    const selected = page.locator('.ws-tile[aria-pressed="true"]');
    await page.locator('.ws-tile').first().click();
    const toggle = page.getByRole('button', {name:'Full screen', exact:true});
    await toggle.press('Enter');
    await expect(page.getByRole('button', {name:'Exit full screen'})).toBeInViewport();
    expect(await page.evaluate(() => !!document.fullscreenElement)).toBe(false);
    await expect(selected).toHaveCount(1);
    const rules = page.getByRole('button', {name:'Rules', exact:true});
    await rules.click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('.layout')).toHaveClass(/game-fullscreen/);
    await page.keyboard.press('Escape');
    await expect(toggle).toBeFocused();
    await expect(selected).toHaveCount(1);
    await toggle.click();
    await page.evaluate(() => { location.hash = '/'; });
    await expect(page.getByRole('heading', {name:'Game room'})).toBeVisible();
    await expect(page.locator('.layout')).not.toHaveClass(/game-fullscreen/);
    await expect(toggle).toHaveCount(0);
  });
}

test('leaving native browser full screen restores navigation and the live hand', async ({page}) => {
  await page.goto('./#/hearts');
  await page.locator('.ht-hand button').first().click();
  const enter = page.getByRole('button', {name:'Full screen', exact:true});
  await enter.click();
  if (await page.evaluate(() => document.fullscreenEnabled)) {
    await expect.poll(() => page.evaluate(() => document.fullscreenElement === document.documentElement)).toBe(true);
    await page.evaluate(() => document.exitFullscreen());
  } else {
    await page.getByRole('button', {name:'Exit full screen'}).click();
  }
  await expect(enter).toBeVisible();
  await expect(page.getByRole('navigation', {name:'Main navigation'})).toBeVisible();
  await expect(page.locator('.ht-pass-slot button')).toHaveCount(1);
});
