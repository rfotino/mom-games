import type { Board } from './rules';

export function visibleSquare(board: Board, index: number) {
  const mark = board.marks[index];
  if (board.phase === 'won' && board.cells[index] < 0) return 'flagged-mine';
  if (board.phase === 'lost') {
    if (index === board.explosion) return 'blast';
    if (board.cells[index] < 0) return mark === 2 ? 'flagged-mine' : 'mine';
    if (mark === 2) return 'wrong-flag';
  }
  return mark === 2 ? 'flag' : mark === 1 ? 'open' : 'covered';
}

export const squareNames = {
  covered: 'covered',
  flag: 'flagged',
  'flagged-mine': 'flagged mine',
  'wrong-flag': 'incorrect flag',
  mine: 'mine',
  blast: 'exploded mine',
};
