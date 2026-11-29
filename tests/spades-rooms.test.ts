import { describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { SpadesRoomAction, SpadesRoomView } from '../src/games/spades/room-types';
import { bid, collect, newMatch, nextHand, observe, play, restored, scoreHand, winningPlay, type RoundScore } from '../src/games/spades/rules';
import { bidChoice, playChoice } from '../src/games/spades/strategy';
import { roomService, temporaryRooms } from './fixtures/room-service';

const names = ['Mira','Wren','Robin','Lou'];
const seats = [0,2,1,3];

async function table(count: number) {
  const dataDir = temporaryRooms();
  let now = 1000;
  const options = {now:() => now};
  let api = await roomService(dataDir, options);
  const keys = Array.from({length:count}, () => randomUUID());
  async function request(path: string, key?: string, payload?: object, status = 200) {
    const reply = await api.request(path,key,payload);
    expect(reply.status, path + ' ' + (reply.body.error || '')).toBe(status);
    return reply.body;
  }
  const first = await request('/spades/rooms',keys[0],{name:names[0]});
  const path = '/spades/rooms/' + first.id;
  const file = join(dataDir,'spades',first.id+'.json');
  for (let i=1; i<count; i++) await request(path+'/join',keys[i],{name:names[i]});
  function read(index: number): Promise<SpadesRoomView> {return request(path,keys[index]);}
  function move(index: number, revision: number, action: SpadesRoomAction, status = 200): Promise<SpadesRoomView> {
    return request(path+'/move',keys[index],{revision,action},status);
  }
  async function restart(update?: (record: { match: ReturnType<typeof newMatch> }) => void) {
    await api.close();
    if (update) {
      const record = JSON.parse(await readFile(file,'utf8'));
      update(record);
      await writeFile(file,JSON.stringify(record));
    }
    api = await roomService(dataDir,options);
  }
  return {keys, path, file, read, move, request, restart, tick:() => { now += 3000; }};
}

describe('private partnership Spades tables', () => {
  it.each([2,3,4])('seats %i humans as partners by invitation, scores one full hand, and rotates the dealer', {timeout: 15_000}, async count => {
    const t = await table(count);
    const lobby = await t.read(0);
    expect(lobby.players).toEqual(names.slice(0,count));
    if (count === 4) await t.request(t.path+'/join',randomUUID(),{name:'Fifth'},409);
    await t.move(1,lobby.revision,{type:'start'},403);
    let v = await t.move(0,lobby.revision,{type:'start'});
    const shared = v.game!;
    expect(shared.humanSeats).toEqual(seats.slice(0,count));
    expect(new Set(shared.names).size).toBe(4);
    expect(shared).toMatchObject({phase:'bidding',turn:0,bids:[null,null,null,null],bags:[0,0],scores:[0,0]});
    const views = await Promise.all(t.keys.map((_,i) => t.read(i)));
    expect(new Set(views.flatMap(view => view.game!.hand)).size).toBe(13*count);
    for (const [i,view] of views.entries()) {
      expect(view.seat).toBe(i);
      const g = view.game!;
      expect(g.names[seats[i]]).toBe(names[i]);
      expect(g).toMatchObject({seat:seats[i], legal:[], sizes:[13,13,13,13]});
      expect(g.hand).toHaveLength(13);
      expect(Object.keys(g).sort()).toEqual([
        'bags','bids','broken','dealer','hand','handNumber','history','humanSeats','legal','names',
        'phase','rounds','runId','scores','seat','sizes','taken','trick','turn',
      ].sort());
    }
    expect((await t.request(t.path)).game).toBeNull();
    await t.request(t.path,randomUUID(),undefined,401);
    await t.request('/hearts/rooms/'+lobby.id,t.keys[0],undefined,404);
    await t.request('/rooms/'+lobby.id,t.keys[0],undefined,404);
    await t.request(t.path+'/join',randomUUID(),{name:'Late'},409);
    await t.move(1,v.revision,{type:'bid',bid:2},409);
    await t.move(0,v.revision,{type:'bid',bid:14},400);
    await t.move(0,v.revision,{type:'play',card:shared.hand[0]},409);
    const calls = Array(count).fill(0);
    const plays = Array(count).fill(0);
    for (let step=0; step<80 && v.game!.phase !== 'hand'; step++) {
      t.tick();
      v = await t.read(0);
      const g = v.game!;
      const player = g.humanSeats.indexOf(g.turn);
      if (player < 0 || (g.phase !== 'bidding' && g.phase !== 'play')) continue;
      const actor = (await t.read(player)).game!;
      const bidding = g.phase === 'bidding';
      const action: SpadesRoomAction = bidding ? {type:'bid',bid:bidChoice(actor)} : {type:'play',card:playChoice(actor)};
      if (bidding) calls[player]++; else plays[player]++;
      const before = v.revision;
      if (!bidding && plays[player] === 1) {
        await t.move(player,before,{type:'play',card:views[(player+1)%count].game!.hand[0]},409);
      }
      v = await t.move(player,before,action);
      expect((await t.move(player,before,action)).revision).toBe(v.revision);
    }
    const hand = v.game!;
    expect(calls).toEqual(Array(count).fill(1));
    expect(plays).toEqual(Array(count).fill(13));
    expect(hand.phase).toBe('hand');
    expect(hand.history).toHaveLength(13);
    expect(new Set(hand.history.flatMap(trick=>trick.plays.map(p=>p.card))).size).toBe(52);
    for (const trick of hand.history) expect(winningPlay(trick.plays).seat).toBe(trick.winner);
    expect(hand.rounds).toEqual([scoreHand(1,hand.bids as number[],hand.taken,[0,0],[0,0])]);
    await t.restart();
    const guest = await t.read(1);
    expect(guest.game!.rounds).toEqual(hand.rounds);
    expect(guest.game!.scores).toEqual(hand.scores);
    expect((await t.move(1,guest.revision,{type:'next'})).game).toMatchObject({
      phase:'bidding',dealer:0,turn:1,handNumber:2,scores:hand.scores,bags:hand.bags,
    });
  });

  it('returns a private hand after restart and lets a waiting computer bid without a connected browser', async () => {
    const t = await table(2);
    const started = await t.move(0,(await t.read(0)).revision,{type:'start'});
    const guestHand = (await t.read(1)).game!.hand;
    const rev = started.revision;
    const submitted = await t.move(0,rev,{type:'bid',bid:0});
    expect(submitted.game).toMatchObject({phase:'bidding',turn:1,bids:[0,null,null,null]});
    await t.move(1,submitted.revision,{type:'bid',bid:0},409);
    await t.restart();
    expect((await t.read(1)).game!.hand).toEqual(guestHand);
    t.tick();
    await expect.poll(async () => JSON.parse(await readFile(t.file,'utf8')).match.turn,
      {timeout:2200,interval:50}).toBe(2);
    const v = await t.read(1);
    expect(v.game!.bids[1]).toEqual(expect.any(Number));
    expect(v.game!.hand).toEqual(guestHand);
    expect((await t.move(0,rev,{type:'bid',bid:0})).revision).toBe(v.revision);
    await t.move(1,rev,{type:'bid',bid:5},409);
    t.tick();
    expect(await t.read(1)).toEqual(v);
    expect((await t.move(1,v.revision,{type:'bid',bid:5})).game!.bids).toEqual([0,v.game!.bids[1],5,null]);
  });

  it('allows the host to deal a fresh match for the same teams after the winning hand', async () => {
    const t = await table(4);
    const first = await t.move(0,(await t.read(0)).revision,{type:'start'});
    const rounds: RoundScore[] = [];
    let scores = [0,0];
    for (const hand of [1,2,3,4]) {
      const round = scoreHand(hand,[6,0,6,1],[6,0,6,1],scores,[0,0]);
      rounds.push(round);
      scores = round.teams.map(team => team.score);
    }
    let m = nextHand({...newMatch('family-rematch','first-match'),phase:'hand',handNumber:4,rounds});
    for (let i=0; i<4; i++) m = bid(m,m.turn,3);
    for (let trick=0; trick<13; trick++) {
      for (let i=0; i<4; i++) m = play(m,m.turn,observe(m,m.turn).legal[0]);
      if (trick < 12) m = collect(m);
    }
    expect(restored(m)).toBe(true);
    expect(m.phase).toBe('trick');
    expect(m.history).toHaveLength(12);
    await t.restart(record=>{record.match=m;});
    t.tick();
    const over = await t.read(1);
    expect(over.game!.phase).toBe('over');
    expect(over.game!.scores).toEqual(collect(m).scores);
    await t.move(1,over.revision,{type:'rematch'},403);
    const rematch = await t.move(0,over.revision,{type:'rematch'});
    expect(rematch.game).toMatchObject({humanSeats:seats,names:first.game!.names,handNumber:1,phase:'bidding',bags:[0,0],scores:[0,0]});
    expect(rematch.game!.runId).not.toBe(m.runId);
  });
});
