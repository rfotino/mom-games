import { test, expect, type Page } from '@playwright/test';
import { once } from 'node:events';
import {
  mkdtemp,
  cp,
  appendFile,
  readFile,
  writeFile,
  mkdir,
} from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { resolve, join } from 'node:path';
import type { Server } from 'node:http';
import { staticServer } from '../../tools/serve.mjs';

async function listen(server: Server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return 'http://127.0.0.1:' + (server.address() as { port: number }).port;
}
async function shut(server: Server) {
  if (!server.listening) return;
  const closed = once(server, 'close');
  server.close();
  server.closeAllConnections();
  await closed;
}
async function ready(page: Page) {
  await expect(page.locator('.offline')).toHaveText('Ready offline');
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
}

test('cold reopen from a stopped subdirectory host plays all seven unopened games', {tag: '@smoke'}, async ({
  browser,
}, info) => {
  test.setTimeout(100000);
  await mkdir(info.outputDir, { recursive: true });
  const profile = await mkdtemp(join(info.outputDir, 'offline-profile-'));
  const server = staticServer('dist', '/table/');
  const url = (await listen(server)) + '/table/';
  const open = () =>
    browser
      .browserType()
      .launchPersistentContext(profile, info.project.use.launchOptions);
  let context = await open();
  try {
    const first = await context.newPage();
    const external: string[] = [];
    first.on('request', (req) => {
      if (!req.url().startsWith(url)) external.push(req.url());
    });
    await first.goto(url);
    await ready(first);
    const inventory = await first.evaluate(async () => {
      const rows = await (await fetch('./offline-inventory.json')).json();
      const store = await caches.open(
        (await caches.keys()).find((k) => k.includes(location.href))!
      );
      return Promise.all(
        rows.map(async ([name]: [string]) => [
          name,
          !!(await store.match(new URL(name, location.href))),
        ])
      );
    });
    expect(inventory.every(([, ok]: [string, boolean]) => ok)).toBe(true);
    expect(external).toEqual([]);
    await context.close();
    await shut(server);
    context = await open();
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('requestfailed', (request) => {
      if (request.url() !== url + 'sw.js') errors.push(request.url());
    });
    page.on('request', (req) => {
      if (!req.url().startsWith(url)) external.push(req.url());
    });
    await page.goto(url);
    await ready(page);
    const favicon = await page.locator('link[rel="icon"][type="image/x-icon"]').evaluate(async link => {
      const image = new Image();
      image.src = (link as HTMLLinkElement).href;
      await image.decode();
      return { url: image.src, width: image.naturalWidth };
    });
    expect(favicon.url).toBe(url + 'favicon.ico');
    expect(favicon.width).toBeGreaterThanOrEqual(16);
    await page.locator('a.game-card[href="#/spades"]').click();
    await page.getByRole('combobox', {name:'Number of tricks to bid'}).selectOption('3');
    await page.getByRole('button', {name:'Bid',exact:true}).click();
    const lead = page.locator('.sp-game .ht-hand button:enabled').first();
    await lead.click();
    await expect(page.locator('.sp-game .ht-hand [data-card]')).toHaveCount(12);
    await page.getByRole('link', {name:'Game room',exact:true}).first().click();
    await page.locator('a.game-card[href="#/words"]').click();
    await page.locator('.ws-tile').first().click();
    await expect(page.locator('.ws-picked')).toHaveCount(1);
    await page.goto(url + '#/columns');
    const grid = page.locator('.lc-seat[data-seat="0"]');
    await expect(grid.locator('button[data-slot]')).toHaveCount(12);
    const openingCard = grid.locator('[data-slot="0"]');
    await openingCard.click();
    await expect(openingCard).toBeDisabled();
    await page.goto(url + '#/hearts');
    await expect(page.locator('.ht-hand button')).toHaveCount(13);
    for (let i = 0; i < 3; i++)
      await page.locator('.ht-hand button').nth(i).click();
    await page.getByRole('button', { name: 'Pass 3/3' }).click();
    await expect(page.locator('.ht-status')).toContainText('Your turn');
    await page.locator('.ht-hand button:enabled').first().click();
    await page.goto(url + '#/solitaire');
    await page.locator('[data-stock]').click();
    await expect(page.getByRole('button', { name: /Undo/ })).toBeEnabled();
    await page.goto(url + '#/freecell');
    await page.locator('[data-at="t0"][data-count="1"]').click();
    await page.locator('[data-at="c0"]').click();
    await expect(page.locator('[data-at="c0"][data-count="1"]')).toHaveCount(1);
    await page.goto(url + '#/mines');
    await page.getByRole('button', { name: 'Game settings' }).click();
    await page.getByLabel('Generation').selectOption('logic');
    await page.getByRole('button', { name: 'Start new board' }).click();
    await page.locator('[data-cell="40"]').click();
    await expect(page.locator('[data-cell="40"]')).toHaveAccessibleName(
      /adjacent mines/
    );
    await page.goto(url + '#/credits');
    await page.getByRole('link', { name: /Full attributions/ }).click();
    await expect(
      page.getByRole('heading', { name: 'Credits and licenses' })
    ).toBeVisible();
    expect(errors).toEqual([]);
    expect(external).toEqual([]);
  } finally {
    await context.close();
    await shut(server);
  }
});

test('a verified update activates with live tables and safely applies offline on navigation or a single reload', async ({
  context,
  page,
}, info) => {
  test.setTimeout(110000);
  await mkdir(info.outputDir, { recursive: true });
  const next = await mkdtemp(join(info.outputDir, 'update-'));
  const original = await mkdtemp(join(info.outputDir, 'original-'));
  await cp('dist', original, { recursive: true });
  await cp('dist', next, { recursive: true });
  const oldChunk = 'assets/old-table-Ab123cd4.js';
  await writeFile(
    join(original, oldChunk),
    "export const version = 'original table';"
  );
  const buildRelease = (dir: string) => {
    const output = execFileSync(process.execPath, ['tools/offline.mjs', dir], {
      encoding: 'utf8',
    });
    const id = /Offline release ([0-9a-f]{20})/.exec(output)?.[1];
    if (!id) throw Error('Missing production release ID');
    return id;
  };
  const oldId = buildRelease(original);
  await appendFile(
    join(next, 'licenses/asset-notes.txt'),
    '\nRelease upgrade test edition.\n'
  );
  const newId = buildRelease(next);
  expect(newId).not.toBe(oldId);
  let generation: 'original' | 'broken' | 'updated' = 'original';
  const failedAsset = Promise.withResolvers<void>();
  const releaseFailure = Promise.withResolvers<void>();
  const server = staticServer(original, '/', async (name, _req, res) => {
    if (generation === 'original') return false;
    if (generation === 'broken' && name === 'licenses/asset-notes.txt') {
      failedAsset.resolve();
      await releaseFailure.promise;
      res.writeHead(503).end();
      return true;
    }
    if (name === oldChunk) {
      res.writeHead(404).end();
      return true;
    }
    if (
      [
        'index.html',
        'sw.js',
        'offline-inventory.json',
        'licenses/asset-notes.txt',
      ].includes(name)
    ) {
      res.writeHead(200, {
        'Content-Type':
          name === 'sw.js'
            ? 'text/javascript'
            : name.endsWith('json')
              ? 'application/json'
              : name === 'index.html'
                ? 'text/html'
                : 'text/plain',
        'Cache-Control': 'no-store',
      });
      res.end(await readFile(join(next, name)));
      return true;
    }
    return false;
  });
  const url = (await listen(server)) + '/';
  try {
    await page.goto(url + '#/mines');
    await ready(page);
    await page.locator('[data-cell="5"]').click({ button: 'right' });
    await page.waitForFunction(async () => {
      const db = await new Promise<IDBDatabase>((resolve) => {
        const req = indexedDB.open('parlor-games');
        req.onsuccess = () => resolve(req.result);
      });
      return new Promise<boolean>((resolve) => {
        const tx = db.transaction('saves', 'readwrite');
        const store = tx.objectStore('saves');
        const req = store.get('mines');
        req.onsuccess = () => {
          const row = req.result;
          if (row?.state?.marks[5] !== 2) return;
          const { state, ...legacy } = row;
          store.put({ ...legacy, version: 1, data: state });
        };
        tx.oncomplete = () => {
          db.close();
          resolve(req.result?.state?.marks[5] === 2);
        };
      });
    });
    const second = await context.newPage();
    await second.goto(url);
    await ready(second);
    const direct = await context.newPage();
    await direct.goto(url + '#/freecell');
    await ready(direct);
    await direct.locator('[data-at="t0"][data-count="1"]').click();
    await direct.locator('[data-at="c0"]').click();
    await expect(direct.locator('[data-at="c0"][data-count="1"]')).toHaveCount(1);
    const lobby = await context.newPage();
    await lobby.goto(url);
    await ready(lobby);
    const old = await page.evaluate(() => caches.keys());
    const stamp = (client: Page) =>
      client.locator('meta[name="parlor-release"]');
    await expect(stamp(page)).toHaveAttribute('content', oldId);
    generation = 'broken';
    const firstUpdate = page.evaluate(async () => {
      const registration = await navigator.serviceWorker.ready;
      await registration.update();
    });
    await failedAsset.promise;
    const candidate = await page.waitForFunction(
      async () => (await navigator.serviceWorker.ready).installing
    );
    await expect
      .poll(() => page.evaluate(() => caches.keys()))
      .toHaveLength(old.length + 1);
    releaseFailure.resolve();
    await firstUpdate;
    await expect
      .poll(() => candidate.evaluate((worker) => worker.state))
      .toBe('redundant');
    await expect.poll(() => page.evaluate(() => caches.keys())).toEqual(old);
    await second.locator('a.game-card[href="#/words"]').click();
    const tiles = second.locator('.ws-tile');
    await tiles.first().click();
    await expect(second.locator('.ws-picked')).toHaveCount(1);

    const controller = await page.evaluateHandle(
      () => navigator.serviceWorker.controller
    );
    await context.setOffline(true);
    generation = 'updated';
    await second.bringToFront();
    await context.setOffline(false);
    await page.waitForFunction(
      (before) =>
        !!navigator.serviceWorker.controller &&
        navigator.serviceWorker.controller !== before,
      controller,
      { timeout: 25000 }
    );
    await lobby.bringToFront();
    await expect(stamp(lobby)).toHaveAttribute('content', newId);
    for (const client of [page, second, direct]) {
      await expect(stamp(client)).toHaveAttribute('content', oldId);
    }
    await expect(second.locator('.ws-picked')).toHaveCount(1);
    await tiles.nth(1).click();
    await expect(second.locator('.ws-picked')).toHaveCount(2);

    await shut(server);
    await context.setOffline(true);
    const stillLoadable = await page.evaluate(async (chunk) => {
      const module = await import(new URL(chunk, document.baseURI).href);
      return module.version;
    }, oldChunk);
    expect(stillLoadable).toBe('original table');

    await second.getByRole('link', { name: 'Game room', exact: true }).click();
    await expect(
      second.getByRole('heading', { name: 'Game room' })
    ).toBeVisible();
    await expect(stamp(second)).toHaveAttribute('content', newId);
    await expect(stamp(page)).toHaveAttribute('content', oldId);
    await direct.goto(url + '#/hearts');
    await expect(direct.locator('.ht-hand button')).toHaveCount(13);
    await expect(stamp(direct)).toHaveAttribute('content', newId);

    await page.reload();
    await ready(page);
    await expect(stamp(page)).toHaveAttribute('content', newId);
    await expect(page.locator('[data-cell="5"]')).toHaveAccessibleName(
      /flagged/
    );
    await expect
      .poll(() =>
        page.evaluate(async () =>
          (await fetch('./licenses/asset-notes.txt')).text()
        )
      )
      .toContain('upgrade test edition');
  } finally {
    releaseFailure.resolve();
    await shut(server);
  }
});

test('a first visit can retry an incomplete download and then play without gameplay requests reaching the host', async ({
  page,
}) => {
  let missing = true;
  const requests: string[] = [];
  const server = staticServer('dist', '/', (name, req, res) => {
    requests.push(name);
    if (missing && name === 'audio/card.ogg') {
      res.writeHead(503).end();
      return true;
    }
    return false;
  });
  const url = (await listen(server)) + '/';
  try {
    await page.goto(url);
    await expect(page.locator('.offline')).toHaveText(
      'Offline download paused'
    );
    await expect(
      page.getByRole('heading', { name: 'Game room' })
    ).toBeVisible();
    missing = false;
    await page.getByRole('button', { name: 'Retry download' }).click();
    await ready(page);
    requests.length = 0;
    for (const [route, selector] of [
      ['words', '.ws-tile'],
      ['hearts', '.ht-hand button'],
      ['solitaire', '[data-stock]'],
      ['freecell', '[data-at="t0"][data-count="1"]'],
      ['mines', '[data-cell="4"]'],
    ]) {
      await page.goto(url + '#/' + route);
      await page.locator(selector).first().click();
    }
    await page.goto(url + '#/credits');
    await page.getByRole('link', { name: /Full attributions/ }).click();
    await expect(
      page.getByRole('heading', { name: 'Credits and licenses' })
    ).toBeVisible();
    expect(
      requests.filter((name) => name !== 'sw.js' && name !== 'favicon.ico')
    ).toEqual([]);
  } finally {
    await shut(server);
  }
});
