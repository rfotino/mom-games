import { expect, test, type Page } from '@playwright/test';
import proofs from '../../data/klondike/certificates.json' with { type: 'json' };
import { newGame, position } from '../../src/games/solitaire/session';
import { cardName } from '../../src/shared/cards';
import type { Transfer } from '../../src/games/solitaire/board';
import { replay } from '../../tools/klondike/certificates';
import freecell from './freecell-deal.json' with { type: 'json' };
import { restoreSolitaire } from './solitaire-save';

const proof = proofs[1].find(entry => entry.seed === '1145')!;
const games = [
  { route: 'solitaire', variant: 'klondike', seed: proof.seed, moves: replay(proof.seed, 1, proof.certificate), moveNumber: 37, depth: 12 },
  { route: 'freecell', variant: 'freecell', seed: freecell.seed, moves: freecell.moves as Transfer[], moveNumber: 32, depth: 11 },
] as const;
const viewports = [
  { width: 320, height: 540 },
  { width: 667, height: 375 },
  { width: 768, height: 900 },
  { width: 1280, height: 720 },
];

async function layout(page: Page) {
  return page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done())));
    return ['.pat-felt', '.pat-upper', '.pat-columns', '.pat-tools'].map(selector => {
      const box = document.querySelector(selector)!.getBoundingClientRect();
      return { selector, top: box.top, bottom: box.bottom, height: box.height };
    });
  });
}

function expectSameTable(before: Awaited<ReturnType<typeof layout>>, after: Awaited<ReturnType<typeof layout>>) {
  for (let i = 0; i < before.length; i++) {
    for (const dimension of ['top', 'bottom', 'height'] as const) {
      expect(Math.abs(before[i][dimension] - after[i][dimension]), before[i].selector + ' ' + dimension).toBeLessThanOrEqual(1);
    }
  }
}

test.use({ reducedMotion: 'reduce' });

for (const game of games) {
  for (const viewport of viewports) {
    test(game.variant + ' fits a deep legal column on a stable ' + viewport.width + '×' + viewport.height + ' table', async ({ page }) => {
      await page.setViewportSize(viewport);
      const start = newGame(game.variant, game.seed, 1, 'depth-test');
      await restoreSolitaire(page, game.route, start);
      const score = page.locator('.pat-score');
      await expect(score).toContainText('0 moves');
      const initial = await layout(page);
      const move = game.moves[game.moveNumber - 1];
      if (move === 'draw') throw Error('The final move must add cards to the column');
      const actions = game.moves.slice(0, game.moveNumber - 1);
      await restoreSolitaire(page, game.route, { ...start, actions, cursor: actions.length });
      await expect(score).toContainText(actions.length + ' moves');
      const before = await layout(page);
      const shortColumn = page.locator('[data-pile="t0"] [data-card]');
      const normalGap = await shortColumn.evaluateAll(cards => cards[1].getBoundingClientRect().top - cards[0].getBoundingClientRect().top);
      await page.locator('[data-at="' + move.from + '"][data-count="' + move.count + '"]').click({ position: { x: 5, y: 3 } });
      await page.locator('[data-at="' + move.to + '"][data-count="1"]').click();
      await expect(score).toContainText(game.moveNumber + ' moves');
      const after = await layout(page);
      expectSameTable(initial, before);
      expectSameTable(initial, after);
      const end = position({ ...start, actions: [...actions, move], cursor: game.moveNumber });
      const deepCards = end.columns[Number(move.to.slice(1))];
      expect(deepCards).toHaveLength(game.depth);
      const cards = page.locator('[data-pile="' + move.to + '"] [data-card]');
      await expect(cards.first()).toHaveAccessibleName(new RegExp(cardName(deepCards[0])));
      await expect(cards.last()).toHaveAccessibleName(new RegExp(cardName(deepCards.at(-1)!)));
      const geometry = await page.locator('.pat-columns').evaluate((tableau, deep) => {
        const area = tableau.getBoundingClientRect();
        function column(at: string) {
          const cards = Array.from(tableau.querySelectorAll<HTMLElement>('[data-pile="' + at + '"] [data-card]'));
          const faces = cards.map(card => card.querySelector('.pc-face')!.getBoundingClientRect());
          const canSeeRank = (card: HTMLElement) => {
            const rank = card.querySelector('.pc-index b')!.getBoundingClientRect();
            const hit = document.elementFromPoint(rank.x + rank.width / 2, rank.y + rank.height / 2);
            return hit?.closest('[data-card]') === card;
          };
          return {
            step: faces[1].top - faces[0].top,
            height: faces.at(-1)!.height,
            count: cards.length,
            firstRankVisible: canSeeRank(cards[0]),
            lastRankVisible: canSeeRank(cards.at(-1)!),
          };
        }
        const last = [...tableau.querySelectorAll('[data-pile] > :last-child > .pc-face')].map(face => face.getBoundingClientRect());
        return {
          deep: column(deep), short: column('t0'), available: area.height,
          top: Math.min(...last.map(face => face.top)), bottom: Math.max(...last.map(face => face.bottom)),
          areaTop: area.top, areaBottom: area.bottom, excess: tableau.scrollHeight - tableau.clientHeight,
          scrollTop: tableau.scrollTop, documentScroll: scrollY, toolbarBottom: document.querySelector('.pat-tools')!.getBoundingClientRect().bottom,
        };
      }, move.to);
      console.info(game.variant, viewport.width + '×' + viewport.height, {
        tableauHeight: geometry.available, columnDepth: geometry.deep.count, deepStep: geometry.deep.step,
        shortStep: geometry.short.step, lastCardBottom: geometry.bottom, toolbarBottom: geometry.toolbarBottom,
      });
      expect(Math.abs(geometry.short.step - normalGap)).toBeLessThanOrEqual(1);
      expect(geometry.excess).toBeLessThanOrEqual(1);
      expect(geometry.scrollTop).toBe(0);
      expect(geometry.documentScroll).toBe(0);
      expect(geometry.toolbarBottom).toBeLessThanOrEqual(viewport.height + 1);
      expect(geometry.top).toBeGreaterThanOrEqual(geometry.areaTop - 1);
      expect(geometry.bottom).toBeLessThanOrEqual(geometry.areaBottom + 1);
      expect(geometry.deep.firstRankVisible).toBe(true);
      expect(geometry.deep.lastRankVisible).toBe(true);
      expect(geometry.short.firstRankVisible).toBe(true);
      expect(geometry.short.lastRankVisible).toBe(true);
      const fullSpacingHeight = (geometry.deep.count - 1) * geometry.short.step + geometry.deep.height;
      if (fullSpacingHeight > geometry.available + 1) {
        expect(geometry.deep.step).toBeLessThan(geometry.short.step);
      } else {
        expect(Math.abs(geometry.deep.step - geometry.short.step)).toBeLessThanOrEqual(1);
      }
      await page.getByRole('button', { name: /Undo/ }).click();
      await expect(score).toContainText(actions.length + ' moves');
      expectSameTable(initial, await layout(page));
    });
  }
}
