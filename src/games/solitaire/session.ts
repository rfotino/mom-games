import { deck, rankOf, suitOf } from '../../shared/cards';
import { freecell, playFreecell } from '../freecell/rules';
import { above, cell, home, index, packet, pile, safeFoundation, tab, type Board, type Draw, type Move, type Pile, type Transfer, type Variant } from './board';
import { klondike, playKlondike } from './rules';
import type { DealBook } from './deals';

export interface Session {
  version: 1;
  runId: string;
  seed: string;
  initial: Board;
  actions: Move[];
  cursor: number;
  dealBook?: DealBook;
}
export function newGame(variant: Variant, seed: string, draw: Draw, runId: string): Session {
  return {version: 1, runId, seed, initial: variant === 'freecell' ? freecell(seed) : klondike(seed, draw), actions: [], cursor: 0};
}
export function apply(b: Board, move: Move) {
  return b.variant === 'klondike' ? playKlondike(b, move) : playFreecell(b, move);
}
export function position(s: Session): Board {
  let b = s.initial;
  for (let i = 0; i < s.cursor; i++) b = apply(b, s.actions[i]);
  return b;
}
export function append(s: Session, move: Move, b = position(s)): Session {
  if (apply(b, move) === b) return s;
  return {...s, actions: [...s.actions.slice(0, s.cursor), move], cursor: s.cursor + 1};
}
export function rewind(s: Session, delta: -1 | 1): Session {
  const cursor = s.cursor + delta;
  return cursor >= 0 && cursor <= s.actions.length ? {...s, cursor} : s;
}
const validPile = (p: unknown) => typeof p === 'string' && /^(w|[tcf][0-7])$/.test(p);
function validMove(m: unknown): m is Move {
  if (m === 'draw') return true;
  if (!m || typeof m !== 'object') return false;
  const move = m as Transfer;
  return validPile(move.from) && validPile(move.to) && Number.isInteger(move.count) && move.count >= 1 && move.count <= 13;
}
export function restored(raw: unknown, variant: Variant): raw is Session {
  const s = raw as Session | undefined, b = s?.initial;
  if (!s || s.version !== 1 || typeof s.runId !== 'string' || typeof s.seed !== 'string' || !b || b.variant !== variant ||
      (b.draw !== 1 && b.draw !== 3) || !Array.isArray(s.actions) || !Number.isInteger(s.cursor) ||
      s.cursor < 0 || s.cursor > s.actions.length || !s.actions.every(validMove)) return false;
  if (s.dealBook !== undefined) {
    const book = s.dealBook;
    if (!book || (book.collection !== 'any' && book.collection !== 'verified') ||
        !book.seen || ![book.seen[1], book.seen[3]].every(marks => typeof marks === 'string' && /^[01]*$/.test(marks))) return false;
  }
  if (!Array.isArray(b.columns) || b.columns.length !== (variant === 'freecell' ? 8 : 7) || !b.columns.every(Array.isArray) ||
      !Array.isArray(b.hidden) || b.hidden.length !== b.columns.length || !Array.isArray(b.stock) ||
      !Array.isArray(b.waste) || b.waste.length !== 0 || !Array.isArray(b.foundations) ||
      b.foundations.length !== 4 || !b.foundations.every(n => n === 0) || !Array.isArray(b.cells) ||
      b.cells.length !== (variant === 'freecell' ? 4 : 0) || !b.cells.every(c => c === null)) return false;
  const validLayout = b.columns.every((cards, i) => variant === 'klondike'
    ? cards.length === i + 1 && b.hidden[i] === i : cards.length === (i < 4 ? 7 : 6) && b.hidden[i] === 0);
  const dealt = [...b.stock, ...b.columns.flat()];
  if (!validLayout || dealt.length !== deck.length || new Set(dealt).size !== deck.length ||
      !dealt.every(n => Number.isInteger(n) && n >= 0 && n < deck.length)) return false;
  let verified = b;
  for (const move of s.actions) {
    const next = apply(verified, move);
    if (next === verified) return false;
    verified = next;
  }
  return true;
}
export function visibleMoves(b: Board): Transfer[] {
  const columns = b.columns.map((_, i) => tab(i));
  const other = b.variant === 'klondike' ? ['w' as Pile] : b.cells.map((_, i) => cell(i));
  const destinations = [...b.foundations.map((_, i) => home(i)), ...columns, ...b.cells.map((_, i) => cell(i))];
  const moves: Transfer[] = [];
  for (const from of [...other, ...columns]) {
    const cap = from[0] === 't' ? pile(b, from).length : 1;
    for (let count = 1; count <= cap; count++) {
      if (!packet(b, from, count).length) break;
      for (const to of destinations) {
        const move = {from, to, count};
        if (apply(b, move) !== b) moves.push(move);
      }
    }
  }
  return moves;
}
export interface Suggestion {
  move: Move;
  reason: string;
}

export function suggestions(b: Board, previous?: Move, repeatedStock = false): Suggestion[] {
  const ranked: (Suggestion & { score: number })[] = [];
  const seen = new Set<string>();
  for (const move of visibleMoves(b)) {
    const {from,to,count} = move;
    const cards = pile(b, from), next = cards.length - count;
    const moving = cards[next], dest = pile(b, to);
    if (previous && previous !== 'draw' && from === previous.to && to === previous.from && count === previous.count) continue;
    if (from[0] === 'c' && to[0] === 'c') continue;
    if (from[0] === 't' && to[0] === 't' && next === 0 && !dest.length) continue;

    const key = [from,count,to[0] === 'c' ? 'reserve' : to[0] === 't' && !dest.length ? 'empty' : to].join('/');
    if (seen.has(key)) continue;
    seen.add(key);
    const hidden = from[0] === 't' ? b.hidden[index(from)] : 0;
    const exposed = from[0] === 't' && next > hidden ? cards[next - 1] : undefined;
    const exposesFoundation = exposed !== undefined && rankOf(exposed) === b.foundations[suitOf(exposed)] + 1;
    let score: number, reason: string;
    if (to[0] === 'f') {
      const safe = safeFoundation(b, moving);
      score = safe ? 100 : 44;
      reason = safe ? 'Safe foundation move.' : 'Advances the foundation, but you may still need this card on the table.';
    } else if (from[0] === 't' && hidden > 0 && next === hidden) {
      score = 91; reason = 'Turns over a hidden card.';
    } else if (exposesFoundation) {
      score = to[0] === 'c' ? 80 : 88;
      reason = to[0] === 'c' ? 'Parks a card to uncover the next foundation card.' : 'Uncovers the next foundation card.';
    } else if (from[0] === 'c') {
      score = 86; reason = 'Frees a reserve cell.';
    } else if (from === 'w') {
      score = 83; reason = 'Opens the waste pile.';
    } else if (!next) {
      score = to[0] === 'c' ? 57 : 79; reason = 'Opens an entire column.';
    } else if (exposed !== undefined && above(exposed, moving)) {
      continue;
    } else if (to[0] === 'c') {
      const useful = exposed !== undefined && b.columns.some((column,i) => tab(i) !== from && column.length && above(column[column.length-1], exposed));
      if (!useful) continue;
      score = 40; reason = 'Parks one card so the card underneath can join another column.';
    } else {
      score = 52; reason = 'Joins an alternating sequence.';
    }
    ranked.push({move,reason,score});
  }
  if (b.variant === 'klondike' && (b.stock.length || b.waste.length) && !repeatedStock) {
    ranked.push({move:'draw',score:48,reason:b.stock.length ? 'Expose the next waste card.' : 'Revisit the waste in its original order.'});
  }
  ranked.sort((a,z) => z.score - a.score);
  return ranked;
}

export function hint(b: Board): Move | undefined {
  return suggestions(b)[0]?.move;
}

export function repeatedStockPass(session: Session, board: Board) {
  if (board.variant !== 'klondike') return false;
  const turns = Math.ceil((board.stock.length + board.waste.length) / board.draw);
  let draws = 0;
  for (let i = session.cursor - 1; i >= 0 && session.actions[i] === 'draw'; i--) draws++;
  return !!turns && draws >= turns + 1;
}

export function autoFoundation(b: Board): Transfer | undefined {
  const sources: Pile[] = [...b.columns.map((_, i) => tab(i)), ...(b.variant === 'klondike' ? ['w' as Pile] : b.cells.map((_, i) => cell(i)))];
  for (const from of sources) {
    const card = pile(b, from).at(-1);
    if (card === undefined || !safeFoundation(b, card)) continue;
    const move = {from, to: home(suitOf(card)), count: 1};
    if (apply(b, move) !== b) return move;
  }
}

