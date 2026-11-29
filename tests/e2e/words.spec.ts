import { submitValidWord } from './word-feedback';
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { openWordRack, readWordSave, stageWordFinds } from './word-save';

const evidence = process.env.WORDS_EVIDENCE === '1';
if (evidence) mkdirSync('docs/evidence', { recursive: true });

test('finishes a fixed rack through ordinary input and restores progress', async ({page}) => {
      await openWordRack(page, 'nsowh');
  const rack = page.getByRole('group', { name: 'Letter rack' });
  await expect(rack.getByRole('button')).toHaveCount(5);
  expect((await rack.getByRole('button').allTextContents()).join('')).toBe(
    'nsowh'
  );
  const status = page.locator('.ws-feedback');
  const tile = (letter: string) =>
    rack.getByRole('button', { name: new RegExp(': ' + letter + '$') });
  for (const letter of 'HOW') await tile(letter).click();
  await page.getByRole('button', { name: 'Submit word' }).click();
  await expect(status).toContainText('HOW found!');
  await page.keyboard.type('sho');
  await expect(status).toHaveText('Current word: SHO');
  await page.keyboard.press('Backspace');
  await expect(status).toHaveText('Current word: SH');
  await page.keyboard.type('ow');
  await page.keyboard.press('Enter');
  await expect(status).toContainText('SHOW found!');
  await page.keyboard.type('show');
  await page.keyboard.press('Enter');
  await expect(status).toContainText('already found');
  await page.getByRole('button', { name: 'Shuffle tiles' }).click();
  const shuffled = await rack.getByRole('button').allTextContents();
  await page.getByRole('button', { name: 'Hint', exact: true }).click();
  await expect(page.locator('.ws-hints')).toContainText(
    '1 letter revealed'
  );
  await page.reload();
  await expect.poll(() => readWordSave(page, 'words')).toBeTruthy();
  const {suggestions: targets} = (await readWordSave(page, 'words'))!;
  expect(targets.length).toBeGreaterThan(8);
  await expect(page.locator('.ws-ledger-title strong')).toHaveText('2 / ' + targets.length);
  expect(await rack.getByRole('button').allTextContents()).toEqual(
    shuffled
  );
  await expect(page.locator('.ws-hints')).toContainText(
    '1 letter revealed'
  );
  for (const word of targets.filter(word => !['show', 'how'].includes(word))) {
    await page.keyboard.type(word);
    await page.keyboard.press('Enter');
  }
  await expect(status).toHaveText(/Rack complete!/);
  await page.reload();
  await expect(status).toHaveText(/Rack complete!/);
  await page
    .getByRole('link', { name: 'Statistics', exact: true })
    .first()
    .click();
  await expect(page.locator('.results li')).toHaveCount(1);
  await expect(page.locator('.results li')).toContainText('Rack complete');
});
test('each physical tile moves into a word slot and submitted letters return in spelling order', async ({page}) => {
  await openWordRack(page, 'cionentu');
  const rack = page.getByRole('group', {name:'Letter rack'});
  const compose = page.getByRole('group', {name:'Current word'});
  const blanks = compose.locator('.ws-placeholder');
  const spelling = compose.locator('[data-tile]');
  const available = rack.locator('[data-tile]');
  const ids = (tiles: typeof spelling) => tiles.evaluateAll(nodes => nodes.map(node => node.getAttribute('data-tile')));
  await expect(blanks).toHaveText(Array(8).fill(''));
  const original = await ids(available);
  const chosen = [5, 2, 7, 3].map(index => original[index]);
  for (const id of chosen) await rack.locator('[data-tile="' + id + '"]').click();
  await expect(spelling).toHaveText([...'noun']);
  expect(await ids(spelling)).toEqual(chosen);
  await expect(blanks).toHaveCount(4);
  const remainder = original.filter(id => !chosen.includes(id));
  expect(await ids(available)).toEqual(remainder);
  await expect(page.locator('[data-tile]')).toHaveCount(8);

  await submitValidWord(page, 'noun', 'round', () => page.getByRole('button', {name:'Submit word'}).click());
  await expect(page.locator('.ws-ledger [data-word="noun"]')).toBeVisible();
  await expect.poll(() => ids(available)).toEqual([...chosen, ...remainder]);
  await expect(page.locator('[data-flash]')).toHaveCount(0);
  await expect(blanks).toHaveCount(8);

  await page.keyboard.type('tcn');
  const rejected = await ids(spelling);
  const remaining = await ids(available);
  const red = compose.locator('[data-tile][data-flash="invalid"][data-confirmed]');
  await Promise.all([
    expect(red).toHaveText([...'tcn']),
    page.keyboard.press('Enter'),
  ]);
  await expect(page.locator('.ws-rack [data-flash], .ws-ledger [data-flash]')).toHaveCount(0);
  await expect.poll(() => ids(available)).toEqual([...rejected, ...remaining]);
  await expect(blanks).toHaveCount(8);
  await page.reload();
  await expect.poll(() => ids(available)).toEqual([...rejected, ...remaining]);
});

for (const rack of [
  {name: 'EVIDENCE', words: ['vice', 'nice', 'dice', 'vein', 'deceive', 'device'], extras: []},
  {
    name: 'IMPROVED',
    words: [
      'move', 'provide', 'mop', 'pod', 'rip', 'rod', 'dive', 'drip', 'drop', 'mode',
      'prim', 'prom', 'rode', 'rope', 'void', 'moped', 'moved', 'mover', 'movie',
      'prime', 'viper', 'improv', 'primed', 'proved', 'improve',
    ],
    extras: ['pom', 'rive', 'rived'],
  },
]) {
  test(rack.name + ' fills familiar answers of every length and keeps expanded-dictionary finds separate', async ({page}) => {
    await openWordRack(page, rack.name.toLowerCase());
    const slots = page.getByRole('list', {name: 'Round word slots'}).getByRole('listitem');
    const count = page.locator('.ws-ledger-title strong');
    await expect(slots.first()).toBeVisible();
    const goal = await slots.count();
    expect(goal).toBeGreaterThan(rack.words.length + 8);
    const lengths = () => slots.evaluateAll(items => items.map(item => Number((item as HTMLElement).dataset.length)));
    const original = await lengths();
    expect(original).toEqual([...original].sort((a,b) => a-b));
    await page.getByRole('button', {name: 'Full screen', exact: true}).click();
    for (const word of [...rack.words,...rack.extras]) {
      await page.keyboard.type(word);
      await page.keyboard.press('Enter');
    }
    await expect(count).toHaveText(rack.words.length + ' / ' + goal);
    expect((await slots.locator('.ws-slot-word').allTextContents()).sort()).toEqual([...rack.words].sort());
    expect((await page.locator('.ws-more [data-word]').allTextContents()).sort()).toEqual(rack.extras);
    await expect(page.locator('.ws-table-top')).toContainText([...rack.words,...rack.extras].join('').length + ' pts');
    await expect(page.getByRole('button', {name:'Next round'})).toHaveCount(0);
    await page.getByRole('button', {name:'Exit full screen', exact:true}).click();
    await page.setViewportSize({width:390,height:844});
    await page.reload();
    await expect(count).toHaveText(rack.words.length + ' / ' + goal);
    expect(await lengths()).toEqual(original);
    await expect(slots.last()).toHaveAccessibleName('8 letters, open');
    await page.keyboard.type(rack.name.toLowerCase());
    await page.keyboard.press('Enter');
    await expect(slots.last()).toHaveAccessibleName(rack.name.toLowerCase());
    await expect(count).toHaveText((rack.words.length + 1) + ' / ' + goal);
    if (rack.name === 'IMPROVED') await expect(page.locator('.ws-table-top')).toContainText('134 pts');
    await expect(page.locator('.ws-actions')).toBeInViewport({ratio:1});
    if (rack.name === 'IMPROVED') {
      await page.setViewportSize({width:1366, height:768});
      await page.keyboard.type('rive');
      await expect(page.getByRole('navigation', {name:'Word lengths'})).toHaveCount(0);
      await expect(slots.first()).toBeInViewport({ratio:1});
      await expect(slots.last()).toBeInViewport({ratio:1});
      await expect(page.locator('.ws-feedback')).toBeInViewport({ratio:1});
    }
  });
}

test('a fresh casual puzzle shows the lengths of its saved target words before a hint', async ({
  page,
}) => {
  await page.goto('./#/words');
  const guide = page.getByRole('list', { name: 'Round word slots' });
  await expect(guide).toBeVisible();
  await expect(page.locator('.ws-ledger-title')).toBeVisible();

  await expect.poll(() => readWordSave(page, 'words')).toBeTruthy();
  const {suggestions} = (await readWordSave(page, 'words'))!;
  const slots = guide.getByRole('listitem');
  await expect(slots).toHaveCount(suggestions.length);
  const blanks = await slots.evaluateAll(nodes => nodes.map(node => [node.getAttribute('aria-label'), node.querySelectorAll('i').length]));
  expect(blanks).toEqual(suggestions.map(word => [word.length + ' letters, open', word.length]));
  const ledger = await page.locator('.ws-ledger').boundingBox();
  const rack = await page.locator('.ws-rack').boundingBox();
  expect(ledger!.y + ledger!.height).toBeLessThanOrEqual(rack!.y);
  await page.getByRole('button', {name:'Hint'}).click();
  const hinted = slots.locator('[data-hint]');
  await expect(hinted).toHaveText(suggestions[0][0]);

});

test('phone-size rack supports eight tiles, timed play and reduced motion', async ({
  browser,
  browserName,
  baseURL,
}) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    hasTouch: true,
    reducedMotion: 'reduce',
    colorScheme: 'dark',
    baseURL,
  });
  try {
    const page = await context.newPage();
    await page.clock.install();
    await page.goto('./#/words');
    await page.getByRole('button', { name: 'Game settings' }).tap();
    await page.getByLabel('Minimum letters').selectOption('8');
    await page.getByLabel('Clock').selectOption('timed');
    await page.getByRole('button', { name: 'Start new round' }).tap();
    const tiles = page.locator('.ws-tile');
    await expect(tiles).toHaveCount(8);
    const first = page.locator('.ws-rack [data-tile]').first();
    expect(await first.evaluate(tile => tile.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
    const id = await first.getAttribute('data-tile');
    await first.tap();
    const selected = page.locator('.ws-compose [data-tile="' + id + '"]');
    await expect(selected).toHaveAttribute('aria-pressed', 'true');
    expect(await selected.evaluate(tile => tile.getAnimations().some(animation =>
      animation.effect instanceof KeyframeEffect && animation.effect.getKeyframes().some(frame => frame.transform)
    ))).toBe(false);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth
      )
    ).toBe(true);
    if (evidence && browserName === 'chromium')
      await page.screenshot({
        path: 'docs/evidence/words-phone.png',
        fullPage: true,
        scale: 'css',
        animations: 'disabled',
      });
    const rack = page.getByRole('group', { name: 'Letter rack' });
    const playingPosition = await rack.boundingBox();
    await page.clock.fastForward(181000);
    await expect(page.locator('.ws-feedback')).toContainText('Time’s up.');
    await expect(tiles.first()).toBeDisabled();
    const finishedPosition = (await rack.boundingBox())!;
    expect(finishedPosition.width).toBe(playingPosition!.width);
    expect(finishedPosition.height).toBe(playingPosition!.height);
    expect(Math.abs(finishedPosition.y - playingPosition!.y)).toBeLessThanOrEqual(4);
    await expect(rack).toBeInViewport({ratio:1});
    await expect(page.getByRole('button', { name: 'Submit word' })).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Found words' })).toContainText('No words found this round.');
    await expect(page.getByRole('button', {name:'Next round'})).toHaveAttribute('aria-keyshortcuts', 'Enter');
    await page.keyboard.press('Enter');
    await expect(tiles.first()).toBeEnabled();
    await expect(page.locator('.ws-table-top')).toContainText('8 tiles');
  } finally {
    await context.close();
  }
});
test('desktop table and 200 percent text remain usable', async ({
  page,
  browserName,
}) => {
  await openWordRack(page, 'nsowh');
  await page.getByRole('button', { name: 'Hint', exact: true }).click();
  await page.keyboard.type('how');
  await page.keyboard.press('Enter');
  if (evidence && browserName === 'chromium')
    await page.screenshot({
      path: 'docs/evidence/words-desktop.png',
      fullPage: true,
      scale: 'css',
      animations: 'disabled',
    });
  await page.setViewportSize({ width: 680, height: 450 });
  await page.addStyleTag({
    content: 'html{font-size:200%}body{font-size:2rem}',
  });
  await page.getByRole('button', { name: 'Shuffle tiles' }).click();
  await expect(page.locator('.ws-feedback')).toHaveText('Rack shuffled.');
  const table = await page.locator('.ws-table').boundingBox();
  const ledger = await page.locator('.ws-ledger').boundingBox();
  expect(ledger!.y).toBeGreaterThanOrEqual(table!.y + table!.height);
  const controls = page.locator('.ws-actions button, .ws-hint-button');
  for (const control of await controls.all()) {
    const fits = await control.evaluate(
      (button) => button.scrollWidth <= button.clientWidth + 1
    );
    expect(fits).toBe(true);
  }
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth
    )
  ).toBe(true);
});

async function openLegacyRack(page: Page, won = false) {
  await page.goto('./');
  await expect(page.getByRole('heading', { name: 'Game room' })).toBeVisible();
  const legacy = JSON.parse(
    readFileSync(new URL('./words-v1.json', import.meta.url), 'utf8')
  );
  if (won) {
    legacy.phase = 'won';
    legacy.found = legacy.targets;
  }
  await page.evaluate(async (record) => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const q = indexedDB.open('parlor-games');
      q.onsuccess = () => resolve(q.result);
    });
    await new Promise<void>((resolve) => {
      const tx = db.transaction('saves', 'readwrite');
      tx.objectStore('saves').put({
        version: 2,
        revision: 5,
        completed: record.phase === 'won',
        game: 'words',
        runId: record.runId,
        summary: record.found.length + '/8 words',
        slot: 'words',
        state: record,
      });
      tx.oncomplete = () => resolve();
    });
    db.close();
  }, legacy);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Game room' })).toBeVisible();
  await page.goto('./#/words');
}

test('restores every discovery and the original hinted blank when a saved CONTINUE rack expands', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 600 });
  await openLegacyRack(page);
  const guide = page.getByRole('list', { name: 'Round word slots' });
  await expect(guide.locator('[data-word]')).toHaveCount(7);
  const saved = (await readWordSave(page,'words'))!;
  const goal = saved.suggestions.length;
  expect(goal).toBeGreaterThan(8);
  await expect(page.locator('.ws-ledger-title strong')).toHaveText('7 / ' + goal);
  expect((await guide.locator('[data-word]').allTextContents()).sort()).toEqual(['coin', 'cone', 'continue', 'cute', 'tone', 'tune', 'unit']);
  const bonuses = page.locator('.ws-more [data-word]');
  await expect(bonuses).toHaveCount(0);
  await expect(guide.locator('li:not([data-word])')).toHaveCount(goal - 7);
  const hinted = guide.getByRole('listitem', {name: '3 letters, starts with N'});
  await expect(hinted.locator('i')).toHaveCount(3);
  for (const [width, height] of [
    [320, 568],
    [360, 600],
    [390, 650],
    [667, 375],
  ]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => document.fonts.ready);
    for (const selector of [
      '.ws-rack',
      '.ws-actions',
      '.ws-hint-button',
    ]) {
      for (const rect of await page.locator(selector).evaluateAll((els) =>
        els.map((el) => ({
          top: el.getBoundingClientRect().top,
          bottom: el.getBoundingClientRect().bottom,
        }))
      )) {
        expect(rect.top).toBeGreaterThanOrEqual(0);
        expect(rect.bottom).toBeLessThanOrEqual(height);
      }
    }
    const actions = await page
      .locator('.ws-actions button')
      .evaluateAll((a) =>
        a.map((e) => Math.round(e.getBoundingClientRect().top))
      );
    expect(new Set(actions).size).toBe(1);
    const shuffle = page.getByRole('button', {name:'Shuffle tiles'});
    const labelLines = await shuffle.evaluate(button => {
      const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        if (walker.currentNode.textContent?.trim() !== 'Shuffle') continue;
        const label = document.createRange();
        label.selectNodeContents(walker.currentNode);
        return label.getClientRects().length;
      }
      return 0;
    });
    expect(labelLines).toBeLessThanOrEqual(1);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  }
  await stageWordFinds(page, 'words', saved.suggestions.filter(word => word !== 'not'));
  await expect(guide.locator('[data-word]')).toHaveCount(goal - 1);
  await page.keyboard.type('continue');
  await page.keyboard.press('Enter');
  await expect(page.locator('.ws-feedback')).toContainText('already found');
  await page.keyboard.type('noetic');
  await page.keyboard.press('Enter');
  await expect(bonuses).toHaveText('noetic');
  await page.keyboard.type('not');
  await page.keyboard.press('Enter');
  await expect(page.locator('.ws-feedback')).toContainText('Rack complete!');
  await expect(page.getByRole('button', {name:'Keep finding words'})).toHaveCount(0);
  await page.reload();
  await expect(guide.locator('[data-word]')).toHaveCount(goal);
  await expect(bonuses).toHaveText('noetic');
  await page.goto('./#/stats');
  await expect(page.locator('.results li')).toHaveCount(1);
});

test('an earlier win with open round words can still be played from the keyboard', async ({page}) => {
  await openLegacyRack(page, true);
  const keep = page.getByRole('button', {name:'Keep finding words'});
  await expect(keep).toBeVisible();
  await keep.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('group', {name:'Current word'})).toBeVisible();
  await page.keyboard.type('ice');
  await submitValidWord(page, 'ice', 'round');
  await expect(page.getByRole('region', {name:'Bonus word'})).toHaveCount(0);
  await expect(page.getByRole('button', {name:'Play bonus word'})).toBeVisible();
});

test('swipe a word, retrace a letter, and recover immediately from rejected input', async ({
  page,
  browserName,
  context,
}) => {
  await page.setViewportSize({ width: 360, height: 600 });
  await openWordRack(page, 'cionentu');
  const tiles = page.locator('.ws-tile');
  await expect(tiles).toHaveCount(8);
  const coords = await tiles.evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    })
  );
  const moves = [1, 2, 3, 2, 3].map((i) => coords[i]);
  if (browserName === 'chromium') {
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setTouchEmulationEnabled', {
      enabled: true,
      maxTouchPoints: 1,
    });
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [moves[0]],
    });
    for (const point of moves.slice(1))
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [point],
      });
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchEnd',
      touchPoints: [],
    });
  } else {
    await page.mouse.move(moves[0].x, moves[0].y);
    await page.mouse.down();
    for (const p of moves.slice(1))
      await page.mouse.move(p.x, p.y, { steps: 3 });
    await page.mouse.up();
  }
  await expect(page.locator('.ws-feedback')).toContainText('ION found!');
  await expect(page.locator('.ws-picked')).toHaveCount(0);
  await expect(page.locator('.ws-rack [data-tile]')).toHaveText([...'ioncentu']);
  await page.keyboard.type('con');
  await page.keyboard.press('Enter');
  await expect(page.locator('.ws-feedback')).toContainText('CON found!');
  await page.keyboard.type('cnu');
  await page.keyboard.press('Enter');
  await expect(page.locator('.ws-feedback')).toContainText('dictionary');
  await page.keyboard.type('x');
  await expect(page.locator('.ws-feedback')).toContainText('No available X');
  await page.keyboard.type('cone');
  await page.getByRole('button', { name: 'Erase last letter' }).click();
  await expect(page.locator('.ws-ledger [data-word="con"]')).toHaveAttribute('data-flash', 'duplicate');
  await expect(page.locator('.ws-compose [data-flash="duplicate"]')).toHaveText([...'con']);
  await page.keyboard.type('e');
  await expect(page.locator('.ws-ledger [data-flash], .ws-compose [data-flash]')).toHaveCount(0);
  await page.keyboard.press('Enter');
  await expect(page.locator('.ws-feedback')).toContainText('CONE found!');
  await page.keyboard.type('coin');
  await page.getByRole('button', { name: 'Clear word' }).click();
  await expect(page.locator('.ws-picked')).toHaveCount(0);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

test('a long phone board can jump to a length and reveal the latest word without moving the rack', async ({page}) => {
  await page.setViewportSize({width:390, height:844});
  await openWordRack(page, 'personal');
  const board = page.getByRole('list', {name:'Round word slots'});
  const rack = page.getByRole('group', {name:'Letter rack'});
  const jumps = page.getByRole('navigation', {name:'Word lengths'});
  await expect(board.getByRole('listitem').first()).toBeVisible();
  expect(await board.getByRole('listitem').count()).toBeGreaterThan(120);
  await page.evaluate(() => document.fonts.ready);
  const rackBefore = (await rack.boundingBox())!;
  await jumps.getByRole('button', {name:'Jump to 8-letter words'}).click();
  await expect(board.locator('[data-group="8"] li').first()).toBeInViewport({ratio:1});
  await jumps.getByRole('button', {name:'Jump to 3-letter words'}).click();
  await expect.poll(() => board.evaluate(el => el.scrollTop)).toBe(0);
  await page.keyboard.type('personal');
  await page.keyboard.press('Enter');
  await expect(board.getByRole('listitem', {name:'personal', exact:true})).toBeInViewport({ratio:1});
  await expect.poll(() => board.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
  expect((await rack.boundingBox())!.y).toBeCloseTo(rackBefore.y, 0);
  await expect(page.getByRole('button', {name:'Submit word'})).toBeInViewport({ratio:1});
  expect(await page.evaluate(() => scrollY)).toBe(0);
});
