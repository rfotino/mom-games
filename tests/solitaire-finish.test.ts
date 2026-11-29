import { describe, expect, it } from 'vitest';
import { deck } from '../src/shared/cards';
import { freecell } from '../src/games/freecell/rules';
import { progress, won, type Board, type Move } from '../src/games/solitaire/board';
import { finishPlan } from '../src/games/solitaire/finish';
import { klondike } from '../src/games/solitaire/rules';
import { apply, position, restored } from '../src/games/solitaire/session';
import { photographedEndgame, photographedSession } from './fixtures/solitaire-finish';

function proof(board: Board): Move[] {
  const original = structuredClone(board);
  const moves = finishPlan(board);
  expect(moves).toBeTruthy();
  expect(finishPlan(board)).toEqual(moves);
  let current = board;
  for (const move of moves!) {
    const next = apply(current, move);
    expect(next).not.toBe(current);
    current = next;
  }
  expect(won(current)).toBe(true);
  expect(current.columns.flat()).toEqual([]);
  expect([...current.stock, ...current.waste, ...current.cells.filter(card => card !== null)]).toEqual([]);
  expect(board).toEqual(original);
  return moves!;
}

function stockEnding(stock: number[], foundations: number[]): Board {
  const initial = klondike('draw-three-endgame', 3);
  return { ...initial, columns: initial.columns.map(() => []), hidden: initial.hidden.map(() => 0), foundations, stock };
}

describe('provable solitaire endings', () => {
  it('finishes photographed draw-one deal 710129093 with ten cards still in the stock', () => {
    const board = photographedEndgame();
    const session = photographedSession();
    expect(session.cursor).toBe(72);
    expect(restored(session, 'klondike')).toBe(true);
    expect(position(session)).toEqual(board);
    expect(progress(board)).toBe(18);
    expect(board.stock).toEqual([30, 8, 33, 44, 47, 29, 24, 6, 46, 12]);
    expect(board.waste).toEqual([45]);
    const home = board.foundations.flatMap((height, suit) => Array.from({ length: height }, (_, i) => suit * 13 + i));
    expect([...board.columns.flat(), ...home, ...board.stock, ...board.waste].sort((a, b) => a - b)).toEqual(deck);
    expect(proof(board)).toContain('draw');
  });

  it('parks a waste king when drawing three repeatedly would keep the queens covered', () => {
    const board = stockEnding([25, 12, 24, 11], [11, 11, 13, 13]);
    const moves = proof(board);
    expect(moves.some(move => move !== 'draw' && move.from === 'w' && move.to.startsWith('t'))).toBe(true);
  });

  it('keeps a playable red jack on the table when a draw-three packet needs it as a landing place', () => {
    const board = stockEnding([35, 34], [13, 10, 8, 13]);
    board.columns[0] = [25, 24, 23];
    board.columns[1] = [38, 37, 36];
    const moves = proof(board);
    expect(moves).toContainEqual({ from: 'w', to: 't0', count: 1 });
  });

  it('withholds the finish when the draw-three waste can only repeat the same blocked packet', () => {
    const board = stockEnding([11, 10, 8, 9, 12, 7], [7, 13, 13, 13]);
    expect(finishPlan(board)).toBeNull();
    expect(finishPlan(apply(board, 'draw'))).toBeNull();
  });

  it('unblocks FreeCell foundation cards by legally parking kings in reserve cells', () => {
    const board: Board = {
      ...freecell('freecell-endgame'),
      columns: [[10, 12], [23, 25], [36, 38], [49, 51], [11], [24], [37], [50]],
      foundations: [10, 10, 10, 10],
    };
    expect(proof(board).some(move => move !== 'draw' && move.to.startsWith('c'))).toBe(true);
  });

  it('leaves openings, hidden tableau cards, and completed boards to the normal controls', () => {
    expect(finishPlan(klondike('710129093'))).toBeNull();
    expect(finishPlan(freecell('3'))).toBeNull();
    const hidden = photographedEndgame();
    hidden.hidden[1] = 1;
    expect(finishPlan(hidden)).toBeNull();
    expect(finishPlan(stockEnding([], [13, 13, 13, 13]))).toBeNull();
  });
});
