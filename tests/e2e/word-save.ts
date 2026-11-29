import type { Page } from '@playwright/test';
import { createPuzzle, matchingRacks, maxWordCap, signature, type Size, type WordGame } from '../../src/games/words/rules';

export async function readWordSave(page: Page, slot: string): Promise<WordGame | undefined> {
  return page.evaluate(async name => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open('parlor-games');
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    try {
      return await new Promise<WordGame | undefined>((resolve, reject) => {
        const req = db.transaction('saves').objectStore('saves').get(name);
        req.onsuccess = () => resolve(req.result?.state);
        req.onerror = () => reject(req.error);
      });
    } finally { db.close(); }
  }, slot);
}

export async function stageWordFinds(page: Page, slot: string, found: string[]) {
  await page.evaluate(async ({slot, found}) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open('parlor-games');
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('saves', 'readwrite');
        const store = tx.objectStore('saves');
        const read = store.get(slot);
        read.onsuccess = () => {
          const record = read.result;
          store.put({...record, revision: record.revision + 1, state: {...record.state, found}});
        };
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
      });
    } finally { db.close(); }
  }, {slot, found});
  await page.reload();
}

export async function openWordRack(page: Page, letters: string) {
  const rack = signature(letters);
  const size = rack.length as Size;
  const options = {minSize:size, maxSize:size, maxWords:maxWordCap, timed:false};
  const pool = matchingRacks(options);
  if (!pool.includes(rack)) throw new Error('Unknown rack ' + letters);
  const state = createPuzzle('test-' + rack, options, 0, pool.filter(other => other !== rack));
  const available = [...state.rack];
  state.order = Array.from(letters, letter => {
    const index = available.indexOf(letter);
    available[index] = '';
    return index;
  });
  await page.goto('./');
  await page.getByRole('heading', {name:'Game room', exact:true}).waitFor();
  await page.evaluate(async state => {
    const db = await new Promise<IDBDatabase>((resolve,reject) => {
      const open = indexedDB.open('parlor-games');
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    try {
      await new Promise<void>((resolve,reject) => {
        const tx = db.transaction('saves','readwrite');
        tx.objectStore('saves').put({slot:'words', game:'words', version:2, runId:state.runId,
          revision:1, completed:false, summary:'Word Scramble', state});
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
      });
    } finally { db.close(); }
  }, state);
  await page.reload();
  await page.goto('./#/words');
}
