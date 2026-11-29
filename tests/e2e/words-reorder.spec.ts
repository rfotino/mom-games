import { expect, test, type CDPSession, type Locator, type Page } from '@playwright/test';
import { openWordRack, readWordSave } from './word-save';

async function positions(word: Locator) {
  await word.evaluate(async tray => {
    await Promise.allSettled(tray.getAnimations({subtree:true}).map(animation => animation.finished));
  });
  return word.locator(':scope > *').evaluateAll(slots => slots.map(slot => {
    const box = slot.getBoundingClientRect();
    return {x:box.left + box.width / 2, y:box.top + box.height / 2};
  }));
}

async function dragTile(page: Page, word: Locator, from: number, to: number, touch?: CDPSession) {
  const slots = await positions(word);
  if (touch) {
    await touch.send('Input.dispatchTouchEvent', {type:'touchStart', touchPoints:[slots[from]]});
    await touch.send('Input.dispatchTouchEvent', {type:'touchMove', touchPoints:[slots[to]]});
    await touch.send('Input.dispatchTouchEvent', {type:'touchEnd', touchPoints:[]});
  } else {
    await page.mouse.move(slots[from].x, slots[from].y);
    await page.mouse.down();
    await page.mouse.move(slots[to].x, slots[to].y, {steps:5});
    await page.mouse.up();
  }
}

const tileIds = (group: Locator) => group.locator('[data-tile]').evaluateAll(tiles =>
  tiles.map(tile => Number(tile.getAttribute('data-tile'))));

test('upper-row drags shift letters, keep identical tiles distinct and save the unsubmitted word', async ({
  page, context, browserName,
}) => {
  await page.setViewportSize({width:360, height:640});
  await openWordRack(page, 'cionentu');
  const word = page.getByRole('group', {name:'Current word'});
  const rack = page.getByRole('group', {name:'Letter rack'});
  await expect(rack.locator('[data-tile]')).toHaveText([...'cionentu']);
  await page.keyboard.type('noun');
  const picked = word.locator('[data-tile]');
  await expect(picked).toHaveText([...'noun']);
  const [firstN, o, u, lastN] = await tileIds(word);
  const spare = await tileIds(rack);
  expect(firstN).not.toBe(lastN);
  const touch = browserName === 'chromium' ? await context.newCDPSession(page) : undefined;
  if (touch) await touch.send('Emulation.setTouchEmulationEnabled', {enabled:true, maxTouchPoints:1});

  await dragTile(page, word, 3, 1, touch);
  await expect(picked).toHaveText([...'nnou']);
  expect(await tileIds(word)).toEqual([firstN, lastN, o, u]);
  await dragTile(page, word, 0, 6, touch);
  await expect(picked).toHaveText([...'noun']);
  const reordered = [lastN, o, u, firstN];
  expect(await tileIds(word)).toEqual(reordered);
  expect(await tileIds(rack)).toEqual(spare);
  await expect(page.locator('.ws-ledger [data-word="noun"]')).toHaveCount(0);
  await expect(page.locator('.ws-score-count')).toHaveText('0');

  await expect.poll(async () => (await readWordSave(page, 'words'))?.selection).toEqual(reordered);
  await page.reload();
  await expect(picked).toHaveText([...'noun']);
  expect(await tileIds(word)).toEqual(reordered);
  if (touch) {
    const tile = (await positions(word))[3];
    await touch.send('Input.dispatchTouchEvent', {type:'touchStart', touchPoints:[tile]});
    await touch.send('Input.dispatchTouchEvent', {type:'touchEnd', touchPoints:[]});
  } else await picked.last().click();
  await expect(picked).toHaveText([...'nou']);
  await rack.locator('[data-tile="' + firstN + '"]').click();
  await page.getByRole('button', {name:'Submit word'}).click();
  await expect(page.locator('.ws-ledger [data-word="noun"]')).toBeVisible();
  await expect(rack.locator('[data-tile]')).toHaveCount(8);
  expect(await tileIds(rack)).toEqual([...reordered, ...spare]);
});

test('canceling a drag restores the draft and arrow keys can rearrange and submit it', async ({page}) => {
  await page.emulateMedia({reducedMotion:'reduce'});
  await openWordRack(page, 'cionentu');
  const word = page.getByRole('group', {name:'Current word'});
  const picked = word.locator('[data-tile]');
  await expect(page.getByRole('button', {name:'Submit word'})).toBeDisabled();
  await page.keyboard.type('icon');
  await expect(picked).toHaveText([...'icon']);
  const slots = await positions(word);
  await page.mouse.move(slots[0].x, slots[0].y);
  await page.mouse.down();
  await page.mouse.move(slots[2].x, slots[2].y, {steps:4});
  await page.keyboard.press('Escape');
  await page.mouse.move(slots[3].x, slots[3].y);
  await page.mouse.up();
  await page.mouse.move(slots[1].x, slots[1].y);
  await expect(picked).toHaveText([...'icon']);

  const i = picked.filter({hasText:/^i$/i});
  await i.focus();
  await page.keyboard.press('ArrowRight');
  await expect(picked).toHaveText([...'cion']);
  await expect(i).toBeFocused();
  await picked.last().focus();
  await i.focus();
  await page.keyboard.press('Enter');
  await expect(picked).toHaveText([...'con']);
  await page.keyboard.type('i');
  await expect(picked).toHaveText([...'coni']);
  await i.focus();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await expect(picked).toHaveText([...'icon']);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(picked).toHaveText([...'coin']);
  await expect(i).toBeFocused();
  await expect(page.locator('.ws-score-count')).toHaveText('0');
  await page.keyboard.press('Enter');
  await expect(page.locator('.ws-ledger [data-word="coin"]')).toBeVisible();
  await expect(page.locator('.ws-score-count')).toHaveText('4');
});
