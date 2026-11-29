import { deck, rankOf, suitOf } from '../../shared/cards';
import { shuffled } from '../../shared/random';

export type Phase = 'bidding' | 'play' | 'trick' | 'hand' | 'over';
export interface Play { seat: number; card: number }
export interface Trick { plays: Play[]; winner: number }

export interface TeamScore {
  contract: number;
  tricks: number;
  contractTricks: number;
  contractPoints: number;
  nilPoints: number;
  overtricks: number;
  bagPenalty: number;
  delta: number;
  score: number;
  bags: number;
}

export interface RoundScore {
  handNumber: number;
  bids: number[];
  taken: number[];
  teams: TeamScore[];
}

interface PublicTable {
  runId: string;
  handNumber: number;
  dealer: number;
  turn: number;
  phase: Phase;
  bids: (number | null)[];
  taken: number[];
  scores: number[];
  bags: number[];
  broken: boolean;
  trick: Play[];
  history: Trick[];
  rounds: RoundScore[];
}

export interface Match extends PublicTable {
  version: 1;
  dealSeed: string;
  hands: number[][];
}

export interface Observation extends PublicTable {
  seat: number;
  hand: number[];
  sizes: number[];
  legal: number[];
}

export const trump = 2;
export const teamOf = (seat: number) => seat % 2;
export const partnerOf = (seat: number) => (seat + 2) % 4;
const clockwise = (seat: number) => (seat + 1) % 4;
export const valueOf = (card: number) => rankOf(card) === 1 ? 14 : rankOf(card);
const sorted = (a: number,b: number) => suitOf(a) - suitOf(b) || valueOf(a) - valueOf(b);

function deal(dealSeed: string, runId: string, handNumber: number, rounds: RoundScore[]): Match {
  const dealer = (handNumber + 2) % 4;
  const pack = shuffled(deck, 'spades/deal/v1/' + dealSeed + '/' + handNumber);
  const previous = rounds.at(-1);
  return {
    version: 1, runId, dealSeed, handNumber, dealer, turn: clockwise(dealer), phase: 'bidding',
    hands: [0,1,2,3].map(seat => pack.slice(seat * 13, (seat + 1) * 13).sort(sorted)),
    bids: [null,null,null,null], taken: [0,0,0,0], broken: false, trick: [], history: [], rounds,
    scores: previous?.teams.map(t => t.score) ?? [0,0], bags: previous?.teams.map(t => t.bags) ?? [0,0],
  };
}

export function newMatch(dealSeed: string, runId: string): Match {
  return deal(dealSeed, runId, 1, []);
}

export function nextHand(m: Match): Match {
  return m.phase === 'hand' ? deal(m.dealSeed,m.runId,m.handNumber + 1,m.rounds) : m;
}

export function bid(m: Match, seat: number, count: number): Match {
  if (m.phase !== 'bidding' || seat !== m.turn || !Number.isInteger(count) || count < 0 || count > 13) return m;
  const bids = m.bids.map((previous, i) => i === seat ? count : previous);
  return {...m,bids,turn:clockwise(seat),phase:bids.includes(null) ? 'bidding' : 'play'};
}

export function legalCards(hand: readonly number[], trick: readonly Play[], broken: boolean): number[] {
  if (trick.length) {
    const following = hand.filter(card => suitOf(card) === suitOf(trick[0].card));
    return following.length ? following : [...hand];
  }
  if (!broken) {
    const sideSuits = hand.filter(card => suitOf(card) !== trump);
    if (sideSuits.length) return sideSuits;
  }
  return [...hand];
}

export function winningPlay(trick: readonly Play[]): Play {
  return trick.reduce((best, play) => {
    const suit = suitOf(play.card), current = suitOf(best.card);
    return (suit === current && valueOf(play.card) > valueOf(best.card)) || (suit === trump && current !== trump)
      ? play : best;
  });
}

export function play(m: Match, seat: number, card: number): Match {
  if (m.phase !== 'play' || seat !== m.turn || !legalCards(m.hands[seat],m.trick,m.broken).includes(card)) return m;
  const trick = [...m.trick,{seat,card}];
  const complete = trick.length === 4;
  return {...m,trick,phase:complete ? 'trick' : 'play',turn:complete ? winningPlay(trick).seat : clockwise(seat),
    hands:m.hands.map((hand,i) => i === seat ? hand.filter(value => value !== card) : hand),
    broken:m.broken || suitOf(card) === trump};
}

export function scoreHand(handNumber: number, bids: readonly number[], taken: readonly number[],
  scores: readonly number[], bags: readonly number[]): RoundScore {
  const teams = [0,1].map(team => {
    const seats = [team,partnerOf(team)];
    const contract = seats.reduce((sum,seat) => sum + bids[seat],0);
    const tricks = seats.reduce((sum,seat) => sum + taken[seat],0);
    const nilTricks = seats.reduce((sum,seat) => sum + (bids[seat] === 0 ? taken[seat] : 0),0);
    const contractTricks = tricks - nilTricks;
    const contractPoints = contractTricks >= contract ? 10 * contract : -10 * contract;
    const nilPoints = seats.reduce((sum,seat) => sum + (bids[seat] === 0 ? (taken[seat] === 0 ? 100 : -100) : 0),0);
    const overtricks = nilTricks + Math.max(0,contractTricks - contract);
    const accumulated = bags[team] + overtricks;
    const bagPenalty = 0 - 100 * Math.floor(accumulated / 10);
    const delta = contractPoints + nilPoints + overtricks + bagPenalty;
    return {contract,tricks,contractTricks,contractPoints,nilPoints,overtricks,bagPenalty,delta,score:scores[team] + delta,bags:accumulated % 10};
  });
  return {handNumber,bids:[...bids],taken:[...taken],teams};
}

export function winnerOf(scores: readonly number[]): number | null {
  if (Math.max(...scores) < 500 || scores[0] === scores[1]) return null;
  return scores[0] > scores[1] ? 0 : 1;
}

export function collect(m: Match): Match {
  if (m.phase !== 'trick') return m;
  const winner = winningPlay(m.trick).seat;
  const history = [...m.history,{plays:m.trick,winner}];
  const taken = m.taken.map((count,seat) => count + Number(seat === winner));
  const next: Match = {...m,history,taken,trick:[],turn:winner,phase:'play'};
  if (history.length < 13) return next;
  const result = scoreHand(m.handNumber,m.bids as number[],taken,m.scores,m.bags);
  const scores = result.teams.map(team => team.score);
  return {...next,scores,bags:result.teams.map(team => team.bags),rounds:[...m.rounds,result],
    phase:winnerOf(scores) === null ? 'hand' : 'over'};
}

export function observe(m: Match, seat: number): Observation {
  const publicTable: PublicTable = {
    runId:m.runId,handNumber:m.handNumber,dealer:m.dealer,turn:m.turn,phase:m.phase,
    bids:m.bids,taken:m.taken,scores:m.scores,bags:m.bags,broken:m.broken,trick:m.trick,history:m.history,rounds:m.rounds,
  };
  return {...structuredClone(publicTable),seat,hand:[...m.hands[seat]],sizes:m.hands.map(hand => hand.length),
    legal:m.phase === 'play' && m.turn === seat ? legalCards(m.hands[seat],m.trick,m.broken) : []};
}

const integerIn = (n: unknown, low: number, high: number): n is number =>
  typeof n === 'number' && Number.isSafeInteger(n) && n >= low && n <= high;
const validCard = (n: unknown) => integerIn(n,0,51);
const validSeat = (n: unknown) => integerIn(n,0,3);
const validCount = (n: unknown) => integerIn(n,0,13);
const sameList = (a: readonly unknown[], b: readonly unknown[]) => a.length === b.length && a.every((v,i) => v === b[i]);
const four = (list: unknown): list is unknown[] => Array.isArray(list) && list.length === 4;

function validTrick(plays: unknown, lead: number): plays is Play[] {
  return Array.isArray(plays) && plays.length <= 4 && plays.every((p,i) =>
    p && typeof p === 'object' && p.seat === (lead + i) % 4 && validCard(p.card));
}

function validLedger(m: Match): boolean {
  const finished = m.phase === 'hand' || m.phase === 'over';
  if (m.rounds.length !== m.handNumber - (finished ? 0 : 1)) return false;
  let scores = [0,0], bags = [0,0];
  for (const [index,round] of m.rounds.entries()) {
    if (!round || round.handNumber !== index + 1 || !four(round.bids) || !round.bids.every(validCount) ||
      !four(round.taken) || !round.taken.every(validCount) || round.taken.reduce((s,n) => s + n,0) !== 13 ||
      !Array.isArray(round.teams) || round.teams.length !== 2 || winnerOf(scores) !== null) return false;
    const expected = scoreHand(round.handNumber,round.bids,round.taken,scores,bags);
    if (!expected.teams.every((team,i) => round.teams[i] && (Object.keys(team) as (keyof TeamScore)[]).every(k =>
      round.teams[i][k] === team[k]))) return false;
    scores = expected.teams.map(team => team.score);
    bags = expected.teams.map(team => team.bags);
  }
  const last = m.rounds.at(-1);
  if (finished && (!last || !sameList(last.bids,m.bids) || !sameList(last.taken,m.taken))) return false;
  return sameList(scores,m.scores) && sameList(bags,m.bags) && (winnerOf(scores) !== null) === (m.phase === 'over');
}

export function restored(value: unknown): value is Match {
  if (!value || typeof value !== 'object') return false;
  const m = value as Match;
  if (m.version !== 1 || typeof m.runId !== 'string' || typeof m.dealSeed !== 'string' ||
    !Number.isSafeInteger(m.handNumber) || m.handNumber < 1 || m.dealer !== (m.handNumber + 2) % 4 || !validSeat(m.turn) ||
    !['bidding','play','trick','hand','over'].includes(m.phase) || typeof m.broken !== 'boolean' ||
    !four(m.hands) || !m.hands.every(h => Array.isArray(h) && h.every(validCard)) ||
    !four(m.bids) || !m.bids.every(b => b === null || validCount(b)) || !four(m.taken) || !m.taken.every(validCount) ||
    !Array.isArray(m.trick) || !Array.isArray(m.history) || m.history.length > 13 ||
    !Array.isArray(m.rounds) || !Array.isArray(m.scores) || !Array.isArray(m.bags) || !validLedger(m)) return false;

  let leader = clockwise(m.dealer);
  const tricks = [0,0,0,0];
  const plays: Play[] = [];
  for (const trick of m.history) {
    if (!trick || !validTrick(trick.plays,leader) || trick.plays.length !== 4 || trick.winner !== winningPlay(trick.plays).seat)
      return false;
    leader = trick.winner;
    tricks[leader]++;
    plays.push(...trick.plays);
  }
  if (!sameList(tricks,m.taken) || !validTrick(m.trick,leader)) return false;
  plays.push(...m.trick);
  const originalHands = m.hands.map((hand,seat) => [...hand,...plays.filter(p => p.seat === seat).map(p => p.card)]);
  if (originalHands.some(h => h.length !== 13) || new Set(originalHands.flat()).size !== 52) return false;
  let broken = false;
  for (let i = 0; i < plays.length; i++) {
    const {seat,card} = plays[i], hand = originalHands[seat];
    if (!legalCards(hand,plays.slice(i - i % 4,i),broken).includes(card)) return false;
    hand.splice(hand.indexOf(card),1);
    broken ||= suitOf(card) === trump;
  }
  if (m.broken !== broken) return false;

  if (m.phase === 'bidding') {
    const bidsMade = m.bids.filter(b => b !== null).length;
    return plays.length === 0 && bidsMade < 4 && m.turn === (leader + bidsMade) % 4 &&
      [0,1,2,3].every(i => (m.bids[(leader + i) % 4] !== null) === (i < bidsMade));
  }
  if (m.bids.includes(null)) return false;
  if (m.phase === 'hand' || m.phase === 'over') return m.history.length === 13 && m.trick.length === 0 && m.turn === leader;
  if (m.history.length === 13) return false;
  if (m.phase === 'trick') return m.trick.length === 4 && m.turn === winningPlay(m.trick).seat;
  return m.trick.length < 4 && m.turn === (leader + m.trick.length) % 4;
}
