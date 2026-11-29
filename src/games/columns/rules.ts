import { shuffled } from '../../shared/random';

export type Phase = 'opening' | 'draw' | 'holding' | 'reveal' | 'roundOver' | 'over';
export type Action =
  | { type: 'open' | 'swap' | 'flip'; index: number }
  | { type: 'draw' | 'take' | 'discard' };
export interface Cell { value: number; up: boolean }
export type PublicCell = number | 'hidden' | null;
type Source = 'stock' | 'discard';

export interface RoundScore {
  round: number;
  closer: number;
  raw: number[];
  points: number[];
}
interface ClearedColumn { seat: number; column: number; value: number }
interface TableEvent {
  type: Action['type'] | 'deal';
  seat: number;
  index: number | null;
  cleared: ClearedColumn[];
}
export interface Match {
  version: 1;
  seed: string;
  runId: string;
  revision: number;
  phase: Phase;
  round: number;
  turn: number;
  closer: number | null;
  scores: number[];
  history: RoundScore[];
  stock: number[];
  discard: number[];
  held: { source: Source; value: number } | null;
  grids: (Cell | null)[][];
  last: TableEvent;
}
export interface Observation {
  seat: number;
  turn: number;
  round: number;
  phase: Phase;
  closer: number | null;
  scores: number[];
  grids: PublicCell[][];
  discardTop: number | null;
  stockCount: number;
  canDraw: boolean;
  heldValue: number | null;
  source: Source | null;
}

export const minPlayers = 2;
export const maxPlayers = 8;
const validPlayerCount = (count: number) => Number.isInteger(count) && count >= minPlayers && count <= maxPlayers;
export function copiesOf(value: number): number {
  if (!Number.isInteger(value) || value < -2 || value > 12) return 0;
  return value === -2 ? 5 : value === 0 ? 15 : 10;
}
const deck = Array.from({length: 15}, (_, i) => i - 2)
  .flatMap(value => Array<number>(copiesOf(value)).fill(value));

function deal(seed: string, runId: string, round: number, scores: number[], history: RoundScore[], revision: number): Match {
  const pack = shuffled(deck, 'columns/deal/1/' + seed + '/' + round);
  const dealt = scores.length * 12;
  const grids = scores.map((_, seat) => pack.slice(seat * 12, (seat + 1) * 12).map(value => ({value, up: false})));
  return {
    version: 1, seed, runId, round, revision, phase: 'opening', turn: 0, closer: null,
    scores, history, grids, stock: pack.slice(dealt + 1), discard: [pack[dealt]], held: null,
    last: {type: 'deal', seat: 0, index: null, cleared: []},
  };
}

export function newMatch(seed: string, runId = seed, count = 4): Match {
  if (!validPlayerCount(count)) throw new RangeError('A table needs two to eight players.');
  return deal(seed, runId, 1, Array<number>(count).fill(0), [], 0);
}

export function nextRound(m: Match): Match {
  return m.phase === 'roundOver'
    ? deal(m.seed, m.runId, m.round + 1, m.scores, m.history, m.revision + 1)
    : m;
}

export function winners(m: Match): number[] {
  return m.phase === 'over' ? m.scores.flatMap((score, seat) => score === Math.min(...m.scores) ? [seat] : []) : [];
}

export function observe(m: Match, seat: number): Observation {
  const held = m.held;
  return {
    seat, turn: m.turn, round: m.round, phase: m.phase, closer: m.closer, scores: [...m.scores],
    grids: m.grids.map(grid => grid.map(cell => !cell ? null : cell.up ? cell.value : 'hidden')),
    discardTop: m.discard.at(-1) ?? null, stockCount: m.stock.length,
    canDraw: m.stock.length > 0 || m.discard.length > 1,
    heldValue: held && (seat === m.turn || held.source === 'discard') ? held.value : null,
    source: held?.source ?? null,
  };
}

export function legalActions(view: Observation): Action[] {
  const grid = view.grids[view.seat];
  if (!grid || (view.phase !== 'opening' && view.turn !== view.seat)) return [];
  if (view.phase === 'draw') {
    const actions: Action[] = [];
    if (view.canDraw) actions.push({type: 'draw'});
    if (view.discardTop !== null) actions.push({type: 'take'});
    return actions;
  }
  if (view.phase === 'holding') {
    const actions: Action[] = grid.flatMap((card, index) => card === null ? [] : [{type: 'swap', index}]);
    if (view.source === 'stock' && grid.includes('hidden')) actions.push({type: 'discard'});
    return actions;
  }
  if (view.phase === 'opening' || view.phase === 'reveal') {
    if (view.phase === 'opening' && grid.filter(card => typeof card === 'number').length >= 2) return [];
    const type = view.phase === 'opening' ? 'open' : 'flip';
    return grid.flatMap((card, index) => card === 'hidden' ? [{type, index}] : []);
  }
  return [];
}

function visiblePoints(grid: (Cell | null)[]): number {
  return grid.reduce((total, cell) => total + (cell?.up ? cell.value : 0), 0);
}

function openingCounts(m: Match) {
  return m.grids.map(grid => grid.filter(cell => cell?.up).length);
}

function openingSeat(m: Match) {
  const previous = m.history.at(-1);
  if (previous) return previous.closer;
  const sums = m.grids.map(visiblePoints);
  const tied = sums.flatMap((sum, seat) => sum === Math.max(...sums) ? [seat] : []);
  return shuffled(tied, 'columns/opening-tie/1/' + m.seed)[0];
}

function clearColumns(m: Match, seat: number) {
  const grid = m.grids[seat];
  for (let col = 0; col < 4; col++) {
    const first = grid[col], middle = grid[col + 4], last = grid[col + 8];
    if (first?.up && middle?.up && last?.up && first.value === middle.value && first.value === last.value) {
      m.discard.push(first.value, middle.value, last.value);
      grid[col] = grid[col + 4] = grid[col + 8] = null;
      m.last.cleared.push({seat, column: col, value: first.value});
    }
  }
}

function adjustedPoints(raw: number[], closer: number): number[] {
  const points = [...raw];
  if (raw[closer] > 0 && raw.some((value, seat) => seat !== closer && value <= raw[closer]))
    points[closer] *= 2;
  return points;
}

function finishTurn(m: Match) {
  clearColumns(m, m.turn);
  if (m.closer === null && m.grids[m.turn].every(cell => !cell || cell.up)) m.closer = m.turn;
  m.turn = (m.turn + 1) % m.grids.length;
  m.phase = 'draw';
  if (m.turn !== m.closer) return;

  for (const seat of m.grids.keys()) {
    m.grids[seat] = m.grids[seat].map(cell => cell && {value: cell.value, up: true});
    clearColumns(m, seat);
  }
  const raw = m.grids.map(visiblePoints);
  const points = adjustedPoints(raw, m.turn);
  m.scores = m.scores.map((total, seat) => total + points[seat]);
  m.history = [...m.history, {round: m.round, closer: m.turn, raw, points}];
  m.phase = m.scores.some(total => total >= 100) ? 'over' : 'roundOver';
}

export function act(match: Match, seat: number, action: Action): Match {
  const legal = legalActions(observe(match, seat));
  if (!legal.some(a => a.type === action.type && (!('index' in a) || ('index' in action && a.index === action.index))))
    return match;

  const m: Match = {
    ...match, revision: match.revision + 1,
    grids: match.grids.map(grid => [...grid]), stock: [...match.stock], discard: [...match.discard],
    last: {type: action.type, seat, index: 'index' in action ? action.index : null, cleared: []},
  };
  const grid = m.grids[seat];
  switch (action.type) {
    case 'open': {
      grid[action.index] = {value: grid[action.index]!.value, up: true};
      const pending = openingCounts(m).findIndex(count => count < 2);
      if (pending === -1) {
        m.phase = 'draw';
        m.turn = openingSeat(m);
      } else m.turn = pending;
      break;
    }
    case 'draw':
      if (!m.stock.length) {
        const top = m.discard.pop()!;
        m.stock = shuffled(m.discard, 'columns/recycle/1/' + m.seed + '/' + m.round + '/' + m.revision);
        m.discard = [top];
      }
      m.held = {source: 'stock', value: m.stock.pop()!};
      m.phase = 'holding';
      break;
    case 'take':
      m.held = {source: 'discard', value: m.discard.pop()!};
      m.phase = 'holding';
      break;
    case 'discard':
      m.discard.push(m.held!.value);
      m.held = null;
      m.phase = 'reveal';
      break;
    case 'swap':
      m.discard.push(grid[action.index]!.value);
      grid[action.index] = {value: m.held!.value, up: true};
      m.held = null;
      finishTurn(m);
      break;
    case 'flip':
      grid[action.index] = {value: grid[action.index]!.value, up: true};
      finishTurn(m);
      break;
  }
  return m;
}

const object = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object';
const cardNumber = (value: unknown): value is number => typeof value === 'number' && copiesOf(value) > 0;
const inRange = (value: unknown, count: number): value is number => Number.isInteger(value) && Number(value) >= 0 && Number(value) < count;
const slotNumber = (value: unknown): value is number => Number.isInteger(value) && Number(value) >= 0 && Number(value) < 12;
const cardList = (value: unknown): value is number[] => Array.isArray(value) && value.length <= 150 && value.every(cardNumber);
const scoreList = (value: unknown, count: number): value is number[] => Array.isArray(value) && value.length === count && value.every(Number.isSafeInteger);

function validGrid(grid: unknown): grid is (Cell | null)[] {
  if (!Array.isArray(grid) || grid.length !== 12 ||
      !grid.every(cell => cell === null || (object(cell) && cardNumber(cell.value) && typeof cell.up === 'boolean')))
    return false;
  for (let col = 0; col < 4; col++) {
    const a = grid[col], b = grid[col + 4], c = grid[col + 8];
    if (a === null || b === null || c === null) {
      if (a !== null || b !== null || c !== null) return false;
    } else if (a.up && b.up && c.up && a.value === b.value && a.value === c.value) return false;
  }
  return true;
}

function validEvent(event: unknown, count: number): event is TableEvent {
  if (!object(event) || !inRange(event.seat, count) || !Array.isArray(event.cleared) || event.cleared.length > count * 4)
    return false;
  if (event.type === 'open' || event.type === 'flip' || event.type === 'swap') {
    if (!slotNumber(event.index)) return false;
  } else if (typeof event.type !== 'string' || !['deal', 'draw', 'take', 'discard'].includes(event.type) ||
      event.index !== null) return false;
  return event.cleared.every(c => object(c) && inRange(c.seat, count) && inRange(c.column, 4) && cardNumber(c.value));
}

function validHistory(m: Match, ended: boolean) {
  if (!Array.isArray(m.history) || m.history.length !== m.round - (ended ? 0 : 1)) return false;
  const count = m.scores.length;
  const totals = Array<number>(count).fill(0);
  for (const [i, row] of m.history.entries()) {
    if (!row || row.round !== i + 1 || !inRange(row.closer, count) || !scoreList(row.raw, count) || !scoreList(row.points, count) ||
        row.raw.some(n => n < -24 || n > 144) || totals.some(n => n >= 100)) return false;
    const points = adjustedPoints(row.raw, row.closer);
    for (const seat of m.grids.keys()) {
      if (row.points[seat] !== points[seat]) return false;
      totals[seat] += points[seat];
    }
  }
  return totals.every((total, seat) => total === m.scores[seat]) && totals.some(total => total >= 100) === (m.phase === 'over');
}

export function restored(value: unknown, count = 4): value is Match {
  if (!validPlayerCount(count) || !object(value)) return false;
  const m = value as unknown as Match;
  if (m.version !== 1 || typeof m.seed !== 'string' || typeof m.runId !== 'string' ||
      !Number.isSafeInteger(m.revision) || m.revision < 0 || !Number.isSafeInteger(m.round) || m.round < 1 ||
      !['opening', 'draw', 'holding', 'reveal', 'roundOver', 'over'].includes(m.phase) ||
      !inRange(m.turn, count) || !(m.closer === null || inRange(m.closer, count)) ||
      !scoreList(m.scores, count) || !Array.isArray(m.grids) || m.grids.length !== count || !m.grids.every(validGrid) ||
      !cardList(m.stock) || !cardList(m.discard) || !validEvent(m.last, count)) return false;
  if (m.phase === 'holding') {
    if (!object(m.held) || !cardNumber(m.held.value) || !['stock', 'discard'].includes(m.held.source)) return false;
    if (m.last.seat !== m.turn || m.last.type !== (m.held.source === 'stock' ? 'draw' : 'take')) return false;
  } else if (m.held !== null || m.last.type === 'take' || m.last.type === 'draw') return false;
  if (!m.discard.length && m.held?.source !== 'discard') return false;

  const cards = [...m.stock, ...m.discard, ...m.grids.flatMap(grid => grid.flatMap(cell => cell ? [cell.value] : []))];
  if (m.held) cards.push(m.held.value);
  if (cards.length !== deck.length) return false;
  const counts = new Array<number>(15).fill(0);
  for (const number of cards) if (++counts[number + 2] > copiesOf(number)) return false;

  const ended = m.phase === 'over' || m.phase === 'roundOver';
  if (!validHistory(m, ended)) return false;
  if (m.phase === 'opening') {
    const up = openingCounts(m);
    return m.closer === null && m.stock.length === deck.length - count * 12 - 1 && m.discard.length === 1 &&
      up.every(n => n <= 2) && m.turn === up.findIndex(n => n < 2);
  }
  const hidden = m.grids.map(grid => grid.filter(cell => cell && !cell.up).length);
  if (hidden.some(count => count > 10)) return false;
  if (ended) {
    const result = m.history.at(-1)!;
    return m.closer === result.closer && m.turn === m.closer && hidden.every(count => count === 0) &&
      result.raw.every((raw, seat) => raw === visiblePoints(m.grids[seat]));
  }
  if (m.closer === null) return hidden.every(count => count > 0);
  if (m.closer === m.turn || hidden[m.closer] !== 0) return false;
  for (let seat = m.turn; seat !== m.closer; seat = (seat + 1) % count)
    if (hidden[seat] === 0) return false;
  return true;
}
