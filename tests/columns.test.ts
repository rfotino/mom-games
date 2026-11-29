import { describe, expect, it } from 'vitest';
import {
  act, copiesOf, legalActions, newMatch, nextRound, observe, restored, winners,
  type Action, type Cell, type Match,
} from '../src/games/columns/rules';

const seats = [0, 1, 2, 3];
function move(m: Match, action: Action) {
  const next = act(m, m.turn, action);
  expect(next).not.toBe(m);
  expect(restored(JSON.parse(JSON.stringify(next)))).toBe(true);
  return next;
}

function opened(m: Match) {
  for (const seat of seats) {
    expect(m.turn).toBe(seat);
    m = move(m, {type: 'open', index: 0});
    m = move(m, {type: 'open', index: 1});
  }
  return m;
}
function grid(values = Array.from({length: 12}, (_, i) => i + 1), hidden = [6, 9]): (Cell | null)[] {
  return values.map((value, i) => ({value, up: !hidden.includes(i)}));
}
function column(values: number[], lastDown = false) {
  const cells = Array<Cell | null>(12).fill(null);
  values.forEach((value, i) => {cells[i * 4] = {value, up: !lastDown || i !== 2};});
  return cells;
}
function table(grids = seats.map(() => grid()), top = 0, seed = 'staged'): Match {
  const m = newMatch(seed);
  const counts = new Array<number>(15).fill(10);
  counts[0] = 5;
  counts[2] = 15;
  for (const cell of grids.flat()) if (cell) counts[cell.value + 2]--;
  counts[top + 2]--;
  expect(Math.min(...counts)).toBeGreaterThanOrEqual(0);
  return {
    ...m, phase: 'draw', grids, discard: [top],
    stock: counts.flatMap((n, i) => Array<number>(n).fill(i - 2)),
  };
}
function scored(grids: (Cell | null)[][]) {
  const last: Match = {...table(grids), closer: 0, turn: 3, phase: 'reveal'};
  expect(restored(last)).toBe(true);
  return move(last, {type: 'flip', index: 8});
}

describe('Fly Low', () => {
  it('retains the original four-seat deal and adapts the stock and opening for every family size', () => {
    const solo = newMatch('oak', 'run-3');
    expect(solo).toEqual(newMatch('oak', 'run-3', 4));
    expect(solo.grids[0].map(cell => cell!.value)).toEqual([1,4,5,-1,3,4,5,2,2,1,-1,1]);
    expect([solo.discard[0],solo.stock.at(-1)]).toEqual([9,7]);
    for (const count of [2,3,4,5,6,7,8]) {
      let m = newMatch('oak','run-3',count);
      expect(m.stock).toHaveLength(149 - 12*count);
      expect(m.grids).toHaveLength(count);
      expect(restored(m, count)).toBe(true);
      expect(restored(m)).toBe(count === 4);
      for (let seat=0; seat<count; seat++) {
        for (const index of [1,5]) {
          expect(m.turn).toBe(seat);
          m = act(m,seat,{type:'open',index});
          expect(restored(m, count)).toBe(true);
        }
      }
      const totals=m.grids.map(grid => grid[1]!.value + grid[5]!.value);
      expect(m.phase).toBe('draw');
      expect(totals[m.turn]).toBe(Math.max(...totals));
      expect(restored({...m,turn:count},count)).toBe(false);
    }
    for (const bad of [1,9,6.5]) expect(() => newMatch('oak','x',bad)).toThrow(RangeError);
  });

  it('deals all 150 cards with their printed multiplicities and starts at the highest two-card total', () => {
    const first = newMatch('oak', 'run-3');
    expect(first).toEqual(newMatch('oak', 'run-3'));
    expect(first.stock).toHaveLength(101);
    expect(first.discard).toHaveLength(1);
    expect(first.grids.every(g => g.length === 12 && g.every(c => c && !c.up))).toBe(true);
    const cards = [...first.stock, ...first.discard, ...first.grids.flat().map(c => c!.value)];
    for (let value = -2; value <= 12; value++) {
      const count = value === -2 ? 5 : value === 0 ? 15 : 10;
      expect(cards.filter(card => card === value)).toHaveLength(count);
      expect(copiesOf(value)).toBe(count);
    }
    expect([copiesOf(-3), copiesOf(13), copiesOf(2.5)]).toEqual([0, 0, 0]);
    expect(restored(first)).toBe(true);
    expect(act(first, 4, {type: 'open', index: 3})).toBe(first);
    expect(act(first, 0, {type: 'take'})).toBe(first);
    const one = move(first, {type: 'open', index: 3});
    expect(act(one, 0, {type: 'open', index: 3})).toBe(one);
    const playing = opened(first);
    const scores = playing.grids.map(g => g[0]!.value + g[1]!.value);
    expect(scores[playing.turn]).toBe(Math.max(...scores));
    expect(playing.phase).toBe('draw');
  });

  it('accepts any unfinished seat, resumes partial openings, and starts the same player in every order', () => {
    const initial = newMatch('family-opening');
    const ordered = opened(initial);
    let m = initial;
    for (const [seat,index] of [[3,1],[1,0],[3,0],[2,1],[0,1],[0,0],[1,1],[2,0]]) {
      expect(m.phase).toBe('opening');
      expect(m.grids.every((_,i) => legalActions(observe(m,i)).every(action => action.type === 'open'))).toBe(true);
      expect(legalActions(observe(m,seat))).toContainEqual({type:'open',index});
      m = act(m,seat,{type:'open',index});
      expect(restored(JSON.parse(JSON.stringify(m)))).toBe(true);
      expect(act(m,seat,{type:'open',index})).toBe(m);
      if (m.grids[seat].filter(c => c?.up).length === 2 && m.phase === 'opening') {
        expect(legalActions(observe(m,seat))).toEqual([]);
        expect(act(m,seat,{type:'open',index:4})).toBe(m);
        expect(act(m,seat,{type:'draw'})).toBe(m);
      }
    }
    expect(m.phase).toBe('draw');
    expect(m.grids).toEqual(ordered.grids);
    expect(m.turn).toBe(ordered.turn);
    expect(m.revision).toBe(8);
    expect(restored({...m,phase:'opening'})).toBe(false);
    const extra = structuredClone(initial);
    for (const index of [0,1,2]) extra.grids[2][index]!.up = true;
    expect(restored(extra)).toBe(false);
  });

  it('breaks tied openings deterministically and can choose any of the four seats', () => {
    const starters = new Set<number>();
    for (const seed of ['0','1','12','16']) {
      const allDown = seats.map(() => grid(undefined, Array.from({length: 12}, (_, j) => j)));
      const m = {...table(allDown, 0, seed), phase: 'opening' as const};
      const drawn = opened(m);
      starters.add(drawn.turn);
      expect(opened(m).turn).toBe(drawn.turn);
    }
    expect(starters.size).toBe(4);
  });

  it('enforces the discard exchange, choice after a blind draw, and mandatory hidden reveal', () => {
    const first = table();
    const before = JSON.stringify(first);
    const hold = move(first, {type: 'take'});
    expect(JSON.stringify(first)).toBe(before);
    expect(hold.held).toEqual({source:'discard',value:0});
    expect(observe(hold, 1).heldValue).toBe(0);
    expect(act(hold, 0, {type:'discard'})).toBe(hold);
    expect(move(hold, {type:'swap',index:6}).grids[0][6]).toEqual({value:0,up:true});
    expect(move(hold, {type:'swap',index:0}).discard.at(-1)).toBe(1);

    const blind = move(first, {type:'draw'});
    expect(observe(blind,0).heldValue).toBe(blind.held!.value);
    expect(observe(blind,1).heldValue).toBeNull();
    expect(move(blind, {type:'swap',index:0}).discard.at(-1)).toBe(1);
    const reveal = move(blind, {type:'discard'});
    expect(reveal.discard.at(-1)).toBe(blind.held!.value);
    expect(reveal.phase).toBe('reveal');
    expect(legalActions(observe(reveal,0))).toEqual([{type:'flip',index:6},{type:'flip',index:9}]);
    expect(act(reveal,0,{type:'flip',index:1})).toBe(reveal);
    expect(act(reveal,0,{type:'draw'})).toBe(reveal);
    expect(move(reveal,{type:'flip',index:6}).turn).toBe(1);
  });

  it('gives opponents only public cells and never exposes a seed, stock order or hidden card', () => {
    const m = table();
    const other = structuredClone(m);
    [other.grids[1][6], other.grids[1][9]] = [other.grids[1][9], other.grids[1][6]];
    other.stock.reverse();
    other.seed = 'different';
    const view = observe(m, 1);
    expect(view).toEqual(observe(other, 1));
    expect(view.grids[1][6]).toBe('hidden');
    expect(view).not.toHaveProperty('stock');
    expect(view).not.toHaveProperty('seed');
    expect(legalActions(view)).toEqual([]);
    view.grids[1][6] = 12;
    view.scores[0] = 87;
    expect(observe(m,1).grids[1][6]).toBe('hidden');
    expect(m.scores[0]).toBe(0);
  });

  it('clears equal vertical triples above the swapped card and leaves horizontal triples in play', () => {
    const g = grid([5, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], [8,10]);
    const placed = move(move(table([g, grid(), grid(), grid()],5), {type:'take'}), {type:'swap',index:8});
    expect(placed.discard.slice(-4)).toEqual([9,5,5,5]);
    expect(placed.grids[0].filter(c => c === null)).toHaveLength(3);
    expect(placed.last.cleared).toEqual([{seat:0,column:0,value:5}]);
    expect(placed.closer).toBeNull();

    const row = grid([7,7,3,4,5,6,7,8,9,10,11,12], [2,10]);
    const horizontal = move(move(table([row,grid(),grid(),grid()],7), {type:'take'}), {type:'swap',index:2});
    expect(horizontal.last.cleared).toEqual([]);
    expect(horizontal.grids[0].every(c => c !== null)).toBe(true);
  });

  it('gives the other three seats one turn each and clears columns exposed during final scoring', () => {
    const boards = [
      grid(undefined, [11]), grid([3,2,1,4,3,6,7,8,3,10,11,12],[8,9]),
      grid(undefined,[9]), grid(undefined,[9]),
    ];
    let m = move(move(table(boards), {type:'take'}), {type:'swap',index:11});
    expect(m.closer).toBe(0);
    for (const seat of [1,2,3]) {
      expect(m.phase).toBe('draw');
      expect(m.turn).toBe(seat);
      m = move(move(m,{type:'take'}), {type:'swap',index:seat === 2 ? 9 : 1});
      expect(m.closer).toBe(0);
    }
    expect(m.history).toHaveLength(1);
    expect(m.last.cleared).toContainEqual({seat:1, column:0, value:3});
    expect(m.grids[1][0]).toBeNull();
    expect(m.grids.flat().every(cell => !cell || cell.up)).toBe(true);
    expect(m.history[0].raw[1]).toBe(m.grids[1].reduce((n,c) => n + (c?.value ?? 0),0));
    expect(act(m,0,{type:'draw'})).toBe(m);
    expect(m.phase).toBe('roundOver');
    const dealt = nextRound(m);
    expect(dealt.round).toBe(2);
    expect(dealt.scores).toEqual(m.scores);
    expect(dealt.runId).toBe(m.runId);
    expect(dealt.discard).not.toBe(m.discard);
    expect(opened(dealt).turn).toBe(0);
    const nextBoards = seats.map(() => column([2,4,7],true));
    let another = move(move({...table(nextBoards),turn:2}, {type:'take'}), {type:'swap',index:8});
    for (let i = 0; i < 3; i++) another = move(move(another,{type:'take'}), {type:'swap',index:4});
    expect(another.phase).toBe('roundOver');
    expect(opened(nextRound(another)).turn).toBe(2);
  });

  it.each([
    {first:[1,4,5], second:[2,3,5], adjusted:20},
    {first:[1,4,5], second:[0,1,2], adjusted:20},
    {first:[1,4,5], second:[2,4,6], adjusted:10},
    {first:[-1,0,1], second:[-2,-1,1], adjusted:0},
    {first:[-2,-1,1], second:[-2,-1,1], adjusted:-2},
  ])('scores the closing seat on a tie, loss or win ($first vs $second)', ({first,second,adjusted}) => {
    const m = scored([column(first),column(second),column([4,5,6]),column([2,5,7], true)]);
    expect(m.scores[0]).toBe(adjusted);
    expect(m.scores[1]).toBe(second.reduce((a,b)=>a+b,0));
    expect(m.history[0].raw[0]).toBe(first.reduce((a,b)=>a+b,0));
    expect(m.phase).toBe('roundOver');
    expect(winners(m)).toEqual([]);
  });

  it('ends the match when any total reaches 100 and recognizes tied lowest scores', () => {
    const a = column([-1,0,1]);
    const b = column([-2,0,2]);
    const c = grid([8,8,8,8,9,9,9,9,8,8,8,8],[]);
    const m = scored([a,b,c,column([3,4,5],true)]);
    expect(m.phase).toBe('over');
    expect(m.scores).toEqual([0,0,100,12]);
    expect(winners(m)).toEqual([0,1]);
    expect(nextRound(m)).toBe(m);
  });

  it('recycles exhausted stock with the visible discard left in place', () => {
    const m = table();
    m.discard = [...m.stock, ...m.discard];
    m.stock = [];
    const before = [...m.discard];
    expect(restored(m)).toBe(true);
    expect(observe(m,0).canDraw).toBe(true);
    const drawn = move(m,{type:'draw'});
    expect(drawn).toEqual(move(m,{type:'draw'}));
    expect(drawn.discard).toEqual([before.at(-1)]);
    expect(drawn.stock).toHaveLength(before.length - 2);
    expect(m.discard).toEqual(before);
  });

  it('rejects invalid saves while allowing a held discard above an empty discard pile', () => {
    const m = move(table(), {type:'take'});
    expect(m.discard).toEqual([]);
    expect(restored(m)).toBe(true);
    expect(restored({...m, stock:[...m.stock,m.stock[0]]})).toBe(false);
    expect(restored({...m, stock:m.stock.map(()=>5)})).toBe(false);
    expect(restored({...m, held:null})).toBe(false);
    expect(restored({...m, held:{...m.held,source:'stock'}})).toBe(false);
    expect(restored({...m, last:{...m.last,type:'draw'}})).toBe(false);
    const deal = newMatch('interrupted-draw');
    expect(restored({...deal, last:{...deal.last,type:'take'}})).toBe(false);
    const partial = structuredClone(m);
    partial.grids[0][1] = null;
    expect(restored(partial)).toBe(false);
    expect(restored({...m, closer:2})).toBe(false);
    expect(restored({...m, scores:[8,0,0,0]})).toBe(false);
    expect(restored({...m, history:[null]})).toBe(false);
    for (const corrupt of [null, undefined, [], {}, {...m,last:{seat:4}}, {...m,stock:'invalid'}])
      expect(restored(corrupt)).toBe(false);
  });
});
