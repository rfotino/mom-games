import {expect, test, type Page} from '@playwright/test';

test.use({viewport: {width: 320, height: 568}});

async function runId(page: Page, slot: string) {
  return page.evaluate(async key => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('parlor-games');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      return await new Promise<string | null>((resolve, reject) => {
        const request = db.transaction('saves').objectStore('saves').get(key);
        request.onsuccess = () => resolve(request.result?.runId ?? null);
        request.onerror = () => reject(request.error);
      });
    } finally { db.close(); }
  }, slot);
}

for (const game of [
  {route: 'words', action: 'New round', option: 'Minimum letters', change: '8', setting: '6', cancel: 'Cancel'},
  {route: 'hearts', action: 'New match', option: 'Opponent difficulty', change: 'Hard', setting: 'Standard', cancel: 'Escape'},
  {route: 'mines', action: 'New board', option: 'Board size', change: 'Expert', setting: 'Beginner', cancel: 'Cancel'},
]) {
  test(game.route + ' rules and settings preserve play, and one click deals again with the applied options', async ({page}) => {
    await page.goto('./#/' + game.route);
    const fresh = page.getByRole('button', {name: game.action, exact: true});
    const settings = page.getByRole('button', {name: 'Game settings', exact: true});
    const rules = page.getByRole('button', {name: 'Rules', exact: true});
    for (const button of [fresh, settings, rules]) await expect(button).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    if (game.route === 'words') await page.locator('.ws-tile').first().click();
    if (game.route === 'hearts') await page.locator('.ht-hand button').first().click();
    if (game.route === 'mines') await page.locator('[data-cell="4"]').click({button: 'right'});
    await expect.poll(() => runId(page, game.route)).not.toBeNull();
    const first = await runId(page, game.route);
    await rules.focus();
    await rules.press('Enter');
    const rulesDialog = page.getByRole('dialog', {name: 'Rules'});
    await expect(rulesDialog).toBeVisible();
    await page.keyboard.type('tes');
    await page.keyboard.press('Escape');
    await expect(rulesDialog).toHaveCount(0);
    await expect(rules).toBeFocused();
    await settings.focus();
    await settings.press('Enter');
    const dialog = page.getByRole('dialog', {name: 'Game settings'});
    await expect(dialog).toBeVisible();
    const option = dialog.getByLabel(game.option);
    await expect(option).toHaveValue(game.setting);
    await option.selectOption(game.change);
    if (game.cancel === 'Cancel') await dialog.getByRole('button', {name:'Cancel',exact:true}).click();
    else await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(settings).toBeFocused();
    expect(await runId(page, game.route)).toBe(first);
    if (game.route === 'words') await expect(page.locator('.ws-tile[aria-pressed="true"]')).toHaveCount(1);
    if (game.route === 'hearts') await expect(page.locator('.ht-pass-slot button')).toHaveCount(1);
    if (game.route === 'mines') await expect(page.locator('[data-cell="4"]')).toHaveAccessibleName(/flagged/);
    await settings.click();
    await expect(option).toHaveValue(game.setting);
    await option.selectOption(game.change);
    await dialog.getByRole('button', {name: 'Start ' + game.action.toLowerCase(), exact: true}).click();
    await expect(dialog).toHaveCount(0);
    await expect.poll(() => runId(page, game.route)).not.toBe(first);
    const changed = await runId(page, game.route);
    await fresh.click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect.poll(() => runId(page, game.route)).not.toBe(changed);
    await settings.click();
    await expect(option).toHaveValue(game.change);
    await page.keyboard.press('Escape');
    if (game.route === 'words') await expect(page.locator('.ws-tile')).toHaveCount(8);
    if (game.route === 'hearts') await expect(page.locator('.ht-pass-slot button')).toHaveCount(0);
    if (game.route === 'mines') await expect(page.locator('.mine-cell')).toHaveCount(480);
  });
}

test('the current rack keeps its letters and draft through rules and settings', async ({page}) => {
  await page.goto('./#/words');
  const rack = page.locator('.ws-tile');
  await expect(rack.first()).toBeVisible();
  const letters = await rack.allTextContents();
  await rack.first().click();
  await page.getByRole('button', {name:'Game settings',exact:true}).click();
  const dialog = page.getByRole('dialog',{name:'Game settings'});
  await expect(dialog.getByLabel('Minimum letters')).toBeVisible();
  await dialog.getByRole('button',{name:'Close'}).click();
  expect(await rack.allTextContents()).toEqual(letters);
  await expect(page.locator('.ws-tile[aria-pressed="true"]')).toHaveCount(1);
  await expect(page.getByRole('button', {name:'New round',exact:true})).toBeVisible();
});
