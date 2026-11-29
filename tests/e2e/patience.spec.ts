import {expect, test, type Locator, type Page} from '@playwright/test';
import certificates from '../../data/klondike/certificates.json' with {type:'json'};
import freecellDeal from './freecell-deal.json' with {type:'json'};
import {replay} from '../../tools/klondike/certificates';
import {type Move, type Transfer} from '../../src/games/solitaire/board';

const source = (page: Page, m: Transfer) => page.locator('[data-at="'+m.from+'"][data-count="'+m.count+'"]');
const destination = (page: Page, m: Transfer) => page.locator('[data-pile="'+m.to+'"] button').last();
async function choose(page: Page, game: string, seed: string, draw?: string) {
  await page.goto('./#/'+game);
  await page.getByRole('button',{name:'Deal settings',exact:true}).click();
  if (draw) {
    await page.getByRole('combobox',{name:/^Draw/}).selectOption(draw);
    await page.getByRole('combobox',{name:/^Collection/}).selectOption('verified');
    const entry = certificates[draw === '1' ? 1 : 3].findIndex(deal => deal.seed === seed) + 1;
    await page.getByLabel('Collection entry').fill(String(entry));
  } else await page.getByLabel('Deal number').fill(seed);
  await page.getByRole('button',{name:'Start deal'}).click();
}
async function play(page: Page, move: Move, press: (element: Locator)=>Promise<void>) {
  if (move==='draw') { await press(page.locator('[data-stock]')); return; }
  await press(source(page,move));
  await expect(page.locator('[data-pile="'+move.to+'"]')).toHaveClass(/legal/);
  await press(destination(page,move));
}
for (const draw of [1,3] as const) {
  test('Klondike draw '+draw+' plays a certified deal to completion',async({page})=>{
    test.setTimeout(120000);
    await page.emulateMedia({reducedMotion:'reduce'});
    const {seed,certificate}=certificates[draw].at(-1)!;
    const moves=replay(seed,draw,certificate);
    await choose(page,'solitaire',seed,String(draw));
    for (const [i,move] of moves.entries()) {
      await play(page,move,i===0 ? e=>e.press('Enter') : e=>e.click());
      if (i===3) {
        await page.getByRole('button',{name:'Undo'}).click();
        await expect(page.locator('.pat-score')).toContainText('3 moves');
        await page.reload();
        await expect(page.locator('.pat-score')).toContainText('3 moves');
        await page.getByRole('button',{name:'Redo'}).click();
      }
    }
    await expect(page.getByRole('heading',{name:'All four suits collected!'})).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading',{name:'All four suits collected!'})).toBeVisible();
    await page.getByRole('link',{name:'Statistics',exact:true}).click();
    await expect(page.locator('.results li')).toHaveCount(1);
    await expect(page.locator('.results li')).toContainText('Deal #'+seed);
  });
}
test('FreeCell drag, keyboard and history preserve the complete winning run',async({page})=>{
  test.setTimeout(120000);
  await page.emulateMedia({reducedMotion:'reduce'});
  await choose(page,'freecell',freecellDeal.seed);
  for (const [i,m] of (freecellDeal.moves as Transfer[]).entries()) {
    if(i===0) {
      await source(page,m).dragTo(destination(page,m));
      await expect(page.locator('.pat-score')).toContainText('1 move');
      await page.getByRole('button',{name:'Undo'}).click();
      await page.getByRole('button',{name:'Redo'}).click();
      await page.reload();
      await expect(page.locator('.pat-score')).toContainText('1 move');
    } else await play(page,m,i===1 ? e=>e.press('Enter') : e=>e.click());
  }
  await expect(page.getByRole('heading',{name:'All four suits collected!'})).toBeVisible();
  await page.getByRole('link',{name:'Statistics',exact:true}).click();
  await expect(page.locator('.results li')).toHaveCount(1);
});
test.describe('narrow touch table',()=>{
  test.use({hasTouch:true,viewport:{width:360,height:780},deviceScaleFactor:2});
  test('FreeCell plays by tap and keeps every column on screen',async({page})=>{
    await choose(page,'freecell',freecellDeal.seed);
    const m=freecellDeal.moves[0] as Transfer;
    await play(page,m,e=>e.tap());
    await expect(page.locator('.pat-score')).toContainText('1 move');
    const last=await page.locator('[data-pile="t7"]').boundingBox();
    expect(last!.x+last!.width).toBeLessThanOrEqual(360);
    await page.getByRole('button',{name:'Hint',exact:true}).tap();
    await expect(page.locator('.pat-notice')).toContainText('Hint:');
  });
});

