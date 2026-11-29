import { expect, type Page } from '@playwright/test';
import { test } from './rooms-fixture';
import { randomBytes } from 'node:crypto';
test.use({hasTouch:true});

async function createRoom(page: Page) {
  await page.getByLabel('Your name').fill('Sam');
  await page.getByRole('button', {name:'Create room',exact:true}).click();
  await expect(page).toHaveURL(/#\/columns\/room\/[a-f0-9]{24}$/);
  await expect(page.getByRole('textbox', {name:'Invitation link'})).toHaveValue(page.url());
  return page.url();
}

test('two private browsers reveal together, reconnect during a private draw and preserve solo play', async ({page, browser, roomBase},info) => {
  const base = process.env.FLY_LOW_ROOM_TEST_URL || roomBase;
  await page.goto(base + '#/columns');
  await page.locator('.lc-self [data-slot="3"]').click();
  const soloCard = await page.locator('.lc-self [data-slot="3"] .lc-number').innerText();
  await page.getByRole('link', {name:/Play with family/i}).click();
  const invite = await createRoom(page);
  const start = page.getByRole('button', {name:'Start match',exact:true});
  await expect(start).toBeDisabled();
  const guestContext = await browser.newContext({viewport:{width:390,height:844},hasTouch:true});
  try {
    const guest = await guestContext.newPage();
    await guest.goto(invite);
    await guest.getByLabel('Your name').fill('River');
    await guest.getByRole('button', {name:'Join room',exact:true}).tap();
    await expect(page.getByRole('list',{name:'Players in room'})).toContainText('River');
    await start.click();
    await expect(page.locator('.lc-self')).toHaveAttribute('data-seat','0');
    await expect(guest.locator('.lc-self')).toHaveAttribute('data-seat','1');
    const hostGrid = page.locator('.lc-self'), guestGrid = guest.locator('.lc-self');
    const table = page.locator('.lc-table');
    await expect(hostGrid.locator('button:enabled')).toHaveCount(12);
    await expect(guestGrid.locator('button:enabled')).toHaveCount(12);
    await expect(table.locator('.lc-seat[data-active]')).toHaveCount(0);
    await guestGrid.locator('[data-slot="0"]').tap();
    const firstGuestCard = await guestGrid.locator('[data-slot="0"] .lc-number').innerText();
    await guest.reload();
    await expect(guestGrid.locator('[data-slot="0"] .lc-number')).toHaveText(firstGuestCard);
    await expect(guestGrid.locator('button:enabled')).toHaveCount(11);
    await expect(page.locator('.lc-rival .lc-number')).toHaveCount(1);

    await Promise.all([hostGrid.locator('[data-slot="0"]').click(), guestGrid.locator('[data-slot="1"]').tap()]);
    await expect(guestGrid.locator('button:enabled')).toHaveCount(0);
    await expect(guestGrid.locator('.lc-number')).toHaveCount(2);
    await expect(guest.locator('.lc-stock')).toBeDisabled();
    await expect(guest.getByRole('heading',{name:'Your cards are ready'})).toBeVisible();
    await expect(guest.locator('.lc-status')).toContainText('Waiting for Sam');
    await expect(guest.locator('.lc-rival .lc-number')).toHaveCount(1);
    await expect(hostGrid.locator('.lc-number')).toHaveCount(1);
    await expect(hostGrid.locator('button:enabled')).toHaveCount(11);
    await expect(table).toHaveAttribute('data-phase','opening');
    if (process.env.FLY_LOW_EVIDENCE) await guest.screenshot({animations:'disabled',path:info.outputPath('guest-ready.png')});

    await hostGrid.locator('[data-slot="1"]').click();
    await expect(table).toHaveAttribute('data-phase','draw');
    await expect(guest.locator('.lc-table')).toHaveAttribute('data-phase','draw');
    const starter = Number(await table.getAttribute('data-turn'));
    const sums = await table.locator('.lc-seat').evaluateAll(grids =>
      grids.map(grid => ({seat:Number(grid.getAttribute('data-seat')),
        sum:[...grid.querySelectorAll('.lc-number')].reduce((n,c) => n + Number(c.textContent?.replace('−','-')),0)})));
    expect(sums.find(player => player.seat === starter)?.sum).toBe(Math.max(...sums.map(player => player.sum)));
    const [active, other] = starter === 0 ? [page,guest] : [guest,page];
    await expect(active.locator('.lc-stock')).toBeEnabled();
    await expect(other.locator('.lc-stock')).toBeDisabled();
    await expect(active.locator('.lc-self .lc-turn-flag')).toHaveText('Your turn');
    await expect(other.locator('.lc-rival[data-active]')).toHaveCount(1);
    await active.locator('.lc-stock').click();
    await expect(active.locator('.lc-held .lc-number')).toBeVisible();
    const drawn = await active.locator('.lc-held .lc-number').innerText();
    await expect(other.locator('.lc-table')).toHaveAttribute('data-phase','holding');
    await expect(other.locator('.lc-held .lc-number')).toHaveCount(0);
    const inactiveCards = other.locator('.lc-self button:enabled');
    await expect(inactiveCards).toHaveCount(0);

    await active.context().setOffline(true);
    await expect(active.getByRole('status').filter({hasText:'Reconnecting to your table'})).toBeVisible({timeout:15000});
    await expect(active.locator('.lc-discard')).toBeDisabled();
    await active.context().setOffline(false);
    await expect(active.locator('.lc-discard')).toBeEnabled({timeout:15000});
    await active.reload();
    await expect(active.locator('.lc-held .lc-number')).toHaveText(drawn);
    await active.locator('.lc-discard').click();
    await expect(active.locator('.lc-table')).toHaveAttribute('data-phase','reveal');
    await expect(active.locator('.lc-self button:enabled')).toHaveCount(10);
    await active.locator('.lc-self [data-slot="2"]').click();
    await expect(other.locator('.lc-stock')).toBeEnabled();
    await expect(other.locator('.lc-discard .lc-number')).toHaveText(drawn);
    await page.goto(base+'#/columns');
    await expect(page.locator('.lc-self [data-slot="3"] .lc-number')).toHaveText(soloCard);
    await expect(page.locator('.lc-self .lc-number')).toHaveCount(1);
  } finally {
    await guestContext.close();
  }
});

test('eight claimed seats stay readable on a phone and a ninth person cannot take one', async ({page, request, browser, roomBase:base}) => {
  await page.setViewportSize({width:360,height:640});
  await page.goto(base+'#/columns/online');
  const invite = await createRoom(page);
  const id = invite.split('/').pop()!;
  for (const name of ['Alex','Blair','Casey','Drew','Eden','Finn','Gale']) {
    const token = randomBytes(32).toString('hex');
    const joined = await request.post(base+'api/rooms/'+id+'/join', {
      headers:{Authorization:'Bearer '+token}, data:{name},
    });
    expect(joined.ok()).toBe(true);
  }
  const start = page.getByRole('button',{name:'Start match',exact:true});
  await expect(page.getByRole('list',{name:'Players in room'})).toContainText('Gale');
  const newcomer = await browser.newPage({viewport:{width:360,height:640}});
  try {
    await newcomer.goto(invite);
    await expect(newcomer.getByText(/room is full|table .*full|all (eight|8) seats/i).first()).toBeVisible();
    await start.click();
    const table = page.locator('.lc-table');
    await expect(table.locator('.lc-self button[data-slot]')).toHaveCount(12);
    await expect(table.getByRole('button',{name:/Inspect .*cards/})).toHaveCount(7);
    const mine = table.locator('.lc-self [data-slot="11"]');
    await mine.tap();
    await expect(mine.locator('.lc-number')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await table.getByRole('button',{name:/Inspect Gale/}).click();
    await expect(page.getByRole('dialog')).toContainText('Gale');
  } finally {
    await newcomer.close();
  }
});
