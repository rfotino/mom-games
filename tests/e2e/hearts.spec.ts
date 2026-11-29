import {expect,test,type Page} from '@playwright/test';
import {names,newMatch,nextHand,pass,type Match} from '../../src/games/hearts/rules';
import {cardName} from '../../src/shared/cards';

async function seed(page:Page,match:Match,speed: 'normal' | 'fast' | 'instant' = 'instant', reducedMotion=true){
  await page.goto('./');
  await expect(page.getByRole('heading',{name:'Game room'})).toBeVisible();
  await page.evaluate(async ({state,speed,reducedMotion})=>{
    const db=await new Promise<IDBDatabase>((resolve,reject)=>{
      const req=indexedDB.open('parlor-games');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
    });
    await new Promise<void>((resolve,reject)=>{
      const tx=db.transaction(['saves','preferences'],'readwrite');
      tx.objectStore('saves').put({version:2,slot:'hearts',game:'hearts',revision:1,runId:state.runId,state,summary:'Hearts test',completed:false});
      tx.objectStore('preferences').put({id:'settings',value:{speed,muted:true,reducedMotion}});
      tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);
    });db.close();
  },{state:match,speed,reducedMotion});
  await page.reload();await page.getByRole('heading',{name:'Hearts',exact:true}).click();
  await expect(page.locator('.ht-hand button')).toHaveCount(13);
}
async function stored(page:Page):Promise<Match>{
  return page.evaluate(async()=>{
    const db=await new Promise<IDBDatabase>(resolve=>{const req=indexedDB.open('parlor-games');req.onsuccess=()=>resolve(req.result)});
    const result=await new Promise<Match>(resolve=>{const req=db.transaction('saves').objectStore('saves').get('hearts');req.onsuccess=()=>resolve(req.result.state)});
    db.close();return result;
  });
}

test('Hard Hearts resumes the pass and trick, finishes a match, and records its score once',async({page})=>{
  test.setTimeout(150000);
  const match=newMatch('tabletest','opponents','verification','Hard');
  await seed(page,match);
  const hand=page.getByRole('group',{name:'Your hand'}),cards=hand.getByRole('button');
  await cards.nth(1).focus();await page.keyboard.press('ArrowRight');await page.keyboard.press('Enter');
  await expect(cards.nth(2)).toHaveAttribute('aria-pressed','true');
  await expect.poll(async()=>(await stored(page)).draft.length).toBe(1);
  await page.reload();
  await expect(cards.nth(2)).toHaveAttribute('aria-pressed','true');
  await cards.nth(0).click();await cards.nth(1).click();
  await page.getByRole('button',{name:'Pass 3/3'}).click();
  const legal=hand.locator('button:enabled');
  await legal.first().waitFor({state:'visible'});
  await legal.first().click();
  await expect.poll(async()=>(await stored(page)).hands[0].length).toBe(12);
  await legal.first().waitFor({state:'visible'});
  const before=await stored(page);
  await page.reload();
  await expect(cards).toHaveCount(before.hands[0].length);
  await legal.first().waitFor({state:'visible'});
  const after=await stored(page);
  expect(after.hands).toEqual(before.hands);expect(after.trick).toEqual(before.trick);
  for(let i=0;i<12;i++)await legal.first().click();
  let hands=1;
  while(hands<=24){
    await expect(page.locator('.ht-scores table')).toBeVisible();
    const saved=await stored(page);
    if(saved.phase==='over')break;
    expect(saved.phase).toBe('hand');
    if(hands===1){
      await page.reload();await expect(page.getByRole('button',{name:'Deal next hand'})).toBeVisible();
      expect((await stored(page)).scores).toEqual(saved.scores);
    }
    await page.getByRole('button',{name:'Deal next hand'}).click();
    hands++;
    if(hands%4!==0){
      for(let i=0;i<3;i++)await cards.nth(i).click();
      await page.getByRole('button',{name:'Pass 3/3'}).click();
    }
    for(let i=0;i<13;i++)await legal.first().click();
  }
  const final=await stored(page);
  expect(final.phase).toBe('over');expect(final.hand).toBe(hands);
  expect(Math.max(...final.scores)).toBeGreaterThanOrEqual(100);
  const winner=final.scores.indexOf(Math.min(...final.scores));
  const title=winner===0?'You win the match':['','Wren','Jules','Mira'][winner]+' wins the match';
  await expect(page.getByRole('heading',{name:title})).toBeVisible();
  await page.reload();await expect(page.getByRole('heading',{name:title})).toBeVisible();
  console.info('Complete Hearts match', {hands:final.hand,scores:final.scores});
  await page.getByRole('link',{name:'Statistics'}).click();
  await expect(page.locator('.results li')).toHaveCount(1);
  await expect(page.locator('.results')).toContainText(winner===0?'Match won':'Match finished');
});

function passingHand(hand: number) {
  const first = newMatch('pass-table', 'pass-opponents', 'pass-flight');
  return hand === 1 ? first : nextHand({ ...first, phase: 'hand', hand: hand - 1 });
}

async function chooseThree(page: Page) {
  const cards = page.locator('.ht-hand button');
  for (const index of [1, 5, 9]) await cards.nth(index).click();
  const slots = page.locator('.ht-pass-slot button');
  await expect(slots).toHaveCount(3);
  return slots.evaluateAll(buttons => buttons.map(button => {
    const rect = button.getBoundingClientRect();
    return {
      x: rect.left + rect.width / 2, y: rect.top + rect.height / 2,
      face: button.querySelector('.pc-index')!.textContent,
    };
  }));
}

async function followPass(page: Page) {
  return page.evaluateHandle(() => {
    const frames: { x: number; y: number }[][] = [];
    const sample = () => {
      const tray = document.querySelector('.ht-pass-tray');
      if (!tray) return;
      frames.push(Array.from(tray.querySelectorAll('.ht-pass-slot button'), button => {
        const rect = button.getBoundingClientRect();
        return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      }));
      requestAnimationFrame(sample);
    };
    sample();
    return frames;
  });
}

const routes = [
  { hand: 1, recipient: 'Wren', width: 1360, height: 900, speed: 'normal' },
  { hand: 2, recipient: 'Mira', width: 320, height: 568, speed: 'normal' },
  { hand: 3, recipient: 'Jules', width: 667, height: 375, speed: 'fast' },
] as const;

for (const route of routes) {
  test('the three selected cards travel to ' + route.recipient + ' before the opening trick', async ({ page }) => {
    await page.setViewportSize({ width: route.width, height: route.height });
    let match = passingHand(route.hand);
    if (route.hand === 3) {
      for (const seat of [1, 2, 3]) match = pass(match, seat, match.hands[seat].slice(0, 3));
    }
    await seed(page, match, route.speed, false);
    const starts = await chooseThree(page);
    const seat = page.locator('.ht-arena .ht-seat[data-receiving]');
    await expect(seat).toContainText(route.recipient);
    const portrait = (await seat.locator('.ht-portrait').boundingBox())!;
    const target = { x: portrait.x + portrait.width / 2, y: portrait.y + portrait.height / 2 };
    await page.evaluate(() => {
      const animate = Element.prototype.animate;
      Element.prototype.animate = function(...args) {
        const animation = animate.apply(this, args);
        if (animation.id === 'hearts-pass') animation.pause();
        return animation;
      };
    });
    await page.getByRole('button', { name: 'Pass 3/3' }).press('Enter');
    const sending = page.locator('.ht-pass-tray[data-sending] .ht-pass-slot button');
    await expect(sending).toHaveCount(3);
    const samples = await sending.evaluateAll(buttons => {
      const flights = buttons.map(button => {
        const flight = button.getAnimations().find(a => a.id === 'hearts-pass');
        if (!flight) throw new Error('Selected card is missing its pass animation');
        return flight;
      });
      const poses = [0, 0.45, 0.72, 0.99].map(progress => {
        for (const flight of flights) {
          const { duration, delay } = flight.effect!.getTiming();
          flight.currentTime = delay + Number(duration) * progress;
        }
        const cards = buttons.map(button => {
          const rect = button.getBoundingClientRect();
          return {
            x: rect.left + rect.width / 2, y: rect.top + rect.height / 2,
            face: button.querySelector('.pc-index')!.textContent,
            opacity: Number(getComputedStyle(button).opacity),
          };
        });
        return { cards, playable: !!document.querySelector('.ht-hand button:enabled, .ht-played, .ht-receipt') };
      });
      for (const flight of flights) {
        flight.currentTime = 0;
        flight.play();
      }
      return poses;
    });
    for (const sample of samples) {
      expect(sample.playable).toBe(false);
      expect(sample.cards.map(c => c.face)).toEqual(starts.map(c => c.face));
    }
    for (const [i, start] of starts.entries()) {
      const distance = (p: { x: number; y: number }) => Math.hypot(target.x - p.x, target.y - p.y);
      const [origin, middle, landing, end] = samples.map(sample => sample.cards[i]);
      expect(Math.hypot(origin.x - start.x, origin.y - start.y)).toBeLessThan(2);
      expect(middle.opacity).toBeGreaterThan(0.9);
      expect(distance(middle) / distance(start)).toBeGreaterThan(0.2);
      expect(distance(middle) / distance(start)).toBeLessThan(0.85);
      expect(landing.opacity).toBeGreaterThan(0.12);
      expect(distance(landing) / distance(start)).toBeLessThan(0.3);
      expect(distance(end)).toBeLessThan(8);
    }
    await expect(page.locator('.ht-receipt')).toBeVisible();
    const sent = [1, 5, 9].map(i => match.hands[0][i]);
    const after = await stored(page);
    expect(after.passes[0]).toEqual(sent);
    const recipient = names.indexOf(route.recipient);
    for (const card of sent) {
      expect([...after.hands[recipient], ...after.trick.filter(p => p.seat === recipient).map(p => p.card)]).toContain(card);
      expect(after.hands[0]).not.toContain(card);
    }
  });
}

test('reloading in mid-pass resumes the confirmed exchange exactly once', async ({ page }) => {
  const match = passingHand(2);
  await seed(page, match, 'normal', false);
  await chooseThree(page);
  await page.getByRole('button', { name: 'Pass 3/3' }).click();
  await expect(page.locator('.ht-pass-tray[data-sending]')).toBeVisible();
  await expect.poll(async () => (await stored(page)).passReady[0]).toBe(true);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Pass 3/3' })).toHaveCount(0);
  await expect(page.locator('.ht-pass-tray[data-sending]')).toHaveCount(0);
  await expect(page.locator('.ht-receipt')).toContainText('From Wren');
  const confirmed = await stored(page);
  const sent = [1, 5, 9].map(index => match.hands[0][index]);
  expect(confirmed.passes[0]).toEqual(sent);
  const received = confirmed.passes[1];
  expect(received).toHaveLength(3);
  const hand = page.getByRole('group', { name: 'Your hand' });
  await expect(hand.getByRole('button')).toHaveCount(13);
  for (const card of sent) await expect(hand.getByRole('button', { name: cardName(card), exact: true })).toHaveCount(0);
  for (const card of received) await expect(hand.getByRole('button', { name: cardName(card) + ', received from Wren', exact: true })).toBeVisible();
});

for (const setting of ['instant', 'app reduced motion', 'system reduced motion'] as const) {
  test(setting + ' delivers all three cards without an animated flight', async ({ page }) => {
    if (setting === 'system reduced motion') await page.emulateMedia({ reducedMotion: 'reduce' });
    const match = passingHand(1);
    await seed(page, match, setting === 'instant' ? 'instant' : 'normal', setting === 'app reduced motion');
    const starts = await chooseThree(page);
    const frames = await followPass(page);
    await page.getByRole('button', { name: 'Pass 3/3' }).click();
    await expect(page.locator('.ht-receipt')).toContainText('From Mira');
    for (const frame of await frames.jsonValue()) {
      for (const [i, card] of frame.entries()) {
        expect(Math.hypot(card.x - starts[i].x, card.y - starts[i].y)).toBeLessThan(2);
      }
    }
    const saved = await stored(page);
    expect(saved.passReady).toEqual([true, true, true, true]);
    expect(saved.passes[0]).toEqual([1, 5, 9].map(index => match.hands[0][index]));
  });
}
