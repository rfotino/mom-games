import { expect, test, type Locator, type Page } from '@playwright/test';

const games = [
  { route: 'solitaire', seed: '1000', from: 't3', to: 't0', card: '5 of Clubs', landing: 'Column 1' },
  { route: 'freecell', seed: '1', from: 't5', to: 'c0', card: '5 of Spades', landing: 'Free cell 1' },
] as const;

async function startDeal(page: Page, route: string, seed: string) {
  await page.goto('./#/' + route);
  await page.getByRole('button', { name: 'Deal settings', exact: true }).click();
  if (route === 'solitaire') await page.getByLabel('Collection', { exact: true }).selectOption('any');
  await page.getByLabel('Deal number').fill(seed);
  await page.getByRole('button', { name: 'Start deal' }).click();
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done())));
  });
}

async function openDeal(page: Page, game: typeof games[number]) {
  await startDeal(page, game.route, game.seed);
  const source = page.locator('[data-at="' + game.from + '"][data-count="1"]');
  await expect(source).toHaveAccessibleName(new RegExp(game.card));
  const destination = page.locator('[data-pile="' + game.to + '"]');
  return { source, destination };
}

async function geometry(page: Page, pile: string) {
  return page.evaluate(pile => {
    const rect = (selector: string) => {
      const box = document.querySelector(selector)!.getBoundingClientRect();
      return [box.x, box.y, box.width, box.height];
    };
    return {
      felt: rect('.pat-felt'), tableau: rect('.pat-columns'), upper: rect('.pat-upper'),
      target: rect('[data-pile="' + pile + '"]'), tools: rect('.pat-tools'),
      scroll: [window.scrollX, window.scrollY, document.querySelector('.pat-columns')!.scrollTop],
    };
  }, pile);
}

type Geometry = Awaited<ReturnType<typeof geometry>>;
function expectStable(before: Geometry, after: Geometry, step: string) {
  for (const key of Object.keys(before) as (keyof Geometry)[]) {
    expect(after[key].length).toBe(before[key].length);
    for (const [i, n] of before[key].entries()) {
      expect(Math.abs(after[key][i] - n), step + ' ' + key + '[' + i + ']').toBeLessThanOrEqual(1);
    }
  }
}

async function center(element: Locator) {
  const box = (await element.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

for (const game of games) {
  test(game.route + ' keeps the felt and drop targets stationary throughout a mouse drag', async ({ page }) => {
    const { source, destination } = await openDeal(page, game);
    const before = await geometry(page, game.to);
    const landing = await center(destination.locator('button').last());
    const outside = await center(page.locator('.pat-heading h1'));
    for (const end of [outside, landing]) {
      const start = await center(source);
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
      try {
        await page.mouse.move(start.x + 16, start.y + 8, { steps: 4 });
        await page.mouse.move(start.x + 28, start.y + 16);
        await expect(source).toHaveCSS('opacity', '0');
        const held = await geometry(page, game.to);
        console.info(game.route, 'felt height idle/drag', before.felt[3], held.felt[3]);
        expectStable(before, held, 'while dragging');
        await expect(page.getByRole('group', { name: /^Destinations for/ })).toBeHidden();
        await expect(destination).toHaveClass(/legal/);
        await page.mouse.move(end.x, end.y, { steps: 7 });
        await page.mouse.move(end.x + 1, end.y);
      } finally {
        await page.mouse.up();
      }
      if (end === outside) {
        await expect(page.locator('.pat-notice')).toContainText(/canceled/i);
        await expect(source).toHaveCSS('opacity', '1');
        await expect(source).toHaveAttribute('aria-pressed', 'false');
      } else {
        await expect(destination.locator('button').last()).toHaveAccessibleName(new RegExp(game.card));
        await expect(page.locator('.pat-score')).toContainText('1 move');
      }
      expectStable(before, await geometry(page, game.to), end === outside ? 'after cancel' : 'after drop');
    }
  });

  test.describe(game.route + ' compact selection', () => {
    test.use({ hasTouch: true, reducedMotion: 'reduce' });
    for (const [width, height] of [[320, 568], [667, 375]]) {
      test('tap and keyboard keep choices reachable on a stable ' + width + '×' + height + ' table', async ({ page }) => {
        await page.setViewportSize({ width, height });
        const { source, destination } = await openDeal(page, game);
        const before = await geometry(page, game.to);
        await source.tap();
        const shortcut = page.getByRole('button', { name: 'Move ' + game.card + ' to ' + game.landing, exact: true });
        await expect(shortcut).toBeInViewport();
        const choice = (await shortcut.boundingBox())!;
        expect(choice.x).toBeGreaterThanOrEqual(0);
        expect(choice.y).toBeGreaterThanOrEqual(0);
        expect(choice.x + choice.width).toBeLessThanOrEqual(width + 1);
        expect(choice.y + choice.height).toBeLessThanOrEqual(height + 1);
        const chosen = await geometry(page, game.to);
        console.info(game.route, width + '×' + height, 'felt height idle/tap', before.felt[3], chosen.felt[3]);
        expectStable(before, chosen, 'tap selection');
        await source.tap();
        await expect(shortcut).toBeHidden();
        expectStable(before, await geometry(page, game.to), 'deselect');
        await source.press('Enter');
        await expect(shortcut).toBeInViewport();
        expectStable(before, await geometry(page, game.to), 'keyboard selection');
        await shortcut.press('Enter');
        await expect(destination.locator('button').last()).toBeFocused();
        await expect(destination.locator('button').last()).toHaveAccessibleName(new RegExp(game.card));
        expectStable(before, await geometry(page, game.to), 'completed shortcut');
      });
    }
  });
}

test('keyboard focus follows a landed card before the next card receives focus', async ({page}) => {
  await page.emulateMedia({reducedMotion:'reduce'});
  await startDeal(page, 'solitaire', '37');
  await page.locator('[data-at="t1"][data-count="1"]').press('Enter');
  const focus = await page.evaluate(async () => {
    const top = (pile: string) => document.querySelector<HTMLButtonElement>('[data-at="' + pile + '"][data-count="1"]')!;
    const moved = top('t1').dataset.card;
    const changed = new Promise<void>(resolve => {
      const observer = new MutationObserver(() => {
        if (top('t6').dataset.card === moved) { observer.disconnect(); resolve(); }
      });
      observer.observe(document.querySelector('.pat-columns')!, {subtree:true, childList:true, attributes:true});
    });
    top('t6').focus();
    top('t6').click();
    await changed;
    const landed = document.activeElement === top('t6');
    top('t4').focus();
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    return {landed, next: document.activeElement === top('t4')};
  });
  expect(focus).toEqual({landed:true, next:true});
});

for (const packet of [
  { route: 'solitaire', count: 1, seed: '1000', setup: [], from: 't3', to: 't0' },
  { route: 'freecell', count: 1, seed: '1', setup: [], from: 't5', to: 'c0' },
  { route: 'solitaire', count: 3, seed: '37', setup: [['t1', 't6', 1], ['t4', 't6', 1]], from: 't6', to: 't3' },
  { route: 'freecell', count: 3, seed: '3', setup: [['t2', 't7', 1], ['t7', 't5', 2]], from: 't5', to: 't0' },
] as const) {
  test(packet.route + ' uses the same card faces and grip for a native drag of ' + packet.count, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await startDeal(page, packet.route, packet.seed);
    const card = (pile: string, count: number) => page.locator('[data-at="' + pile + '"][data-count="' + count + '"]');
    const tops = (pile: string) => page.locator('[data-pile="' + pile + '"] button');
    for (const [from, to, count] of packet.setup) {
      await card(from, count).press('Enter');
      await tops(to).last().press('Enter');
    }
    const source = card(packet.from, packet.count);
    const originals = await tops(packet.from).evaluateAll((buttons, count) => buttons.slice(-count).map(button => {
      const face = button.querySelector('.pc-face')!;
      const rect = face.getBoundingClientRect();
      return { id: button.getAttribute('data-card'), glyph: face.querySelector('.pc-index')!.textContent,
        x: rect.x, y: rect.y, width: rect.width, height: rect.height };
    }), packet.count);
    const nativeImages = await page.evaluateHandle(() => {
      const calls: {
        connected: boolean; visible: boolean; interactive: boolean; width: number; height: number;
        x: number; y: number; faces: { glyph: string | null; x: number; y: number; width: number; height: number; outline: string; opacity: string }[];
      }[] = [];
      const elements: Element[] = [];
      const nativeImage = DataTransfer.prototype.setDragImage;
      DataTransfer.prototype.setDragImage = function(element, x, y) {
        const bounds = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        calls.push({
          connected: element.isConnected,
          visible: style.visibility === 'visible' && Number(style.opacity) > 0 && bounds.bottom > 0 && bounds.top < innerHeight,
          interactive: !!element.querySelector('button, a[href], input, [tabindex="0"]'),
          x, y, width: bounds.width, height: bounds.height,
          faces: [...element.querySelectorAll('.pc-face')].map(face => {
            const rect = face.getBoundingClientRect();
            return { glyph: face.querySelector('.pc-index')!.textContent,
              outline: getComputedStyle(face.parentElement!).outlineStyle, opacity: getComputedStyle(face).opacity,
              x: rect.x - bounds.x, y: rect.y - bounds.y, width: rect.width, height: rect.height };
          }),
        });
        elements.push(element);
        return nativeImage.call(this, element, x, y);
      };
      return { calls, elements };
    });
    const before = await geometry(page, packet.to);
    for (const cancel of [true, false]) {
      const destination = page.locator('[data-pile="' + packet.to + '"]');
      const end = await center(cancel ? page.locator('.pat-heading h1') : tops(packet.to).last());
      const box = (await source.boundingBox())!;
      const betweenFreeCells = cancel && packet.route === 'freecell' && packet.count === 1;
      const grip = betweenFreeCells ? .5 : packet.count === 1 ? .96 : .88;
      const x = box.width * grip, y = box.height * .45;
      const bounds = (await destination.boundingBox())!;
      if (betweenFreeCells) {
        const adjacent = (await page.locator('[data-pile="c1"]').boundingBox())!;
        end.x = (bounds.x + bounds.width + adjacent.x) / 2 - 1;
        end.y = bounds.y + bounds.height / 2;
      } else if (!cancel && packet.count === 1) {
        end.x = bounds.x - 8;
      } else if (!cancel) {
        const adjacent = (await destination.locator('xpath=following-sibling::*[1]').boundingBox())!;
        end.x = adjacent.x + box.width * .15;
      }
      await page.mouse.move(box.x + x, box.y + y);
      await page.mouse.down();
      try {
        await page.mouse.move(box.x + x + 16, box.y + y + 8, { steps: 4 });
        await page.mouse.move(box.x + x + 28, box.y + y + 16);
        await expect(page.locator('[data-pile="' + packet.from + '"] .pat-lifted')).toHaveCount(packet.count);
        const calls = await nativeImages.evaluate(state => state.calls);
        expect(calls, 'one custom native drag image per pickup').toHaveLength(cancel ? 1 : 2);
        const image = calls.at(-1)!;
        expect(image.connected && image.visible).toBe(true);
        expect(image.interactive).toBe(false);
        expect(Math.abs(image.x - x)).toBeLessThanOrEqual(2);
        expect(Math.abs(image.y - y)).toBeLessThanOrEqual(2);
        expect(Math.abs(image.width - originals[0].width)).toBeLessThanOrEqual(1);
        const last = originals.at(-1)!;
        const runHeight = last.y + last.height - originals[0].y;
        expect(Math.abs(image.height - runHeight)).toBeLessThanOrEqual(1);
        expect(image.faces.map(f => f.glyph)).toEqual(originals.map(f => f.glyph));
        for (const [i, face] of image.faces.entries()) {
          expect(face.outline).toBe('none');
          expect(face.opacity).toBe('1');
          expect(Math.abs(face.x - (originals[i].x - originals[0].x))).toBeLessThanOrEqual(1);
          expect(Math.abs(face.y - (originals[i].y - originals[0].y))).toBeLessThanOrEqual(1);
          expect(Math.abs(face.width - originals[i].width)).toBeLessThanOrEqual(1);
          expect(Math.abs(face.height - originals[i].height)).toBeLessThanOrEqual(1);
        }
        expectStable(before, await geometry(page, packet.to), 'held cards');
        await page.mouse.move(end.x, end.y, { steps: 7 });
        await page.mouse.move(end.x + 1, end.y);
        if (!cancel) await expect(destination).toHaveClass(/hinted/);
        if (betweenFreeCells) await expect(page.locator('.pat-pile.hinted')).toHaveCount(0);
      } finally {
        await page.mouse.up();
      }
      await expect.poll(() => nativeImages.evaluate(state => state.elements.every(el => !el.isConnected))).toBe(true);
      const ids = (pile: string) => tops(pile).evaluateAll((buttons, count) => buttons.slice(-count).map(b => b.getAttribute('data-card')), packet.count);
      expect(await ids(cancel ? packet.from : packet.to)).toEqual(originals.map(c => c.id));
      if (cancel) {
        await expect(source).toHaveAttribute('aria-pressed', 'false');
        await expect(page.locator('.pat-score')).toContainText(packet.setup.length + ' moves');
      } else {
        await expect(page.locator('.pat-score')).toContainText((packet.setup.length + 1) + ' move');
        await page.getByRole('button', { name: /Undo/ }).click();
        expect(await ids(packet.from)).toEqual(originals.map(c => c.id));
        expectStable(before, await geometry(page, packet.to), 'after undo');
      }
    }
  });
}
