import { shuffled } from '../../shared/random';
import { accepts, packet, transfer, type Board, type Draw, type Move } from './board';

export function klondike(seed: string, draw: Draw = 1): Board {
  const deck = shuffled(Array.from({length: 52}, (_, i) => i), 'klondike-v1/' + seed);
  const columns: number[][] = Array.from({length: 7}, () => []);
  for (let row = 0; row < 7; row++) {
    for (let col = row; col < 7; col++) columns[col].push(deck.pop()!);
  }
  return { variant: 'klondike', draw, columns, hidden: columns.map(c => c.length - 1),
    foundations: [0, 0, 0, 0], cells: [], stock: deck, waste: [] };
}
export function playKlondike(b: Board, move: Move): Board {
  if (move === 'draw') {
    if (b.stock.length) {
      const count = Math.min(b.draw, b.stock.length);
      return { ...b, stock: b.stock.slice(0, -count), waste: [...b.waste, ...b.stock.slice(-count).reverse()] };
    }
    return b.waste.length ? { ...b, stock: [...b.waste].reverse(), waste: [] } : b;
  }
  if (move.from === move.to) return b;
  const cards = packet(b, move.from, move.count);
  return accepts(b, move.to, cards) ? transfer(b, move, cards) : b;
}

