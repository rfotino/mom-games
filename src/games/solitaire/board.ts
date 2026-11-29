import { isRed, rankOf, suitOf } from '../../shared/cards';

export type Variant = 'klondike' | 'freecell';
export type Draw = 1 | 3;
export type Pile = `t${number}` | `f${number}` | `c${number}` | 'w';
export type Transfer = { from: Pile; to: Pile; count: number };
export type Move = Transfer | 'draw';
export interface Board {
  variant: Variant;
  draw: Draw;
  columns: number[][];
  hidden: number[];
  foundations: number[];
  cells: (number | null)[];
  stock: number[];
  waste: number[];
}
export const tab = (i: number): Pile => `t${i}`;
export const home = (i: number): Pile => `f${i}`;
export const cell = (i: number): Pile => `c${i}`;
export const index = (p: Pile) => Number(p.slice(1));
export const won = (b: Board) => b.foundations.every(n => n === 13);
export const progress = (b: Board) => b.foundations.reduce((sum, n) => sum + n, 0);
export function above(lower: number, upper: number) {
  return rankOf(lower) === rankOf(upper) + 1 && isRed(lower) !== isRed(upper);
}
export function pile(b: Board, p: Pile): readonly number[] {
  const i = index(p);
  if (p === 'w') return b.waste;
  if (p[0] === 't') return b.columns[i] ?? [];
  if (p[0] === 'f') return b.foundations[i] ? [i * 13 + b.foundations[i] - 1] : [];
  const card = b.cells[i];
  return typeof card === 'number' ? [card] : [];
}
export function packet(b: Board, from: Pile, count: number): readonly number[] {
  const cards = pile(b, from);
  if (!Number.isInteger(count) || count < 1 || count > cards.length) return [];
  if (from[0] !== 't') return count === 1 ? cards.slice(-1) : [];
  const start = cards.length - count;
  if (start < b.hidden[index(from)]) return [];
  for (let i = start + 1; i < cards.length; i++) {
    if (!above(cards[i - 1], cards[i])) return [];
  }
  return cards.slice(start);
}
export function accepts(b: Board, to: Pile, cards: readonly number[]) {
  if (!cards.length) return false;
  const i = index(to);
  switch (to[0]) {
    case 'c': return cards.length === 1 && b.cells[i] === null;
    case 'f': return cards.length === 1 && suitOf(cards[0]) === i && b.foundations[i] === rankOf(cards[0]) - 1;
    case 't': {
      const column = b.columns[i];
      return !!column && (column.length ? above(column[column.length - 1], cards[0]) : b.variant === 'freecell' || rankOf(cards[0]) === 13);
    }
    default: return false;
  }
}
export function transfer(b: Board, move: Transfer, cards: readonly number[]): Board {
  const next: Board = { ...b, columns: [...b.columns], hidden: [...b.hidden], cells: [...b.cells], foundations: [...b.foundations] };
  const a = index(move.from), z = index(move.to);
  switch (move.from[0]) {
    case 't':
      next.columns[a] = b.columns[a].slice(0, -cards.length);
      next.hidden[a] = Math.min(b.hidden[a], Math.max(0, next.columns[a].length - 1));
      break;
    case 'f': next.foundations[a]--; break;
    case 'w': next.waste = b.waste.slice(0, -1); break;
    case 'c': next.cells[a] = null; break;
  }
  switch (move.to[0]) {
    case 't': next.columns[z] = [...next.columns[z], ...cards]; break;
    case 'f': next.foundations[z]++; break;
    case 'c': next.cells[z] = cards[0]; break;
  }
  return next;
}
export function safeFoundation(b: Board, card: number) {
  const rank = rankOf(card);
  if (rank <= 2) return true;
  return b.foundations.every((height, suit) => {
    if (suit === suitOf(card)) return true;
    return height >= rank - (isRed(card) === isRed(suit * 13) ? 2 : 1);
  });
}

