import { shuffled } from '../../shared/random';
import { accepts, cell, index, packet, tab, transfer, type Board, type Move, type Pile, type Transfer } from '../solitaire/board';

export function freecell(seed: string): Board {
  const deck = shuffled(Array.from({length: 52}, (_, i) => i), 'freecell-v1/' + seed);
  const columns: number[][] = Array.from({length: 8}, () => []);
  deck.forEach((card, i) => columns[i % 8].push(card));
  return { variant: 'freecell', draw: 1, columns, hidden: columns.map(() => 0),
    foundations: [0, 0, 0, 0], cells: [null, null, null, null], stock: [], waste: [] };
}
export function capacity(b: Board, to: Pile) {
  const free = b.cells.filter(c => c === null).length;
  const spaces = b.columns.filter((col, i) => !col.length && tab(i) !== to).length;
  return (free + 1) * 2 ** spaces;
}
function valid(b: Board, move: Transfer, cards: readonly number[]) {
  return move.from !== move.to && move.from[0] !== 'f' && accepts(b, move.to, cards)
    && (move.count === 1 || (move.from[0] === 't' && move.to[0] === 't' && move.count <= capacity(b, move.to)));
}
export function playFreecell(b: Board, move: Move): Board {
  if (move === 'draw') return b;
  const cards = packet(b, move.from, move.count);
  return valid(b, move, cards) ? transfer(b, move, cards) : b;
}
export function singleSteps(b: Board, move: Transfer): Transfer[] {
  if (!valid(b, move, packet(b, move.from, move.count))) return [];
  if (move.count === 1) return [move];
  const free = b.cells.flatMap((card, i) => card === null ? [cell(i)] : []);
  const spaces = b.columns.flatMap((col, i) => !col.length && i !== index(move.to) ? [tab(i)] : []);
  const steps: Transfer[] = [];
  function shift(from: Pile, to: Pile, n: number, empty: Pile[]) {
    if (n <= free.length + 1) {
      const held = free.slice(0, n - 1);
      for (const spot of held) steps.push({from, to: spot, count: 1});
      steps.push({from, to, count: 1});
      for (const spot of held.reverse()) steps.push({from: spot, to, count: 1});
      return;
    }
    const space = empty[0], rest = empty.slice(1);
    const part = Math.min(n - 1, (free.length + 1) * 2 ** rest.length);
    shift(from, space, part, rest);
    shift(from, to, n - part, rest);
    shift(space, to, part, rest);
  }
  shift(move.from, move.to, move.count, spaces);
  return steps;
}

