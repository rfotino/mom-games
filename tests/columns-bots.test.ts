import {describe, expect, it} from 'vitest';
import {act, legalActions, newMatch, nextRound, observe, type Observation, type PublicCell} from '../src/games/columns/rules';
import {botMove} from '../src/games/columns/strategy';

function table(grid: PublicCell[], options: Partial<Observation> = {}): Observation {
  const grids = Array.from({length: 4}, () => Array<PublicCell>(12).fill('hidden'));
  grids[1] = grid;
  return {
    grids, seat: 1, turn: 1, round: 1, phase: 'draw', closer: null, scores: [0,0,0,0],
    discardTop: 9, stockCount: 80, canDraw: true, heldValue: null, source: null, ...options,
  };
}

describe('Fly Low computer players', () => {
  it('takes a high discard to clear a matching column and skips an unhelpful high discard', () => {
    const view = table([12, 2, 'hidden', 'hidden', 12, 'hidden', 'hidden', 'hidden', 'hidden', 'hidden', 'hidden', 'hidden'], {discardTop: 12});
    expect(botMove(view, 'Wren')).toEqual({type:'take'});
    expect(botMove({...view, phase:'holding', source:'discard', heldValue:12, discardTop: 2}, 'Wren')).toEqual({type:'swap',index:8});
    const low = table([0,-1,'hidden','hidden',0,'hidden','hidden','hidden','hidden','hidden','hidden','hidden'], {discardTop:12});
    expect(botMove(low, 'Jules')).toEqual({type:'draw'});
    expect(botMove({...low, phase:'holding', source:'stock', heldValue:12}, 'Jules')).toEqual({type:'discard'});
  });

  it('keeps a valuable negative pair and replaces an exposed ten', () => {
    const view = table([-2,10,'hidden','hidden',-2,'hidden','hidden','hidden','hidden','hidden','hidden','hidden'],
      {phase:'holding', source:'stock', heldValue:-2});
    expect(botMove(view, 'Mira')).toEqual({type:'swap',index:1});
  });

  it('closes a low board ahead of opponents but avoids the positive double when behind', () => {
    const grid: PublicCell[] = [8,null,null,null,2,null,null,null,'hidden',null,null,null];
    const view = table(grid, {phase:'holding', source:'discard', heldValue:0});
    expect(botMove(view, 'end')).toEqual({type:'swap',index:8});
    view.grids[2] = [-1,null,null,null,0,null,null,null,'hidden',null,null,null];
    expect(botMove(view, 'end')).toEqual({type:'swap',index:0});
  });

  it('draws when the visible card would cycle between nearly finished boards without improving the hand', () => {
    const view = table([4,5,2,1,-2,3,0,1,'hidden',-1,-1,-1], {discardTop:5});
    view.grids[0] = ['hidden',0,0,5,3,2,1,4,3,1,3,1];
    view.grids[2] = [0,0,'hidden',1,5,-2,-1,4,-1,2,2,1];
    view.grids[3] = [0,3,2,-2,-2,3,5,'hidden',2,4,-2,1];
    expect(botMove(view, 'cycle')).toEqual({type:'draw'});
  });

  it('makes the same draw decision when hidden cards are exchanged with the stock', () => {
    let match = newMatch('private-deal');
    while (match.phase === 'opening') match = act(match, match.turn, legalActions(observe(match,match.turn))[0]);
    const first = observe(match,match.turn);
    const seat = (match.turn + 1) % 4;
    const index = match.grids[seat].findIndex(cell => cell && !cell.up && cell.value !== match.stock[0]);
    expect(index).toBeGreaterThanOrEqual(0);
    const altered = structuredClone(match);
    const hidden = altered.grids[seat][index]!;
    [altered.stock[0], hidden.value] = [hidden.value, altered.stock[0]];
    const second = observe(altered,match.turn);
    expect(second).toEqual(first);
    expect(botMove(second,'test')).toEqual(botMove(first,'test'));
  });

  it('can play through a scored match with a legal decision in every turn phase', () => {
    let match = newMatch('sample/11');
    const phases = new Set<string>();
    for (let step = 0; step < 2400 && match.phase !== 'over'; step++) {
      if (match.phase === 'roundOver') { match = nextRound(match); continue; }
      const view = observe(match,match.turn);
      phases.add(view.phase);
      const move = botMove(view, 'bots/review/11/' + step);
      const next = act(match, match.turn, move);
      expect(next.revision).toBe(match.revision + 1);
      match = next;
    }
    expect(match.phase).toBe('over');
    expect(phases).toEqual(new Set(['opening','draw','holding','reveal']));
    expect(Math.max(...match.scores)).toBeGreaterThanOrEqual(100);
  });
});
