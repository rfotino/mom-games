import { expect, test, type Page } from '@playwright/test';
import { cardName } from '../../src/shared/cards';
import { collect, names, newMatch, pass, play, restored, type Match, type Trick } from '../../src/games/hearts/rules';
import { lastScoringTrick, nextFixtureCard } from '../fixtures/hearts-finish';

test.use({ viewport: { width: 360, height: 600 }, hasTouch: true });

async function stage(page: Page, state: Match, speed: 'normal' | 'instant') {
  await page.goto('./');
  await expect(page.getByRole('heading', { name: 'Game room' })).toBeVisible();
  await page.evaluate(async ({ state, speed }) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('parlor-games');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const tx = db.transaction(['saves', 'preferences'], 'readwrite');
    tx.objectStore('saves').put({
      version: 2, game: 'hearts', slot: 'hearts', revision: 1, runId: state.runId,
      state, completed: false, summary: 'Late Hearts hand',
    });
    tx.objectStore('preferences').put({ id: 'settings', value: { speed, muted: true } });
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
    db.close();
  }, { state, speed });
  await page.reload();
  await page.locator('a.game-card[href="#/hearts"]').click();
}

async function snapshot(page: Page): Promise<{ state: Match; speed: string; results: number }> {
  return page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('parlor-games');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const tx = db.transaction(['saves', 'preferences', 'results']);
    const save = tx.objectStore('saves').get('hearts');
    const pref = tx.objectStore('preferences').get('settings');
    const results = tx.objectStore('results').count();
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
    db.close();
    return { state: save.result.state, speed: pref.result.value.speed, results: results.result };
  });
}

async function reviewFinalTrick(page: Page, trick: Trick) {
  await expect(page.locator('.ht-arena .ht-played')).toHaveCount(0);
  await page.getByRole('button', { name: 'Review last trick' }).click();
  const review = page.getByRole('dialog', { name: 'Trick 13 of 13' });
  await expect(review.getByRole('img')).toHaveCount(4);
  for (const { card } of trick.plays) {
    await expect(review.getByRole('img', { name: cardName(card), exact: true })).toBeVisible();
  }
  await expect(review.locator('.ht-review-winner')).toContainText(names[trick.winner]);
  await review.getByRole('button', { name: 'Back to hand' }).click();
  await expect(page.locator('.ht-arena .ht-played')).toHaveCount(0);
}

async function phoneBounds(page: Page) {
  return page.evaluate(() => {
    const selectors = ['.ht-hand button', '.ht-player-bar button'];
    const bounds = selectors.flatMap(selector => Array.from(document.querySelectorAll(selector))
      .map(node => node.getBoundingClientRect()));
    return bounds.length > 1 && bounds.every(b => b.height > 0 && b.left >= 0 && b.top >= 0 &&
      b.right <= innerWidth + 1 && b.bottom <= innerHeight + 1) && scrollY === 0 &&
      document.documentElement.scrollWidth <= innerWidth;
  });
}

test('Finish hand appears at the last scoring trick, deals every remaining card visibly, and stops at scores', async ({ page }, info) => {
  const { before, card, captured } = lastScoringTrick();
  await stage(page, before, 'normal');
  const finish = page.getByRole('button', { name: 'Finish hand', exact: true });
  await expect(page.locator('.ht-status')).toContainText('Your turn');
  await expect(finish).toBeHidden();
  await page.locator('.ht-hand').getByRole('button', { name: cardName(card), exact: true }).tap();
  await expect(finish).toBeVisible();
  expect(await phoneBounds(page)).toBe(true);
  await page.screenshot({ path: info.outputPath('hearts-finish-available.png') });

  const table = await page.locator('.ht-arena').elementHandle();
  const frames = await page.evaluateHandle(() => {
    const seen: Record<string, { time: number; cards: number }> = {};
    const sample = () => {
      const cards = document.querySelectorAll<HTMLElement>('.ht-played');
      for (const card of cards) {
        const bounds = card.getBoundingClientRect();
        if (bounds.right <= 0 || bounds.left >= innerWidth || bounds.bottom <= 0 || bounds.top >= innerHeight) continue;
        const label = card.getAttribute('aria-label')!;
        if (!(label in seen)) seen[label] = { time: performance.now(), cards: cards.length };
      }
      if (!document.querySelector('.ht-result')) requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
    return seen;
  });
  await finish.tap();
  await expect(page.locator('.ht-status')).toContainText('Finishing hand');
  await expect(page.locator('.ht-game')).toHaveAttribute('data-speed', 'fast');
  await expect(page.locator('.ht-hand button:enabled')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Deal next hand' })).toBeVisible({ timeout: 18000 });
  const { state, speed, results } = await snapshot(page);
  expect(restored(state)).toBe(true);
  expect(state.phase).toBe('hand');
  expect(state.hand).toBe(before.hand);
  expect(state.history.slice(0, 7)).toEqual(captured.history);
  expect(state.history).toHaveLength(13);
  expect(await table!.evaluate(node => node.isConnected)).toBe(true);
  await reviewFinalTrick(page, state.history[12]);
  await expect(page.locator('.ht-result table')).toBeInViewport();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(state.points).toEqual(captured.points);
  expect(state.scores).toEqual(captured.points);
  expect(results).toBe(0);
  expect(speed).toBe('normal');
  await expect(page.locator('.ht-game')).toHaveAttribute('data-speed', 'normal');

  const visible = await frames.jsonValue();
  const intervals: number[] = [];
  for (const trick of state.history.slice(7)) {
    expect(trick.points).toBe(0);
    const timings = trick.plays.map(p => visible[names[p.seat] + ' played ' + cardName(p.card)]?.time);
    expect(timings.every(time => typeof time === 'number')).toBe(true);
    for (let i = 1; i < timings.length; i++) intervals.push(timings[i] - timings[i - 1]);
  }
  const median = intervals.sort((a, b) => a - b)[Math.floor(intervals.length / 2)];
  expect(median).toBeGreaterThan(40);
  expect(median).toBeLessThan(350);
  console.info(info.project.name, 'six point-free tricks, all 24 cards painted; median ms/card', Math.round(median));
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Hand 1 complete' })).toBeVisible();
  await expect(finish).toBeHidden();
  const oldNorth = await page.locator('.ht-arena .ht-north').elementHandle();
  await page.getByRole('button', {name:'Deal next hand'}).press('Enter');
  await expect(page.locator('.ht-pass-address')).toContainText('To Mira');
  await expect(page.locator('.ht-hand button').first()).toBeFocused();
  expect(await oldNorth!.evaluate(node => node.isConnected)).toBe(true);
});

test('instant speed still shows the fast run, reloading returns control, and finishing a match records one result', async ({ page, context }, info) => {
  await page.setViewportSize({ width: 667, height: 375 });
  const { captured } = lastScoringTrick();
  const scores = [48, 90, 86, 73];
  await stage(page, { ...captured, scores }, 'instant');
  const finish = page.getByRole('button', { name: 'Finish hand', exact: true });
  const hand = page.locator('.ht-hand button');
  const status = page.locator('.ht-status');
  await expect(status).toContainText('Your turn');
  await expect(page.locator('.ht-game')).toHaveAttribute('data-speed', 'instant');
  expect(await phoneBounds(page)).toBe(true);
  await page.screenshot({ path: info.outputPath('hearts-finish-landscape.png') });
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await context.setOffline(true);
  const originalSize = await hand.count();
  await finish.tap();
  await expect(status).toContainText('Finishing hand');
  await expect(page.locator('.ht-game')).toHaveAttribute('data-speed', 'fast');
  const cardMotion = () => page.evaluate(() => {
    const card = document.querySelector('.ht-played');
    if (!card) return null;
    const css = getComputedStyle(card);
    return css.animationName !== 'none' && parseFloat(css.animationDuration) >= .05;
  });
  await expect.poll(cardMotion).toBe(true);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect.poll(cardMotion).toBe(false);
  await expect.poll(async () => (await snapshot(page)).state.hands[0].length).toBeLessThan(originalSize);
  const partial = (await snapshot(page)).state;
  await page.reload();
  await expect(status).toContainText('Your turn');
  await expect(hand.first()).toBeVisible();
  await expect(page.locator('.ht-game')).toHaveAttribute('data-speed', 'instant');
  const resumed = (await snapshot(page)).state;
  expect(resumed.history.slice(0, partial.history.length)).toEqual(partial.history);
  expect(resumed.hands[0]).toEqual(partial.hands[0]);
  expect(resumed.points).toEqual(captured.points);

  await finish.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'You win the match' })).toBeVisible({ timeout: 18000 });
  const end = await snapshot(page);
  expect(end.state.phase).toBe('over');
  expect(restored(end.state)).toBe(true);
  expect(end.state.history).toHaveLength(13);
  expect(end.state.points).toEqual(captured.points);
  expect(end.state.scores).toEqual(scores.map((n, i) => n + captured.points[i]));
  expect(end.speed).toBe('instant');
  expect(end.results).toBe(1);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'You win the match' })).toBeVisible();
  await reviewFinalTrick(page, end.state.history[12]);
  await expect(page.getByRole('button', { name: 'Play another match' })).toBeInViewport();
  await expect(page.getByRole('row', { name: /Match total/ })).toBeInViewport();
  await page.setViewportSize({ width: 568, height: 320 });
  await expect(page.locator('.ht-trick-note')).toBeInViewport();
  await expect(page.locator('.ht-result table')).toBeInViewport();
  expect((await snapshot(page)).results).toBe(1);
});

for (const [deal, seat, width, height] of [
  [0, 'west', 1360, 900], [2, 'east', 390, 844],
  [4, 'north', 568, 320], [6, 'south', 667, 375], [6, 'south', 1360, 768],
] as const) {
  test('the last four cards gather at the ' + seat + ' winner before scoring at ' + width + '×' + height, async ({ page }) => {
    let match = newMatch('closing trick/' + deal, 'handoff', 'last-capture', 'Easy');
    for (let player = 0; player < 4; player++) match = pass(match, player, match.hands[player].slice(0, 3));
    for (let n = 0; n < 52; n++) {
      match = play(match, match.turn, nextFixtureCard(match));
      if (match.phase === 'trick' && n < 51) match = collect(match);
    }
    expect(restored(match)).toBe(true);
    expect(['south', 'west', 'north', 'east'][match.turn]).toBe(seat);
    const expandDuringCollection = seat === 'south' && width === 1360;
    if (expandDuringCollection) {
      await page.addInitScript(() => {
        const animate = Element.prototype.animate;
        Element.prototype.animate = function(...args) {
          const flight = animate.apply(this, args);
          if (flight.id === 'hearts-collect') flight.pause();
          return flight;
        };
      });
    }
    await page.setViewportSize({width, height});
    await stage(page, match, 'normal');
    if (expandDuringCollection) {
      await page.waitForFunction(() => document.querySelector('.ht-played')?.getAnimations().some(a => a.id === 'hearts-collect'));
      const arena = (await page.locator('.ht-arena').boundingBox())!;
      const badge = (await page.locator('.ht-south').boundingBox())!;
      expect(Math.abs(badge.x + badge.width / 2 - arena.x - arena.width / 2)).toBeLessThan(1);
      const card = (await page.locator('.ht-played-south').boundingBox())!;
      await page.getByRole('button', {name: 'Full screen', exact: true}).click();
      await expect(page.locator('.game-fullscreen .ht-south')).toBeVisible();
      await expect.poll(async () => (await page.locator('.ht-arena').boundingBox())!.width).toBeGreaterThan(arena.width * 1.15);
      await expect.poll(async () => (await page.locator('.ht-played-south').boundingBox())!.width).toBeGreaterThan(card.width * 1.1);
      await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    }
    if (height === 320) {
      const north = page.locator('.ht-played-north');
      await north.evaluate(el => Promise.all(el.getAnimations().filter(a => a instanceof CSSAnimation).map(a => a.finished)));
      const badge = (await page.locator('.ht-north').boundingBox())!;
      const south = (await page.locator('.ht-played-south').boundingBox())!;
      const note = (await page.locator('.ht-trick-note').boundingBox())!;
      expect((await north.boundingBox())!.y).toBeGreaterThan(badge.y + badge.height);
      expect(south.y + south.height).toBeLessThan(note.y);
    }
    const samples = await page.waitForFunction(seat => {
      const cards = [...document.querySelectorAll<HTMLElement>('.ht-played')];
      const flights = cards.flatMap(card => card.getAnimations().filter(a => a.id === 'hearts-collect'));
      if (cards.length !== 4 || flights.length !== 4 || document.querySelector('.ht-result')) return false;
      const badge = document.querySelector<HTMLElement>('.ht-seat.ht-' + seat)!;
      const portrait = badge.querySelector('.ht-portrait')?.getBoundingClientRect();
      const target = portrait?.width ? portrait : badge.getBoundingClientRect();
      const arena = document.querySelector('.ht-arena')!.getBoundingClientRect();
      const south = document.querySelector('.ht-south')!.getBoundingClientRect();
      const offCenter = Math.abs(south.x + south.width / 2 - arena.x - arena.width / 2);
      function distances(progress: number) {
        for (const flight of flights) {
          const { duration, delay } = flight.effect!.getTiming();
          flight.currentTime = Number(delay) + Number(duration) * progress;
        }
        return cards.map(card => {
          const rect = card.getBoundingClientRect();
          return Math.hypot(rect.x + rect.width/2 - target.x - target.width/2,
            rect.y + rect.height/2 - target.y - target.height/2);
        });
      }
      const start = distances(0), middle = distances(0.5), end = distances(0.99);
      flights.forEach(flight => flight.play());
      return { start, middle, end, offCenter, bottomGap: arena.bottom - south.bottom };
    }, seat, {timeout:5000});
    const { start, middle, end, offCenter, bottomGap } = await samples.jsonValue();
    expect(offCenter).toBeLessThan(1);
    expect(bottomGap).toBeGreaterThanOrEqual(0);
    expect(bottomGap).toBeLessThan(9);
    for (let i = 0; i < 4; i++) {
      expect(middle[i]).toBeLessThan(start[i] - 5);
      expect(middle[i]).toBeGreaterThan(end[i] + 3);
      expect(end[i]).toBeLessThan(12);
    }
    await expect(page.locator('.ht-result table')).toBeVisible();
    await expect(page.locator('.ht-arena .ht-played')).toHaveCount(0);
    const after = await snapshot(page);
    expect(after.state.history).toEqual(collect(match).history);
    expect(after.state.scores).toEqual(collect(match).scores);
    await reviewFinalTrick(page, after.state.history[12]);
  });
}

test('full-screen trick cards arrive from their four seats', async ({ page }) => {
  await page.addInitScript(() => {
    const animate = Element.prototype.animate;
    Element.prototype.animate = function(frames, options) {
      if (typeof options === 'object' && options.id === 'hearts-collect') return new Animation();
      return animate.call(this, frames, options);
    };
  });
  const {before, card} = lastScoringTrick();
  await page.setViewportSize({width: 1920, height: 1080});
  await stage(page, before, 'normal');
  await page.getByRole('button', {name: 'Full screen', exact: true}).click();
  await expect(page.locator('.game-fullscreen .ht-south')).toBeVisible();
  const seats = page.locator('.ht-arena > .ht-seat');
  const seatPositions = () => seats.evaluateAll(elements => elements.map(el => {
    const {x, y} = el.getBoundingClientRect();
    return [x, y];
  }));
  await page.evaluate(() => document.fonts.ready);
  const beforePlay = await seatPositions();
  await page.locator('.ht-hand').getByRole('button', {name: cardName(card), exact: true}).click();
  const table = page.locator('.ht-played');
  await expect(table).toHaveCount(4);
  const arrivals = await table.evaluateAll(cards => cards.map(card => {
    const direction = card.className.match(/ht-played-(south|west|north|east)/)![1];
    const seat = document.querySelector('.ht-seat.ht-' + direction)!;
    const target = (seat.querySelector('.ht-portrait') ?? seat).getBoundingClientRect();
    const animation = card.getAnimations().find(a => a instanceof CSSAnimation && a.animationName === 'ht-play')!;
    animation.pause();
    const duration = Number(animation.effect!.getTiming().duration);
    const distance = (time: number) => {
      animation.currentTime = time;
      const box = card.getBoundingClientRect();
      return Math.hypot(box.left + box.width / 2 - target.left - target.width / 2,
        box.top + box.height / 2 - target.top - target.height / 2);
    };
    const start = distance(0), middle = distance(duration * .25), end = distance(duration);
    animation.finish();
    return {direction, start, middle, end};
  }));
  expect(arrivals.map(card => card.direction).sort()).toEqual(['east', 'north', 'south', 'west']);
  for (const card of arrivals) {
    expect(card.start, card.direction).toBeLessThan(2);
    expect(card.middle, card.direction).toBeGreaterThan(card.start + 10);
    expect(card.end, card.direction).toBeGreaterThan(card.middle + 10);
  }
  const afterPlay = await seatPositions();
  afterPlay.forEach((point, i) => expect(Math.hypot(point[0] - beforePlay[i][0], point[1] - beforePlay[i][1])).toBeLessThan(2));

  for (const [width, height, full] of [[1920, 1080, true], [320, 568, false], [568, 320, true]] as const) {
    if (page.viewportSize()?.width !== width || page.viewportSize()?.height !== height) {
      if (await page.locator('.game-fullscreen').count()) {
        await page.getByRole('button', {name: 'Exit full screen', exact: true}).press('Enter');
        await expect(page.locator('.game-fullscreen')).toHaveCount(0);
        await page.waitForFunction(() => !document.fullscreenElement);
      }
      await page.setViewportSize({width, height});
    }
    if (await page.locator('.game-fullscreen').count() !== Number(full)) {
      await page.getByRole('button', {name: full ? 'Full screen' : 'Exit full screen', exact:true}).press('Enter');
      await expect(page.locator('.game-fullscreen')).toHaveCount(Number(full));
    }
    const problems = await page.evaluate(async () => {
      await new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done())));
      const root = document.documentElement, hand = document.querySelector<HTMLElement>('.ht-hand .ht-card')!;
      const cards = [...document.querySelectorAll<HTMLElement>('.ht-played')];
      const failures: string[] = [];
      const originalSize = root.dataset.cardSize, originalPrint = root.dataset.cardPrint;
      let standardRank = 0;
      for (const size of ['compact','standard','large']) for (const print of ['standard','large']) {
        root.dataset.cardSize = size;
        root.dataset.cardPrint = print;
        const rank = Number.parseFloat(getComputedStyle(hand.querySelector('.pc-index b')!).fontSize);
        if (print === 'standard') standardRank = rank;
        else if (rank < standardRank * 1.15) failures.push(size + ' large-print rank too small');
        for (const card of cards) {
          if (Math.abs(hand.offsetWidth - card.offsetWidth) > 1 || Math.abs(hand.offsetHeight - card.offsetHeight) > 1) {
            failures.push(size + ' ' + print + ' mismatched card dimensions');
          }
          for (const glyph of card.querySelectorAll('.pc-index:first-child > *')) {
            const r = glyph.getBoundingClientRect();
            if (!card.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))) {
              failures.push(size + ' ' + print + ' hidden ' + card.getAttribute('aria-label') + ' ' + glyph.textContent);
            }
          }
        }
        for (const seat of document.querySelectorAll('.ht-arena > .ht-seat')) {
          const name = seat.querySelector('b')!.getBoundingClientRect();
          if ([.15,.5,.85].some(x => !seat.contains(document.elementFromPoint(name.x + name.width * x, name.y + name.height / 2)))) {
            failures.push(size + ' ' + print + ' covered seat ' + seat.textContent);
          }
        }
        if (root.scrollWidth > innerWidth + 1 || root.scrollHeight > innerHeight + 1) failures.push(size + ' ' + print + ' overflow');
      }
      root.dataset.cardSize = originalSize;
      root.dataset.cardPrint = originalPrint;
      return failures;
    });
    expect(problems, width + '×' + height + (full ? ' full screen' : ' regular')).toEqual([]);
  }
});
