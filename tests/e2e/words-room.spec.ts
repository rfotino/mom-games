import { expectRoundPriority, submitValidWord } from './word-feedback';
import { randomBytes } from 'node:crypto';
import { expect, type Locator, type Page } from '@playwright/test';
import { test } from './rooms-fixture';
import { solveRack } from '../../src/games/words/rules';
import lexicon from '../../src/games/words/lexicon.json' with { type: 'json' };

const mainWords = new Set(lexicon.target.split(' '));
const button = (page: Page, name: string) => page.getByRole('button', {name, exact:true});
const rack = async (page: Page) => (await page.locator('.ws-rack .ws-tile').allTextContents()).join('');
const slot = (page: Page, word: string) => page.locator('.ws-group-words [data-word="' + word + '"]');
const score = (page: Page) => page.locator('.ws-table-top');
const entry = (page: Page) => page.getByRole('group', {name:'Current word'});

async function typeWord(page: Page, word: string) {
  await page.keyboard.type(word);
  await expect(entry(page).locator('.ws-picked')).toHaveText([...word]);
}

async function tapWord(page: Page, word: string) {
  for (const letter of word) {
    await page.locator('.ws-tile[aria-pressed="false"]').filter({hasText:new RegExp('^' + letter + '$', 'i')}).first().tap();
  }
  await expect(entry(page).locator('.ws-picked')).toHaveText([...word]);
}

function returnedRack(letters: string, word: string) {
  let remaining = letters;
  for (const letter of word) remaining = remaining.replace(letter, '');
  return word + remaining;
}

async function expectDuplicate(page: Page, word: string, submit: () => Promise<void>) {
  const spelling = entry(page).locator('[data-tile][data-flash="duplicate"]');
  const highlighted = page.locator('.ws-ledger [data-flash="duplicate"]');
  await expect(spelling).toHaveText([...word]);
  await expect(highlighted).toHaveText(word);
  await expect(highlighted).toBeInViewport({ratio:1});
  await expect(page.locator('.ws-rack [data-flash]')).toHaveCount(0);
  const remaining = await rack(page);
  await Promise.all([
    expect(entry(page).locator('[data-flash="duplicate"][data-confirmed]')).toHaveText([...word]),
    expect(page.locator('.ws-ledger [data-flash="duplicate"][data-submitted]')).toHaveText(word),
    submit(),
  ]);
  await expect(entry(page).getByRole('button')).toHaveCount(0);
  await expect.poll(() => rack(page)).toBe(word + remaining);
  await expect(highlighted).toHaveCount(0);
}

test('duplicate submissions light the matching word and return only its tiles to the front', async ({page, roomBase}) => {
  await page.goto((process.env.WORDS_ROOM_TEST_URL || roomBase) + '#/words');
  await expect(page.locator('.ws-rack')).toBeVisible();
  const answers = solveRack(await rack(page)).filter(word => mainWords.has(word));
  const [first, second] = answers;
  await typeWord(page, first);
  await page.keyboard.press('Enter');
  await expect(slot(page, first)).toBeVisible();
  await typeWord(page, first);
  await expectDuplicate(page, first, () => page.keyboard.press('Enter'));
  await expect(page.locator('.ws-group-words [data-word]')).toHaveCount(1);
  await typeWord(page, second);
  await page.keyboard.press('Enter');
  await expect(slot(page, second)).toBeVisible();
});

const people = (page: Page) => page.getByRole('button', {name:/online, view players and invite/i});
const activity = (page: Page) => page.getByRole('status', {name:'Latest room activity'});

async function expectOnline(page: Page, count: number) {
  const control = people(page);
  await expect(control).toContainText(count + ' online');
  await expect(control).toBeInViewport({ratio:1});
}

async function expectPlayerScore(dialog: Locator, name: string, points: number, away = false) {
  const list = dialog.getByRole('list', {name:away ? 'Away players' : 'Players in room', exact:true});
  const row = list.getByRole('listitem').filter({hasText:name});
  await expect(row).toContainText(new RegExp('(?:^|[^0-9])' + points + ' pts?\\b'));
}

async function openInvite(page: Page) {
  await people(page).click();
  return page.getByRole('dialog', {name:'Players and invites'});
}

async function leaveRoom(page: Page) {
  const dialog = await openInvite(page);
  await dialog.getByRole('button', {name:'Leave room'}).click();
  await expect(page).toHaveURL(/#\/words\/online$/);
}

test('named players drop into an active rack, leave and continue without its creator', async ({page:creator, browser, roomBase}, info) => {
  const base = process.env.WORDS_ROOM_TEST_URL || roomBase;
  const phone = await browser.newContext({viewport:{width:320,height:568}, hasTouch:true, reducedMotion:'reduce'});
  const newcomer = await browser.newContext();
  try {
    await creator.goto(base + '#/words');
    await creator.getByRole('link', {name:'Play with family'}).click();
    await expect(button(creator, 'Create room')).toBeDisabled();
    await button(creator, 'Game settings').click();
    await creator.getByLabel('Maximum letters').selectOption('6');
    await creator.getByLabel('Maximum total words').selectOption('10');
    await button(creator, 'Save settings').click();
    await creator.getByLabel('Your name').fill('Robin');
    await button(creator, 'Create room').click();
    await expect(creator.locator('.ws-tile')).toHaveCount(6);
    await expectOnline(creator, 1);
    const letters = await rack(creator);
    const allWords = solveRack(letters);
    const answers = allWords.filter(word => mainWords.has(word));
    const extra = allWords.find(word => !mainWords.has(word))!;
    const [first, second, third, fourth, ...remaining] = answers;
    await typeWord(creator, first);
    await submitValidWord(creator, first, 'round');
    await expect(slot(creator, first)).toHaveAccessibleName(first + ', found by Robin');
    await expect(activity(creator)).toHaveText('Robin found ' + first.toUpperCase() + '.');
    await expectOnline(creator, 1);
    const invitation = await openInvite(creator);
    await expectPlayerScore(invitation, 'Robin', first.length);
    const roster = invitation.getByRole('list', {name:'Players in room'}).getByRole('listitem');
    const invite = await invitation.getByRole('textbox', {name:'Invitation link'}).inputValue();
    expect(invite).toContain('#/words/room/');
    await expect(roster).toHaveCount(1);
    await expect(roster.first()).toContainText('Robin');
    await expect(roster.first()).not.toContainText(/host/i);

    const guest = await phone.newPage();
    await guest.goto(invite);
    await expect(guest.getByLabel('Your name')).toBeVisible();
    await expect(button(guest, 'Join room')).toBeDisabled();
    await guest.getByLabel('Your name').fill('River');
    await expect(guest.locator('.ws-rack')).toHaveCount(0);
    await expect(roster).toHaveCount(1);
    await guest.screenshot({path:info.outputPath('phone-name-before-join.png')});
    await button(guest, 'Join room').tap();
    await expect(roster).toHaveCount(2);
    await expect(roster.filter({hasText:'River'})).toHaveCount(1);
    await invitation.getByRole('button', {name:'Close'}).click();
    for (const page of [creator, guest]) {
      await expectOnline(page, 2);
      await expect(activity(page)).toHaveText('River joined.');
    }
    await expect(activity(guest)).toBeInViewport({ratio:1});
    await expect(button(guest, 'Submit word')).toBeInViewport({ratio:1});
    await guest.screenshot({path:info.outputPath('phone-online-and-join.png')});
    await expect(slot(guest, first)).toHaveAccessibleName(first + ', found by Robin');
    await expect(score(guest)).toContainText(first.length + ' team pts');
    expect(await rack(guest)).toBe(letters);
    await button(guest, 'Shuffle tiles').tap();
    expect(await rack(guest)).not.toBe(letters);
    expect(await rack(creator)).toBe(returnedRack(letters, first));

    const invalid = Array.from(letters, (_, i) => letters.slice(i) + letters.slice(0, i)).find(word => !allWords.includes(word))!;
    await typeWord(guest, invalid);
    await Promise.all([
      expect(entry(guest).locator('[data-flash="invalid"][data-confirmed]')).toHaveText([...invalid]),
      guest.keyboard.press('Enter'),
    ]);
    await expect.poll(() => rack(guest)).toBe(invalid);
    await expect(score(guest)).toContainText(first.length + ' team pts');
    await expect(creator.locator('.ws-group-words li')).toHaveCount(answers.length);
    await typeWord(creator, third);
    await tapWord(guest, second);
    await button(creator, 'Hint').click();
    const hintedSlot = (p: Page) => p.getByRole('listitem', {name:/starts with/});
    await expect(hintedSlot(guest)).toHaveCount(1);
    expect(await hintedSlot(guest).getAttribute('aria-label')).toBe(await hintedSlot(creator).getAttribute('aria-label'));
    await expect(entry(guest).locator('.ws-picked')).toHaveText([...second]);
    await expect(entry(creator).locator('.ws-picked')).toHaveText([...third]);

    const delayed = await creator.evaluateHandle(() => {
      const fetch = window.fetch.bind(window);
      let release = () => {};
      const gate = new Promise<void>(resolve => { release = resolve; });
      const state = {waiting:false, release};
      window.fetch = async (...args) => {
        if (args[1]?.method === 'POST' && String(args[0]).endsWith('/move')) {
          window.fetch = fetch;
          state.waiting = true;
          await gate;
        }
        return fetch(...args);
      };
      return state;
    });
    await Promise.all([button(creator, 'Submit word').click(), button(guest, 'Submit word').tap()]);
    await expect.poll(() => delayed.evaluate(state => state.waiting)).toBe(true);
    await expect(slot(guest, second)).toHaveAccessibleName(second + ', found by River');
    await expect(activity(guest)).toHaveText('River found ' + second.toUpperCase() + '.');
    await expectOnline(guest, 2);
    await typeWord(guest, first);
    await expect(guest.getByRole('status').filter({hasText:/already found by Robin/i})).toBeVisible();
    await guest.screenshot({path:info.outputPath('phone-shared-duplicate.png')});
    await expectDuplicate(guest, first, () => button(guest, 'Submit word').tap());
    await expect(guest.locator('.ws-group-words [data-word]')).toHaveCount(2);
    expect(await guest.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await typeWord(creator, fourth);
    await creator.keyboard.press('Enter');
    const partial = remaining[0][0];
    await typeWord(creator, partial);
    await delayed.evaluate(state => state.release());
    await delayed.dispose();
    await expect(slot(creator, third)).toBeVisible();
    await expect(slot(creator, fourth)).toBeVisible();
    await expect(entry(creator).locator('.ws-picked')).toHaveText([partial]);
    await expect(entry(creator).locator('[data-flash]')).toHaveCount(0);
    await creator.keyboard.press('Escape');
    await creator.screenshot({path:info.outputPath('desktop-shared-table.png')});
    const sharedPoints = String(first.length + second.length + third.length + fourth.length);
    for (const player of [creator, guest]) {
      await expect(player.locator('.ws-score')).toHaveAttribute('data-total', sharedPoints);
      await expect(player.locator('.ws-score-count')).toHaveText(sharedPoints);
    }
    await phone.setOffline(true);
    const offlineRoster = guest.getByRole('button', {name:'Offline, view players and invite'});
    await expect(offlineRoster).toHaveText(/Offline/);
    await offlineRoster.tap();
    const lastSeen = guest.getByRole('dialog', {name:'Players and invites'});
    await expect(lastSeen.getByRole('heading', {name:'2 last seen online'})).toBeVisible();
    await lastSeen.getByRole('button', {name:'Close'}).tap();

    await phone.setOffline(false);
    await guest.reload();
    for (const word of [third, fourth]) await expect(slot(guest, word)).toHaveAccessibleName(word + ', found by Robin');
    await expect(entry(guest).locator('.ws-picked')).toHaveCount(0);

    await typeWord(guest, extra);
    await submitValidWord(guest, extra, 'extra');
    await expect(guest.getByRole('listitem', {name:extra + ', found by River'})).toBeVisible();
    await typeWord(guest, extra);
    await expectDuplicate(guest, extra, () => guest.keyboard.press('Enter'));
    const creatorPoints = first.length + third.length + fourth.length;
    const guestPoints = second.length + extra.length;
    await expect(score(guest)).toContainText((creatorPoints + guestPoints) + ' team pts');
    const scoreDialog = await openInvite(guest);
    await expectPlayerScore(scoreDialog, 'Robin', creatorPoints);
    await expectPlayerScore(scoreDialog, 'River', guestPoints);
    await scoreDialog.getByRole('region', {name:'Round 1 scores'}).screenshot({path:info.outputPath('phone-round-scores.png')});
    await scoreDialog.getByRole('button', {name:'Close'}).click();
    await button(creator, 'Game settings').click();
    const settings = creator.getByRole('dialog', {name:'Game settings'});
    await settings.getByLabel('Minimum letters').selectOption('7');
    await settings.getByLabel('Maximum total words').selectOption('60');
    await button(guest, 'Game settings').tap();
    const guestSettings = guest.getByRole('dialog', {name:'Game settings'});
    await guestSettings.getByLabel('Maximum total words').selectOption('20');
    await button(guest, 'Save settings').tap();
    await expect(guestSettings).not.toBeVisible();
    await button(creator, 'Save settings').click();
    await expect(settings.getByRole('alert')).toContainText(/20 words/);
    await expect(settings.getByLabel('Minimum letters')).toHaveValue('7');
    await expect(settings.getByLabel('Maximum total words')).toHaveValue('60');
    await button(creator, 'Save settings').click();
    await expect(settings).not.toBeVisible();
    await leaveRoom(creator);
    await expectOnline(guest, 1);
    const memberDialog = await openInvite(guest);
    await expectPlayerScore(memberDialog, 'Robin', creatorPoints, true);
    await expectPlayerScore(memberDialog, 'River', guestPoints);
    const active = memberDialog.getByRole('list', {name:'Players in room'}).getByRole('listitem');
    await expect(active).toHaveCount(1);
    await expect(active.first()).toContainText('River');
    await memberDialog.getByRole('button', {name:'Close'}).click();
    for (const word of remaining) {
      await typeWord(guest, word);
      await submitValidWord(guest, word, 'round');
      await expect(slot(guest, word)).toHaveAccessibleName(word + ', found by River');
    }
    await expect(guest.getByRole('heading', {name:'Rack complete!'})).toBeVisible();
    await expectOnline(guest, 1);
    await expect(guest.getByText(/waiting for.*host/i)).toHaveCount(0);
    await expect(button(guest, 'Next round')).toBeEnabled();
    await expectRoundPriority(guest, 'bonus');
    await expect(button(guest, 'Keep finding words')).toHaveCount(0);
    await guest.keyboard.press('Enter');
    await button(guest, 'Back to main rack').tap();
    await expectRoundPriority(guest, 'bonus');
    await expect(button(guest, 'Keep finding words')).toHaveCount(0);
    await guest.keyboard.press('Enter');
    await expect(guest.getByRole('region', {name:'Bonus word'})).toBeVisible();
    const bonusRack = await rack(guest);
    const bonusWord = solveRack(bonusRack).find(word => word.length === bonusRack.length)!;
    await tapWord(guest, bonusWord);
    await submitValidWord(guest, bonusWord, 'bonus', () => button(guest, 'Submit word').tap());
    const points = answers.reduce((sum, word) => sum + word.length, bonusWord.length + extra.length);
    await expect(guest.getByRole('heading', {name:'Bonus solved!'})).toBeVisible();
    await expectRoundPriority(guest, 'next');
    await expect(button(guest, 'Keep finding words')).toHaveCount(0);
    await expect(button(guest, 'Back to main rack')).toHaveCount(0);
    await expect(guest.locator('.ws-award')).toContainText('River found ' + bonusWord.toUpperCase());
    await expect(guest.locator('.ws-bonus-total')).toContainText(points + ' points');
    await expectOnline(guest, 1);
    await expect(guest.getByText(/waiting for.*host/i)).toHaveCount(0);
    const afterBonus = await openInvite(guest);
    await expectPlayerScore(afterBonus, 'Robin', creatorPoints, true);
    await expectPlayerScore(afterBonus, 'River', points - creatorPoints);
    await afterBonus.getByRole('button', {name:'Close'}).click();
    await guest.getByRole('region', {name:'Bonus word'}).focus();
    await guest.keyboard.press('Enter');
    await expect(score(guest)).toContainText('Family round 2');
    await expect(score(guest)).toContainText('0 team pts');
    await expect(guest.locator('.ws-tile')).toHaveCount(7);
    await expect(guest.locator('.ws-group-words [data-word]')).toHaveCount(0);
    const nextRack = await rack(guest);
    await leaveRoom(guest);

    const arrival = await newcomer.newPage();
    await arrival.goto(invite);
    await expect(arrival.getByLabel('Your name')).toBeVisible();
    await arrival.getByLabel('Your name').fill('June');
    await button(arrival, 'Join room').click();
    await expect(score(arrival)).toContainText('Family round 2');
    expect(await rack(arrival)).toBe(nextRack);
    const sharedWord = solveRack(nextRack).find(word => mainWords.has(word))!;
    await typeWord(arrival, sharedWord);
    await arrival.keyboard.press('Enter');
    await expect(slot(arrival, sharedWord)).toHaveAccessibleName(sharedWord + ', found by June');
    await creator.goto(invite);
    await expect(slot(creator, sharedWord)).toHaveAccessibleName(sharedWord + ', found by June');
    await expectOnline(arrival, 2);
    await expect(activity(arrival)).toHaveText('Robin joined.');
    const returning = await openInvite(creator);
    await expectPlayerScore(returning, 'Robin', 0);
    await expectPlayerScore(returning, 'June', sharedWord.length);
    const group = returning.getByRole('list', {name:'Players in room'}).getByRole('listitem');
    await expect(group).toHaveCount(2);
    await expect(group.filter({hasText:'Robin'})).toContainText(/you/i);
    await expect(group.filter({hasText:'June'})).toBeVisible();
    await returning.getByRole('button', {name:'Close'}).click();
    await arrival.close();
    const nextWord = solveRack(nextRack).find(word => mainWords.has(word) && word !== sharedWord)!;
    await typeWord(creator, nextWord);
    await creator.keyboard.press('Enter');
    await expect(slot(creator, nextWord)).toHaveAccessibleName(nextWord + ', found by Robin');
  } finally {
    await Promise.all([phone.close(), newcomer.close()]);
  }
});

test('a visitor can prepare a name at a full table and join when a place opens', async ({page, request, roomBase}) => {
  const base = process.env.WORDS_ROOM_TEST_URL || roomBase;
  const endpoint = base + 'api/words/rooms';
  const members = ['Sam', 'Lin', 'Alex', 'Ali', 'Fran', 'Jules', 'Rory', 'Taylor']
    .map(name => ({name, headers:{Authorization:'Bearer ' + randomBytes(32).toString('hex')}}));
  const [first, ...others] = members;
  const created = await request.post(endpoint, {headers:first.headers, data:{name:first.name}});
  expect(created.ok()).toBe(true);
  const room = (await created.json()).id;
  const url = endpoint + '/' + room;
  const joins = await Promise.all(others.map(person => request.post(url + '/join', {
    headers:person.headers, data:{name:person.name},
  })));
  for (const joined of joins) expect(joined.ok()).toBe(true);

  await page.goto(base + '#/words/room/' + room);
  const name = page.getByLabel('Your name');
  const join = button(page, 'Join room');
  const roster = page.getByRole('list', {name:'Players in room'}).getByRole('listitem');
  await expect(roster).toHaveCount(8);
  await name.fill('Quinn');
  await expect(join).toBeDisabled();
  await name.press('Enter');
  await expect(page.locator('.ws-rack')).toHaveCount(0);
  const departed = await request.post(url + '/leave', {headers:first.headers, data:{}});
  expect(departed.ok()).toBe(true);
  await expect(join).toBeEnabled();
  await expect(roster).toHaveCount(7);
  await expect(name).toHaveValue('Quinn');
  await join.click();
  await expect(page.locator('.ws-rack')).toBeVisible();
  await page.setViewportSize({width:320,height:568});
  await expectOnline(page, 8);
  await openInvite(page);
  await expect(roster).toHaveCount(8);
  await expect(roster.filter({hasText:'Quinn'})).toContainText(/you/i);
  const finalRoom = await (await request.get(url)).json();
  expect(finalRoom.players.filter((player: string) => player === 'Quinn')).toEqual(['Quinn']);
  expect(finalRoom.activeSeats).toHaveLength(8);
});
