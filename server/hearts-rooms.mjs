import { randomBytes } from 'node:crypto';
import {
  canFinishHand, collect, legalCards, names, newMatch, nextHand, observe, pass,
  passOffset, play, restored,
} from '../src/games/hearts/rules.ts';
import { passChoice, playChoice } from '../src/games/hearts/strategy.ts';
import { seatNames, tableSeats } from './seat-names.mjs';

const isCard = value => Number.isInteger(value) && value >= 0 && value < 52;

export function parseHeartsMove(action) {
  const fields = Object.keys(action).length;
  if (fields === 1 && ['start', 'next', 'rematch', 'finish'].includes(action.type))
    return {type:action.type};
  if (fields === 2 && action.type === 'play' && isCard(action.card))
    return {type:'play', card:action.card};
  if (fields === 2 && action.type === 'pass' && Array.isArray(action.cards) &&
      action.cards.length === 3 && action.cards.every(isCard) && new Set(action.cards).size === 3)
    return {type:'pass', cards:[...action.cards].sort((a, b) => a - b)};
  return null;
}

function deal(room, match) {
  if (match.phase === 'passing') {
    const humans = tableSeats(room);
    for (let seat = 0; seat < 4; seat++) {
      if (humans.includes(seat)) continue;
      const cards = passChoice(observe(match, seat), match.level, match.aiSeed + '/pass/' + match.hand + '/' + seat);
      match = pass(match, seat, cards);
    }
  }
  return {match, dealRevision:room.revision + 1, finishing:[false,false,false,false]};
}

export function startHearts(room) {
  return deal(room, newMatch(randomBytes(24).toString('hex'), randomBytes(24).toString('hex'), randomBytes(12).toString('hex')));
}

export function validHeartsRecord(room) {
  return restored(room.match) && Number.isSafeInteger(room.dealRevision) && room.dealRevision > 0 &&
    room.dealRevision <= room.revision && Array.isArray(room.finishing) && room.finishing.length === 4 &&
    room.finishing.every((yes, seat) => typeof yes === 'boolean' && (!yes || tableSeats(room).includes(seat)));
}

export function heartsView(room, member) {
  const humanSeats = tableSeats(room);
  const seat = humanSeats[member];
  const m = room.match;
  const o = observe(m, seat);
  const from = (seat + 4 - passOffset(m.hand)) % 4;
  return {
    ...o, runId:m.runId, phase:m.phase, turn:m.phase === 'passing' ? -1 : m.turn, humanSeats, names:seatNames(room.players, humanSeats, names), level:m.level,
    received:m.phase !== 'passing' && passOffset(m.hand) ? [...m.passes[from]] : [],
    passReady:m.passReady, legal:m.phase === 'play' && m.turn === seat && !room.finishing[seat]
      ? legalCards(o.hand, o.trick, !o.history.length, o.broken) : [],
    canFinish:canFinishHand(m), finishing:room.finishing,
  };
}

export function samePassingHand(room, expected, action) {
  return action.type === 'pass' && room.match?.phase === 'passing' &&
    expected >= room.dealRevision && expected < room.revision;
}

export function moveHearts(room, member, action) {
  const seat = tableSeats(room)[member];
  const m = room.match;
  if (action.type === 'next') return m.phase === 'hand' ? deal(room, nextHand(m)) : null;
  if (action.type === 'finish') {
    if (!canFinishHand(m) || room.finishing[seat]) return null;
    return {finishing:room.finishing.map((enabled, index) => enabled || index === seat)};
  }
  let next = m;
  if (action.type === 'pass') next = pass(m, seat, action.cards);
  if (action.type === 'play' && !room.finishing[seat]) next = play(m, seat, action.card);
  return next === m ? null : {match:next};
}

export function heartsStepDelay(room) {
  const m = room.match;
  if (!m) return null;
  const humans = tableSeats(room);
  const allFinishing = humans.every(seat => room.finishing[seat]);
  if (m.phase === 'trick') return allFinishing ? 650 : 1200;
  if (m.phase === 'play') {
    if (room.finishing[m.turn]) return 520;
    if (!humans.includes(m.turn)) return allFinishing ? 520 : 650;
  }
  return null;
}

export function advanceHearts(room) {
  const m = room.match;
  if (m.phase === 'trick') return collect(m);
  const seat = m.turn;
  const seed = [m.aiSeed,'play',m.hand,seat,m.history.length,m.trick.length].join('/');
  const card = playChoice(observe(m, seat), m.level, seed);
  return play(m, seat, card);
}
