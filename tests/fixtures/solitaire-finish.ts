import { rankOf, suitOf } from '../../src/shared/cards';
import type { Board, Move, Pile } from '../../src/games/solitaire/board';
import { newGame } from '../../src/games/solitaire/session';
import { klondike } from '../../src/games/solitaire/rules';

function cards(line: string): number[] {
  return line.split(' ').filter(Boolean).map(label =>
    '♣♦♠♥'.indexOf(label.slice(-1)) * 13 + ['A','2','3','4','5','6','7','8','9','10','J','Q','K'].indexOf(label.slice(0, -1)));
}

export function photographedEndgame(): Board {
  const initial = klondike('710129093', 1);
  const foundations = [6, 5, 3, 4];
  const columns = [
    'K♥ Q♠ J♦',
    'K♠ Q♥ J♠ 10♦ 9♠ 8♦ 7♠ 6♦',
    '',
    '10♣',
    'J♣ 10♥',
    'K♦ Q♣ J♥ 10♠ 9♦ 8♣ 7♦ 6♠ 5♥',
    '',
  ].map(cards);
  const waste = cards('7♥');
  const visible = new Set([...columns.flat(), ...waste]);
  const stock = initial.stock.filter(card => !visible.has(card) && rankOf(card) > foundations[suitOf(card)]);
  return { ...initial, foundations, columns, stock, waste, hidden: columns.map(() => 0) };
}

export function photographedSession() {
  const instructions = [
    'D D w>t0 D w>t6 D D D w>t3 t5>t3 t5>f2 t4>f1 t1>t0 t5>t1 t4>t2 t5>f1 t6>t1/2 t6>f2',
    't5>t4 t5>f3 w>t5 D D D D D w>t0 t4>t0/2 D w>t4 D w>t6 t6>t2 D D D D w>f0 D D w>f3',
    't4>t3/2 t1>t3/4 D w>t1 t0>t2/6 D D w>t0 D D w>t0 t6>t0 D D w>f1 t6>t4 t3>t1/9 t1>f1',
    't2>t6 t2>f1 t6>t2/2 t6>f0 t6>f0 t2>f0 t1>f0 t3>f0 t3>f3 t2>t5/8 t2>f3 t2>f2 D',
  ].join(' ').split(' ');
  const actions = instructions.map((instruction): Move => {
    if (instruction === 'D') return 'draw';
    const [from, to, count] = instruction.split(/[>/]/);
    return { from: from as Pile, to: to as Pile, count: Number(count ?? 1) };
  });
  return { ...newGame('klondike', '710129093', 1, 'photographed-endgame'), actions, cursor: actions.length };
}
