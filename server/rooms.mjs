import { createHash, randomBytes } from 'node:crypto';
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isIP } from 'node:net';
import { act, maxPlayers, minPlayers, newMatch, nextRound, observe, restored } from '../src/games/columns/rules.ts';
import { advanceHearts, heartsStepDelay, heartsView, moveHearts, parseHeartsMove,
  samePassingHand, startHearts, validHeartsRecord } from './hearts-rooms.mjs';
import { advanceSpades, spadesStepDelay, spadesView, moveSpades, parseSpadesMove,
  startSpades, validSpadesRecord } from './spades-rooms.mjs';
import { moveWords, parseWordsMove, sameWordsStage, startWords, restoreWordsRecord, wordsView } from './words-rooms.mjs';

import { clockwiseMembers, seatOrder, tableSeats } from './seat-names.mjs';

const tables = new Map([
  ['words', {capacity:maxPlayers, parse:parseWordsMove, view:wordsView, valid:restoreWordsRecord, start:startWords, move:moveWords}],
  ['hearts', {capacity:4, parse:parseHeartsMove, view:heartsView, valid:validHeartsRecord, start:startHearts,
    move:moveHearts, delay:heartsStepDelay, advance:advanceHearts}],
  ['spades', {capacity:4, parse:parseSpadesMove, view:spadesView, valid:validSpadesRecord, start:startSpades,
    move:moveSpades, delay:spadesStepDelay, advance:advanceSpades}],
]);

const week = 7 * 24 * 60 * 60 * 1000;
const hour = 60 * 60 * 1000;
const wordPresenceMs = 30_000;
const roomId = /^[a-f0-9]{24}$/;
const digestPattern = /^[a-f0-9]{64}$/;
const tokenPattern = /^Bearer ([a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}|[a-f\d]{64})$/i;
const indexedMoves = new Set(['open','swap','flip']);
const simpleMoves = new Set(['draw','take','discard','start','next','rematch']);

class RoomError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function credential(header, optional = false) {
  if (optional && header === undefined) return null;
  const match = typeof header === 'string' && tokenPattern.exec(header);
  if (!match) throw new RoomError(401, 'Rejoin this room from the browser that holds your seat.');
  return createHash('sha256').update(match[1].toLowerCase()).digest('hex');
}

function playerName(value) {
  if (typeof value !== 'string') throw new RoomError(400, 'Enter a player name.');
  const name = value.trim().normalize('NFC');
  if (!name || [...name].length > 24 || /[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(name))
    throw new RoomError(400, 'Use a player name between 1 and 24 characters.');
  return name;
}

function wordDisplayName(name, players) {
  const taken = new Set(players.map(player => player.name.toLowerCase()));
  let display = name, number = 1;
  while (taken.has(display.toLowerCase())) {
    const suffix = ' (' + ++number + ')';
    display = [...name].slice(0, 24 - suffix.length).join('').trimEnd() + suffix;
  }
  return display;
}

function parseAction(kind, value) {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const table = tables.get(kind);
    if (table) {
      const action = table.parse(value);
      if (action) return action;
    } else {
      if (simpleMoves.has(value.type) && Object.keys(value).length === 1) return {type:value.type};
      if (indexedMoves.has(value.type) && Number.isInteger(value.index) && value.index >= 0 &&
          value.index < 12 && Object.keys(value).length === 2)
        return {type:value.type, index:value.index};
    }
  }
  throw new RoomError(400, 'Choose a valid game action.');
}

function sameOpening(room, seat, expected, action) {
  if ((room.kind ?? 'columns') !== 'columns' || room.match?.phase !== 'opening' || action.type !== 'open' ||
      expected >= room.revision || expected <= (room.players[seat].receipt?.revision ?? -1)) return false;
  const revealed = room.match.grids.flat().filter(card => card.up).length;
  return expected >= room.revision - revealed;
}

function capacity(kind) {
  return tables.get(kind)?.capacity ?? maxPlayers;
}

function playerSeat(room, key) {
  const seat = room.players.findIndex(player => player.key === key);
  if (seat < 0) throw new RoomError(401, 'This browser does not hold a seat in this room.');
  return seat;
}

function validRecord(room, id) {
  const kind = room?.kind ?? 'columns';
  const table = tables.get(kind);
  if (room?.version !== 1 || (kind !== 'columns' && !table) || room.id !== id || !Number.isSafeInteger(room.revision) ||
      room.revision < 0 || !Number.isFinite(room.updated) || !Array.isArray(room.players) ||
      !room.players.length || (kind !== 'words' && room.players.length > capacity(kind))) return false;
  if (room.tableSeats !== undefined && (!Array.isArray(room.tableSeats) ||
      room.tableSeats.length !== room.players.length || room.tableSeats[0] !== 0 ||
      new Set(room.tableSeats).size !== room.players.length ||
      !room.tableSeats.every(s => Number.isInteger(s) && s >= 0 && s < capacity(kind)))) return false;
  return room.players.every(p => p && typeof p.name === 'string' && digestPattern.test(p.key) &&
      (p.receipt === null || (Number.isSafeInteger(p.receipt?.revision) && typeof p.receipt?.command === 'string'))) &&
    new Set(room.players.map(p => p.key)).size === room.players.length &&
    (room.match === null || (table ? table.valid(room) : restored(room.match, room.players.length)));
}

function saveFile(directory, room) {
  const filename = join(directory, room.id + '.json');
  const temp = filename + '.' + randomBytes(8).toString('hex') + '.tmp';
  const fd = openSync(temp, 'wx', 0o600);
  try {
    try {
      writeFileSync(fd, JSON.stringify(room));
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(temp, filename);
    const dir = openSync(directory, 'r');
    try { fsyncSync(dir); }
    finally { closeSync(dir); }
  } finally {
    if (existsSync(temp)) unlinkSync(temp);
  }
}

function addressOf(req) {
  const peer = req.socket.remoteAddress;
  const forwarded = req.headers['x-forwarded-for'];
  const local = peer === '127.0.0.1' || peer === '::1' || peer === '::ffff:127.0.0.1';
  return local && typeof forwarded === 'string' && isIP(forwarded) ? forwarded : peer;
}

class Rooms {
  constructor({dataDir, now = Date.now, maxRooms = 256, ttl = week}) {
    this.dataDir = dataDir;
    this.now = now;
    this.maxRooms = maxRooms;
    this.ttl = ttl;
    this.rooms = new Map();
    this.creates = new Map();
    this.wordAttendance = new Map();
    this.pending = new Map();
    this.streams = new Map();
    this.changed = new Set();
    for (const kind of ['columns', ...tables.keys()]) {
      const directory = this.directory(kind);
      mkdirSync(directory, {recursive:true, mode:0o700});
      for (const name of readdirSync(directory)) {
        if (!/^[a-f0-9]{24}\.json$/.test(name)) continue;
        const id = name.slice(0,-5);
        const room = JSON.parse(readFileSync(join(directory, name), 'utf8'));
        if ((room?.kind ?? 'columns') !== kind || !validRecord(room, id) || this.rooms.has(id))
          throw new Error('Invalid saved room ' + id);
        if (kind === 'words' && room.match && room.settingsRevision === undefined)
          room.settingsRevision = room.nextOptions ? room.revision : room.stageRevision;
        this.rooms.set(id, room);
      }
    }
    this.sweep();
    for (const room of this.rooms.values()) {
      if (room.kind === 'words' && !room.match) {
        this.persist({...room, ...startWords(room, {}), revision:room.revision + 1});
      } else this.schedule(room);
    }
    this.timer = setInterval(() => {
      try { this.sweep(); }
      catch (error) { console.error('Room cleanup failed:', error.message); }
    }, hour);
    this.timer.unref();
    this.heartbeat = setInterval(() => {
      try { this.keepStreamsAlive(); }
      catch (error) { console.error('Room heartbeat failed:', error.message); }
    }, 12_000);
    this.heartbeat.unref();
  }

  directory(kind) {
    return tables.has(kind) ? join(this.dataDir, kind) : this.dataDir;
  }

  expire(room) {
    if (room.updated + this.ttl > this.now()) return false;
    unlinkSync(join(this.directory(room.kind), room.id + '.json'));
    this.rooms.delete(room.id);
    this.wordAttendance.delete(room.id);
    for (const res of this.streams.get(room.id)?.keys() ?? []) res.end();
    this.streams.delete(room.id);
    this.cancel(room.id);
    return true;
  }

  sweep() {
    for (const room of this.rooms.values()) this.expire(room);
    for (const [address, allowance] of this.creates)
      if (allowance.until <= this.now()) this.creates.delete(address);
  }

  persist(room) {
    saveFile(this.directory(room.kind), room);
    this.rooms.set(room.id, room);
    this.schedule(room);
    this.notify(room.id);
  }

  subscribe(room, seat, res) {
    const listeners = this.streams.get(room.id) ?? new Map();
    if (listeners.size >= 32) throw new RoomError(429, 'Use polling for this table.');
    const initial = this.visit(seat === null ? room : this.advance(room), seat, true);
    res.writeHead(200, {
      'Content-Type':'text/event-stream', 'Cache-Control':'no-store, no-transform',
      'X-Accel-Buffering':'no', 'X-Content-Type-Options':'nosniff',
    });
    listeners.set(res, seat);
    this.streams.set(room.id, listeners);
    res.once('close', () => {
      listeners.delete(res);
      if (!listeners.size && this.streams.get(room.id) === listeners) this.streams.delete(room.id);
    });
    this.sendView(res, initial);
  }

  sendView(res, view) {
    if (res.destroyed || res.writableEnded) return;
    if (res.writableNeedDrain) { res.destroy(); return; }
    res.write('data: ' + JSON.stringify(view) + '\n\n');
  }

  notify(id) {
    if (!this.streams.has(id) || this.changed.has(id)) return;
    this.changed.add(id);
    queueMicrotask(() => {
      this.changed.delete(id);
      const room = this.rooms.get(id);
      if (!room) return;
      for (const [res, seat] of this.streams.get(id) ?? []) {
        this.sendView(res, this.view(room, seat));
      }
    });
  }

  keepStreamsAlive() {
    for (const [id, listeners] of this.streams) {
      const room = this.rooms.get(id);
      if (!room || this.expire(room)) continue;
      const active = room.kind === 'words' ? this.activeWords(room) : null;
      for (const [res, seat] of listeners) {
        if (res.destroyed || res.writableEnded) continue;
        if (res.writableNeedDrain) { res.destroy(); continue; }
        if (active && seat !== null) active.set(seat, this.now() + wordPresenceMs);
        res.write(': keepalive\n\n');
      }
    }
  }

  cancel(id) {
    clearTimeout(this.pending.get(id));
    this.pending.delete(id);
  }

  schedule(room) {
    const table = tables.get(room.kind);
    if (!table?.delay) return;
    this.cancel(room.id);
    const delay = table.delay(room);
    if (delay === null) return;
    const timer = setTimeout(() => {
      this.pending.delete(room.id);
      try {
        if (!this.expire(room)) this.advance(room);
      } catch (error) {
        console.error('Automatic ' + room.kind + ' turn failed:', error.message);
      }
    }, Math.max(1, room.updated + delay - this.now()));
    timer.unref();
    this.pending.set(room.id, timer);
  }

  advance(room) {
    const table = tables.get(room.kind);
    if (!table?.delay) return room;
    const delay = table.delay(room);
    if (delay === null) return room;
    if (room.updated + delay > this.now()) {
      if (!this.pending.has(room.id)) this.schedule(room);
      return room;
    }
    const next = {...room, match:table.advance(room), revision:room.revision + 1, updated:this.now()};
    this.persist(next);
    return next;
  }

  close() {
    clearInterval(this.timer);
    clearInterval(this.heartbeat);
    for (const listeners of this.streams.values()) for (const res of listeners.keys()) res.end();
    this.streams.clear();
    for (const timer of this.pending.values()) clearTimeout(timer);
    this.pending.clear();
  }

  activeWords(room) {
    let seats = this.wordAttendance.get(room.id);
    if (!seats) {
      seats = new Map();
      this.wordAttendance.set(room.id, seats);
    }
    const now = this.now();
    for (const [seat, until] of seats) {
      if (until > now) continue;
      if (Array.from(this.streams.get(room.id)?.values() ?? []).includes(seat)) {
        seats.set(seat, now + wordPresenceMs);
      } else {
        seats.delete(seat);
        this.notify(room.id);
      }
    }
    return seats;
  }

  view(room, seat, reply = null) {
    const match = room.match;
    const order = match && (room.kind ?? 'columns') === 'columns' ? clockwiseMembers(room) : null;
    const playingSeat = seat !== null && order ? order.indexOf(seat) : seat;
    let game = null;
    if (match && seat !== null) {
      const table = tables.get(room.kind);
      game = table ? table.view(room, seat, reply) : {
        ...observe(match, playingSeat), revision:match.revision, history:match.history, last:match.last,
      };
    }
    return {
      id:room.id, revision:room.revision, players:order ? order.map(i => room.players[i].name) : room.players.map(p => p.name),
      host:room.kind === 'words' ? null : 0, seat:playingSeat, started:match !== null, game,
      ...(!match && room.kind !== 'words' ? {tableSeats:tableSeats(room)} : {}),
      ...(room.kind === 'words' ? {activeSeats:[...this.activeWords(room).keys()].sort((a,b) => a-b)} : {}),
    };
  }

  admit(room, seat) {
    if (room.kind === 'words') room = {...room, lastJoinSeat:seat};
    this.persist(room);
    if (room.kind === 'words') this.activeWords(room).set(seat, this.now() + wordPresenceMs);
    return this.view(room, seat);
  }

  visit(room, seat, requireSpace = false) {
    if (room.kind === 'words' && seat !== null) {
      const active = this.activeWords(room);
      if (!active.has(seat)) {
        if (active.size < maxPlayers)
          return this.admit({...room, revision:room.revision + 1, updated:this.now()}, seat);
        if (requireSpace) throw new RoomError(409, 'Eight people are playing. Try again when a place opens.');
        return this.view(room, null);
      }
      active.set(seat, this.now() + wordPresenceMs);
    }
    return this.view(room, seat);
  }

  leave(room, seat) {
    const listeners = this.streams.get(room.id);
    for (const [res, subscribedSeat] of listeners ?? []) {
      if (subscribedSeat === seat) { listeners.delete(res); res.end(); }
    }
    this.activeWords(room).delete(seat);
    this.notify(room.id);
    return this.view(room, null);
  }

  create(kind, key, name, address, options) {
    this.sweep();
    for (const room of this.rooms.values())
      if ((room.kind ?? 'columns') === kind && room.players[0].key === key) return this.visit(room, 0, true);
    const allowance = this.creates.get(address);
    if (allowance && allowance.count >= 16)
      throw new RoomError(429, 'Several rooms were created recently. Try again later.');
    if (this.rooms.size >= this.maxRooms) throw new RoomError(429, 'All game rooms are occupied. Try again later.');
    let id;
    do { id = randomBytes(12).toString('hex'); } while (this.rooms.has(id));
    const room = {
      version:1, kind, id, revision:0, updated:this.now(),
      players:[{name, key, receipt:null}], match:null,
    };
    if (kind === 'words') {
      const action = parseAction(kind, options === undefined ? {type:'start'} : {type:'start', options});
      Object.assign(room, startWords(room, action));
      room.revision++;
    }
    const result = this.admit(room, 0);
    this.creates.set(address, {count:(allowance?.count ?? 0) + 1, until:allowance?.until ?? this.now() + hour});
    return result;
  }

  find(kind, id) {
    const room = this.rooms.get(id);
    if (!room || (room.kind ?? 'columns') !== kind || this.expire(room)) throw new RoomError(404, 'This room has expired or the link is incomplete.');
    return room;
  }

  join(room, key, name, requestedSeat) {
    const previous = room.players.findIndex(p => p.key === key);
    if (previous >= 0) return this.visit(room, previous, true);
    if (room.kind !== 'words' && room.match) throw new RoomError(409, 'This match has already started.');
    const count = room.kind === 'words' ? this.activeWords(room).size : room.players.length;
    if (count >= capacity(room.kind))
      throw new RoomError(409, capacity(room.kind) === 4 ? 'All four seats are occupied.' : 'All eight seats are occupied.');
    if (room.kind === 'words') name = wordDisplayName(name, room.players);
    else if (room.players.some(p => p.name.toLowerCase() === name.toLowerCase()))
      throw new RoomError(409, 'That name is already at the table. Pick another name.');
    const next = {
      ...room, revision:room.revision + 1, updated:this.now(),
      players:[...room.players, {name, key, receipt:null}],
    };
    if (room.kind !== 'words') {
      const occupied = tableSeats(room);
      const tableSeat = requestedSeat === undefined
        ? seatOrder(room.kind, capacity(room.kind)).find(s => !occupied.includes(s)) : requestedSeat;
      if (!Number.isInteger(tableSeat) || tableSeat < 0 || tableSeat >= capacity(room.kind))
        throw new RoomError(400, 'Choose a seat at this table.');
      if (occupied.includes(tableSeat)) throw new RoomError(409, 'That seat was taken. Choose another seat.');
      next.tableSeats = [...occupied, tableSeat];
    }
    return this.admit(next, next.players.length - 1);
  }

  play(room, seat, expected, action) {
    if (!Number.isSafeInteger(expected) || expected < 0)
      throw new RoomError(400, 'Include the room revision with this action.');
    if (room.kind === 'words') {
      const active = this.activeWords(room);
      if (!active.has(seat)) throw new RoomError(409, 'Reopen the room to continue playing.');
      active.set(seat, this.now() + wordPresenceMs);
    }
    const command = JSON.stringify(action);
    const {receipt} = room.players[seat];
    if (room.kind === 'words' && ['submit','hint','bonus','explore','settings'].includes(action.type) && action.roundId !== room.roundId)
      throw new RoomError(409, 'The team has moved to another round.');
    if (room.kind === 'words' && (action.type === 'hint' || action.type === 'submit') && expected < room.stageRevision)
      throw new RoomError(409, 'The team has moved to another challenge.');
    if (receipt?.revision === expected && receipt.command === command &&
        (action.type !== 'settings' || receipt.applied === room.settingsRevision))
      return this.view(room, seat, receipt.reply);
    if (room.kind === 'words' && action.type === 'settings' && action.roundId === room.roundId) {
      const version = room.settingsRevision;
      if (expected < version || (action.settingsRevision !== undefined && action.settingsRevision !== version))
        throw new RoomError(409, 'The next rack settings changed. Review the current settings and try again.');
    }
    const table = tables.get(room.kind);
    if (expected !== room.revision && !sameOpening(room, seat, expected, action) &&
        !(room.kind === 'hearts' && samePassingHand(room, expected, action)) &&
        !(room.kind === 'words' && sameWordsStage(room, seat, expected, action)))
      throw new RoomError(409, 'The table has changed. Refresh the room to continue.');
    const match = room.match;
    let change;
    if (action.type === 'start' || action.type === 'rematch') {
      if (room.kind === 'words') throw new RoomError(409, 'This room already has a rack.');
      if (seat !== 0) throw new RoomError(403, 'The host starts the match.');
      if (room.players.length < minPlayers) throw new RoomError(409, 'At least two players need to join.');
      if ((action.type === 'start' && match) || (action.type === 'rematch' && match?.phase !== 'over'))
        throw new RoomError(409, 'A match is already in progress or has not finished.');
      change = table ? table.start(room, action) : {
        match:newMatch(randomBytes(24).toString('hex'), randomBytes(12).toString('hex'), room.players.length),
      };
    } else {
      if (!match) throw new RoomError(409, 'Wait for the host to start.');
      if (table) {
        change = table.move(room, seat, action);
      } else {
        const next = action.type === 'next' ? nextRound(match) : act(match, clockwiseMembers(room).indexOf(seat), action);
        if (next !== match) change = {match:next};
      }
      if (!change) throw new RoomError(409, 'That move is unavailable at this table.');
    }
    const {reply, ...updates} = change;
    if (reply && !updates.match) return this.view(room, seat, reply);
    const players = [...room.players];
    players[seat] = {...players[seat], receipt:{revision:expected, command,
      ...(room.kind === 'words' ? {applied:room.revision + 1} : {}), ...(reply ? {reply} : {})}};
    const next = {...room, ...updates, revision:room.revision + 1, updated:this.now(), players};
    this.persist(next);
    return this.view(next, seat, reply);
  }
}

async function body(req) {
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] ?? ''))
    throw new RoomError(415, 'Send JSON for this request.');
  const limit = 2048;
  if (Number(req.headers['content-length']) > limit) throw new RoomError(413, 'Request is too large.');
  let length = 0;
  const chunks = [];
  for await (const chunk of req) {
    length += chunk.length;
    if (length > limit) throw new RoomError(413, 'Request is too large.');
    chunks.push(chunk);
  }
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
  } catch {}
  throw new RoomError(400, 'Send a JSON object.');
}

export function createRoomHandler(options) {
  const store = new Rooms(options);
  const handle = async (req, res, routePath = req.url) => {
    let status = 200, result;
    try {
      const pathname = routePath.split('?', 1)[0];
      const prefix = pathname.split('/')[1];
      const kind = tables.has(prefix) ? prefix : 'columns';
      const path = tables.has(prefix) ? pathname.slice(prefix.length + 1) : pathname;
      if (pathname === '/health' && req.method === 'GET') result = {ok:true, protocol:1};
      else if (path === '/rooms' && req.method === 'POST') {
        const key = credential(req.headers.authorization);
        const input = await body(req);
        result = store.create(kind, key, playerName(input.name), addressOf(req), input.options);
      } else {
        const parts = path.split('/');
        const [, collection, id, op] = parts;
        if (collection !== 'rooms' || !roomId.test(id) || parts.length > 4)
          throw new RoomError(404, 'Unknown room address.');
        if ((parts.length === 3 || op === 'events') && req.method === 'GET') {
          const key = credential(req.headers.authorization, true);
          const room = store.find(kind, id);
          const seat = key === null ? null : playerSeat(room, key);
          if (op === 'events') {
            store.subscribe(room, seat, res);
            return;
          }
          result = store.visit(seat === null ? room : store.advance(room), seat);
        } else if (req.method === 'POST' && (op === 'join' || op === 'move' || (kind === 'words' && op === 'leave'))) {
          const key = credential(req.headers.authorization);
          const input = await body(req);
          const room = store.find(kind, id);
          if (op === 'join') result = store.join(room, key, playerName(input.name), input.tableSeat);
          else {
            const seat = playerSeat(room, key);
            result = op === 'leave' ? store.leave(room, seat) :
              store.play(room, seat, input.revision, parseAction(kind, input.action));
          }
        } else throw new RoomError(405, 'Unsupported room operation.');
      }
      const wordsVersion = req.headers['x-word-room-version'];
      if (kind === 'words' && result.game && (wordsVersion === undefined || wordsVersion === '1')) {
        const finished = result.game.stage === 'bonus' ? !!result.game.solvedBonus : result.game.phase === 'won';
        // Older clients hide continuation buttons unless this response identifies the viewer as host.
        if (finished) result.host = result.seat;
      }
    } catch (error) {
      status = error instanceof RoomError ? error.status : 500;
      if (status === 500) console.error('Room request failed:', error.message);
      result = {error:status === 500 ? 'The room could not save this change. Try again.' : error.message};
    }
    res.writeHead(status, {
      'content-type':'application/json; charset=utf-8', 'cache-control':'no-store',
      'x-content-type-options':'nosniff', 'referrer-policy':'no-referrer',
    });
    res.end(JSON.stringify(result));
  };
  handle.close = () => store.close();
  return handle;
}
