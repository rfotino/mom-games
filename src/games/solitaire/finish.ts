import { rankOf, suitOf } from '../../shared/cards';
import { above, cell, home, progress, tab, won, type Board, type Move, type Pile, type Transfer } from './board';
import { apply } from './session';

function ready(board: Board, card: number | undefined): card is number {
  return card !== undefined && rankOf(card) === board.foundations[suitOf(card)] + 1;
}

function nextFoundation(board: Board): Transfer | undefined {
  const waste = board.waste.at(-1);
  if (ready(board, waste)) return { from: 'w', to: home(suitOf(waste)), count: 1 };
  for (const [i, card] of board.cells.entries()) {
    if (card !== null && ready(board, card)) return { from: cell(i), to: home(suitOf(card)), count: 1 };
  }
  for (const [i, column] of board.columns.entries()) {
    const card = column.at(-1);
    if (ready(board, card)) return { from: tab(i), to: home(suitOf(card)), count: 1 };
  }
}

function restingPlaces(board: Board, card: number, from: Pile): Pile[] {
  const places: Pile[] = [];
  let empty: Pile | undefined;
  for (const [i, column] of board.columns.entries()) {
    if (tab(i) === from) continue;
    const top = column.at(-1);
    if (top !== undefined && above(top, card)) places.push(tab(i));
    if (top === undefined && (board.variant === 'freecell' || rankOf(card) === 13)) empty ??= tab(i);
  }
  if (empty) places.push(empty);
  return places;
}

function parkingMoves(board: Board): Transfer[] {
  if (board.variant === 'klondike') {
    const card = board.waste.at(-1);
    return card === undefined ? [] : restingPlaces(board, card, 'w').map(to => ({ from: 'w', to, count: 1 }));
  }

  const moves: Transfer[] = [];
  const reserve = board.cells.indexOf(null);
  for (const [i, column] of board.columns.entries()) {
    let target = column.length - 1;
    while (target >= 0 && !ready(board, column[target])) target--;
    if (target < 0) continue;
    const from = tab(i);
    for (let start = column.length - 1; start > target; start--) {
      if (start + 1 < column.length && !above(column[start], column[start + 1])) break;
      const count = column.length - start;
      for (const to of restingPlaces(board, column[start], from)) moves.push({ from, to, count });
    }
    if (reserve >= 0) moves.push({ from, to: cell(reserve), count: 1 });
  }
  return moves;
}

type Alternative = { board: Board; step: number; draws: number; move: Transfer };

function preserveLandingPlace(board: Board, advance: Transfer, step: number, alternatives: Alternative[]) {
  if (advance.from[0] !== 't') return;
  const landing = board.columns[Number(advance.from.slice(1))].at(-1)!;
  let current = board;
  let recycled = false;
  const considered = new Set<number>();
  for (let draws = 0; ; draws++) {
    const card = current.waste.at(-1);
    if (card !== undefined && above(landing, card) && !ready(current, card) && !considered.has(card)) {
      considered.add(card);
      alternatives.push({ board: current, step, draws, move: { from: 'w', to: advance.from, count: 1 } });
    }
    if (!current.stock.length) {
      if (recycled || !current.waste.length) return;
      recycled = true;
    }
    current = apply(current, 'draw');
  }
}

export function finishPlan(board: Board): Move[] | null {
  if (won(board) || board.hidden.some(count => count > 0)) return null;

  if (board.variant === 'freecell' && progress(board) < 26) {
    const blocked = board.columns.reduce((total, column) => total + column.filter((card, i) =>
      i > 0 && rankOf(card) >= rankOf(column[i - 1])).length, 0);
    if (blocked > board.cells.length) return null;
  }

  const visited = new Set<string>();
  let remaining = 2048;
  function prove(start: Board, allowParking: boolean): Move[] | null {
    const moves: Move[] = [];
    const alternatives: Alternative[] = [];
    let current = start;
    let recycled = false;
    while (remaining-- > 0) {
      if (won(current)) return moves;
      const advance = nextFoundation(current);
      if (advance) {
        if (allowParking && current.variant === 'klondike') preserveLandingPlace(current, advance, moves.length, alternatives);
        current = apply(current, advance);
        moves.push(advance);
        recycled = false;
        continue;
      }
      if (allowParking) {
        for (const move of parkingMoves(current)) alternatives.push({ board: current, step: moves.length, draws: 0, move });
      }
      if (current.variant === 'freecell' || (!current.stock.length && (!current.waste.length || recycled))) break;
      if (!current.stock.length) recycled = true;
      current = apply(current, 'draw');
      moves.push('draw');
    }

    for (const alternative of alternatives) {
      if (remaining <= 0) break;
      const next = apply(alternative.board, alternative.move);
      if (next === alternative.board) continue;
      const state = JSON.stringify([next.foundations, next.columns, next.cells, next.stock, next.waste]);
      if (visited.has(state)) continue;
      visited.add(state);
      const rest = prove(next, true);
      if (rest) {
        const draws = Array<Move>(alternative.draws).fill('draw');
        return [...moves.slice(0, alternative.step), ...draws, alternative.move, ...rest];
      }
    }
    return null;
  }

  const direct = prove(board, false);
  if (direct || (board.variant === 'klondike' && board.draw === 1)) return direct;
  return prove(board, true);
}
