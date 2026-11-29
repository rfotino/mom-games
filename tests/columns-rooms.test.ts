import { describe, expect, it } from 'vitest';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { roomService, temporaryRooms } from './fixtures/room-service';
import { newMatch, restored, winners } from '../src/games/columns/rules';
import type { RoomAction, RoomView } from '../src/games/columns/room-types';

async function host(dataDir?: string, options = {}) {
  const { dataDir:directory, request, close } = await roomService(dataDir, options);
  async function play(view: RoomView, token: string, action: RoomAction): Promise<RoomView> {
    const response = await request('/rooms/' + view.id + '/move', token, {revision:view.revision, action});
    if (response.status !== 200) throw Error(action.type + ' returned ' + JSON.stringify(response));
    return response.body;
  }
  return {dataDir:directory, request, play, close};
}

describe('private family rooms', () => {
  it('owns the deck, authenticates each seat, and restores an interrupted stock draw after restart', async () => {
    const a = randomUUID(), b = randomUUID(), c = randomUUID();
    let api = await host();
    expect(await api.request('/health')).toEqual({status:200, body:{ok:true, protocol:1}});
    expect((await api.request('/rooms', undefined, {name:'Amber'})).status).toBe(401);
    const created = (await api.request('/rooms', a, {name:'  Amber  '})).body;
    expect(created).toMatchObject({players:['Amber'], host:0, seat:0, started:false, revision:0});
    expect(created.id).toMatch(/^[a-f0-9]{24}$/);
    expect((await api.request('/rooms', a, {name:'Amber'})).body).toEqual(created);
    const path = '/rooms/' + created.id;
    expect((await api.request(path + '/move', a, {revision:0, action:{type:'start'}})).status).toBe(409);
    expect((await api.request(path + '/join', b, {name:'AMBER'})).status).toBe(409);
    const joinRoom = () => api.request(path + '/join', b, {name:'Blair'});
    const joined = await Promise.all([joinRoom(), joinRoom()]);
    expect(joined[0].body).toEqual(joined[1].body);
    expect(joined[0].body).toMatchObject({players:['Amber','Blair'], seat:1, revision:1});
    expect((await api.request(path + '/move', b, {revision:1, action:{type:'start'}})).status).toBe(403);
    let v = await api.play(joined[0].body, a, {type:'start'});
    expect(v.game?.grids.flat()).toEqual(Array(24).fill('hidden'));
    expect((await api.request(path + '/join', c, {name:'Charlie'})).status).toBe(409);
    expect((await api.request(path, c)).status).toBe(401);
    expect((await api.request(path)).body).toMatchObject({started:true, seat:null, game:null});
    const revision = v.revision;
    const simultaneous = await Promise.all([0,1].map(index =>
      api.request(path + '/move', a, {revision, action:{type:'open',index}})));
    expect(simultaneous.map(res => res.status).sort()).toEqual([200,409]);
    v = simultaneous.find(res => res.status === 200)!.body;
    const opened = v.game!.grids[0].findIndex(cell => cell !== 'hidden');
    expect((await api.request(path + '/move', a, {revision,action:{type:'open',index:opened}})).body).toEqual(v);
    v = await api.play(v,a,{type:'open',index:1-opened});
    for (const index of [0,1]) v = await api.play(v,b,{type:'open',index});
    const current = v.game!.turn, keys = [a,b];
    expect((await api.request(path + '/move', keys[1-current], {revision:v.revision, action:{type:'draw'}})).status).toBe(409);
    v = await api.play(v,keys[current],{type:'draw'});
    const blind = v.game!.heldValue;
    expect(Number.isInteger(blind)).toBe(true);
    const other = (await api.request(path, keys[1-current])).body;
    expect(other.game).toMatchObject({heldValue:null, source:'stock', turn:current, phase:'holding'});
    expect(Object.keys(other.game).sort()).toEqual([
      'canDraw','closer','discardTop','grids','heldValue','history','last','phase','revision','round','scores','seat','source','stockCount','turn',
    ].sort());
    const privateFile = readFileSync(join(api.dataDir,created.id+'.json'), 'utf8');
    for (const key of keys) expect(privateFile).not.toContain(key);
    const directory = api.dataDir;
    await api.close();
    api = await host(directory);
    expect((await api.request(path,keys[current])).body).toEqual(v);
    expect((await api.request(path,keys[1-current])).body).toEqual(other);
    v = await api.play(v,keys[current],{type:'discard'});
    expect(v.game).toMatchObject({discardTop:blind,phase:'reveal',heldValue:null});
    expect((await api.request(path + '/move', keys[current], {revision:v.revision, action:{type:'flip',index:0}})).status).toBe(409);
    expect((await api.play(v,keys[current],{type:'flip',index:2})).game?.turn).toBe(1-current);
  });

  it('accepts overlapping reveals across seven guest grids, restores readiness and waits for the host', async () => {
    const keys = Array.from({length:8}, () => randomUUID());
    let api = await host();
    let room = (await api.request('/rooms',keys[0],{name:'Host'})).body;
    const path = '/rooms/' + room.id;
    for (let seat = 1; seat < keys.length; seat++)
      room = (await api.request(path + '/join',keys[seat],{name:'Guest ' + seat})).body;
    const start = await api.play(room,keys[0],{type:'start'});
    const flip = (seat:number, revision:number, index:number) =>
      api.request(path + '/move',keys[seat],{revision,action:{type:'open',index}});
    expect((await flip(7,room.revision,6)).status).toBe(409);
    expect((await flip(7,start.revision+1,6)).status).toBe(409);
    const guests = [7,6,5,4,3,2,1];
    const first = await Promise.all(guests.map(seat => flip(seat,start.revision,seat)));
    expect(first.map(res => res.status)).toEqual(guests.map(() => 200));
    const second = await Promise.all(guests.map((seat,i) => flip(seat,first[i].body.revision,seat+1)));
    expect(second.map(res => res.status)).toEqual(guests.map(() => 200));
    const waiting = (await api.request(path,keys[0])).body;
    expect(waiting.revision).toBe(start.revision + 14);
    expect(waiting.game.phase).toBe('opening');
    expect(waiting.game.grids[0]).toEqual(Array(12).fill('hidden'));
    for (const seat of guests) expect(waiting.game.grids[seat].filter((cell:unknown) => typeof cell === 'number')).toHaveLength(2);
    expect((await flip(7,waiting.revision,0)).status).toBe(409);
    expect((await api.request(path + '/move',keys[7],{revision:waiting.revision,action:{type:'draw'}})).status).toBe(409);

    const directory = api.dataDir;
    await api.close();
    api = await host(directory);
    expect((await api.request(path,keys[0])).body).toEqual(waiting);
    const retry = await flip(7,first[0].body.revision,8);
    expect(retry.status).toBe(200);
    expect(retry.body.revision).toBe(waiting.revision);
    const one = await flip(0,start.revision,10);
    expect(one.status).toBe(200);
    const two = await flip(0,one.body.revision,11);
    expect(two.status).toBe(200);
    expect(two.body.game.phase).toBe('draw');
    const sums = two.body.game.grids.map((grid:unknown[]) => grid.reduce<number>((sum,c) => sum + (typeof c === 'number' ? c : 0),0));
    expect(sums[two.body.game.turn]).toBe(Math.max(...sums));
    expect((await flip(1,start.revision,0)).status).toBe(409);
    expect((await flip(0,one.body.revision,11)).body).toEqual(two.body);
  });

  it('limits rooms, duplicate names and seats, and releases inactive rooms', async () => {
    let now = 1000;
    const api = await host(temporaryRooms(), {maxRooms:1, now:()=>now, ttl:100});
    const key = randomUUID(), payload = {name:'Host'};
    expect((await api.request('/rooms', key, {name:'   '})).status).toBe(400);
    const room = (await api.request('/rooms', key, payload)).body;
    const path = '/rooms/' + room.id;
    expect((await api.request('/rooms', randomUUID(), payload)).status).toBe(429);
    const guests = Array.from({length:8}, () => randomUUID());
    const joins = await Promise.all(guests.map((guest,i) => api.request(path+'/join',guest,{name:'Guest '+i})));
    expect(joins.filter(res => res.status === 200)).toHaveLength(7);
    expect(joins.filter(res => res.status === 409)).toHaveLength(1);
    expect((await api.request(path, key)).body.players).toHaveLength(8);
    now += 99;
    expect((await api.request(path,key)).status).toBe(200);
    now++;
    expect((await api.request(path,key)).status).toBe(404);
    expect((await api.request('/rooms', randomUUID(), payload)).status).toBe(200);
  });

  it.each([2,8])('plays a complete seeded %i-seat match over HTTP and deals a rematch', {timeout: 15_000}, async count => {
    const directory = temporaryRooms(), id = '1'.repeat(24);
    const keys = Array.from({length:count}, () => randomUUID());
    const players = keys.map((token,i) => ({
      name:'Seat ' + (i+1), key:createHash('sha256').update(token).digest('hex'), receipt:null,
    }));
    const match = newMatch('family-table-'+count, 'family-first', count);
    writeFileSync(join(directory,id+'.json'), JSON.stringify({
      version:1,id,revision:0,updated:Date.now(),players,match,
    }), {mode:0o600});
    const api = await host(directory), path = '/rooms/' + id;
    let v: RoomView = (await api.request(path,keys[0])).body;
    let turnsAfterClose = 0, round = 1;
    for (let i=0; i<1000 && v.game!.phase !== 'over'; i++) {
      const g = v.game!;
      const hidden = g.grids[g.turn].findIndex(cell => cell === 'hidden');
      let action: RoomAction;
      if (g.phase === 'opening') action = {type:'open',index:hidden};
      else if (g.phase === 'draw') action = {type:'take'};
      else if (g.phase === 'holding') action = {type:'swap',index:hidden};
      else if (g.phase === 'roundOver') action = {type:'next'};
      else throw Error('Unexpected scripted phase');
      if (g.closer !== null && g.phase === 'holding') turnsAfterClose++;
      v = await api.play(v,keys[g.turn],action);
      if (action.type === 'next') {
        const late = await api.request(path + '/move', keys[(g.turn + 1) % count], {
          revision:v.revision - 1, action:{type:'open',index:11},
        });
        expect(late.status).toBe(409);
      }
      if (v.game!.phase === 'roundOver' || v.game!.phase === 'over') {
        expect(turnsAfterClose).toBe(count-1);
        turnsAfterClose = 0;
        expect(v.game!.history).toHaveLength(round++);
        expect(v.game!.grids.flat()).not.toContain('hidden');
      }
    }
    expect(v.game!.phase).toBe('over');
    const saved = JSON.parse(readFileSync(join(directory,id+'.json'),'utf8')).match;
    expect(restored(saved,count)).toBe(true);
    expect(winners(saved).length).toBeGreaterThan(0);
    const restarted = await api.play(v,keys[0],{type:'rematch'});
    expect((await api.request(path + '/move', keys[1], {revision:v.revision,action:{type:'open',index:8}})).status).toBe(409);
    expect(restarted.players).toEqual(v.players);
    expect(restarted.game).toMatchObject({phase:'opening',round:1,scores:Array(count).fill(0)});
    expect(restarted.game!.grids.flat()).toEqual(Array(12*count).fill('hidden'));
  });
});
