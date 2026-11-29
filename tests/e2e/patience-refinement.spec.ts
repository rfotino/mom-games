import {test,expect,type Page} from '@playwright/test';
import certified from '../../src/games/solitaire/certified.json' with {type:'json'};

async function deal(page: Page, game: 'solitaire'|'freecell', seed: string) {
  await page.goto('./#/'+game);
  await page.getByRole('button',{name:'Deal settings',exact:true}).click();
  if (game === 'solitaire') {
    await page.getByRole('combobox', {name:'Draw',exact:true}).selectOption('3');
    await page.getByLabel('Collection', {exact:true}).selectOption('any');
  }
  await page.getByLabel('Deal number').fill(seed);
  await page.getByRole('button',{name:'Start deal'}).click();
}
test.use({viewport:{width:360,height:600},hasTouch:true,deviceScaleFactor:2,reducedMotion:'reduce'});
test('draw-three waste exposes every visible rank and the move toolbar fits a short phone',async({page})=>{
  await deal(page,'solitaire','1000');
  await page.locator('[data-stock]').tap();
  const ranks=await page.locator('.pat-waste .pc-index:first-child').evaluateAll(els=>els.map(el=>{
    const r=el.getBoundingClientRect();return {x:r.x,right:r.right};
  }));
  expect(ranks).toHaveLength(3);
  await expect(page.locator('[data-at="w"]')).toHaveAccessibleDescription(/Earlier waste cards: 4 of Diamonds, King of Hearts/);
  expect(ranks[0].right).toBeLessThanOrEqual(ranks[1].x);
  expect(ranks[1].right).toBeLessThanOrEqual(ranks[2].x);
  await page.locator('[data-at="t3"][data-count="1"]').tap();
  await page.getByRole('button',{name:'Move 5 of Clubs to Column 1',exact:true}).tap();
  await expect(page.locator('[data-at="t0"][data-count="1"]')).toHaveAccessibleName(/5 of Clubs/);
  expect(await page.locator('.pat-notice').evaluate(e=>e.getBoundingClientRect().bottom)).toBeLessThanOrEqual(600);
  expect(await page.evaluate(()=>window.scrollY)).toBe(0);
});
test('FreeCell uses one reserve shortcut and a named tableau choice for the same card',async({page})=>{
  await deal(page,'freecell','1');
  const five=page.locator('[data-at="t5"][data-count="1"]');
  await five.tap();
  const choices=page.getByRole('group',{name:'Destinations for 5 of Spades'});
  await expect(choices.getByRole('button')).toHaveCount(2);
  const buttons=await choices.getByRole('button').all();
  for(const button of buttons){
    const box=await button.boundingBox();expect(box!.width).toBeGreaterThanOrEqual(44);expect(box!.height).toBeGreaterThanOrEqual(40);
  }
  await choices.getByRole('button',{name:'Move 5 of Spades to Free cell 1'}).tap();
  await expect(page.locator('.pat-pile-captions')).toContainText('3 free cells');
  await page.getByRole('button',{name:/Undo/}).tap();
  await five.tap();
  await page.getByRole('button',{name:'Move 5 of Spades to Column 2'}).tap();
  await expect(page.locator('[data-at="t1"][data-count="1"]')).toHaveAccessibleName(/5 of Spades/);
  expect(await page.locator('.pat-notice').evaluate(e=>e.getBoundingClientRect().bottom)).toBeLessThanOrEqual(600);
  expect(await page.evaluate(()=>window.scrollY)).toBe(0);
});

test('Klondike explains alternatives and detects an unproductive stock pass',async({page})=>{
  await deal(page,'solitaire','1000');
  await expect(page.getByRole('button',{name:'Collect safe foundation cards'})).toBeDisabled();
  await page.getByRole('button',{name:'Hint',exact:true}).tap();
  const first=await page.locator('.pat-notice').innerText();
  expect(first).toContain('Turns over a hidden card');
  await page.getByRole('button',{name:'Next hint'}).tap();
  await expect(page.locator('.pat-notice')).not.toHaveText(first);
  for(let i=0;i<9;i++)await page.locator('[data-stock]').tap();
  await expect(page.locator('.pat-notice')).toContainText('same cards return');
  await expect(page.locator('.pat-score')).toContainText('9 moves');
});
test('FreeCell coaches the reserve decision and returns keyboard focus to the moved card',async({page})=>{
  await deal(page,'freecell','1');
  await page.locator('[data-at="t5"][data-count="1"]').press('Enter');
  await page.getByRole('button',{name:'Move 5 of Spades to Free cell 1'}).press('Enter');
  await expect(page.locator('[data-at="c0"]')).toBeFocused();
  await expect(page.locator('.pat-notice')).toContainText('3 free cells');
  await page.getByRole('button',{name:'Hint',exact:true}).tap();
  await expect(page.locator('.pat-notice')).toContainText('Safe foundation move');
  expect(await page.locator('.pat-notice').evaluate(e=>e.getBoundingClientRect().bottom)).toBeLessThanOrEqual(600);
  expect(await page.evaluate(()=>scrollY)).toBe(0);
  await page.getByRole('button',{name:'Move Ace of Spades to Spades foundation'}).tap();
  await expect(page.locator('.pat-score')).toContainText('1/52');
});

test('Klondike remembers unplayed certified deals per mode and accepts a numbered replay on a phone', async ({page}) => {
  const settings = page.getByRole('button', {name:'Deal settings', exact:true});
  const fresh = page.getByRole('button', {name:'New deal', exact:true});
  const start = page.getByRole('button', {name:'Start deal'});
  const collection = page.getByLabel('Collection', {exact:true});
  const entry = page.getByLabel('Collection entry');
  const detail = page.locator('.pat-deal-detail');
  await page.goto('./#/solitaire');
  const initialScore = await page.locator('.pat-score').innerText();
  const firstSeed = initialScore.match(/Deal #(\d+)/)![1];
  const chosenEntry = firstSeed === certified[1][1023] ? 1023 : 1024;
  const certifiedSeed = certified[1][chosenEntry - 1];
  await settings.tap();
  await expect(collection).toHaveValue('verified');
  await expect(detail).toContainText('1,023 unplayed of 1,024');
  await expect(collection.locator('option')).toHaveCount(2);
  for (const control of [collection, entry, start]) {
    expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  await entry.fill('1025');
  await expect(start).toBeDisabled();
  await entry.fill(String(chosenEntry));
  await expect(detail).toContainText('Deal #' + certifiedSeed);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await start.tap();
  await expect(page.locator('.pat-score')).toContainText('Deal #' + certifiedSeed);
  await settings.tap();
  await expect(detail).toContainText('1,022 unplayed');
  await page.getByLabel('Draw', {exact:true}).selectOption('3');
  await collection.selectOption('any');
  await page.keyboard.press('Escape');
  await expect(settings).toBeFocused();
  await fresh.press('Enter');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.pat-score')).not.toContainText(new RegExp('Deal #' + certifiedSeed + '\\b'));
  await page.reload();
  await settings.tap();
  await expect(collection).toHaveValue('verified');
  await expect(page.getByLabel('Draw', {exact:true})).toHaveValue('1');
  await expect(detail).toContainText('1,021 unplayed');
  await page.getByLabel('Draw', {exact:true}).selectOption('3');
  await expect(detail).toContainText('1,024 unplayed');
  await collection.selectOption('any');
  await page.getByLabel('Deal number').fill('1000000000');
  await start.tap();
  await expect(page.locator('.pat-score')).toContainText('Draw 3 · Deal #1000000000');
  await fresh.tap();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.pat-score')).toContainText('Draw 3 · Deal #');
  await expect(page.locator('.pat-score')).not.toContainText('Deal #1000000000');
  await settings.tap();
  await expect(collection).toHaveValue('any');
  await page.getByLabel('Draw', {exact:true}).selectOption('1');
  await collection.selectOption('verified');
  await expect(detail).toContainText('1,021 unplayed');
});

for (const game of ['solitaire', 'freecell'] as const) {
  test(game + ' deals immediately with one click and keeps numbered replay in a modal', async ({ page }) => {
    await page.goto('./#/' + game);
    const score = page.locator('.pat-score');
    const dealNumber = async () => (await score.innerText()).match(/Deal #(\d+)/)![1];
    const oldNumber = await dealNumber();
    if (game === 'solitaire') {
      expect(certified[1]).toContain(oldNumber);
      await page.locator('[data-stock]').tap();
    } else {
      await page.locator('[data-at="t0"][data-count="1"]').tap();
      await page.locator('[data-at="c0"]').tap();
    }
    await expect(score).toContainText('1 move');
    const fresh = page.getByRole('button', { name: 'New deal', exact: true });
    await fresh.click();
    await expect(score).toContainText('0 moves');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await dealNumber()).not.toBe(oldNumber);
    const newNumber = await dealNumber();
    if (game === 'solitaire') expect(certified[1]).toContain(newNumber);
    const settings = page.getByRole('button', { name: 'Deal settings', exact: true });
    await settings.press('Enter');
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    expect(await dialog.evaluate(el => el.matches(':modal'))).toBe(true);
    const collection = dialog.getByLabel('Collection', { exact: true });
    if (game === 'solitaire') {
      await expect(collection).toHaveValue('verified');
      await collection.selectOption('any');
    }
    const entry = dialog.getByLabel('Deal number');
    await entry.fill('37');
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).press('Enter');
    await expect(dialog).toHaveCount(0);
    await expect(settings).toBeFocused();
    expect(await dealNumber()).toBe(newNumber);
    await settings.press('Enter');
    if (game === 'solitaire') {
      await expect(collection).toHaveValue('verified');
      await collection.selectOption('any');
    }
    await expect(entry).toHaveValue('');
    await entry.fill('37');
    await dialog.getByRole('button', { name: 'Start deal' }).press('Enter');
    await expect(dialog).toHaveCount(0);
    expect(await dealNumber()).toBe('37');
    await page.reload();
    expect(await dealNumber()).toBe('37');
    await fresh.press('Enter');
    await expect(score).not.toContainText(/Deal #37\b/);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    if (game === 'solitaire') {
      await settings.press('Enter');
      await expect(collection).toHaveValue('any');
    }
  });
}
