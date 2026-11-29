import { expect, type Page } from '@playwright/test';

export async function submitValidWord(page: Page, word: string, list: 'round' | 'extra' | 'bonus',
  submit: () => Promise<void> = () => page.keyboard.press('Enter')) {
  const recording = await page.evaluateHandle(expected => {
    function read() {
      const tiles = Array.from(document.querySelectorAll('.ws-compose [data-flash="valid"][data-confirmed]'));
      if (tiles.map(tile => tile.textContent).join('') !== expected) return null;
      const entries = Array.from(document.querySelectorAll<HTMLElement>('.ws-ledger [data-flash="valid"]'));
      const green = [...tiles, ...entries].every(element => {
        const [r, g, b] = getComputedStyle(element).backgroundColor.match(/[0-9.]+/g)!.map(Number);
        return g > Math.max(r, b);
      });
      if (!green) return null;
      return {
        spare: document.querySelectorAll('.ws-rack [data-flash]').length,
        entries: entries.map(entry => [entry.closest('.ws-more') ? 'extra' : 'round', entry.dataset.word]),
        feedback: document.querySelector('.ws-feedback')?.textContent,
      };
    }
    let snapshot: ReturnType<typeof read> = null;
    let frame: number;
    function sample() { if (!snapshot) snapshot = read(); }
    function paint() { sample(); if (!snapshot) frame = requestAnimationFrame(paint); }
    const observer = new MutationObserver(sample);
    observer.observe(document.querySelector('.ws-layout')!, {attributes:true, subtree:true, childList:true, characterData:true});
    frame = requestAnimationFrame(paint);
    return {get: () => snapshot, stop: () => { observer.disconnect(); cancelAnimationFrame(frame); }};
  }, word);
  try {
    await submit();
    const snapshot = await page.waitForFunction(rec => rec.get(), recording, {timeout:8000});
    const result = await snapshot.jsonValue();
    expect(result.spare).toBe(0);
    expect(result.entries).toEqual(list === 'bonus' ? [] : [[list, word]]);
    expect(result.feedback).toContain(word.toUpperCase());
    expect(result.feedback).not.toMatch(/checking|already found/i);
    await snapshot.dispose();
  } finally {
    await recording.evaluate(rec => rec.stop());
    await recording.dispose();
  }
}

export async function expectRoundPriority(page: Page, primary: 'bonus' | 'next') {
  const buttons = page.locator('.ws-round-actions button');
  const first = buttons.first();
  await expect(first).toHaveAccessibleName(primary === 'bonus' ? /^(Play bonus word|Resume bonus)$/ : 'Next round');
  await expect(first).toBeVisible();
  await expect(first).toHaveAttribute('aria-keyshortcuts', 'Enter');
  await expect(page.locator('button[aria-keyshortcuts="Enter"]')).toHaveCount(1);
  const gold = await first.evaluate(el => {
    const [red, green, blue] = getComputedStyle(el).backgroundColor.match(/[0-9.]+/g)!.map(Number);
    return red > 180 && red > green && green > blue;
  });
  expect(gold).toBe(true);
  if (primary === 'bonus') {
    const second = buttons.nth(1);
    await expect(second).toHaveAccessibleName('Next round');
    await expect(second).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    const a = (await first.boundingBox())!;
    const b = (await second.boundingBox())!;
    expect(a.y + 1 < b.y || (Math.abs(a.y - b.y) <= 1 && a.x < b.x)).toBe(true);
  }
}
