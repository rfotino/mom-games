import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { join } from 'node:path';
import { createRoomHandler } from '../server/rooms.mjs';
import { legalCards, penalties, scoreHand, twoOfClubs, winningPlay } from '../src/games/hearts/rules';
import { lastScoringTrick } from './fixtures/hearts-finish';
import type { HeartsRoomAction, HeartsRoomView } from '../src/games/hearts/room-types';

const names = ['Robin', 'Jules', 'Sam', 'Drew'];
let directory: string, origin: string, now: number;
let server: Server, closeHandler: () => void;

async function startServer() {
  const handler = createRoomHandler({dataDir:directory, now:() => now});
  closeHandler = handler.close;
  server = createServer(handler);
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  const address = server.address();
  if (!address || typeof address === 'string') throw Error('Missing server address');
  origin = 'http://127.0.0.1:' + address.port;
}

async function stopServer() {
  closeHandler();
  server.closeAllConnections();
  await new Promise<void>(done => server.close(() => done()));
}

beforeEach(async () => {
  const root = join(process.cwd(), 'artifacts');
  await mkdir(root, {recursive:true});
  directory = await mkdtemp(join(root, 'hearts-room-test-'));
  now = Date.now();
  await startServer();
});

afterEach(async () => {
  await stopServer();
  await rm(directory, {recursive:true});
});

async function request(path: string, key?: string, payload?: object, status = 200) {
  const response = await fetch(origin + path, {
    method:payload ? 'POST' : 'GET',
    headers:{...(key && {Authorization:'Bearer ' + key}), ...(payload && {'Content-Type':'application/json'})},
    body:payload ? JSON.stringify(payload) : undefined,
  });
  const data = await response.json();
  expect(response.status, path + ' ' + (data.error || '')).toBe(status);
  expect(response.headers.get('cache-control')).toBe('no-store');
  return data;
}

async function room(count: number) {
  const keys = Array.from({length:count}, () => randomUUID());
  const created = await request('/hearts/rooms', keys[0], {name:names[0]});
  const path = '/hearts/rooms/' + created.id;
  async function read(seat: number): Promise<HeartsRoomView> { return request(path, keys[seat]); }
  function move(seat: number, revision: number, action: HeartsRoomAction, status = 200): Promise<HeartsRoomView> {
    return request(path + '/move', keys[seat], {revision,action}, status);
  }
  for (let seat=1; seat<count; seat++) {
    await request(path + '/join', keys[seat], {name:names[seat]});
  }
  return {keys, id:created.id, path, read, move};
}

describe('Hearts family tables', () => {
  it.each([2,3,4])('seats %i humans, fills open seats with computers and protects every hand', async count => {
    const t = await room(count);
    const waiting = await t.read(0);
    expect(waiting.players).toEqual(names.slice(0,count));
    expect(waiting.game).toBeNull();
    if (count === 4) await request(t.path+'/join', randomUUID(), {name:'Fifth'}, 409);
    await t.move(1, waiting.revision, {type:'start'}, 403);
    const started = await t.move(0, waiting.revision, {type:'start'});
    const views = await Promise.all(t.keys.map((_,i) => t.read(i)));
    const allCards = views.flatMap(v => v.game!.hand);
    expect(new Set(allCards).size).toBe(13*count);
    expect(new Set(started.game!.names).size).toBe(4);
    expect(started.game!.names.slice(0,count)).toEqual(names.slice(0,count));
    for (const [i,view] of views.entries()) {
      const g = view.game!;
      expect(view.seat).toBe(i);
      expect(g).toMatchObject({seat:i, phase:'passing', turn:-1, sizes:[13,13,13,13], received:[], sent:[]});
      expect(g.hand).toHaveLength(13);
      expect(g.passReady).toEqual([0,1,2,3].map(seat => seat >= count));
      expect(Object.keys(g).sort()).toEqual([
        'seat','hand','handNumber','sizes','scores','points','trick','history','broken','sent','recipient',
        'runId','phase','turn','names','humanSeats','level','received','passReady','legal','canFinish','finishing',
      ].sort());
    }
    expect((await request(t.path)).game).toBeNull();
    await request(t.path,randomUUID(),undefined,401);
    await request(t.path+'/join',randomUUID(),{name:'Late'},409);
    expect(await request(t.path+'/join',t.keys[1],{name:names[1]})).toEqual(views[1]);
  });

  it('keeps both game types and saved seats distinct, including through a restart during passing', async () => {
    const t = await room(4);
    const fly = await request('/rooms',t.keys[0],{name:names[0]});
    expect(fly.id).not.toBe(t.id);
    await request('/rooms/'+t.id,t.keys[0],undefined,404);
    await request('/hearts/rooms/'+fly.id,t.keys[0],undefined,404);
    const start = await t.move(0,(await t.read(0)).revision,{type:'start'});
    const hands = await Promise.all(t.keys.map(async(_,seat) => (await t.read(seat)).game!.hand));
    const passes = hands.map(hand=>hand.slice(0,3));
    await t.move(0,start.revision,{type:'pass', cards:[hands[1][0],...passes[0].slice(1)]},409);
    const passA: HeartsRoomAction = {type:'pass',cards:passes[0]};
    const first = await t.move(0,start.revision,passA);
    expect(new Set(first.game!.sent)).toEqual(new Set(passes[0]));
    const observer = await t.read(1);
    expect(observer.game).toMatchObject({turn:-1,hand:hands[1],received:[],sent:[],passReady:[true,false,false,false]});
    await stopServer();
    await startServer();
    expect(await t.read(0)).toEqual(first);
    expect(await t.read(1)).toEqual(observer);
    expect(await t.move(0,start.revision,passA)).toEqual(first);
    expect(await request('/rooms/'+fly.id,t.keys[0])).toEqual(fly);
    await Promise.all([1,2,3].map(seat=>t.move(seat,start.revision,{type:'pass',cards:passes[seat]})));
    const ready = await Promise.all(t.keys.map((_,seat)=>t.read(seat)));
    expect(new Set(ready.flatMap(v=>v.game!.hand)).size).toBe(52);
    for (const [seat,{game:g}] of ready.entries()) {
      const incoming = passes[(seat+3)%4];
      expect(g!.phase).toBe('play');
      expect(g!.received).toEqual(expect.arrayContaining(incoming));
      expect(g!.received).toHaveLength(3);
      expect(new Set(g!.hand)).toEqual(new Set([...hands[seat].slice(3),...incoming]));
    }
    const turn = ready[0].game!.turn;
    expect(ready[turn].game!.legal).toEqual([twoOfClubs]);
    const revision = ready[turn].revision;
    await t.move((turn+1)%4,revision,{type:'play',card:twoOfClubs},409);
    await t.move(turn,revision-1,{type:'play',card:twoOfClubs},409);
    await t.move(turn,revision,{type:'play',card:ready[turn].game!.hand.find(c=>c!==twoOfClubs)!},409);
    const firstCard = await t.move(turn,revision,{type:'play',card:twoOfClubs});
    expect(await t.move(turn,revision,{type:'play',card:twoOfClubs})).toEqual(firstCard);
    expect((await t.read((turn+1)%4)).game!.trick).toEqual([{seat:turn,card:twoOfClubs}]);
    for (const key of t.keys) expect(await readFile(join(directory,'hearts',t.id+'.json'),'utf8')).not.toContain(key);
  });

  it('finishes only the consenting human’s cards until the others play', async () => {
    const t = await room(4);
    await t.move(0,(await t.read(0)).revision,{type:'start'});
    await stopServer();
    const file = join(directory,'hearts',t.id+'.json');
    const record = JSON.parse(await readFile(file,'utf8'));
    const {captured} = lastScoringTrick();
    record.match = captured;
    await writeFile(file,JSON.stringify(record));
    await startServer();
    const first = captured.turn;
    const view = await t.read(first);
    expect(view.game!.canFinish).toBe(true);
    const accepted = await t.move(first,view.revision,{type:'finish'});
    expect(accepted.game!.finishing).toEqual([0,1,2,3].map(seat => seat === first));
    now += 3000;
    const next = (first+1)%4;
    const waiting = await t.read(next);
    expect(waiting.game).toMatchObject({turn:next,phase:'play'});
    expect(waiting.game!.trick).toHaveLength(1);
    now += 60000;
    expect(await t.read(next)).toEqual(waiting);
    expect(waiting.game!.legal.length).toBeGreaterThan(0);
    const played = await t.move(next,waiting.revision,{type:'play',card:waiting.game!.legal[0]});
    expect(played.game!.trick).toHaveLength(2);
  });

  it('plays a full final hand with humans and bots, scores all 13 tricks and rematches with the same people', async () => {
    const t = await room(2);
    let v = await t.move(0,(await t.read(0)).revision,{type:'start'});
    await stopServer();
    const file = join(directory,'hearts',t.id+'.json');
    const state = JSON.parse(await readFile(file,'utf8'));
    const initial = [99,99,0,99];
    state.match.scores = initial;
    await writeFile(file,JSON.stringify(state));
    await startServer();
    for (const seat of [0,1]) {
      const view = await t.read(seat);
      v = await t.move(seat,view.revision,{type:'pass',cards:view.game!.hand.slice(0,3)});
    }
    await t.move(0,v.revision,{type:'finish'},409);
    const moves = [0,0];
    for (let step=0; step<80 && v.game!.phase !== 'over'; step++) {
      now += 3000;
      v = await t.read(0);
      const g = v.game!;
      if (g.phase === 'play' && g.turn < 2) {
        const actor = (await t.read(g.turn)).game!;
        const legal = legalCards(actor.hand,actor.trick,actor.history.length===0,actor.broken);
        expect(actor.legal).toEqual(legal);
        moves[g.turn]++;
        v = await t.move(g.turn,v.revision,{type:'play',card:legal[0]});
      }
    }
    const end = v.game!;
    expect(end.phase).toBe('over');
    expect(moves).toEqual([13,13]);
    expect(end.history).toHaveLength(13);
    expect(new Set(end.history.flatMap(trick => trick.plays.map(play => play.card))).size).toBe(52);
    const points = [0,0,0,0];
    for (const trick of end.history) {
      expect(new Set(trick.plays.map(p=>p.seat)).size).toBe(4);
      const winner = winningPlay(trick.plays).seat;
      expect(trick.winner).toBe(winner);
      points[winner] += trick.plays.reduce((sum,p)=>sum+penalties(p.card),0);
    }
    expect(points.reduce((a,b)=>a+b)).toBe(26);
    expect(end.points).toEqual(points);
    expect(end.scores).toEqual(scoreHand(points).map((n,i)=>n+initial[i]));
    await stopServer();
    await startServer();
    expect((await t.read(1)).game!.scores).toEqual(end.scores);
    await t.move(1,v.revision,{type:'rematch'},403);
    const again = await t.move(0,v.revision,{type:'rematch'});
    expect(again.players).toEqual(names.slice(0,2));
    expect(again.game).toMatchObject({phase:'passing',handNumber:1,names:end.names,scores:[0,0,0,0]});
  });
});
