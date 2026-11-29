import { expect, test, type Page } from '@playwright/test';
import proofs from '../../data/klondike/certificates.json' with { type: 'json' };
import { replay } from '../../tools/klondike/certificates';
import { newGame } from '../../src/games/solitaire/session';
import type { Transfer } from '../../src/games/solitaire/board';
import freecell from './freecell-deal.json' with { type: 'json' };
import { restoreSolitaire } from './solitaire-save';

test.use({ viewport: { width: 1920, height: 1080 }, reducedMotion: 'reduce' });

test.beforeEach(async ({page}) => {
  await page.addInitScript(() => Object.defineProperty(document, 'fullscreenEnabled', { get: () => false }));
});

async function enter(page: Page) {
  await page.getByRole('button', { name: 'Full screen', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Exit full screen' })).toBeVisible();
}

async function expectOnScreen(page: Page, selector: string) {
  const rect = (await page.locator(selector).boundingBox())!;
  const viewport = page.viewportSize()!;
  expect(rect.x).toBeGreaterThanOrEqual(-1);
  expect(rect.y).toBeGreaterThanOrEqual(-1);
  expect(rect.x + rect.width).toBeLessThanOrEqual(viewport.width + 1);
  expect(rect.y + rect.height).toBeLessThanOrEqual(viewport.height + 1);
}

const proof = proofs[1].find(deal => deal.seed === '1145')!;
for (const [route, session, moves, count] of [
  ['solitaire', newGame('klondike', proof.seed, 1, 'full-klondike'), replay(proof.seed, 1, proof.certificate), 37],
  ['freecell', newGame('freecell', freecell.seed, 1, 'full-freecell'), freecell.moves as Transfer[], 32],
] as const) {
  test(route + ' expanded layout enlarges the cards and keeps deep columns and controls on screen', async ({page}) => {
    await restoreSolitaire(page, route, {...session, actions: moves.slice(0, count), cursor: count});
    await expect(page.locator('.pat-score')).toContainText(count + ' moves');
    const card = page.locator('.pat-columns .pat-card:last-child .pc-face').first();
    const regular = (await card.boundingBox())!;
    await enter(page);
    expect((await card.boundingBox())!.width).toBeGreaterThan(regular.width * 1.5);
    for (const viewport of [{width:1920,height:1080}, {width:1366,height:768}, {width:667,height:375}, {width:320,height:568}]) {
      await page.setViewportSize(viewport);
      await expectOnScreen(page, '.pat-heading');
      await expectOnScreen(page, '.pat-tools');
      await expectOnScreen(page, '.pat-feedback');
      const fits = await page.locator('.pat-columns').evaluate(tableau => {
        const bottom = tableau.getBoundingClientRect().bottom;
        const piles = [...tableau.querySelectorAll('.pat-pile')];
        return piles.every(pile => pile.lastElementChild!.getBoundingClientRect().bottom <= bottom + 1);
      });
      expect(fits).toBe(true);
      const tools = (await page.locator('.pat-tools').boundingBox())!;
      if (viewport.width >= 901) {
        const columns = (await page.locator('.pat-columns').boundingBox())!;
        expect(tools.x + tools.width).toBeLessThan(columns.x);
        const strips = await page.locator('.pat-columns button[data-card]:not(:last-child)').evaluateAll(cards =>
          cards.map(card => ({height:card.getBoundingClientRect().height, rank:card.querySelector('.pc-index b')!.getBoundingClientRect().height})));
        expect(strips.length).toBeGreaterThanOrEqual(10);
        for (const strip of strips) {
          expect(strip.height).toBeGreaterThanOrEqual(viewport.height * .027);
          expect(strip.rank).toBeGreaterThanOrEqual(viewport.height * .022);
          expect(strip.rank).toBeLessThan(strip.height);
        }
      }
      await page.getByRole('button', { name: /Undo/ }).click();
      await expect(page.locator('.pat-score')).toContainText((count - 1) + ' moves');
      expect((await page.locator('.pat-tools').boundingBox())!.y).toBeCloseTo(tools.y, 0);
      await page.getByRole('button', { name: /Redo/ }).click();
      await expect(page.locator('.pat-score')).toContainText(count + ' moves');
    }
  });
}

test('full-screen minefields fit their rows and columns, with an accurate map on a small phone', async ({page}) => {
  await page.goto('./#/mines');
  const first = page.locator('[data-cell="0"]');
  const regular = (await first.boundingBox())!;
  await enter(page);
  expect((await first.boundingBox())!.width).toBeGreaterThan(regular.width * 1.5);
  await page.getByRole('button', {name:'Game settings'}).click();
  await page.getByLabel('Board size').selectOption('Expert');
  await page.getByRole('button', {name:'Start new board'}).click();
  const last = page.locator('[data-cell="479"]');
  await expectOnScreen(page, '[data-cell="479"]');
  await expect(page.getByRole('button', {name:'Board overview'})).toHaveCount(0);
  await page.setViewportSize({width:320,height:568});
  await expectOnScreen(page, '.mine-heading');
  await expectOnScreen(page, '.mine-tools');
  await expectOnScreen(page, '.mine-controls');
  expect((await first.boundingBox())!.width).toBeGreaterThanOrEqual(44);
  await page.getByRole('button',{name:/Flag$/}).click();
  await page.getByRole('button',{name:'Board overview'}).click();
  const map = page.getByRole('button',{name:'Choose an area of the field'});
  const size = (await map.boundingBox())!;
  await map.click({position:{x:size.width-2,y:size.height-2}});
  await expect(last).toBeFocused();
  await expectOnScreen(page, '[data-cell="479"]');
  await last.press('Space');
  await expect(last).toHaveAccessibleName(/flagged/);
  await page.getByRole('button',{name:'Exit full screen'}).click();
  await expect(last).toHaveAccessibleName(/flagged/);
});
