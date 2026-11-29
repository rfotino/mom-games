import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

if (!process.env.PLAYWRIGHT_BROWSERS_PATH && existsSync('artifacts/browsers'))
  process.env.PLAYWRIGHT_BROWSERS_PATH = resolve('artifacts/browsers');
const { chromium } = await import('playwright');
const url = process.argv[2] || 'http://127.0.0.1:4387/';
await mkdir('docs/screenshots', { recursive: true });
await mkdir('artifacts/review', { recursive: true });
const browser = await chromium.launch();
const report = {
  browser: browser.version(),
  viewport: '390×844, DPR 2, touch',
  cpuThrottle: 4,
  network: 'loopback, no network throttle',
};
try {
  const desktop = await browser.newContext({
    viewport: { width: 1360, height: 900 },
    colorScheme: 'light',
  });
  const page = await desktop.newPage();
  const thirdParty = [];
  page.on('request', (req) => {
    if (!req.url().startsWith(url)) thirdParty.push(req.url());
  });
  await page.goto(url);
  await page.locator('h1').waitFor();
  await page.evaluate(() => document.fonts.ready);
  await page.locator('.offline[data-ready=true]').waitFor();
  await page.screenshot({ path: 'docs/screenshots/room-desktop.png' });
  await page.goto(url + '#/mines');
  await page.locator('[data-cell="40"]').click();
  await page.screenshot({ path: 'docs/screenshots/mines-desktop.png' });
  report.thirdPartyRequests = thirdParty;
  await desktop.close();
  const mobile = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 2,
    colorScheme: 'light',
  });
  const phone = await mobile.newPage();
  const devtools = await mobile.newCDPSession(phone);
  await devtools.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await phone.goto(url);
  await phone.locator('.game-card').first().waitFor();
  await phone.evaluate(() => document.fonts.ready);
  await phone.screenshot({ path: 'docs/screenshots/room-phone.png' });
  const nav = await phone.evaluate(() => {
    const n = performance.getEntriesByType('navigation')[0];
    return {
      domContentLoadedMs: n.domContentLoadedEventEnd,
      loadMs: n.loadEventEnd,
      firstContentfulPaintMs: performance.getEntriesByName(
        'first-contentful-paint'
      )[0]?.startTime,
    };
  });
  report.coldStartup = nav;
  await phone.goto(url + '#/words');
  const tile = phone.locator('.ws-tile').first();
  await tile.waitFor();
  const latency = await phone.evaluateHandle(() => {
    const times = [];
    window.addEventListener(
      'click',
      (e) => {
        if (!e.target.closest('.ws-tile')) return;
        const start = e.timeStamp;
        requestAnimationFrame(() =>
          requestAnimationFrame(() => times.push(performance.now() - start))
        );
      },
      true
    );
    return times;
  });
  for (let i = 0; i < 40; i++) {
    await tile.tap();
    await phone.waitForFunction(({ samples, n }) => samples.length >= n, {
      samples: latency,
      n: i + 1,
    });
  }
  const summarize = (xs) => {
    const a = [...xs].sort((a, b) => a - b);
    const q = (p) => Number(a[Math.ceil(a.length * p) - 1].toFixed(2));
    return { n: a.length, median: q(0.5), p95: q(0.95), max: q(1) };
  };
  report.tapToFollowingPaintMs = summarize(await latency.jsonValue());
  const frames = await phone.evaluate(
    () =>
      new Promise((resolve) => {
        const samples = [];
        let last = 0;
        function frame(t) {
          if (last) samples.push(t - last);
          last = t;
          if (samples.length === 90) resolve(samples);
          else requestAnimationFrame(frame);
        }
        requestAnimationFrame(frame);
      })
  );
  report.animationFrameIntervalsMs = summarize(frames);
  await phone.goto(url + '#/mines');
  await phone.getByRole('button', { name: 'New board' }).click();
  await phone.getByLabel('Board size').selectOption('Expert');
  await phone.getByRole('button', { name: 'Deal new board' }).click();
  await phone.locator('[data-cell="0"]').tap();
  await phone
    .locator('[data-cell="1"]')
    .evaluate((e) => e.scrollIntoView({ inline: 'start', block: 'nearest' }));
  await phone.screenshot({ path: 'docs/screenshots/mines-phone.png' });
  const workerSamples = await phone.evaluate(async () => {
    const inv = await (await fetch('./offline-inventory.json')).json();
    const path = inv.find(([p]) => p.includes('generator.worker'))[0];
    const out = {};
    for (const [preset, width, height, mines] of [
      ['Beginner', 9, 9, 10],
      ['Intermediate', 16, 16, 40],
      ['Expert', 30, 16, 99],
    ]) {
      const samples = [];
      for (let i = 0; i < 9; i++) {
        const w = new Worker(new URL(path, document.baseURI), {
          type: 'module',
        });
        const start = performance.now();
        const result = await new Promise((resolve, reject) => {
          w.onmessage = (e) => resolve(e.data);
          w.onerror = reject;
          w.postMessage({
            seed: 'parlor-review-' + i,
            config: { width, height, mines, preset, mode: 'logic' },
            opening: [
              0,
              Math.floor(width / 2),
              Math.floor(height / 2) * width + Math.floor(width / 2),
            ][i % 3],
            batch: 0,
          });
        });
        samples.push({ ms: performance.now() - start, certified: !!result });
        w.terminate();
      }
      out[preset] = samples;
    }
    return out;
  });
  report.noGuessWorker = Object.fromEntries(
    Object.entries(workerSamples).map(([name, a]) => [
      name,
      {
        ...summarize(a.map((s) => s.ms)),
        certified: a.filter((s) => s.certified).length,
      },
    ])
  );
  await mobile.close();
  console.log(JSON.stringify(report, null, 2));
  await writeFile(
    'artifacts/review/performance.json',
    JSON.stringify(report, null, 2) + '\n'
  );
} finally {
  await browser.close();
}
