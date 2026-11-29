import { randomBytes } from 'node:crypto';
import { bid, collect, newMatch, nextHand, observe, play, restored } from '../src/games/spades/rules.ts';
import { bidChoice, playChoice } from '../src/games/spades/strategy.ts';
import { seatNames } from './seat-names.mjs';

const joinOrder = [0, 2, 1, 3];
const names = ['You', 'Wren', 'Jules', 'Mira'];

export function parseSpadesMove(action) {
  const fields = Object.keys(action).length;
  if (fields === 1 && ['start', 'next', 'rematch'].includes(action.type)) return {type:action.type};
  if (fields === 2 && action.type === 'bid' && Number.isInteger(action.bid) && action.bid >= 0 && action.bid <= 13)
    return {type:'bid', bid:action.bid};
  if (fields === 2 && action.type === 'play' && Number.isInteger(action.card) && action.card >= 0 && action.card < 52)
    return {type:'play', card:action.card};
  return null;
}

export function startSpades() {
  return {match:newMatch(randomBytes(24).toString('hex'), randomBytes(12).toString('hex'))};
}

export function validSpadesRecord(room) {
  return restored(room.match);
}

export function spadesView(room, player) {
  const humanSeats = joinOrder.slice(0, room.players.length);
  return {
    ...observe(room.match, joinOrder[player]),
    humanSeats, names:seatNames(room.players, humanSeats, names),
  };
}

export function moveSpades(room, player, action) {
  const m = room.match;
  const seat = joinOrder[player];
  let next = m;
  if (action.type === 'bid') next = bid(m, seat, action.bid);
  if (action.type === 'play') next = play(m, seat, action.card);
  if (action.type === 'next' && m.phase === 'hand') next = nextHand(m);
  return next === m ? null : {match:next};
}

export function spadesStepDelay(room) {
  const m = room.match;
  if (!m) return null;
  if (m.phase === 'trick') return 1200;
  if ((m.phase === 'bidding' || m.phase === 'play') && joinOrder.indexOf(m.turn) >= room.players.length)
    return 650;
  return null;
}

export function advanceSpades(room) {
  const m = room.match;
  if (m.phase === 'trick') return collect(m);
  const observation = observe(m, m.turn);
  return m.phase === 'bidding'
    ? bid(m, m.turn, bidChoice(observation))
    : play(m, m.turn, playChoice(observation));
}
