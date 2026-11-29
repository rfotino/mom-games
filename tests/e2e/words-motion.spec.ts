import {openWordRack} from './word-save';
import {expect,test} from '@playwright/test';
import {mkdirSync} from 'node:fs';

test('rack input and motion at phone size',async({browser,browserName,baseURL},info)=>{
  const capture=process.env.WORDS_EVIDENCE==='1'&&browserName==='chromium';
  if(capture)mkdirSync('docs/evidence',{recursive:true});
  const context=await browser.newContext({baseURL,viewport:{width:390,height:844},deviceScaleFactor:2,hasTouch:true,
    reducedMotion:'no-preference',recordVideo:capture?{dir:info.outputPath('motion'),size:{width:390,height:844}}:undefined});
  const page=await context.newPage();
  try{
    if(browserName==='chromium'){
      const cdp=await context.newCDPSession(page);
      await cdp.send('Emulation.setCPUThrottlingRate',{rate:4});
    }
    await openWordRack(page, 'nsowh');
    const letter=page.getByRole('button',{name:'Tile 1: N',exact:true});
    await expect(letter).toBeVisible();await page.evaluate(()=>document.fonts.ready);
    const flight = await page.evaluate(async () => {
      const rackTile = document.querySelector<HTMLButtonElement>('.ws-rack [data-tile]')!;
      const id = rackTile.dataset.tile;
      const top = (tile: Element) => tile.getBoundingClientRect().top;
      const original = top(rackTile);
      rackTile.click();
      await Promise.resolve();
      const selected = document.querySelector('.ws-compose [data-tile="' + id + '"]')!;
      const movement = selected.getAnimations().find(animation => animation.effect instanceof KeyframeEffect &&
        animation.effect.getKeyframes().some(frame => frame.transform));
      if (!movement?.effect) throw new Error('Selected tile has no flight animation.');
      const duration = Number(movement.effect.getComputedTiming().duration);
      movement.pause();
      movement.currentTime = duration / 2;
      const halfway = top(selected);
      movement.finish();
      const end = top(selected);
      return {distance: original - end, intermediate: halfway > end + 1 && halfway < original - 1, duration};
    });
    expect(flight.distance).toBeGreaterThan(15);
    expect(flight.intermediate).toBe(true);
    expect(flight.duration).toBeLessThan(250);
    await page.keyboard.press('Escape');
    const times=await page.evaluate(async()=>{
      const id=document.querySelector<HTMLElement>('.ws-rack [data-tile]')!.dataset.tile;
      const tile=()=>document.querySelector<HTMLButtonElement>('[data-tile="'+id+'"]')!;
      const milliseconds:number[]=[], frames:number[]=[];
      let previous=0,frame=0;
      const sample=(t:number)=>{if(previous)frames.push(t-previous);previous=t;frame=requestAnimationFrame(sample);};
      frame=requestAnimationFrame(sample);
      for(let n=0;n<48;n++){
        const old=tile().closest('[role=group]')?.getAttribute('aria-label'), before=performance.now();
        tile().click();
        await new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
        if(tile().closest('[role=group]')?.getAttribute('aria-label')===old)throw Error('Tile did not move between rack and word slots.');
        milliseconds.push(performance.now()-before);
      }
      cancelAnimationFrame(frame);
      const percentile=(values:number[],p:number)=>[...values].sort((a,b)=>a-b)[Math.ceil(values.length*p)-1];
      return {count:milliseconds.length,medianMs:percentile(milliseconds,.5),p95Ms:percentile(milliseconds,.95),frameP95Ms:percentile(frames,.95)};
    });
    console.info('Word Scramble click to second animation frame',browserName,browserName==='chromium'?'4× CPU':'unthrottled',times);
    await info.attach('Word input timing',{body:JSON.stringify(times),contentType:'application/json'});
    await page.getByRole('button',{name:'Shuffle tiles'}).tap();
    for (const key of 'how')await page.keyboard.press(key);
    await page.keyboard.press('Enter');
    await expect(page.locator('.ws-feedback')).toContainText('HOW found!');
    await page.getByRole('button',{name:'Hint',exact:true}).tap();
    await expect(page.locator('.ws-feedback')).toContainText('Hint for');
  } finally {
    await context.close();
    if(capture)await page.video()?.saveAs('docs/evidence/words-motion.webm');
  }
});

test('points fly from each scoring tile and count up on arrival', async ({page}) => {
  await openWordRack(page, 'cionentu');
  const score = page.locator('.ws-score-count');
  const spelling = page.locator('.ws-compose [data-tile]');
  await expect(score).toHaveText('0');
  await page.keyboard.type('noun');
  const chosen = await spelling.evaluateAll(async tiles => {
    await Promise.allSettled(tiles.flatMap(tile => tile.getAnimations()).map(animation => animation.finished));
    return tiles.map(tile => tile.getAttribute('data-tile')!);
  });
  const recording = await page.evaluateHandle(() => {
    const score = document.querySelector<HTMLElement>('.ws-score-count')!;
    const targetIcon = document.querySelector('.ws-score > svg')!;
    const flights = new Map<HTMLElement, {id:string; towardScore:number; visible:boolean}>();
    const counts = new Set<number>();
    function sample() {
      counts.add(Number(score.textContent));
      const target = targetIcon.getBoundingClientRect();
      for (const sprite of document.querySelectorAll<HTMLElement>('.ws-score-flight[data-tile-id]')) {
        if (flights.has(sprite)) continue;
        const motion = sprite.getAnimations().find(motion => motion.effect instanceof KeyframeEffect &&
          motion.effect.getKeyframes().some(frame => frame.transform));
        if (!motion?.effect) continue;
        const {duration, delay} = motion.effect.getComputedTiming();
        const before = motion.currentTime;
        function distanceAt(fraction: number) {
          motion!.currentTime = delay + Number(duration) * fraction;
          const piece = sprite.getBoundingClientRect();
          return Math.hypot(
            piece.left + piece.width / 2 - target.left - target.width / 2,
            piece.top + piece.height / 2 - target.top - target.height / 2
          );
        }
        const start = distanceAt(.15);
        const visible = Number(getComputedStyle(sprite).opacity) > 0;
        const end = distanceAt(.85);
        motion.currentTime = before;
        flights.set(sprite, {id:sprite.dataset.tileId!, towardScore:start - end, visible});
      }
    }
    const observer = new MutationObserver(sample);
    observer.observe(document.body, {subtree:true, childList:true, characterData:true});
    return {
      flights: () => Array.from(flights.values()),
      counts: () => Array.from(counts),
      stop: () => observer.disconnect(),
    };
  });
  try {
    await page.keyboard.press('Enter');
    await expect(score).toHaveText('4');
    const flights = await recording.evaluate(r => r.flights());
    expect(flights.map(f => f.id).sort()).toEqual([...chosen].sort());
    for (const flight of flights) {
      expect(flight.visible).toBe(true);
      expect(flight.towardScore).toBeGreaterThan(12);
    }
    const counts = await recording.evaluate(r => r.counts());
    expect(counts.some(value => value > 0 && value < 4)).toBe(true);

    for (const [word, verdict] of [['noun', 'duplicate'], ['tcn', 'invalid']]) {
      await page.keyboard.type(word);
      await page.keyboard.press('Enter');
      await expect(spelling.first()).toHaveAttribute('data-flash', verdict);
      await expect(spelling).toHaveCount(0);
      await expect(score).toHaveText('4');
    }
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.keyboard.type('coin');
    await page.keyboard.press('Enter');
    await expect(score).toHaveText('8');
    await expect(spelling).toHaveCount(0);
    expect(await recording.evaluate(r => r.flights().length)).toBe(chosen.length);
  } finally {
    await recording.evaluate(r => r.stop());
    await recording.dispose();
  }
});

test('two quick words both send their points before the first count has finished', async ({page}) => {
  await openWordRack(page, 'cionentu');
  await expect(page.locator('.ws-score-count')).toHaveText('0');
  await page.keyboard.type('noun');
  const overlap = await page.evaluate(async () => {
    async function press(key: string) {
      document.body.dispatchEvent(new KeyboardEvent('keydown', {key, bubbles:true, cancelable:true}));
      await Promise.resolve();
    }
    await press('Enter');
    const first = [...document.querySelectorAll('.ws-score-flight')];
    for (const letter of 'coin') await press(letter);
    await press('Enter');
    return {
      first: first.length,
      stillFlying: first.filter(star => star.isConnected).length,
      both: document.querySelectorAll('.ws-score-flight').length,
      visiblePoints: document.querySelector('.ws-score-count')?.textContent,
    };
  });
  expect(overlap).toEqual({first:4, stillFlying:4, both:8, visiblePoints:'0'});
  await expect(page.locator('.ws-score-count')).toHaveText('8');
  await expect(page.locator('.ws-score-flight')).toHaveCount(0);
});
