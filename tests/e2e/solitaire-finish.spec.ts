import { expect, test, type Page } from '@playwright/test';
import certificates from '../../data/klondike/certificates.json' with {type:'json'};
import { replay } from '../../tools/klondike/certificates';
import { finishPlan } from '../../src/games/solitaire/finish';
import { apply, newGame, position, type Session } from '../../src/games/solitaire/session';
import { type Transfer } from '../../src/games/solitaire/board';
import freecell from './freecell-deal.json' with {type:'json'};
import { restoreSolitaire } from './solitaire-save';
import { photographedSession } from '../fixtures/solitaire-finish';

function saved(mode: 1 | 3 | 'freecell') {
  if (mode === 1) return photographedSession();
  if (mode === 'freecell') {
    const s = newGame(mode, freecell.seed, 1, 'freecell-endgame');
    s.actions = (freecell.moves as Transfer[]).slice(0, 68);
    s.cursor = s.actions.length;
    return s;
  }
  const deal = certificates[mode].find(d => d.seed === '3011')!;
  const s = newGame('klondike', deal.seed, mode, 'draw-' + mode + '-endgame');
  s.actions = replay(deal.seed, mode, deal.certificate).slice(0, 63);
  s.cursor = s.actions.length;
  return s;
}

async function monitor(page: Page) {
  await expect(page.locator('.pat-felt')).toBeVisible();
  return page.evaluateHandle(() => {
    const motion = { moves: 0, collections: 0, cascades: 0, airborne: false, kingsOnCascade: 0, finalArrivalBeforeVictory: false };
    const seen = new WeakSet<Element>();
    const inspected = new WeakSet<Element>();
    const observe = () => {
      for (const stage of document.querySelectorAll('.pat-motion-stage')) {
        if (!seen.has(stage)) {
          seen.add(stage);
          if (stage.matches('.pat-victory-cascade')) {
            motion.cascades++;
            motion.kingsOnCascade = document.querySelectorAll('.pat-home button[aria-label^="King"]').length;
          } else {
            motion.moves++;
            if (document.querySelector('.pat-score')?.textContent?.includes('51/52')) {
              motion.finalArrivalBeforeVictory = !document.querySelector('.pat-win-display');
            }
          }
        }
        const card = stage.querySelector('.pat-flying-card');
        if (!motion.airborne && card && !inspected.has(card) && stage.matches('.pat-finish-move')) {
          const animation = card.getAnimations()[0];
          const duration = Number(animation?.effect?.getTiming().duration);
          if (!animation || !duration) continue;
          inspected.add(card);
          const originalTime = animation.currentTime;
          animation.pause();
          const at = (fraction: number) => {
            animation.currentTime = duration * fraction;
            return card.getBoundingClientRect();
          };
          const first = at(0), middle = at(.5), last = at(.98);
          motion.airborne = middle.bottom > 0 && middle.top < innerHeight &&
            Math.hypot(middle.x - first.x, middle.y - first.y) > 8 &&
            Math.hypot(last.x - middle.x, last.y - middle.y) > 8;
          animation.currentTime = originalTime ?? 0;
          animation.play();
        }
      }
      motion.collections = Math.max(motion.collections, document.querySelectorAll('.pat-victory-cascade .pat-flying-card').length);
    };
    new MutationObserver(observe).observe(document.querySelector('.pat-felt')!, {childList:true, subtree:true});
    const frame = () => { observe(); if (!motion.cascades) requestAnimationFrame(frame); };
    requestAnimationFrame(frame);
    return motion;
  });
}

for (const mode of [1, 3, 'freecell'] as const) {
  test(mode + ' visibly plays the proven finish, saves each move and deals a victory cascade', async ({page}) => {
    test.setTimeout(90000);
    const route = mode === 'freecell' ? mode : 'solitaire';
    const state = saved(mode), before = position(state), plan = finishPlan(before)!;
    expect(plan.length).toBeGreaterThan(12);
    if (mode !== 'freecell') {
      let b = before, recycles = 0;
      for (const move of plan) {
        if (move === 'draw' && !b.stock.length) recycles++;
        b = apply(b, move);
      }
      expect(recycles).toBeGreaterThan(0);
    }
    await restoreSolitaire(page, route, state);
    const finish = page.getByRole('button', {name:'Auto-finish', exact:true});
    const score = page.locator('.pat-score');
    const toolsBefore = (await page.locator('.pat-tools').boundingBox())!;
    await finish.click();
    await expect.poll(async () => Number.parseInt(await score.locator('span').last().innerText())).toBeGreaterThan(state.cursor);
    await page.getByRole('button', {name:'Pause auto-finish'}).click();
    const paused = await score.innerText();
    await expect(finish).toBeVisible();
    await page.reload();
    await expect(finish).toBeVisible();
    expect(await score.innerText()).toBe(paused);
    const motion = await monitor(page);
    await finish.press('Enter');
    await expect(page.locator('.pat-win-display')).toContainText('Deal won!',{timeout:50000});
    await expect.poll(() => motion.evaluate(m => m.cascades)).toBe(1);
    const observed = await motion.jsonValue();
    expect(observed).toMatchObject({collections:12, kingsOnCascade:4, airborne:true, finalArrivalBeforeVictory:true});
    expect(observed.moves).toBeGreaterThan(3);
    await expect(page.locator('.pat-home button[aria-label^="King"]')).toHaveCount(4);
    const toolsAfter = (await page.locator('.pat-tools').boundingBox())!;
    expect(Math.abs(toolsAfter.y - toolsBefore.y)).toBeLessThanOrEqual(1);
    await page.getByRole('button',{name:/Undo/}).click();
    await expect(page.locator('.pat-win-display, .pat-victory-cascade')).toHaveCount(0);
    await expect(score).toContainText('51/52');
    await page.getByRole('button',{name:/Redo/}).click();
    await expect(score).toContainText('52/52');
    await page.reload();
    await expect(page.locator('.pat-win-display')).toBeVisible();
    await expect(page.locator('.pat-victory-cascade')).toHaveCount(0);
    await page.goto('./#/stats');
    await expect(page.locator('.results li')).toHaveCount(1);
  });
}

test('reduced-motion auto-finish and manual victory show a still win with undoable moves', async ({page}) => {
  await page.emulateMedia({reducedMotion:'reduce'});
  const state: Session = saved(1);
  await restoreSolitaire(page, 'solitaire', state);
  const observed = await monitor(page);
  await page.getByRole('button',{name:'Auto-finish',exact:true}).click();
  await expect(page.locator('.pat-win-display')).toBeVisible();
  expect(await observed.evaluate(m => [m.moves, m.cascades])).toEqual([0,0]);
  await page.getByRole('button',{name:/Undo/}).click();
  const last = finishPlan(position(state))!.at(-1) as Transfer;
  await page.locator('[data-at="'+last.from+'"][data-count="1"]').press('Enter');
  await page.locator('[data-pile="'+last.to+'"] button').last().press('Enter');
  await expect(page.locator('.pat-win-display')).toBeVisible();
  expect(await observed.evaluate(m => m.cascades)).toBe(0);
});


test('a manually played final card lands before either victory display or the cascade appears', async ({page}) => {
  const game = saved('freecell');
  const rest = finishPlan(position(game))!;
  const last = rest.at(-1) as Transfer;
  game.actions.push(...rest.slice(0,-1));
  game.cursor = game.actions.length;
  await restoreSolitaire(page, 'freecell', game);
  await expect(page.locator('.pat-score')).toContainText('51/52');
  const observation = await page.evaluateHandle(() => {
    const sample = {frames: 0, premature: false};
    const tick = () => {
      const face = Array.from(document.querySelectorAll('.pat-home button .pc-face')).find(face =>
        face.getAnimations().some(animation => animation.playState === 'running'));
      if (face) {
        sample.frames++;
        if (document.querySelector('.pat-win-display, .pat-victory-cascade, .pat-score h2')) sample.premature = true;
      }
      if (!document.querySelector('.pat-win-display')) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    return sample;
  });
  await page.locator('[data-at="'+last.from+'"][data-count="1"]').press('Enter');
  await page.locator('[data-pile="'+last.to+'"] button').last().press('Enter');
  await expect(page.locator('.pat-win-display')).toBeVisible();
  const flight = await observation.jsonValue();
  expect(flight.frames).toBeGreaterThan(0);
  expect(flight.premature).toBe(false);
  await expect(page.locator('.pat-victory-cascade .pat-flying-card')).toHaveCount(12);
});
