import { describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { advanceAt, createPuzzle, matchingRacks, maxWordCap, signature, type WordGame } from '../src/games/words/rules';
import type { WordsRoomAction, WordsRoomOptions, WordsRoomView } from '../src/games/words/room-types';
import { roomService, temporaryRooms } from './fixtures/room-service';

async function family(count = 2, options?: WordsRoomOptions, clock = Date.now) {
  const dir = temporaryRooms();
  let api = await roomService(dir, {now:clock});
  const keys = Array.from({length:count}, () => randomUUID());
  async function request(path: string, key?: string, payload?: object, status = 200, version?: string): Promise<WordsRoomView> {
    const result = await api.request(path,key,payload,version ? {'X-Word-Room-Version':version} : undefined);
    expect(result.status, path + ' ' + (result.body.error ?? '')).toBe(status);
    return result.body;
  }
  const {id} = await request('/words/rooms', keys[0], {name:'Robin', options});
  const path = '/words/rooms/' + id;
  const filename = join(dir,'words',id + '.json');
  const read = (seat = 0, version?: string) => request(path,keys[seat],undefined,200,version);
  const move = (seat: number, revision: number, action: WordsRoomAction, status = 200) =>
    request(path + '/move',keys[seat],{revision,action},status);
  const state = async (): Promise<WordGame> => JSON.parse(await readFile(filename,'utf8')).match;
  async function restart(fixture?: WordGame) {
    await api.close();
    if (fixture) {
      const record = JSON.parse(await readFile(filename,'utf8'));
      await writeFile(filename,JSON.stringify({...record, match:fixture}));
    }
    api = await roomService(dir, {now:clock});
  }
  for (let i = 1; i < count; i++) await request(path + '/join',keys[i],{name:'Player ' + i});
  return {path,read,move,request,restart,keys,state,filename};
}

describe('cooperative Word Scramble family rooms', () => {
  it('requires a name, deals on arrival and keeps answers private to members', async () => {
    const t = await family(1);
    const started = await t.read();
    expect(started).toMatchObject({players:['Robin'], activeSeats:[0], host:null, started:true});
    const key = randomUUID();
    await t.request('/words/rooms',key,{name:' '},400);
    await t.request('/words/rooms',key,{name:'A',options:{minSize:8,maxSize:6,maxWords:60}},400);
    await t.request(t.path + '/join',key,{},400);
    await t.move(0,started.revision,{type:'start'},409);
    const g = started.game!;
    const puzzle = await t.state();
    expect(g).toMatchObject({round:1, stage:'main', phase:'playing', found:0, points:0, extras:[],
      options:{minSize:6,maxSize:8,maxWords:60}, reply:null, lastFind:null, lastActivity:{type:'join',seat:0}, canBonus:false, canExplore:false, canHint:true});
    expect(puzzle).toMatchObject({timed:false, deadline:null});
    expect(puzzle.accepted.length).toBeLessThanOrEqual(60);
    expect(signature(g.rack)).toBe(signature(puzzle.rack));
    expect(g.slots).toHaveLength(g.goal);
    expect(g.slots.every(slot => !slot.word && !slot.hint && slot.seat === null)).toBe(true);
    expect(g.slots.some(slot => slot.length === g.rack.length)).toBe(true);
    expect(g.roundId).not.toBe(puzzle.seed);
    for (const key of ['suggestions','accepted','seed','answers','recent','hints']) expect(g).not.toHaveProperty(key);
    expect((await t.request(t.path)).game).toBeNull();
    await t.request(t.path,randomUUID(),undefined,401);
    await t.request(t.path.replace('/words','/hearts'),t.keys[0],undefined,404);
    const word = puzzle.suggestions[0], roundId = g.roundId;
    const scored = await t.move(0,started.revision,{type:'submit',roundId,stage:'main',word});
    const joined = await t.request(t.path + '/join',key,{name:'Ari'});
    expect(joined).toMatchObject({players:['Robin','Ari'], activeSeats:[0,1], seat:1, started:true, host:null});
    expect(joined.game).toEqual({...scored.game, lastActivity:{type:'join',seat:1}, reply:null});
    expect(joined.game!.slots.find(slot => slot.word === word)?.seat).toBe(0);
    await t.move(0,started.revision,{type:'next',roundId:g.roundId},409);
  });

  it('changes the latest activity on admission and accepted discoveries, including after a return', async () => {
    let now = 0;
    const t = await family(2, undefined, () => now);
    const ready = await t.read();
    expect(ready.game!.lastActivity).toEqual({type:'join',seat:1});
    const word = (await t.state()).suggestions[0];
    const guess = {type:'submit',roundId:ready.game!.roundId,stage:'main',word} as const;
    const found = await t.move(0,ready.revision,guess);
    expect(found.game!.lastActivity).toEqual({type:'find',word,seat:0});

    const snapshot = await readFile(t.filename,'utf8');
    now += 10_000;
    await t.request(t.path);
    await t.request(t.path + '/join',t.keys[1],{name:'Player 1'});
    await t.request(t.path + '/join',randomUUID(),{name:'  '},400);
    const duplicate = await t.move(1,found.revision,guess);
    expect(duplicate.game!.reply!.kind).toBe('duplicate');
    const polled = await t.read(0);
    expect(polled).toMatchObject({revision:found.revision, game:{lastActivity:found.game!.lastActivity}});
    expect(await readFile(t.filename,'utf8')).toBe(snapshot);

    await t.request(t.path + '/leave',t.keys[1],{});
    expect((await t.read()).game!.lastActivity).toEqual(found.game!.lastActivity);
    const returned = await t.read(1);
    expect(returned).toMatchObject({revision:found.revision+1,
      game:{lastActivity:{type:'join',seat:1},lastFind:{word,seat:0}, points:word.length}});
    expect(await t.read(1)).toEqual(returned);

    now += 30_001;
    const resumed = await t.read(0);
    expect(resumed).toMatchObject({revision:returned.revision+1, activeSeats:[0],
      game:{lastActivity:{type:'join',seat:0}, lastFind:{word,seat:0}}});
  });

  it('releases closed and departed seats without losing membership or credit', async () => {
    let now = 70_000;
    const t = await family(8, undefined, () => now);
    const crowded = await t.read();
    expect(crowded.activeSeats).toEqual([0,1,2,3,4,5,6,7]);
    const extra = randomUUID(), another = randomUUID();
    const word = (await t.state()).suggestions[0];
    const guess = {type:'submit', roundId:crowded.game!.roundId, stage:'main', word} as const;
    await t.move(0,crowded.revision,guess);
    await t.request(t.path + '/join',extra,{name:'Robin'},409);
    const left = await t.request(t.path + '/leave',t.keys[0],{});
    expect(left).toMatchObject({seat:null, activeSeats:[1,2,3,4,5,6,7], game:null});
    await t.move(0,left.revision,guess,409);
    const joined = await t.request(t.path + '/join',extra,{name:'Robin'});
    expect(joined).toMatchObject({seat:8, activeSeats:[1,2,3,4,5,6,7,8]});
    expect(joined.players[8]).toBe('Robin (2)');
    expect(joined.game!.slots.find(slot => slot.word === word)?.seat).toBe(0);
    expect(await t.read(0)).toMatchObject({seat:null, game:null, activeSeats:[1,2,3,4,5,6,7,8]});
    now += 18_000;
    await Promise.all(t.keys.slice(1,7).map((_,i) => t.read(i + 1)));
    await t.request(t.path, extra);
    now += 12_001;
    const ninth = await t.request(t.path + '/join',another,{name:'Lee'});
    expect(ninth.activeSeats).toEqual([1,2,3,4,5,6,8,9]);
    await t.request(t.path + '/leave',another,{});
    const back = await t.read(0);
    expect(back).toMatchObject({seat:0, activeSeats:[0,1,2,3,4,5,6,8]});
    expect(back.players[0]).toBe('Robin');
    await t.restart();
    expect((await t.request(t.path)).activeSeats).toEqual([]);
    expect(await t.request(t.path,extra)).toMatchObject({players:back.players, activeSeats:[8], game:{...back.game, lastActivity:{type:'join',seat:8}}});
  });

  it('restores a previously unstarted room directly to a playable round', async () => {
    const t = await family(2);
    const saved = JSON.parse(await readFile(t.filename, 'utf8'));
    const {version,id,kind,players,updated} = saved;
    await writeFile(t.filename, JSON.stringify({version,id,kind,players,updated,match:null,revision:1}));
    await t.restart();
    const first = await t.read(1);
    expect(first).toMatchObject({players:['Robin','Player 1'],host:null,seat:1,activeSeats:[1],
      game:{round:1,stage:'main',found:0}});
    await t.restart();
    expect((await t.read(0)).game).toEqual({...first.game, lastActivity:{type:'join',seat:0}});
  });

  it('merges concurrent discoveries, gives one credit per word, and restores the shared table after restart', async () => {
    const t = await family(3);
    const options = {minSize:8,maxSize:8,maxWords:maxWordCap,timed:false} as const;
    const evidence = signature('evidence');
    await t.restart(createPuzzle('fixture-evidence',options,0,matchingRacks(options).filter(rack => rack !== evidence)));
    await Promise.all(t.keys.map((_,seat)=>t.read(seat)));
    const ready = await t.read();
    const roundId = ready.game!.roundId;
    const guess = (word: string): WordsRoomAction => ({type:'submit',roundId,stage:'main',word});
    const result = await Promise.all([
      t.move(0,ready.revision,guess('NICE')),
      t.move(1,ready.revision,guess('nice')),
      t.move(2,ready.revision,guess('vice')),
    ]);
    const replies = result.map(view => view.game!.reply!);
    expect(replies.slice(0,2).map(reply => reply.kind).sort()).toEqual(['discovery','duplicate']);
    const finder = replies.slice(0,2).findIndex(reply => reply.kind === 'discovery');
    expect(replies.slice(0,2).every(reply => reply.seat === finder && reply.word === 'nice')).toBe(true);
    expect(replies[2]).toEqual({kind:'discovery',word:'vice',seat:2});
    let view = await t.read();
    expect(view.revision).toBe(ready.revision + 2);
    expect(view.game).toMatchObject({reply:null, points:8, found:2});
    expect(view.game!.slots.find(slot => slot.word === 'nice')?.seat).toBe(finder);
    const retry = await t.move(finder,ready.revision,guess('nice'));
    expect(retry.revision).toBe(view.revision);
    expect(retry.game!.reply!.kind).toBe('discovery');
    for (const [word,kind] of [['iv','short'],['zzzz','invalid'],['ivc','invalid'],['nice','duplicate']]) {
      const v = await t.move(finder,view.revision,guess(word));
      expect(v.game!.reply!.kind).toBe(kind);
      expect(v.revision).toBe(view.revision);
      expect(v.game!.points).toBe(8);
    }
    view = await t.move(1,view.revision,guess('cedi'));
    expect(view.game).toMatchObject({found:2,points:12,lastFind:{word:'cedi',seat:1},extras:[{word:'cedi',seat:1}]});
    const slot = view.game!.slots.findIndex(slot => !slot.word);
    view = await t.move(2,view.revision,{type:'hint',roundId,slot});
    expect(view.game!.slots[slot].hint).toHaveLength(1);
    expect(view.game!.slots[slot].word).toBe('');
    const before = await t.read(1);
    await t.restart();
    expect(await t.read(1)).toEqual({...before, revision:before.revision + 1, activeSeats:[1],
      game:{...before.game, lastActivity:{type:'join',seat:1}}});
    await t.read(0);
    expect((await t.move(0,before.revision,guess('cedi'))).game!.reply).toEqual({kind:'duplicate',word:'cedi',seat:1});
  });

  it('allows settings to race with a find or arrival, and protects edits made since the settings dialog opened', async () => {
    const limits = {minSize:5,maxSize:5,maxWords:30} as const;
    const t = await family(2,limits);
    const opened = await t.read();
    const {roundId,settingsRevision} = opened.game!;
    const word = (await t.state()).suggestions[0];
    await t.move(1,opened.revision,{type:'submit',roundId,stage:'main',word});
    await t.request(t.path + '/join',randomUUID(),{name:'Late'});
    const first = {type:'settings',roundId,settingsRevision,options:{...limits,maxWords:40}} as const;
    const saved = await t.move(0,opened.revision,first);
    expect(saved.game).toMatchObject({settingsRevision:saved.revision,nextOptions:first.options,points:word.length});

    expect(await t.move(0,opened.revision,first)).toEqual(saved);
    const competing = {type:'settings',roundId,options:{...limits,maxWords:50}} as const;
    await t.move(1,opened.revision,competing,409);
    await t.move(1,saved.revision,{...competing,settingsRevision},409);
    expect((await t.read(1)).game!.nextOptions).toEqual(first.options);
    const reviewed = await t.move(1,saved.revision,{...competing,settingsRevision:saved.game!.settingsRevision});
    expect(reviewed.game).toMatchObject({settingsRevision:reviewed.revision,nextOptions:competing.options});

    await t.move(0,opened.revision,first,409);
    const older = JSON.parse(await readFile(t.filename, 'utf8'));
    delete older.settingsRevision;
    await writeFile(t.filename,JSON.stringify(older));
    await t.restart();
    const migrated = await t.read(1);
    expect(migrated.game).toMatchObject({nextOptions:competing.options,settingsRevision:reviewed.revision});
    await t.read(0);
    const amended = await t.move(1,migrated.revision,
      {...first,settingsRevision:migrated.game!.settingsRevision});
    expect(amended.game!.nextOptions).toEqual(first.options);
  });

  it('lets any participant open the bonus, change the next rack and continue after the creator leaves', async () => {
    const options = {minSize:5,maxSize:5,maxWords:30} as const;
    const t = await family(2, options);
    let view = await t.read();
    const roundId = view.game!.roundId;
    const main = (word: string): WordsRoomAction => ({type:'submit',stage:'main',roundId,word});
    const puzzle = await t.state();
    for (const [index,word] of puzzle.suggestions.entries()) {
      view = await t.move(index % 2,view.revision,main(word));
    }
    expect(view.game).toMatchObject({phase:'won',found:puzzle.goal,canBonus:true,canAdvance:true,canExplore:false});
    await t.move(1,view.revision,{type:'explore',roundId},409);
    await t.restart({...await t.state(), phase:'exploring'});
    view = await t.read(0);
    expect(view.game).toMatchObject({phase:'won',found:puzzle.goal,canBonus:true,canExplore:false});
    await t.read(1);
    view = await t.read(0);
    const modern = await t.read(1,'2');
    expect(modern.host).toBeNull();
    expect(await t.read(1)).toEqual({...modern,host:1});
    expect((await t.read(0,'1')).host).toBe(0);
    expect(await t.request(t.path)).toMatchObject({host:null,seat:null,game:null});
    const newLimits = {minSize:6,maxSize:8,maxWords:60} as const;
    await t.move(1,view.revision,{type:'settings',roundId,options:{...newLimits,maxWords:11}},400);
    view = await t.move(1,view.revision,{type:'settings',roundId,options:newLimits});
    expect((await t.read(0)).game).toMatchObject({options, nextOptions:newLimits});
    await t.request(t.path + '/leave', t.keys[0], {});
    expect((await t.read(1)).activeSeats).toEqual([1]);
    const mainRevision = view.revision;
    await t.request(t.path + '/join',randomUUID(),{name:'Arriving at the bonus'});
    view = await t.move(1,mainRevision,{type:'bonus',roundId});
    await t.move(1,mainRevision,{type:'next',roundId},409);
    await t.move(1,mainRevision,{type:'settings',roundId,options},409);
    expect(view.game).toMatchObject({stage:'bonus', canExplore:true});
    expect(view.host).toBeNull();
    view = await t.move(1,view.revision,{type:'explore',roundId});
    expect(view.game).toMatchObject({stage:'main',phase:'won',canExplore:false,canBonus:true});
    view = await t.move(1,view.revision,{type:'bonus',roundId});
    await t.move(1,mainRevision,main('aaa'),409);
    await t.move(1,view.revision,main('aaa'),409);
    expect((await t.move(1,view.revision,{type:'submit',roundId,stage:'bonus',word:view.game!.rack.slice(0,3)})).game!.reply!.kind).toBe('all-tiles');
    const answer = (await t.state()).bonus!.answers[0];
    const bonus = {type:'submit',roundId,stage:'bonus',word:answer} as const;
    const won = await t.move(1,view.revision,bonus);
    const points = puzzle.suggestions.join('').length + answer.length;
    expect(won.host).toBe(1);
    expect(await t.read(1,'2')).toMatchObject({host:null,game:{canAdvance:true}});
    expect(won.game).toMatchObject({solvedBonus:{word:answer,seat:1},lastFind:{word:answer,seat:1},
      lastActivity:{type:'find',word:answer,seat:1},points,reply:{kind:'bonus'}});
    const duplicate = await t.move(1,won.revision,bonus);
    expect(duplicate.game).toMatchObject({points,reply:{kind:'duplicate',seat:1}});
    await t.restart();
    view = await t.read(1);
    expect(view.game!.solvedBonus).toEqual({word:answer,seat:1});
    await t.read(0);
    expect(view.game).toMatchObject({stage:'bonus',canExplore:false,canAdvance:true,points});
    await t.move(1,view.revision,{type:'explore',roundId},409);
    const previousRevision = view.revision;
    await t.request(t.path + '/join',randomUUID(),{name:'Arriving at round two'});
    view = await t.move(1,previousRevision,{type:'next',roundId});
    expect((await t.move(1,previousRevision,{type:'next',roundId})).game?.round).toBe(2);
    expect(view.game?.options).toEqual(newLimits);
    const next = view.game!;
    expect(next.roundId).not.toBe(roundId);
    expect(next).toMatchObject({round:2,phase:'playing',points:0,found:0,solvedBonus:null,lastFind:null,lastActivity:null});
    await t.move(1,view.revision,{type:'settings',roundId,options},409);
    await t.move(1,mainRevision,main(puzzle.suggestions[0]),409);
    await t.move(1,view.revision,main(puzzle.suggestions[0]),409);
    const second = await t.state();
    for (const word of second.suggestions.slice(0,advanceAt(second.goal)))
      view = await t.move(1,view.revision,{type:'submit',roundId:next.roundId,stage:'main',word});
    expect(view.game).toMatchObject({phase:'playing',canAdvance:true,canBonus:false});
    expect((await t.move(1,view.revision,{type:'next',roundId:next.roundId})).game).toMatchObject({round:3,found:0,points:0});
  });
});
