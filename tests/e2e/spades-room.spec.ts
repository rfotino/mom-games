import { expect, type BrowserContext, type Page } from '@playwright/test';
import { test } from './rooms-fixture';

const names = ['Robin', 'River', 'Morgan', 'Lane'];
const seats = [0, 2, 1, 3];
const surface = (p: Page) => p.locator('.sp-surface');
const cards = (p: Page) => p.getByRole('group', {name:'Your hand'}).locator('button');
const handIds = (p: Page) => cards(p).evaluateAll(nodes => nodes.map(n => n.getAttribute('data-card')));

for (const count of [2, 3, 4]) {
  test(count + ' family players bid clockwise, recover private hands and share a trick', async ({page,browser,roomBase},info) => {
    const base = process.env.SPADES_ROOM_TEST_URL || roomBase;
    const full = process.env.SPADES_FULL_HAND === '1';
    test.setTimeout(full ? 185000 : 60000);
    const contexts: BrowserContext[] = [];
    const people = [page];
    try {
      await page.goto(base + '#/spades');
      await page.getByRole('link',{name:'Play with family'}).click();
      await expect(page).toHaveTitle('Spades with family · Mom Games');
      await page.getByLabel('Your name').fill(names[0]);
      await page.getByRole('button',{name:'Create room',exact:true}).click();
      const invite = await page.getByRole('textbox',{name:'Invitation link'}).inputValue();
      expect(invite).toContain('#/spades/room/');
      const start = page.getByRole('button',{name:'Start match',exact:true});
      await expect(start).toBeDisabled();

      for (let i = 1; i < count; i++) {
        const context = await browser.newContext({viewport:{width:360,height:740},hasTouch:true,reducedMotion:'reduce'});
        contexts.push(context);
        const guest = await context.newPage();
        people.push(guest);
        await guest.goto(invite);
        await guest.getByLabel('Your name').fill(names[i]);
        await guest.getByRole('button',{name:'Join room',exact:true}).tap();
      }
      await expect(page.getByRole('list',{name:'Players in room'}).locator('li[data-occupied]')).toHaveCount(count);
      await expect(page.getByText('Robin and River play as partners.')).toBeVisible();
      await start.click();
      for (let i = 0; i < count; i++) {
        await expect(surface(people[i])).toHaveAttribute('data-seat', String(seats[i]));
        await expect(cards(people[i])).toHaveCount(13);
        await expect(people[i].locator('.ht-seat[data-player="computer"]')).toHaveCount(4 - count);
      }
      const hands = await Promise.all(people.map(handIds));
      expect(new Set(hands.flat()).size).toBe(13 * count);
      const guest = people[1];
      await expect(page.locator('.ht-north')).toContainText(names[1]);
      await expect(guest.locator('.ht-north')).toContainText(names[0]);
      await guest.getByRole('button',{name:'Room',exact:true}).click();
      const roster = guest.getByRole('dialog').getByRole('listitem');
      await expect(roster.filter({hasText:names[1]})).toContainText('You');
      await expect(roster.filter({hasText:names[0]})).toContainText('Host');
      await guest.getByRole('button',{name:'Close',exact:true}).click();

      for (const seat of [0,1,2,3]) {
        const player = people[seats.indexOf(seat)];
        if (!player) continue;
        await player.getByRole('combobox',{name:'Number of tricks to bid'}).selectOption(seat === 2 ? '0' : '3');
        await player.getByRole('button',{name:'Bid',exact:true}).click();
      }
      await expect(surface(guest)).toHaveAttribute('data-phase','play');
      await guest.reload();
      await expect(surface(guest)).toHaveAttribute('data-seat','2');
      await expect(guest.locator('.ht-south small')).toHaveAttribute('aria-label',/Bid Nil/i);
      expect(await handIds(guest)).toEqual(hands[1]);

      const humanMoves = count * (full ? 13 : 1);
      for (let move = 0; move < humanMoves; move++) {
        let actor: Page | undefined;
        await expect.poll(async () => {
          const active = await Promise.all(people.map(p => p.locator('.sp-surface[data-phase="play"] .ht-hand button:enabled').count()));
          actor = people[active.findIndex(n => n > 0)];
          return !!actor;
        },{timeout:18000,intervals:[100,180,300]}).toBe(true);
        const before = await cards(actor!).count();
        await actor!.locator('.ht-hand button:enabled').first().press('Enter');
        await expect(cards(actor!)).toHaveCount(before - 1);
      }
      if (full) {
        const score = (p: Page) => p.getByRole('table',{name:'Hand 1 scores'});
        await expect(score(guest)).toBeVisible();
        const result = await score(guest).innerText();
        await expect(score(page)).toHaveText(await score(guest).textContent() || '');
        await guest.reload();
        await expect(score(guest)).toBeVisible();
        expect(await score(guest).innerText()).toBe(result);
        await guest.screenshot({path:info.outputPath('guest-scores.png')});
      }
      for (const player of [page,guest]) {
        await player.getByRole('button',{name:'Review last trick'}).click();
        await expect(player.getByRole('dialog').getByRole('img')).toHaveCount(4);
      }
    } finally {
      await Promise.all(contexts.map(context => context.close()));
    }
  });
}
