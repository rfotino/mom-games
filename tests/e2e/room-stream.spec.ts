import { expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { test } from './rooms-fixture';

for (const variant of ['columns','hearts','spades','words']) {
  test(variant + ' pushes lobby updates with ordinary room reads blocked', async ({page,request,roomBase}) => {
    const base = process.env.MOM_GAMES_TEST_URL || roomBase;
    const api = base + 'api/' + (variant === 'columns' ? '' : variant + '/') + 'rooms';
    const create = await request.post(api, {headers:{Authorization:'Bearer '+randomUUID()},data:{name:'River'}});
    expect(create.ok()).toBe(true);
    const {id} = await create.json();
    const path = api + '/' + id;
    await page.addInitScript(url => {
      const original = window.fetch.bind(window);
      window.fetch = (input, init) => new URL(String(input), document.baseURI).href === url && !init?.body
        ? Promise.reject(Error('Polling blocked for this test')) : original(input, init);
    },path);
    const stream = page.waitForResponse(path + '/events');
    await page.goto(base+'#/'+variant+'/room/'+id);
    expect((await stream).headers()['content-type']).toBe('text/event-stream');
    const roster = page.getByRole('list',{name:'Players in room'});
    await expect(roster).toContainText('River');
    const join = await request.post(path+'/join',{headers:{Authorization:'Bearer '+randomUUID()},data:{name:'Robin'}});
    expect(join.ok()).toBe(true);
    await expect(roster).toContainText('Robin');
  });
}

test('a dropped stream polls and resumes streaming without a reload', async ({page, request, roomBase}) => {
  const api = roomBase+'api/words/rooms';
  const host = await request.post(api,{headers:{Authorization:'Bearer '+randomUUID()},data:{name:'River'}});
  const {id} = await host.json();
  const path = api+'/'+id;
  await page.clock.install();
  await page.addInitScript(() => {
    const original = window.fetch.bind(window);
    window.fetch = (input, init) => {
      if (!String(input).endsWith('/events')) return original(input,init);
      const controller = new AbortController();
      init?.signal?.addEventListener('abort',()=>controller.abort(),{once:true});
      window.addEventListener('drop-test-stream',()=>controller.abort(),{once:true});
      return original(input,{...init,signal:controller.signal});
    };
  });
  const roster = page.getByRole('list',{name:'Players in room'});
  await page.goto(roomBase+'#/words/room/'+id);
  await expect(roster).toContainText('River');
  const polled = page.waitForResponse(path);
  await page.evaluate(()=>window.dispatchEvent(new Event('drop-test-stream')));
  expect((await polled).ok()).toBe(true);
  const join = async (name:string) => {
    expect((await request.post(path+'/join',{headers:{Authorization:'Bearer '+randomUUID()},data:{name}})).ok()).toBe(true);
  };
  await join('Robin');
  await page.clock.runFor(2100);
  await expect(roster).toContainText('Robin');
  const recovered = page.waitForResponse(path+'/events');
  await page.clock.fastForward(30_000);
  expect((await recovered).headers()['content-type']).toBe('text/event-stream');
  await join('June');
  await expect(roster).toContainText('June');
});
