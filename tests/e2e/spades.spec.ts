import { expect, test } from '@playwright/test';

test('bid nil, resume the same hand, score all thirteen tricks and deal again', async ({page}, info) => {
  await page.setViewportSize({width:320, height:568});
  await page.goto('./#/settings');
  await page.getByLabel('Animation speed').selectOption('instant');
  await page.goto('./#/spades');
  const table = page.locator('.sp-surface'), hand = page.getByRole('group', {name:'Your hand'});
  const cards = () => hand.locator('[data-card]').evaluateAll(nodes => nodes.map(el => el.getAttribute('data-card')));
  await expect(table).toHaveAttribute('data-phase', 'bidding');
  await expect(table.locator('.ht-north')).toContainText('Jules');
  await expect(table.locator('.ht-north')).toContainText('Partner');
  await expect(hand.getByRole('button')).toHaveCount(13);
  const original = await cards();
  await page.getByLabel('Number of tricks to bid').selectOption('0');
  await page.getByRole('button', {name:'Bid', exact:true}).click();
  await expect(hand.locator('button:enabled').first()).toBeVisible();
  await page.reload();
  await expect(table).toHaveAttribute('data-phase', 'play');
  expect(await cards()).toEqual(original);
  await expect(table.locator('.ht-south')).toContainText('Nil');
  const legal = hand.locator('button:enabled');
  for (let n = 13; n > 0; n--) {
    await expect(legal.first()).toBeVisible();
    await legal.first().press('Enter');
    if (n > 1) await expect(hand.locator('[data-card]')).toHaveCount(n - 1);
  }
  const board = page.getByRole('table', {name:'Hand 1 scores'});
  await expect(board).toBeInViewport({ratio:1});
  await expect(board.getByRole('row')).toHaveCount(3);
  const scores = await board.innerText();
  await page.screenshot({path:info.outputPath('spades-phone-hand.png')});
  await page.getByRole('button', {name:'Scores', exact:true}).click();
  await expect(page.getByRole('dialog')).toContainText(/You nil [−+]100/);
  await page.getByRole('button', {name:'Close', exact:true}).click();
  await page.reload();
  await expect(board).toHaveText(scores.replace(/\s+/g, ' ').trim(), {useInnerText:true});
  await page.setViewportSize({width:568, height:320});
  await expect(board).toBeInViewport({ratio:1});
  await page.getByRole('button', {name:'Review last trick'}).click();
  await expect(page.getByRole('dialog').getByRole('img')).toHaveCount(4);
  await page.getByRole('button', {name:'Close', exact:true}).click();
  await page.getByRole('button', {name:'Deal next hand'}).click();
  await expect(table).toHaveAttribute('data-phase','bidding');
  await expect(hand.getByRole('button')).toHaveCount(13);
  expect(await cards()).not.toEqual(original);
});
