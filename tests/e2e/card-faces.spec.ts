import { expect, test } from '@playwright/test';
import { rankLabel, symbols } from '../../src/shared/cards';

for (const [width, height] of [[1360, 900], [320, 568]]) {
  test('all 52 card faces keep rank and suit ink clear at ' + width + 'px', async ({page}) => {
    await page.setViewportSize({width, height});
    await page.emulateMedia({reducedMotion: 'reduce'});
    await page.goto('./#/freecell');
    const dealt = page.locator('.pat-columns button[data-card]');
    await expect(dealt).toHaveCount(52);
    const faces = await dealt.evaluateAll(cards => cards.map(card => {
      const face = card.querySelector('.pc-face')!;
      return {
        id: Number(card.getAttribute('data-card')),
        label: face.querySelector('.pc-index b')!.textContent,
        suit: face.querySelector('.pc-index i')!.textContent,
        pips: face.querySelectorAll('.pc-pips path').length,
        court: !!face.querySelector('.pc-court'),
      };
    }));
    expect(new Set(faces.map(face => face.id)).size).toBe(52);
    for (const face of faces) {
      const rank = face.id % 13 + 1;
      expect(face).toMatchObject({label: rankLabel(face.id), suit: symbols[Math.floor(face.id / 13)],
        pips: rank > 10 ? 0 : rank, court: rank > 10});
    }

    const samples = await dealt.evaluateAll(cards => {
      const sample = document.createElement('div');
      sample.id = 'deck-proof';
      sample.className = 'pat-game pat-free';
      const face = cards[0].querySelector('.pc-face')!.getBoundingClientRect();
      const w = Math.ceil(face.width), h = Math.ceil(face.height);
      sample.style.cssText = 'position:absolute;left:0;top:0;z-index:9999;margin:0;padding:0;background:white;display:grid;max-width:none;width:max-content;gap:0;grid-template-columns:repeat(8,' + w + 'px)';
      for (const card of cards) {
        const printed = document.createElement('div');
        printed.className = 'pat-card';
        printed.style.cssText = 'width:' + w + 'px;height:' + h + 'px';
        printed.append(card.querySelector('.pc-face')!.cloneNode(true));
        sample.append(printed);
      }
      document.body.append(sample);
      return {w, h};
    });
    const proof = page.locator('#deck-proof');
    async function print(hide: string) {
      const rule = await page.addStyleTag({content: '#deck-proof ' + hide + ' {visibility:hidden}'});
      const png = await proof.screenshot({scale:'css'});
      await rule.evaluate(el => el.remove());
      return 'data:image/png;base64,' + png.toString('base64');
    }
    const corners = await print(':is(.pc-court,.pc-pips)');
    const art = await print('.pc-index');
    const touched = await page.evaluate(async ({corners, art, samples, faces}) => {
      async function pixels(url: string) {
        const image = new Image();
        image.src = url;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = image.width;
        canvas.height = image.height;
        const context = canvas.getContext('2d')!;
        context.drawImage(image, 0, 0);
        return context.getImageData(0, 0, image.width, image.height);
      }
      const [a, b] = await Promise.all([pixels(corners), pixels(art)]);
      const ink = (data: Uint8ClampedArray, i: number) => Math.max(data[i], data[i+1], data[i+2]) < 195;
      return faces.filter((_, n) => {
        const x0 = n % 8 * samples.w, y0 = Math.floor(n / 8) * samples.h;
        let cornerPixels = 0, artPixels = 0;
        for (let y = 3; y < samples.h - 3; y++) for (let x = 3; x < samples.w - 3; x++) {
          const i = ((y0 + y) * a.width + x0 + x) * 4;
          const corner = ink(a.data, i), detail = ink(b.data, i);
          if (corner && detail) return true;
          if (corner) cornerPixels++;
          if (detail) artPixels++;
        }
        return !cornerPixels || !artPixels;
      }).map(face => face.label + face.suit);
    }, {corners, art, samples, faces});
    expect(touched).toEqual([]);
  });
}
