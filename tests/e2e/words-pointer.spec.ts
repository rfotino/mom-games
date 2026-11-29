import { expect, test, type Page } from '@playwright/test';
import { openWordRack } from './word-save';

async function rackForPointer(page: Page) {
  await page.emulateMedia({reducedMotion: 'reduce'});
  await openWordRack(page, 'cionentu');
  const rack = page.getByRole('group', {name: 'Letter rack'});
  const tiles = rack.locator('[data-tile]');
  await expect(tiles).toHaveText([...'cionentu']);
  const slots = await rack.locator('[data-rack-slot]').evaluateAll(elements => elements.map(element => {
    const bounds = element.getBoundingClientRect();
    return {x: bounds.left + bounds.width / 2, y: bounds.top + bounds.height / 2};
  }));
  return {
    rack, tiles,
    word: page.getByRole('group', {name: 'Current word'}).locator('[data-tile]'),
    clear: page.getByRole('button', {name: 'Clear word'}),
    erase: page.getByRole('button', {name: 'Erase last letter'}),
    moveTo: (index: number) => page.mouse.move(slots[index].x, slots[index].y),
    leaveAbove: async (index: number) => {
      const bounds = (await rack.boundingBox())!;
      await page.mouse.move(slots[index].x, bounds.y - 12);
    },
  };
}

test('letting go outside the rack leaves hover harmless and the next word editable', async ({page}) => {
  const {tiles, word, clear, erase, moveTo, leaveAbove} = await rackForPointer(page);
  await moveTo(0);
  await page.mouse.down();
  await leaveAbove(0);
  await page.mouse.up();
  await moveTo(1);
  await moveTo(2);
  await expect(word).toHaveCount(0);
  await expect(tiles).toHaveText([...'cionentu']);
  await expect(clear).toBeDisabled();
  await expect(erase).toBeDisabled();

  await page.keyboard.type('coin');
  await expect(word).toHaveText([...'coin']);
  await page.keyboard.press('Backspace');
  await expect(word).toHaveText([...'coi']);
  await clear.click();
  await expect(word).toHaveCount(0);
  await tiles.first().click();
  await expect(word).toHaveText(['c']);
  await erase.click();
  await expect(tiles).toHaveText([...'cionentu']);

  await moveTo(1);
  await page.mouse.down();
  await moveTo(2);
  await moveTo(3);
  await expect(word).toHaveText([...'ion']);
  await page.mouse.up();
  await expect(page.locator('.ws-ledger [data-word="ion"]')).toBeVisible();
  await expect(tiles).toHaveText([...'ioncentu']);
});

test('abandoning a swipe preserves the original draft and its editing controls', async ({page}) => {
  const {word, clear, erase, moveTo, leaveAbove} = await rackForPointer(page);
  await page.keyboard.type('c');
  await moveTo(1);
  await page.mouse.down();
  await moveTo(2);
  await expect(word).toHaveText([...'cio']);
  await leaveAbove(2);
  await page.mouse.up();
  await moveTo(3);
  await expect(word).toHaveText(['c']);
  await expect(erase).toBeEnabled();
  await expect(clear).toBeEnabled();
  await erase.click();
  await expect(word).toHaveCount(0);
  await expect(clear).toBeDisabled();
  await page.keyboard.type('not');
  await page.keyboard.press('Enter');
  await expect(page.locator('.ws-ledger [data-word="not"]')).toBeVisible();
});

test('losing pointer capture restores the draft before another tile can be accepted', async ({page}) => {
  const {word, moveTo} = await rackForPointer(page);
  await page.keyboard.type('c');
  const capture = await page.evaluateHandle(() => {
    let pointer: PointerEvent | undefined;
    document.addEventListener('gotpointercapture', event => { pointer = event; }, {once:true});
    return () => {
      if (!(pointer?.target instanceof Element)) throw Error('The swipe did not capture the pointer.');
      pointer.target.releasePointerCapture(pointer.pointerId);
    };
  });
  await moveTo(1);
  await page.mouse.down();
  await moveTo(2);
  await moveTo(3);
  await expect(word).toHaveText([...'cion']);
  await capture.evaluate(release => release());
  await capture.dispose();
  await moveTo(4);
  await page.mouse.up();
  await expect(word).toHaveText(['c']);
  await page.keyboard.press('Escape');
  await expect(word).toHaveCount(0);
});

test('backspace and clear during a swipe edit the visible word and cancel the pending drop', async ({page}) => {
  const {word, clear, erase, moveTo} = await rackForPointer(page);
  await page.keyboard.type('c');
  await moveTo(1);
  await page.mouse.down();
  await moveTo(2);
  await expect(word).toHaveText([...'cio']);
  await expect(erase).toBeEnabled();
  await page.keyboard.press('Backspace');
  await expect(word).toHaveText([...'ci']);
  await moveTo(3);
  await page.mouse.up();
  await expect(word).toHaveText([...'ci']);
  await clear.click();

  await moveTo(1);
  await page.mouse.down();
  await moveTo(2);
  await moveTo(3);
  await expect(word).toHaveText([...'ion']);
  await expect(clear).toBeEnabled();
  await clear.focus();
  await page.keyboard.press('Enter');
  await expect(word).toHaveCount(0);
  await page.mouse.up();
  await expect(page.locator('.ws-score-count')).toHaveText('0');
  await expect(page.locator('.ws-ledger [data-word="ion"]')).toHaveCount(0);

  await page.keyboard.type('not');
  await page.keyboard.press('Enter');
  await expect(page.locator('.ws-ledger [data-word="not"]')).toBeVisible();
});

test('a swipe held across a submitted word’s return follows the new rack order', async ({page}) => {
  const {word, tiles, moveTo} = await rackForPointer(page);
  await page.clock.install({time: new Date('2026-01-01T00:00:00Z')});
  await page.clock.pauseAt(new Date('2026-01-01T00:00:01Z'));
  await page.keyboard.type('ion');
  await page.keyboard.press('Enter');
  await expect(page.locator('.ws-compose [data-flash="valid"]')).toHaveText([...'ion']);
  await moveTo(4);
  await page.mouse.down();
  await page.clock.runFor(650);
  await expect(tiles).toHaveText([...'ioncentu']);
  await moveTo(0);
  await expect(word).toHaveText([...'ei']);
  await page.mouse.up();
  await expect(word).toHaveText([...'ei']);
});
