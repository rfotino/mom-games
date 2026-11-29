import { expect, test } from '@playwright/test';

test('fresh settings start at full volume and remember lower volume, zero and mute on reload', async ({ page }) => {
  await page.goto('./#/settings');
  const volume = page.getByRole('slider', { name: /Volume/ });
  const mute = page.getByRole('checkbox', { name: 'Mute sound', exact: true });
  await expect(volume).toHaveValue('100');
  await expect(mute).not.toBeChecked();
  await volume.fill('50');
  await mute.check();
  await page.reload();
  await expect(volume).toHaveValue('50');
  await expect(mute).toBeChecked();
  await mute.uncheck();
  await volume.fill('0');
  await page.reload();
  await expect(volume).toHaveValue('0');
  await expect(mute).not.toBeChecked();
});

test('settings changed during a busy database survive an immediate reload', async ({
  page,
  context,
}) => {
  await page.goto('./#/settings');
  await expect(page.getByLabel('Theme')).toBeVisible();
  const blocker = await context.newPage();
  await blocker.goto('./');
  const hold = await blocker.evaluateHandle(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('parlor-games');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const tx = db.transaction('preferences', 'readwrite');
    const store = tx.objectStore('preferences');
    let keep = true;
    const read = () => {
      if (keep) store.get('settings').onsuccess = read;
    };
    read();
    tx.oncomplete = () => db.close();
    return () => {
      keep = false;
    };
  });
  try {
    await page.getByLabel('Theme').selectOption('dark');
    await page.getByLabel('Reduce motion').check();
    await page.reload({ waitUntil: 'commit' });
  } finally {
    await hold.evaluate((release) => release());
  }
  await expect(page.getByLabel('Theme')).toHaveValue('dark');
  await expect(page.getByLabel('Reduce motion')).toBeChecked();
  const nextTab = await context.newPage();
  await nextTab.goto('./#/settings');
  await expect(nextTab.getByLabel('Theme')).toHaveValue('dark');
  await expect(nextTab.getByLabel('Reduce motion')).toBeChecked();
});

test('recovering an interrupted settings write preserves a newer preference record', async ({
  page,
}) => {
  await page.goto('./#/settings');
  await expect(page.getByLabel('Theme')).toBeVisible();
  await page.evaluate(async () => {
    sessionStorage.setItem(
      'parlor.settings.pending',
      JSON.stringify({
        id: 'settings',
        value: {
          theme: 'light',
          speed: 'normal',
          volume: 0.5,
          muted: false,
          reducedMotion: false,
        },
        updated: 100,
      })
    );
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('parlor-games');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('preferences', 'readwrite');
      tx.objectStore('preferences').put({
        id: 'settings',
        value: { theme: 'dark', reducedMotion: true },
        updated: 101,
      });
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
    db.close();
  });
  await page.reload();
  await expect(page.getByLabel('Theme')).toHaveValue('dark');
  await expect(page.getByLabel('Reduce motion')).toBeChecked();
  await expect(page.getByRole('slider', { name: /Volume/ })).toHaveValue('100');
  expect(
    await page.evaluate(() => sessionStorage.getItem('parlor.settings.pending'))
  ).toBeNull();
});

test('card display settings apply to the current deal and follow the player across the card games', async ({page}) => {
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto('./#/solitaire');
  const stock = page.locator('[data-stock]');
  await stock.click();
  const score = page.locator('.pat-score');
  await expect(score).toContainText('1 move');
  const deal = await score.innerText();
  const standard = (await stock.boundingBox())!.width;
  await page.getByRole('button', {name:'Deal settings'}).click();
  const size = page.getByRole('combobox', {name:'Card size'});
  const print = page.getByRole('checkbox', {name:'Large-print faces'});
  await expect(size).toHaveValue('standard');
  await expect(print).not.toBeChecked();
  await size.selectOption('large');
  await print.check();
  await page.getByRole('button', {name:'Close', exact:true}).click();
  expect((await stock.boundingBox())!.width).toBeGreaterThan(standard * 1.1);
  expect(await score.innerText()).toBe(deal);
  await page.reload();
  await expect(score).toContainText('1 move');
  expect(await score.innerText()).toBe(deal);
  for (const [route, button] of [['freecell','Deal settings'], ['hearts','Game settings']]) {
    await page.goto('./#/' + route);
    await page.getByRole('button', {name:button}).click();
    await expect(size).toHaveValue('large');
    await expect(print).toBeChecked();
    await page.keyboard.press('Escape');
  }
  await page.goto('./#/settings');
  await size.selectOption('compact');
  await print.uncheck();
  await page.reload();
  await expect(size).toHaveValue('compact');
  await expect(print).not.toBeChecked();
});
