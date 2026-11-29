import { expect, test, type Page } from '@playwright/test';
import { cardName } from '../../src/shared/cards';
import { collect, legalCards, newMatch, pass, play, type Match } from '../../src/games/hearts/rules';
import { tableSound } from '../../src/games/hearts/sound';

test.use({ hasTouch: true });

interface Reading {
  peak: number;
  rms: number;
  blocks: number;
  audibleMs: number;
  recordedOffsets: number[];
}
interface Meter {
  reading: Reading;
  reset(): void;
  playReference(): void;
}
declare global {
  interface Window { parlorTestMeter: Meter }
}

async function meter(page: Page, withoutActivationAPI = true) {
  await page.addInitScript(withoutAPI => {
    if (withoutAPI) Object.defineProperty(navigator, 'userActivation', { value: undefined });
    const reading: Reading = { peak: 0, rms: 0, blocks: 0, audibleMs: 0, recordedOffsets: [] };
    const decoded = new WeakSet<AudioBuffer>();
    const decode = BaseAudioContext.prototype.decodeAudioData;
    BaseAudioContext.prototype.decodeAudioData = function (...args) {
      const result = decode.apply(this, args);
      void result.then(buffer => decoded.add(buffer), () => {});
      return result;
    };
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (this.buffer && decoded.has(this.buffer)) reading.recordedOffsets.push(args[1] ?? 0);
      return start.apply(this, args);
    };
    let master: GainNode;
    window.parlorTestMeter = {
      reading,
      reset: () => Object.assign(reading, { peak: 0, rms: 0, blocks: 0, audibleMs: 0, recordedOffsets: [] }),
      playReference() {
        const source = master.context.createConstantSource();
        source.offset.value = .1;
        source.connect(master);
        source.onended = () => source.disconnect();
        source.start(master.context.currentTime + .01);
        source.stop(master.context.currentTime + .18);
      },
    };
    const connect = AudioNode.prototype.connect;
    const taps = new WeakMap<BaseAudioContext, ScriptProcessorNode>();
    AudioNode.prototype.connect = function (this: AudioNode, ...args: unknown[]) {
      const result = Reflect.apply(connect, this, args);
      const destination = args[0];
      if (destination instanceof AudioDestinationNode) {
        if (this instanceof GainNode) master = this;
        const existing = taps.get(this.context);
        if (existing) {
          Reflect.apply(connect, this, [existing]);
          return result;
        }
        const tap = (this.context as AudioContext).createScriptProcessor(512, 1, 1);
        taps.set(this.context, tap);
        tap.onaudioprocess = event => {
          const channel = event.inputBuffer.getChannelData(0);
          let sum = 0;
          let active = 0;
          for (const sample of channel) {
            sum += sample * sample;
            if (Math.abs(sample) > .0005) active++;
            reading.peak = Math.max(reading.peak, Math.abs(sample));
          }
          reading.rms = Math.max(reading.rms, Math.sqrt(sum / channel.length));
          reading.audibleMs += 1000 * active / event.inputBuffer.sampleRate;
          reading.blocks++;
        };
        Reflect.apply(connect, this, [tap]);
        Reflect.apply(connect, tap, [destination]);
      }
      return result;
    };
  }, withoutActivationAPI);
}

async function record(page: Page, action: () => Promise<unknown>, audible = true) {
  // Drain the previous cue and any blocks already queued for this test-only PCM tap.
  await page.waitForTimeout(400);
  await page.evaluate(() => window.parlorTestMeter.reset());
  await action();
  if (audible) await page.waitForFunction(() => window.parlorTestMeter.reading.rms > .0001, undefined, { timeout: 8000 });
  await page.waitForFunction(() => window.parlorTestMeter.reading.blocks >= 30, undefined, { timeout: 8000 });
  const reading = await page.evaluate(() => window.parlorTestMeter.reading);
  if (audible) {
    expect(reading.peak).toBeLessThan(1);
    expect(reading.rms).toBeGreaterThan(.0001);
  } else {
    expect(reading.peak).toBe(0);
  }
  return reading;
}

test('all seven games produce PCM after an offline reload and the first real gesture', async ({ page, context }, info) => {
  await meter(page);
  await page.goto('/');
  await expect(page.locator('.offline')).toHaveText('Ready offline');
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await context.setOffline(true);
  await page.reload();
  const readings: Record<string, Reading> = {};

  await page.goto('/#/columns');
  readings.columns = await record(page, () => page.locator('.lc-seat[data-seat="0"] [data-slot="0"]').tap());

  await page.goto('/#/hearts');
  const card = page.locator('.ht-hand button').first();
  let previousOffset: number | undefined;
  for (let i = 0; i < 4; i++) {
    const cue = await record(page, () => card.tap());
    expect(cue.recordedOffsets).toHaveLength(1);
    expect(cue.recordedOffsets[0]).not.toBe(previousOffset);
    previousOffset = cue.recordedOffsets[0];
    await expect(card).toHaveAttribute('aria-pressed', String(i % 2 === 0));
    readings['card' + i] = cue;
  }

  await page.goto('/#/spades');
  await page.getByRole('combobox', {name:'Number of tricks to bid'}).selectOption('3');
  readings.bid = await record(page, () => page.getByRole('button', {name:'Bid',exact:true}).tap());

  await page.goto('/#/words');
  readings.tile = await record(page, () => page.locator('.ws-tile').first().tap());
  await expect(page.locator('.ws-picked')).toHaveCount(1);

  await page.goto('/#/solitaire');
  readings.draw = await record(page, () => page.locator('[data-stock]').click());
  expect(readings.draw.recordedOffsets).toHaveLength(1);
  await expect(page.getByRole('button', { name: /Undo/ })).toBeEnabled();

  await page.goto('/#/freecell');
  await page.locator('[data-at="t0"][data-count="1"]').click();
  readings.reserve = await record(page, () => page.locator('[data-at="c0"]').click());
  expect(readings.reserve.recordedOffsets).toHaveLength(1);
  await expect(page.locator('[data-at="c0"][data-count="1"]')).toHaveCount(1);

  await page.goto('/#/mines');
  readings.flag = await record(page, () => page.locator('[data-cell="0"]').click({ button: 'right' }));
  await expect(page.locator('[data-cell="0"]')).toHaveAccessibleName(/flagged/);
  readings.reveal = await record(page, () => page.locator('[data-cell="40"]').click());
  await expect(page.locator('[data-cell="40"]')).toHaveAccessibleName(/adjacent mines/);
  console.info(info.project.name, 'offline gameplay', JSON.stringify(readings));
  await info.attach('offline-game-sound-levels', { body: JSON.stringify(readings), contentType: 'application/json' });
});

test('gain follows the volume slider, and muted gameplay stays silent', async ({ page }, info) => {
  await meter(page);
  await page.goto('/#/settings');
  const preview = page.getByRole('button', { name: 'Preview sound' });
  const slider = page.getByRole('slider');
  await slider.fill('20');
  const reference = () => record(page, () => page.evaluate(() => window.parlorTestMeter.playReference()));
  const low = await record(page, () => preview.press('Enter'));
  const lowReference = await reference();
  await slider.fill('80');
  const high = await record(page, () => preview.click());
  const highReference = await reference();
  expect(high.peak).toBeGreaterThan(low.peak);
  const ratio = highReference.peak / lowReference.peak;
  expect(ratio).toBeGreaterThan(3.8);
  expect(ratio).toBeLessThan(4.2);

  await page.getByRole('checkbox', { name: 'Mute sound' }).check();
  await expect(preview).toBeDisabled();
  await page.goto('/#/words');
  const muted = await record(page, () => page.locator('.ws-tile').first().click(), false);
  await expect(page.locator('.ws-picked')).toHaveCount(1);
  await page.getByRole('button', { name: 'Unmute sound' }).first().click();
  const restored = await record(page, () => page.locator('.ws-tile').nth(1).click());
  await expect(page.locator('.ws-picked')).toHaveCount(2);
  console.info(info.project.name, 'volume', JSON.stringify({ low, high, lowReference, highReference, muted, ratio }));
  await info.attach('volume-and-mute', { body: JSON.stringify({ low, high, lowReference, highReference, ratio, muted, restored }), contentType: 'application/json' });
});

test('at 50% volume Hearts keeps ordinary moves soft and makes both scoring cards audible', async ({ page }, info) => {
  await meter(page);
  await page.goto('./#/settings');
  await page.getByRole('slider', { name: /Volume/ }).fill('50');
  let match = newMatch('sound/24', 'local', 'audio-fixture');
  for (let seat = 0; seat < 4; seat++) match = pass(match, seat, match.hands[seat].slice(0, 3));
  const positions = new Map<string, { state: Match; card: number }>();
  for (let i = 0; i < 52; i++) {
    const card = legalCards(match.hands[match.turn], match.trick, !match.history.length, match.broken)[0];
    const next = play(match, match.turn, card);
    const cue = tableSound(match, next)!;
    if (match.turn === 0 && !positions.has(cue)) positions.set(cue, { state: match, card });
    match = next.phase === 'trick' ? collect(next) : next;
  }
  expect([...positions.keys()].sort()).toEqual(['card', 'hearts', 'queen']);
  const readings: Record<string, Reading> = {};
  for (const [cue, { state, card }] of positions) {
    await page.goto('./');
    await expect(page.getByRole('heading', { name: 'Game room' })).toBeVisible();
    await page.evaluate(async state => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open('parlor-games');
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('saves', 'readwrite');
        tx.objectStore('saves').put({
          version: 2, slot: 'hearts', game: 'hearts', revision: 1, runId: state.runId,
          state, summary: 'Audio fixture', completed: false,
        });
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
      });
      db.close();
    }, state);
    await page.reload();
    await page.locator('a.game-card[href="#/hearts"]').click();
    const name = cardName(card);
    const choice = page.locator('.ht-hand').getByRole('button', { name: new RegExp('^' + name + '(,|$)') });
    readings[cue] = await record(page, () => choice.click());
  }
  expect(readings.card.peak).toBeLessThan(.035);
  for (const landmark of [readings.hearts, readings.queen]) {
    expect(landmark.peak).toBeGreaterThan(readings.card.peak);
    expect(landmark.peak).toBeLessThan(.07);
    expect(landmark.audibleMs).toBeGreaterThan(45);
  }
  console.info(info.project.name, 'Hearts landmarks', JSON.stringify(readings));
});

test('the preview speaker and its label stay centered on desktop and narrow screens', async ({ page }) => {
  await page.goto('./#/settings');
  const preview = page.getByRole('button', { name: 'Preview sound', exact: true });
  for (const [width, height, textScale] of [[1360, 768, 1], [390, 700, 1], [320, 568, 1], [320, 568, 2]]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(async scale => {
      document.documentElement.style.fontSize = 16 * scale + 'px';
      document.body.style.fontSize = 17 * scale + 'px';
      await document.fonts.ready;
    }, textScale);
    const box = await preview.evaluate(button => {
      const center = (rect: DOMRect) => (rect.top + rect.bottom) / 2;
      const bounds = button.getBoundingClientRect();
      const icon = button.querySelector('svg path')!.getBoundingClientRect();
      const text = document.createRange();
      text.selectNodeContents(button.lastChild!);
      const panel = button.closest('.preferences')!.getBoundingClientRect();
      return { iconOffset: center(icon) - center(bounds), labelOffset: center(text.getBoundingClientRect()) - center(bounds),
        height: bounds.height, bottomInset: panel.bottom - bounds.bottom,
        leftInset: bounds.left - panel.left, rightInset: panel.right - bounds.right, scrollWidth: document.documentElement.scrollWidth };
    });
    expect(Math.abs(box.iconOffset)).toBeLessThanOrEqual(1);
    expect(Math.abs(box.labelOffset)).toBeLessThanOrEqual(2);
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(Math.min(box.bottomInset, box.leftInset, box.rightInset)).toBeGreaterThanOrEqual(8);
    expect(box.scrollWidth).toBeLessThanOrEqual(width);
  }
});
