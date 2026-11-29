import {test,expect,type Page} from '@playwright/test';
import {readdirSync,mkdirSync} from 'node:fs';
import {collect,legalCards,newMatch,observe,pass,play,type Match} from '../../src/games/hearts/rules';
import {passChoice,playChoice} from '../../src/games/hearts/strategy';

function sample(){
  let position:Match|undefined;
  const decisions=[];
  for(let d=0;d<6;d++){
    let m=newMatch('table portrait/'+d,'portrait opponents','portrait-'+d,'Hard');
    for(let s=0;s<4;s++)m=pass(m,s,passChoice(observe(m,s),'Standard','pass/'+s));
    for(let turn=0;turn<52;turn++){
      const o=observe(m,m.turn),legal=legalCards(o.hand,o.trick,!o.history.length,o.broken);
      if(!position&&m.turn===0&&m.history.length>=1&&m.history.length<=4&&m.trick.length>=2&&legal.length>=2)position=m;
      if(legal.length>1&&m.turn===d%4&&decisions.length<48)decisions.push({o,legal});
      m=play(m,m.turn,playChoice(o,'Standard','sample/'+turn));if(m.phase==='trick')m=collect(m);
    }
  }
  if(!position||decisions.length<30)throw Error('Missing live Hearts fixture');
  return {position,decisions};
}
const {position,decisions}=sample();
async function stage(page:Page,m:Match){
  await page.goto('/');
  await expect(page.getByRole('heading',{name:'Game room'})).toBeVisible();
  await page.evaluate(async state=>{
    const db=await new Promise<IDBDatabase>(resolve=>{const r=indexedDB.open('parlor-games');r.onsuccess=()=>resolve(r.result)});
    await new Promise<void>(resolve=>{
      const tx=db.transaction(['saves','preferences'],'readwrite');
      tx.objectStore('saves').put({version:2,game:'hearts',slot:'hearts',runId:state.runId,state,summary:'Hand in progress',revision:1,completed:false});
      tx.objectStore('preferences').put({id:'settings',value:{speed:'normal',theme:'system',muted:true}});
      tx.oncomplete=()=>resolve();
    });db.close();
  },m);
  await page.reload();await page.getByRole('heading',{name:'Hearts',exact:true}).click();
  await expect(page.locator('.ht-status')).toContainText('Your turn');await page.evaluate(()=>document.fonts.ready);
}

for(const phone of [false,true]){
  test('Hearts table, worker and controls on '+(phone?'phone':'desktop'),async({browser,browserName,baseURL},info)=>{
    const capture=!!process.env.HEARTS_EVIDENCE&&browserName==='chromium';
    if(capture)mkdirSync('docs/evidence',{recursive:true});
    const context=await browser.newContext({baseURL,viewport:phone?{width:390,height:844}:{width:1360,height:900},
      deviceScaleFactor:phone?2:1,hasTouch:phone,colorScheme:phone?'dark':'light',
      recordVideo:capture&&!phone?{dir:info.outputPath('motion'),size:{width:850,height:560}}:undefined});
    const page=await context.newPage();
    try{
      await stage(page,position);
      for (const opponent of ['Wren', 'Jules', 'Mira']) {
        const portrait = page.locator('.ht-arena .ht-seat').filter({hasText: opponent}).locator('img');
        await expect(portrait).toBeInViewport();
        await expect(portrait).toHaveAttribute('src', './art/hearts-' + opponent.toLowerCase() + '.webp');
        await expect.poll(() => portrait.evaluate(image => (image as HTMLImageElement).naturalWidth)).toBe(192);
      }
      await expect(page.locator('.ht-played')).toHaveCount(position.trick.length);
      if (phone) {
        await page.setViewportSize({width:320,height:568});
        const north = page.locator('.ht-played-north');
        await north.evaluate(async card => { await Promise.all(card.getAnimations().map(a => a.finished)); });
        const badge = await page.locator('.ht-arena .ht-north').boundingBox();
        expect((await north.boundingBox())!.y).toBeGreaterThan(badge!.y + badge!.height);
        await page.setViewportSize({width:390,height:844});
      }
      const pageWidth=await page.evaluate(()=>[document.documentElement.scrollWidth,innerWidth]);
      expect(pageWidth[0]).toBeLessThanOrEqual(pageWidth[1]);
      const buttons=page.locator('.ht-hand button:enabled'),target=buttons.first();
      const box=await target.boundingBox();expect(box!.height).toBeGreaterThan(44);
      expect(await target.getAttribute('aria-label')).toContain(' of ');
      if(capture){
        await page.screenshot({path:'docs/evidence/hearts-'+(phone?'phone':'desktop')+'.png',fullPage:true,scale:'css',animations:'disabled'});
      }
      const length=position.hands[0].length;
      if(phone)await target.tap();else {await target.focus();await page.keyboard.press('Enter')}
      await expect(page.locator('.ht-hand button')).toHaveCount(length-1);
      if(phone&&browserName==='chromium'){
        const client=await context.newCDPSession(page);
        await client.send('Emulation.setCPUThrottlingRate',{rate:4});
        const asset=readdirSync('dist/assets').find(n=>/^bot\.worker-.*\.js$/.test(n));
        expect(asset).toBeTruthy();
        const values=await page.evaluate(async({asset,rows})=>{
          const worker=new Worker(new URL('./assets/'+asset,document.baseURI),{type:'module'}),ms:number[]=[];
          try{
            for(const [i,row] of rows.entries()){
              const start=performance.now();
              const choice=await new Promise<number>((resolve,reject)=>{
                worker.onmessage=e=>resolve(e.data.choice);worker.onerror=reject;
                worker.postMessage({id:i,observation:row.o,action:'play',level:'Hard',seed:'latency/'+i});
              });
              if(!row.legal.includes(choice))throw Error('Invalid decision from production worker');
              ms.push(performance.now()-start);
            }
          }finally{worker.terminate()}
          const warm=ms.slice(1).sort((a,b)=>a-b);
          return {samples:ms.length,coldMs:ms[0],medianMs:warm[Math.floor(warm.length*.5)],p95Ms:warm[Math.ceil(warm.length*.95)-1]};
        },{asset,rows:decisions});
        console.info('Hearts hard worker round trips; 390px, DPR 2, Chromium 4x page CPU throttle',values);
        await info.attach('Hearts worker latency',{body:JSON.stringify(values),contentType:'application/json'});
      }
      if(capture&&!phone){await expect(page.locator('.ht-trick-note')).toContainText(/Last trick|take.*trick/);await page.waitForTimeout(1800)}
    }finally{
      await context.close();
      if(capture&&!phone)await page.video()?.saveAs('docs/evidence/hearts-motion.webm');
    }
  });
}

test('the overlapping Hearts card covers the rank behind it when idle, hovered or selected', async ({page}, info) => {
  await page.emulateMedia({reducedMotion: 'reduce'});
  await page.goto('/#/hearts');
  const cards = page.getByRole('group', {name: 'Your hand'}).getByRole('button');
  await expect(cards).toHaveCount(13);
  await page.evaluate(() => document.fonts.ready);
  const back = cards.nth(4), front = cards.nth(5);
  const backCorner = back.locator('.pc-bottom');
  for (const state of ['idle', 'hovered', 'selected']) {
    if (state === 'hovered') await front.hover();
    if (state === 'selected') {
      await front.click();
      await page.mouse.move(0, 0);
      await expect(front).toHaveAttribute('aria-pressed', 'true');
    }
    const corner = (await backCorner.boundingBox())!, cover = (await front.boundingBox())!;
    const x = Math.ceil(Math.max(corner.x, cover.x + 2));
    const y = Math.ceil(Math.max(corner.y, cover.y + 7));
    const width = Math.floor(Math.min(corner.x + corner.width, cover.x + cover.width - 2)) - x;
    const height = Math.floor(Math.min(corner.y + corner.height, cover.y + cover.height - 7)) - y;
    expect(Math.min(width, height), 'rank overlaps the interior of the next card').toBeGreaterThan(4);
    const clip = {x, y, width, height};
    const actual = await page.screenshot({clip});
    const covered = await page.screenshot({clip, style: '.ht-hand button:nth-child(5) .pc-bottom { visibility: hidden; }'});
    if (!actual.equals(covered)) {
      await info.attach(state + ' overlap', {body: actual, contentType: 'image/png'});
      await info.attach(state + ' without underlying rank', {body: covered, contentType: 'image/png'});
    }
    expect.soft(actual.equals(covered), 'covered rank must not change pixels in the ' + state + ' card').toBe(true);
  }
});
