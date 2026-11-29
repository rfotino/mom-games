import { expect, test, type Page } from '@playwright/test';

type Point = { x: number; y: number };
interface DealWitness {
  order: [number, number][];
  delays: number[];
  matchesTableau: boolean;
  accessibleCopies: boolean;
  settledCopies: boolean;
  origin: Point;
  start: Point;
  midway: Point;
  end: Point;
  destination: Point;
  midwayOpacity: number;
}
declare global {
  interface Window { openingDeals: DealWitness[]; duringDeal: string[] }
}

async function observeDeals(page: Page) {
  await page.addInitScript(() => {
    window.openingDeals = [];
    window.duringDeal = [];
    const recorded = new WeakSet<Element>();
    const point = (element: Element) => {
      const { x, y } = element.getBoundingClientRect();
      return { x, y };
    };
    const observer = new MutationObserver(() => {
      const layer = document.querySelector<HTMLElement>('.pat-deal-flights');
      if (!layer || recorded.has(layer)) return;
      recorded.add(layer);
      const flights = Array.from(layer.querySelectorAll<HTMLElement>('.pat-deal-flight'));
      const order = flights.map(flight => [Number(flight.dataset.row), Number(flight.dataset.column)] as [number, number]);
      const targets = order.map(([row, column]) => document.querySelector('.pat-columns [data-pile="t' + column + '"]')!.children[row].firstElementChild!);
      const animations = flights.map(flight => flight.getAnimations()[0]);
      const timings = animations.map(animation => animation.effect!.getComputedTiming());
      const last = flights.at(-1)!, animation = animations.at(-1)!, timing = timings.at(-1)!;
      const previousTime = animation.currentTime;
      animation.pause();
      animation.currentTime = timing.delay;
      const start = point(last);
      animation.currentTime = timing.delay + Number(timing.duration) * .5;
      const midway = point(last);
      const midwayOpacity = Number(getComputedStyle(last).opacity);
      animation.currentTime = timing.delay + Number(timing.duration) * .999;
      const end = point(last);
      animation.currentTime = previousTime ?? 0;
      animation.play();
      window.openingDeals.push({
        order, delays: timings.map(t => t.delay),
        matchesTableau: flights.every((flight, i) => {
          const copy = flight.firstElementChild!, face = targets[i];
          return copy.className === face.className && copy.textContent === face.textContent &&
            copy.querySelector('svg')?.outerHTML === face.querySelector('svg')?.outerHTML;
        }),
        accessibleCopies: !layer.inert || layer.getAttribute('aria-hidden') !== 'true' || !!layer.querySelector('button,[tabindex]'),
        settledCopies: targets.some(face => getComputedStyle(face).visibility !== 'hidden'),
        origin: point(document.querySelector('.pat-board [data-stock],.pat-board .pat-deck-start')!),
        start, midway, end, destination: point(targets.at(-1)!), midwayOpacity,
      });
    });
    observer.observe(document, { childList: true, subtree: true });
    for (const type of ['keydown', 'pointerdown']) {
      window.addEventListener(type, event => {
        if (document.querySelector('.pat-deal-flights') && event.target instanceof Element && event.target.closest('[data-at]')) {
          window.duringDeal.push(type);
        }
      }, true);
    }
  });
}

const distance = (first: Point, second: Point) => Math.hypot(first.x - second.x, first.y - second.y);

test.use({ reducedMotion: 'no-preference' });

for (const game of ['solitaire', 'freecell'] as const) {
  test(game + ' deals the real tableau in order and lets the first input play through the opening', async ({ page }) => {
    const klondike = game === 'solitaire';
    await observeDeals(page);
    await page.goto('./#/' + game);
    const score = page.locator('.pat-score');
    await expect.poll(() => page.evaluate(() => window.openingDeals.length)).toBe(1);
    const deal = await page.evaluate(() => window.openingDeals[0]);
    const expected: [number, number][] = [];
    for (let row = 0; row < 7; row++) {
      for (let column = 0; column < (klondike ? 7 : 8); column++) {
        if (klondike ? row <= column : row < 6 || column < 4) expected.push([row, column]);
      }
    }
    expect(deal.order).toEqual(expected);
    expect(deal.matchesTableau).toBe(true);
    expect(deal.accessibleCopies).toBe(false);
    expect(deal.settledCopies).toBe(false);
    expect(deal.delays[0]).toBe(0);
    expect(deal.delays.slice(1).every((time, i) => time > deal.delays[i])).toBe(true);
    expect(distance(deal.start, deal.origin)).toBeLessThan(1.5);
    expect(distance(deal.end, deal.destination)).toBeLessThan(1.5);
    const travel = distance(deal.start, deal.end);
    expect(travel).toBeGreaterThan(80);
    expect(distance(deal.start, deal.midway)).toBeGreaterThan(2);
    expect(distance(deal.end, deal.midway)).toBeGreaterThan(2);
    expect(distance(deal.start, deal.midway)).toBeLessThan(travel);
    expect(deal.midwayOpacity).toBeGreaterThan(.9);
    await expect(page.locator('.pat-deal-flights,.pat-undealt,[data-dealing]')).toHaveCount(0);
    const play = page.locator(klondike ? '[data-stock]' : '[data-at="t0"][data-count="1"]');
    const hit = (await play.boundingBox())!;
    await page.getByRole('button', { name: 'New deal', exact: true }).click();
    if (klondike) {
      await play.press('Enter');
    } else {
      await page.mouse.click(hit.x + hit.width / 2, hit.y + hit.height / 2);
      await page.locator('[data-at="c0"]').click();
    }
    await expect(score).toContainText('1 move');
    expect(await page.evaluate(() => window.duringDeal)).toContain(klondike ? 'keydown' : 'pointerdown');
    await expect(page.locator('.pat-deal-flights,.pat-undealt,[data-dealing]')).toHaveCount(0);
    await page.getByRole('button', { name: /Undo/ }).click();
    await expect(score).toContainText('0 moves');
    expect(await page.evaluate(() => window.openingDeals.length)).toBe(2);
    await page.reload();
    await expect(score).toContainText('0 moves');
    expect(await page.evaluate(() => window.openingDeals.length)).toBe(0);
    await expect(page.locator('.pat-deal-flights,.pat-undealt,[data-dealing]')).toHaveCount(0);
    await page.goto('./#/settings');
    await page.getByLabel('Animation speed').selectOption('fast');
    await page.goto('./#/' + game);
    await page.getByRole('button', { name: 'New deal', exact: true }).click();
    await expect.poll(() => page.evaluate(() => window.openingDeals.length)).toBe(1);
    expect(await page.evaluate(() => window.openingDeals[0].delays.at(-1)!)).toBeLessThan(deal.delays.at(-1)!);
    await expect(page.locator('.pat-deal-flights,.pat-undealt,[data-dealing]')).toHaveCount(0);
  });

  test(game + ' skips the deal for instant speed and app or device reduced motion', async ({ page }) => {
    await observeDeals(page);
    for (const mode of ['instant', 'app', 'device']) {
      await page.goto('./#/settings');
      await page.getByLabel('Animation speed').selectOption(mode === 'instant' ? 'instant' : 'normal');
      await page.getByLabel('Reduce motion').setChecked(mode === 'app');
      await page.emulateMedia({ reducedMotion: mode === 'device' ? 'reduce' : 'no-preference' });
      await page.goto('./#/' + game);
      await expect(page.locator('.pat-score')).toContainText('0 moves');
      await page.getByRole('button', { name: 'New deal', exact: true }).click();
      await expect(page.locator('.pat-notice')).toContainText('is ready');
      expect(await page.evaluate(() => window.openingDeals.length), mode).toBe(0);
      await expect(page.locator('.pat-deal-flights,.pat-undealt,[data-dealing]')).toHaveCount(0);
    }
  });
}
