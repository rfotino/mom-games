import { expect, type Page } from '@playwright/test';
import { test } from './rooms-fixture';

test.use({hasTouch:true});

const hand = (page:Page) => page.getByRole('group',{name:'Your hand'});
const passButton = (page:Page) => page.getByRole('button',{name:'Pass 3/3',exact:true});
const handIds = (page:Page) => hand(page).locator('button').evaluateAll(
  cards => cards.map(card => card.getAttribute('data-card')),
);

async function choosePass(page:Page, touch = false) {
  const cards = hand(page).getByRole('button');
  for (const index of [1,5,9]) {
    if (touch) await cards.nth(index).tap({position:{x:4,y:12}});
    else await cards.nth(index).press('Enter');
  }
  const chosen = await hand(page).locator('[aria-pressed="true"]').evaluateAll(
    buttons=>buttons.map(button=>button.getAttribute('data-card')),
  );
  expect(chosen).toHaveLength(3);
  await passButton(page).click();
  return chosen;
}

test('two people join Hearts with computers, pass privately, reconnect and see the same completed trick', async ({
  page, browser, roomBase,
}) => {
  await page.goto(roomBase+'#/hearts');
  const drafted = hand(page).getByRole('button').first();
  await drafted.click();
  await expect(drafted).toHaveAttribute('aria-pressed','true');
  const soloName = await drafted.getAttribute('aria-label');
  await page.getByRole('link',{name:/Play with family/i}).click();
  await expect(page).toHaveURL(/#\/hearts\/online$/);
  await page.getByLabel('Your name').fill('Robin');
  await page.getByRole('button',{name:'Create room',exact:true}).click();
  const invite = await page.getByRole('textbox',{name:'Invitation link'}).inputValue();
  expect(invite).toMatch(/#\/hearts\/room\/[a-f0-9]{24}$/);
  const start = page.getByRole('button',{name:'Start match',exact:true});
  await expect(start).toBeDisabled();

  const guestContext = await browser.newContext({viewport:{width:360,height:640},hasTouch:true});
  try {
    const guest = await guestContext.newPage();
    await guest.goto(invite);
    await guest.getByLabel('Your name').fill('River');
    await guest.getByRole('button',{name:'Join room',exact:true}).tap();
    await expect(page.getByText(/two computer players will join/i)).toBeVisible();
    await start.click();
    await expect(page.locator('.ht-surface')).toHaveAttribute('data-seat','0');
    await expect(guest.locator('.ht-surface')).toHaveAttribute('data-seat','1');
    const people = [page,guest];
    for (const view of people) {
      await expect(hand(view).getByRole('button')).toHaveCount(13);
      await expect(view.locator('.ht-arena .ht-seat[data-player="computer"]')).toHaveCount(2);
      await expect(view.locator('.ht-arena .ht-south')).toBeVisible();
    }
    expect(await guest.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    const original = await Promise.all(people.map(handIds));
    expect(new Set(original.flat()).size).toBe(26);

    const sent = await choosePass(page);
    await expect(page.getByText('Pass sent to River',{exact:true})).toBeVisible();
    await expect(hand(page).locator('button:enabled')).toHaveCount(0);
    await page.reload();
    await expect(page.getByText('Pass sent to River',{exact:true})).toBeVisible();
    await expect(hand(page).getByRole('button')).toHaveCount(10);
    const visible = await hand(page).getByRole('button').evaluateAll(cards=>cards.map(card=>card.getAttribute('data-card')));
    expect(visible).toEqual(original[0].filter(card=>!sent.includes(card)));
    await expect(hand(page).locator('button:enabled')).toHaveCount(0);
    expect(await handIds(guest)).toEqual(original[1]);
    await guestContext.setOffline(true);
    await expect(guest.getByRole('status').filter({hasText:'Reconnecting to your table'})).toBeVisible({timeout:15000});
    await expect(hand(guest).locator('button:enabled')).toHaveCount(0);
    await guestContext.setOffline(false);
    await expect(hand(guest).locator('button:enabled')).toHaveCount(13);
    await choosePass(guest,true);
    await expect(guest.locator('.ht-surface')).toHaveAttribute('data-phase','play');
    expect(await handIds(guest)).toEqual(expect.arrayContaining(sent));

    const played = new Set<Page>();
    for (let play=0; play<2; play++) {
      const waiting = people.filter(person=>!played.has(person));
      let acting:Page | undefined;
      await expect.poll(async()=>{
        for (const person of waiting) {
          if (await hand(person).locator('button:enabled').count()) {
            acting = person;
            return true;
          }
        }
        return false;
      },{timeout:15000}).toBe(true);
      await hand(acting!).locator('button:enabled').first().press('Enter');
      await expect(hand(acting!).getByRole('button')).toHaveCount(12);
      played.add(acting!);
    }
    for (const person of people) {
      await person.getByRole('button',{name:'Review last trick'}).click({timeout:15000});
      await expect(person.locator('.ht-review-cards [role="img"]')).toHaveCount(4);
    }
    const reviewed = await Promise.all(people.map(view=>view.locator('.ht-review-cards [role="img"]')
      .evaluateAll(cards=>cards.map(card=>card.getAttribute('aria-label')))));
    expect(reviewed[0]).toEqual(reviewed[1]);
    expect(new Set(reviewed[0]).size).toBe(4);

    await page.goto(roomBase+'#/hearts');
    await expect(hand(page).getByRole('button',{name:soloName!,exact:true})).toHaveAttribute('aria-pressed','true');
  } finally {
    await guestContext.close();
  }
});
