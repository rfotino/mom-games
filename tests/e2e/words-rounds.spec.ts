import { expectRoundPriority, submitValidWord } from './word-feedback';
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { openWordRack, readWordSave, stageWordFinds } from './word-save';

const lexicon = JSON.parse(
  readFileSync(
    new URL('../../src/games/words/lexicon.json', import.meta.url),
    'utf8'
  )
) as { target: string; extra: string };

const dictionary = (lexicon.target + ' ' + lexicon.extra).split(' ');
const signature = (word: string) => [...word].sort().join('');
function solveRack(rack: string, words = dictionary) {
  return words.filter((word) => {
    let remaining = rack;
    for (const letter of word) {
      if (!remaining.includes(letter)) return false;
      remaining = remaining.replace(letter, '');
    }
    return true;
  });
}

const targetWords = lexicon.target.split(' ');
const continueTargets = solveRack('continue', targetWords);

async function enter(page: Page, word: string) {
  await page.keyboard.type(word);
  await page.keyboard.press('Enter');
}
async function discover(page: Page, word: string) {
  await enter(page, word);
  await expect(page.locator('[data-word="' + word + '"]')).toHaveText(word);
}
async function visibleRack(page: Page) {
  return (await page.locator('.ws-tile').allTextContents()).join('');
}
async function records(page: Page) {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open('parlor-games');
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    try {
      return await new Promise<
        { id: string; at: number; value: number; bonusPoints?: number }[]
      >((resolve, reject) => {
        const query = db.transaction('results').objectStore('results').getAll();
        query.onsuccess = () => resolve(query.result);
        query.onerror = () => reject(query.error);
      });
    } finally {
      db.close();
    }
  });
}

test('a casual player can deal the next rack after finding most of its words and carry the settings forward', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('./#/words');
  const settingsButton = page.getByRole('button', { name: 'Game settings' });
  await expect(settingsButton.locator('svg')).toBeVisible();
  await settingsButton.click();
  await page.getByLabel('Minimum letters').selectOption('7');
  await page.getByLabel('Maximum letters').selectOption('7');
  await page.getByLabel('Clock').selectOption('timed');
  await page.getByRole('button', { name: 'Start new round' }).click();
  const tiles = page.locator('.ws-tile');
  await expect(tiles).toHaveCount(7);
  const rack = await visibleRack(page);
  await expect.poll(async () => (await readWordSave(page, 'words'))?.rack).toBe(signature(rack));
  const words = (await readWordSave(page, 'words'))!.suggestions;
  const next = page.getByRole('button', { name: 'Next round' });
  const unlock = Math.max(1, Math.min(words.length - 2, Math.ceil(words.length * 0.75)));
  await stageWordFinds(page,'words',words.slice(0, unlock - 1));
  await expect(page.locator('.ws-ledger-title strong')).toHaveText((unlock - 1) + ' / ' + words.length);
  await expect(next).toHaveCount(0);
  await discover(page, words[unlock - 1]);
  await expect(next).toBeInViewport();
  await expect(
    page.getByRole('button', { name: 'Play bonus word' })
  ).toHaveCount(0);
  await expect(page.locator('button[aria-keyshortcuts="Enter"]')).toHaveCount(0);
  await page.keyboard.press('Enter');
  await expect(next).toBeVisible();
  await discover(page, words[unlock]);
  await expect(page.locator('.ws-ledger-title strong')).toHaveText((unlock + 1) + ' / ' + words.length);
  await next.click();
  await expect(page.locator('.ws-ledger-title strong')).toHaveText(/^0 \/ [1-9]\d*$/);
  await expect(page.locator('.ws-table-top')).toHaveText(
    /7 tiles.*[23]:\d\d/
  );
  expect(signature(await visibleRack(page))).not.toBe(signature(rack));
  expect(await records(page)).toHaveLength(0);
});

test('resumes a rack, finishes it, restores its bonus and credits one historical win offline', async ({
  page,
  context,
  browserName,
}) => {
  await page.setViewportSize({ width: 360, height: 600 });
  await openWordRack(page, 'nsowh');
  const tiles = page.locator('.ws-tile');
  await expect(tiles).toHaveCount(5);
  const original = await visibleRack(page);
  const words = solveRack(original,targetWords);
  const first = words.length - 2;
  for (const word of words.slice(0, first)) await discover(page, word);
  const lastWord = words[first - 1];
  await expect.poll(() => visibleRack(page)).toMatch(new RegExp('^' + lastWord));
  const reordered = await visibleRack(page);
  const normal = page.getByRole('button', {name:'Next round'});
  await expect(normal).toBeInViewport();
  await page.reload();
  await expect(page.locator('.ws-ledger-title strong')).toHaveText(first + ' / ' + words.length);
  expect(await visibleRack(page)).toBe(reordered);
  const extra = 'soh';
  await page.keyboard.type(extra);
  await submitValidWord(page, extra, 'extra');
  for (const word of words.slice(first, -1)) {
    await page.keyboard.type(word);
    await submitValidWord(page, word, 'round');
  }
  const last = words.at(-1)!;
  await page.keyboard.type(last);
  await submitValidWord(page, last, 'round', () => page.keyboard.down('Enter'));
  const mainPoints = words.reduce((points, word) => points + word.length, extra.length);
  await expect
    .poll(async () => (await records(page)).map((r) => r.value))
    .toEqual([mainPoints]);
  const [entry] = await records(page);
  await expectRoundPriority(page, 'bonus');
  const keep = page.getByRole('button', { name: 'Keep finding words' });
  await expect(keep).toHaveCount(0);
  await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  await expect(page.getByRole('heading', {name:'Rack complete!'})).toBeVisible();
  await page.keyboard.press('Enter');
  const ledger = page.getByRole('region', { name: 'Bonus word' });
  await expect(ledger).toContainText('Any 5-letter word earns 5 bonus points.');
  await expect(ledger).toBeInViewport({ ratio: 1 });
  const scrambled = await visibleRack(page);
  expect(signature(scrambled)).not.toBe(signature(original));
  const answers = solveRack(scrambled).filter(
    (w) => w.length === scrambled.length
  );
  expect(answers).not.toContain(scrambled);
  await enter(page, scrambled);
  await expect(page.locator('.ws-feedback')).toContainText('dictionary');
  const answer = answers.at(-1)!;
  await page.keyboard.type(answer.slice(0, 2));
  await expect(
    page.getByRole('button', { name: 'Submit word' })
  ).toBeDisabled();
  await page.getByRole('button', {name:'Back to main rack'}).click();
  await expect(page.locator('.ws-ledger [data-word]')).toHaveCount(words.length + 1);
  await expect(keep).toHaveCount(0);
  await expectRoundPriority(page, 'bonus');
  await expect(page.getByRole('button', {name:'Resume bonus'})).toBeVisible();
  await page.keyboard.press('Enter');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect(page.locator('.ws-picked')).toHaveCount(2);
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('.ws-picked')).toHaveCount(2);
  await expect(page.locator('.ws-compose .ws-picked')).toHaveText([...answer.slice(0, 2)]);
  let remaining = scrambled;
  for (const letter of answer.slice(0, 2)) remaining = remaining.replace(letter, '');
  await expect(page.locator('.ws-rack .ws-tile')).toHaveText([...remaining]);
  if (browserName === 'chromium' && process.env.WORD_ROUNDS_EVIDENCE === '1')
    await page.screenshot({
      path: 'artifacts/word-rounds/bonus-phone.png',
      scale: 'css',
    });
  await page.keyboard.type(answer.slice(2));
  await submitValidWord(page, answer, 'bonus');
  await expect(ledger).toContainText('Bonus solved');
  await expectRoundPriority(page, 'next');
  await expect(ledger.locator('.ws-bonus-total strong')).toHaveText(
    mainPoints + answer.length + ' points'
  );
  await expect
    .poll(() => records(page))
    .toEqual([
      expect.objectContaining({
        id: entry.id,
        at: entry.at,
        value: mainPoints + answer.length,
        bonusPoints: answer.length,
      }),
    ]);
  await page.reload();
  await expect(ledger).toContainText('Bonus solved');
  expect(await visibleRack(page)).toBe(answer);
  await expect(tiles.first()).toBeDisabled();
  await expect(keep).toHaveCount(0);
  await expect(ledger.getByRole('button', {name:'Back to main rack'})).toHaveCount(0);
  await expect(page.locator('.ws-ledger [data-word]')).toHaveCount(words.length + 1);
  await expect(
    page.getByRole('button', { name: /play bonus|resume bonus/i })
  ).toHaveCount(0);
  const rules = page.getByRole('button', {name:'Rules', exact:true});
  await rules.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', {name:'Rules'});
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(ledger).toContainText('Bonus solved');
  await ledger.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.ws-ledger-title strong')).toHaveText(/^0 \/ [1-9]\d*$/);
  expect(signature(await visibleRack(page))).not.toBe(signature(original));
  await page.goto('./#/stats');
  await expect(page.locator('.results li')).toHaveCount(1);
  await expect(page.locator('.results li')).toContainText('bonus');
});

async function finishRack(page: Page, memoryOnly = false) {
  if (memoryOnly) await page.goto('./#/words');
  else await openWordRack(page, 'cionentu');
  await expect(page.locator('.ws-tile').first()).toBeVisible();
  const targets = memoryOnly ? solveRack(await visibleRack(page), targetWords) : continueTargets;
  const finalWord = memoryOnly ? targets[targets.length-1] : 'not';
  const earlier = targets.filter(word => word !== finalWord);
  if (memoryOnly) {
    for (const word of earlier) await enter(page, word);
  } else {
    await expect.poll(() => readWordSave(page,'words')).toBeTruthy();
    await stageWordFinds(page,'words',earlier);
  }
  await expect(page.locator('.ws-ledger-title strong')).toHaveText(earlier.length + ' / ' + targets.length);
  await page.evaluate(() => document.fonts.ready);
  const rackPosition = await page.locator('.ws-rack').boundingBox();
  await discover(page, finalWord);
  await expect(page.getByRole('heading', {name:'Rack complete!'})).toBeVisible();
  return rackPosition;
}

test('the eight-tile bonus keeps its controls and reward visible on a 320×568 phone', async ({
  page,
  browserName,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  const rackPosition = await finishRack(page);
  const rack = page.getByRole('group', { name: 'Letter rack' });
  expect(await rack.boundingBox()).toEqual(rackPosition);
  await expect(page.locator('.ws-winning-word')).toHaveText('not');
  const bonus = page.getByRole('button', { name: 'Play bonus word' });
  const discoveries = page.locator('.ws-ledger [data-word]');
  const keep = page.getByRole('button', { name: 'Keep finding words' });
  await expect(keep).toHaveCount(0);
  await expect(discoveries).toHaveCount(continueTargets.length);
  await expect(page.locator('[data-word="not"]')).toHaveText('not');
  await expect(page.getByRole('group', { name: 'Current word' })).toHaveCount(
    0
  );
  await expect(page.getByRole('button', { name: 'Submit word' })).toHaveCount(
    0
  );
  for (const [width, height] of [
    [360, 600],
    [320, 568],
  ]) {
    await page.setViewportSize({ width, height });
    await expect(page.locator('.ws-feedback')).toHaveText(
      'Rack complete!'
    );
    for (const element of [
      page.locator('.ws-rack'),
      page.getByRole('button', { name: 'Next round' }),
      bonus,
      page.locator('.ws-ledger-title'),
    ])
      await expect(element).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    if (browserName === 'chromium' && process.env.WORD_ROUNDS_EVIDENCE === '1')
      await page.screenshot({
        path: 'artifacts/word-rounds/goal-' + width + '.png',
        scale: 'css',
      });
  }
  await bonus.click();
  expect(await rack.boundingBox()).toEqual(rackPosition);
  const reward = page.getByRole('region', { name: 'Bonus word' });
  for (const element of [
    rack,
    reward,
    page.getByRole('button', {name:'Back to main rack'}),
    page.getByRole('button', { name: 'Submit word' }),
  ])
    await expect(element).toBeInViewport({ ratio: 1 });
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth <= innerWidth &&
        window.scrollY === 0
    )
  ).toBe(true);
  await expect(discoveries).toHaveCount(continueTargets.length);
  const scramble = await visibleRack(page);
  const answer = solveRack(scramble).find((word) => word.length === 8)!;
  await page.keyboard.type(answer.slice(0, 2));
  if (browserName === 'chromium' && process.env.WORD_ROUNDS_EVIDENCE === '1')
    await page.screenshot({
      path: 'artifacts/word-rounds/bonus-eight-phone.png',
      scale: 'css',
    });
  await enter(page, answer.slice(2));
  await expect(reward).toContainText('Bonus solved');
  expect(await visibleRack(page)).toBe(answer);
  await expect(reward.getByRole('button', { name: 'Next round' })).toBeInViewport();
  await expect.poll(() => rack.getByRole('button').evaluateAll(buttons =>
    new Set(buttons.map(button => Math.round(button.getBoundingClientRect().top))).size
  )).toBe(1);
  await expect(discoveries).toHaveCount(continueTargets.length);
  await expect(keep).toHaveCount(0);
  expect(await records(page)).toHaveLength(1);
});

test('the short phone shows storage disclosure and playable controls while preserving the completed word board', async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(window, 'indexedDB', {
      get() { throw new Error('Storage unavailable'); },
    })
  );
  await page.setViewportSize({ width: 320, height: 568 });
  await finishRack(page, true);
  const alert = page.getByRole('alert');
  await expect(alert).toContainText('Progress is available in this tab only');
  const keep = page.getByRole('button', { name: 'Keep finding words' });
  const bonus = page.getByRole('button', { name: 'Play bonus word' });
  const discoveries = await page.locator('.ws-ledger [data-word]').all();
  expect(discoveries).toHaveLength(solveRack(await visibleRack(page), targetWords).length);
  for (const [width, height] of [[360, 600], [320, 568]]) {
    await page.setViewportSize({ width, height });
    await expect(keep).toHaveCount(0);
    for (const element of [alert, page.getByRole('button', {name:'Next round'}), bonus]) {
      await expect(element).toBeInViewport({ ratio: 1 });
    }
    expect(await page.evaluate(() => scrollY)).toBe(0);
  }
  await bonus.click();
  for (const element of [
    alert,
    page.getByRole('button', {name:'Back to main rack'}),
    page.getByRole('region', { name: 'Bonus word' }),
    page.getByRole('button', { name: 'Submit word' }),
  ]) {
    await expect(element).toBeInViewport({ ratio: 1 });
  }
  expect(await page.evaluate(() => scrollY)).toBe(0);
});

test('full-screen Word Scramble scales the letter rack and keeps a compact answer list and keeps the solved bonus and Next round in view', async ({ page }) => {
  await page.setViewportSize({width: 1920, height: 1080});
  await openWordRack(page, 'cionentu');
  await expect(page.locator('.ws-tile')).toHaveCount(8);
  await discover(page, 'once');
  const tile = page.locator('.ws-tile').first();
  const slot = page.locator('.ws-discoveries li').first();
  const regularTile = (await tile.boundingBox())!;

  await page.getByRole('button', {name: 'Full screen', exact: true}).click();
  await expect(page.locator('.game-fullscreen')).toBeVisible();
  await expect(page.locator('[data-word="once"]')).toBeVisible();
  const highResolution = await page.evaluate(() => innerHeight >= 1000);
  expect((await tile.boundingBox())!.width).toBeGreaterThan(regularTile.width * (highResolution ? 1.6 : 1.25));
  expect((await slot.boundingBox())!.height).toBeLessThan(44);
  expect(await page.locator('.ws-slot-word').first().evaluate(el => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(13);
  const ledger = (await page.locator('.ws-ledger').boundingBox())!;
  expect(ledger.y + ledger.height).toBeLessThan((await tile.boundingBox())!.y);
  for (const word of continueTargets.filter(word => word !== 'once')) await enter(page, word);
  await page.getByRole('button', {name: 'Play bonus word'}).click();
  const rack = await visibleRack(page);
  const solution = solveRack(rack).find(word => word.length === rack.length)!;
  await enter(page, solution);
  const result = page.getByRole('heading', {name: 'Bonus solved!'});
  await expect(result).toBeInViewport({ratio: 1});
  expect(await result.evaluate(el => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThan(42);
  await expect(page.getByRole('button', {name: 'Next round'})).toBeInViewport({ratio: 1});
  await page.getByRole('button', {name: 'Exit full screen', exact: true}).click();
  await expect(page.locator('.game-fullscreen')).toHaveCount(0);
  await expect(result).toBeVisible();
  expect(await visibleRack(page)).toBe(solution);
});

test('in-window full-screen keeps all eight letters, slots and primary actions visible when a phone rotates', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(document, 'fullscreenEnabled', {value: false}));
  await page.setViewportSize({width: 320, height: 568});
  await openWordRack(page, 'cionentu');
  await expect(page.locator('.ws-tile')).toHaveCount(8);
  const regular = (await page.locator('.ws-tile').first().boundingBox())!;
  await page.getByRole('button', {name: 'Full screen', exact: true}).click();
  await expect(page.locator('.game-fullscreen')).toBeVisible();
  expect((await page.locator('.ws-tile').first().boundingBox())!.width).toBeGreaterThan(regular.width + 5);
  for (const [width, height] of [[320,568], [390,844], [667,375]]) {
    await page.setViewportSize({width, height});
    await expect(page.locator('.ws-rack')).toBeInViewport({ratio: 1});
    await expect(page.locator('.ws-ledger-title')).toBeInViewport({ratio: 1});
    await expect(page.getByRole('button',{name:'Submit word'})).toBeInViewport({ratio: 1});
    await expect(page.getByRole('button',{name:'Exit full screen',exact:true})).toBeInViewport({ratio: 1});
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
  for (const word of continueTargets) await enter(page, word);
  await page.getByRole('button', {name: 'Play bonus word'}).click();
  const rack = await visibleRack(page);
  await enter(page, solveRack(rack).find(word => word.length === rack.length)!);
  await expect(page.locator('[data-bonus-solved]')).toBeVisible();
  for (const [width, height] of [[320,568], [525,800]]) {
    await page.setViewportSize({width, height});
    await expect(page.locator('.ws-rack')).toBeInViewport({ratio: 1});
    const tops = await page.locator('.ws-rack .ws-tile').evaluateAll(tiles => tiles.map(tile => (tile as HTMLElement).offsetTop));
    expect(new Set(tops).size).toBe(1);
    await expect(page.getByRole('button', {name: 'Next round'})).toBeInViewport({ratio: 1});
  }
});

test('casual filters preview the whole rack pool and deal within the chosen limits after reload', async ({page}) => {
  await page.goto('./#/words');
  const open = page.getByRole('button', {name: 'Game settings'});
  const dialog = page.getByRole('dialog', {name: 'Game settings'});
  const min = dialog.getByLabel('Minimum letters');
  const max = dialog.getByLabel('Maximum letters');
  const cap = dialog.getByLabel('Maximum total words');
  const deal = dialog.getByRole('button', {name: 'Start new round'});
  await page.locator('.ws-tile').first().click();
  await open.click();
  await expect(min).toHaveValue('6');
  await expect(max).toHaveValue('8');
  await expect(cap).toHaveValue('60');
  await expect(dialog).toContainText('551 matching racks');
  expect(await cap.evaluate((select: HTMLSelectElement) => Array.from(select.options, option => Number(option.value))))
    .toEqual(Array.from({length:28}, (_, i) => 10 * (i+1)));
  await min.selectOption('8');
  await cap.selectOption('10');
  await expect(dialog).toContainText('No matching racks');
  await expect(deal).toBeDisabled();
  await dialog.getByRole('button', {name:'Cancel'}).click();
  await expect(page.locator('.ws-tile[aria-pressed="true"]')).toHaveCount(1);
  await open.click();
  await expect(cap).toHaveValue('60');
  await min.selectOption('8');
  await max.selectOption('6');
  await expect(min).toHaveValue('6');
  await cap.selectOption('10');
  await expect(dialog).toContainText('2 matching racks');
  await deal.click();
  await expect.poll(async () => (await readWordSave(page,'words'))?.maxWords).toBe(10);
  const first = (await readWordSave(page,'words'))!;
  expect(first.size).toBe(6);
  expect(first.accepted.length).toBeLessThanOrEqual(10);
  await discover(page,first.suggestions[0]);
  await page.reload();
  await expect(page.locator('.ws-ledger [data-word]')).toHaveCount(1);
  const next = page.getByRole('button', {name:'New round',exact:true});
  await next.click();
  await expect.poll(async () => (await readWordSave(page,'words'))?.rack).not.toBe(first.rack);
  const second = (await readWordSave(page,'words'))!;
  expect([second.minSize,second.maxSize,second.maxWords]).toEqual([6,6,10]);
  expect(second.size).toBe(6);
  expect(second.accepted.length).toBeLessThanOrEqual(10);
  await next.click();
  await expect.poll(async () => (await readWordSave(page,'words'))?.rack).toBe(first.rack);

  await page.setViewportSize({width:680, height:450});
  await open.click();
  await page.addStyleTag({content:'html{font-size:200%}body{font-size:2rem}'});
  const layout = await dialog.evaluate(el => ({
    formFits: el.scrollWidth <= el.clientWidth + 1,
    labelsFit: Array.from(el.querySelectorAll('label')).every(label => {
      const text = document.createRange();
      text.selectNodeContents(label.firstChild!);
      return text.getBoundingClientRect().right <= label.getBoundingClientRect().right + 1;
    }),
  }));
  expect(layout).toEqual({formFits:true, labelsFit:true});
  await cap.selectOption('20');
  await expect(dialog).toContainText('66 matching racks');
  await dialog.getByRole('button', {name: 'Cancel'}).click();
});
