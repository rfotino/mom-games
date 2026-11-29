import { suitOf } from '../../src/shared/cards';
import { home, pile, tab, won, type Draw, type Move, type Pile } from '../../src/games/solitaire/board';
import { klondike, playKlondike } from '../../src/games/solitaire/rules';

export function replay(seed: string, draw: Draw, certificate: string): Move[] {
  let board = klondike(seed, draw);
  const homes: Pile[] = [];
  const moves: Move[] = [];
  function step(move: Move) {
    const next = playKlondike(board, move);
    if (next === board) throw Error('Illegal certificate step ' + JSON.stringify(move) + ' on deal ' + seed);
    board = next;
    moves.push(move);
  }
  for (const token of certificate.trim().split(/\s+/)) {
    if (token === 'R') {
      if (board.stock.length || !board.waste.length) throw Error('Invalid redeal');
      step('draw');
      continue;
    }
    const draws = token.match(/^(\d*)D$/);
    if (draws) {
      for (let i = 0; i < Number(draws[1] || 1); i++) {
        if (!board.stock.length) throw Error('Draw from empty stock');
        step('draw');
      }
      continue;
    }
    const parsed = token.match(/^(W|[TF]\d):([TF]\d)(?:@(\d+))?$/);
    if (!parsed) throw Error('Unknown solver instruction ' + token);
    const [, src, dst, n] = parsed;
    const a = Number(src[1]) - 1, z = Number(dst[1]) - 1;
    const from = src === 'W' ? 'w' : src[0] === 'T' ? tab(a) : homes[a];
    if (!from) throw Error('Unavailable foundation');
    const card = pile(board, from).at(-1);
    if (card === undefined) throw Error('Empty source');
    const to = dst[0] === 'F' ? home(suitOf(card)) : tab(z);
    if (dst[0] === 'F') homes[z] = to;
    step({from, to, count: Number(n || 1)});
  }
  if (!won(board)) throw Error('Certificate did not finish deal ' + seed);
  return moves;
}

