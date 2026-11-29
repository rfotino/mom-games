import { expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { test } from './rooms-fixture';

for (const variant of ['columns','hearts','spades']) {
  test(variant + ' guest chooses a seat before joining and keeps it after reload', async ({page,request,roomBase}, info) => {
    const base = process.env.MOM_GAMES_TEST_URL || roomBase;
    const api = base + 'api/' + (variant === 'columns' ? '' : variant + '/') + 'rooms';
    const host = {Authorization:'Bearer ' + randomUUID()};
    const created = await request.post(api,{headers:host,data:{name:'River'}});
    expect(created.ok()).toBe(true);
    const path = api + '/' + (await created.json()).id;
    const stream = page.waitForResponse(path+'/events');
    await page.setViewportSize({width:360,height:740});
    await page.goto(base + '#/' + variant + '/room/' + path.split('/').pop());
    expect((await stream).headers()['content-type']).toBe('text/event-stream');
    const number = variant === 'columns' ? 8 : 4;
    const seat = page.getByRole('button',{name:new RegExp('^Seat '+number+'(?:,|$)')});
    await expect(page.getByRole('region',{name:'Choose a seat'})).toBeVisible();
    await seat.focus();
    await page.keyboard.press('Space');
    await expect(seat).toHaveAttribute('aria-pressed','true');
    if (variant === 'spades') await expect(page.getByRole('button',{name:/Seat 3.*partner with River/})).toBeVisible();
    const join = page.getByRole('button',{name:'Join room',exact:true});
    await page.getByLabel('Your name').fill('Lane');
    await request.post(path+'/join',{headers:{Authorization:'Bearer '+randomUUID()},data:{name:'Robin',tableSeat:number-1}});
    await expect(join).toBeDisabled();
    await expect(page.getByText('Someone took that seat. Choose another.')).toBeVisible();
    const nextSeat = variant === 'columns' ? 6 : 2;
    await page.getByRole('button',{name:new RegExp('^Seat '+nextSeat+'(?:,|$)')}).click();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    if (process.env.SEAT_EVIDENCE) await page.screenshot({path:info.outputPath(variant+'-seat-picker.png')});
    await join.click();
    await expect(page.getByRole('heading',{name:'Waiting room'})).toBeVisible();
    const ready = await (await request.get(path,{headers:host})).json();
    expect(ready.tableSeats).toEqual([0,number-1,nextSeat-1]);
    expect((await request.post(path+'/move',{headers:host,data:{revision:ready.revision,action:{type:'start'}}})).ok()).toBe(true);
    const surface = page.locator(variant === 'columns' ? '.lc-self' : variant === 'spades' ? '.sp-surface' : '.ht-surface');
    await expect(surface).toHaveAttribute('data-seat','1');
    if (variant !== 'columns') await expect(page.locator('.ht-north')).toContainText('Robin');
    await page.reload();
    await expect(surface).toHaveAttribute('data-seat','1');
  });
}
