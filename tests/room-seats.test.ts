import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { roomService } from './fixtures/room-service';

it.each(['hearts','spades','columns'])('%s reserves seats atomically and restores the chosen play order', async kind => {
  const service = await roomService();
  const path = (kind === 'columns' ? '' : '/' + kind) + '/rooms';
  const keys = Array.from({length:3}, () => randomUUID());
  const created = await service.request(path, keys[0], {name:'River'});
  const room = path + '/' + created.body.id;
  const selected = kind === 'columns' ? 7 : 3;
  const join = (key:string, name:string, tableSeat:number) =>
    service.request(room + '/join', key, {name,tableSeat});
  expect((await join(keys[1],'Lane',8)).status).toBe(400);
  const race = await Promise.all([join(keys[1],'Lane',selected),join(keys[2],'Robin',selected)]);
  expect(race.map(r => r.status).sort()).toEqual([200,409]);
  const winner = race[0].status === 200 ? 1 : 2;
  const other = 3 - winner;
  const names = ['River','Lane','Robin'];
  const ready = await join(keys[other],names[other],1);
  expect(ready.body.tableSeats).toEqual([0,selected,1]);
  expect((await join(keys[winner],names[winner],2)).body.tableSeats).toEqual([0,selected,1]);
  const start = await service.request(room+'/move', keys[0], {revision:ready.body.revision, action:{type:'start'}});
  expect(start.status).toBe(200);
  await service.close();
  const resumed = await roomService(service.dataDir);
  const {body} = await resumed.request(room, keys[winner]);
  expect((await resumed.request(room)).body.game).toBeNull();
  if (kind === 'columns') {
    expect(body.players).toEqual([names[0],names[other],names[winner]]);
    expect(body.seat).toBe(2);
    expect(body.game.seat).toBe(2);
    const open = await resumed.request(room+'/move',keys[winner],{revision:body.revision,action:{type:'open',index:0}});
    expect(typeof open.body.game.grids[2][0]).toBe('number');
    expect(open.body.game.grids[1][0]).toBe('hidden');
  } else {
    expect(body.game.seat).toBe(selected);
    expect(body.game.humanSeats).toEqual([0,selected,1]);
    expect(body.game.names[1]).toBe(names[other]);
    expect(body.game.names[selected]).toBe(names[winner]);
    if (kind === 'hearts') {
      expect(body.game.passReady).toEqual([false,false,true,false]);
      const pass = await resumed.request(room+'/move', keys[winner], {
        revision:body.revision,action:{type:'pass',cards:body.game.hand.slice(0,3)},
      });
      expect(pass.body.game.passReady).toEqual([false,false,true,true]);
    }
  }
});
