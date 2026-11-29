import { shuffled } from '../../shared/random';
import { copiesOf, legalActions, type Action, type Observation } from './rules';

type Grid = Observation['grids'][number];

function remainingValues(table: Observation) {
  const counts = Array.from({length: 15}, (_, index) => copiesOf(index - 2));
  for (const grid of table.grids) {
    for (const value of grid) if (typeof value === 'number') counts[value + 2]--;
  }
  if (table.discardTop !== null) counts[table.discardTop + 2]--;
  if (table.heldValue !== null) counts[table.heldValue + 2]--;
  const total = counts.reduce((sum, count) => sum + count, 0);
  return counts.map(count => count / total);
}

function estimate(grid: Grid, odds: number[], mean: number) {
  let hidden = 0, points = 0, pairValue = 0;
  for (let column = 0; column < 4; column++) {
    const a = grid[column], b = grid[column + 4], c = grid[column + 8];
    if (a === null || (typeof a === 'number' && a === b && a === c)) continue;
    const unknown = Number(a === 'hidden') + Number(b === 'hidden') + Number(c === 'hidden');
    points += (typeof a === 'number' ? a : mean) + (typeof b === 'number' ? b : mean) +
      (typeof c === 'number' ? c : mean);
    hidden += unknown;
    const pair = typeof a === 'number' && (a === b || a === c) ? a :
      typeof b === 'number' && b === c ? b : null;
    if (pair !== null) {
      if (unknown === 1) points -= 3 * pair * odds[pair + 2];
      pairValue += Math.max(0, 3 * pair) * odds[pair + 2];
    }
  }
  return {hidden, points, pairValue};
}

export function botMove(table: Observation, seed: string): Action {
  const legal = shuffled(legalActions(table), 'columns/choice/' + table.seat + '/' + seed);
  if (!legal.length) throw new Error('No legal move for this seat.');
  if (legal.length === 1 || table.phase === 'opening') return legal[0];

  const grid = table.grids[table.seat];
  const odds = remainingValues(table);
  const mean = odds.reduce((sum, chance, index) => sum + chance * (index - 2), 0);
  const opponents = table.grids.filter((_, seat) => seat !== table.seat).map(grid => estimate(grid, odds, mean));
  const nearestFinish = Math.min(...opponents.map(opponent => opponent.hidden));
  const risk = Math.min(4, nearestFinish);
  const bestRival = Math.min(...opponents.map(opponent => opponent.points));

  function boardCost(candidate: Grid) {
    const {points, hidden, pairValue} = estimate(candidate, odds, mean);
    if (table.closer !== null) return points;
    if (hidden) return points + hidden * .65 - pairValue * risk;

    const doubleCost = Math.max(0, points) * Math.min(1, Math.max(0, (points + 8 - bestRival) / 12));
    const closingLead = Math.min(7, Math.max(0, bestRival - points) * .2);
    return points + doubleCost - closingLead;
  }

  function placementCost(index: number, value: number) {
    if (grid[index] === value) return Infinity;
    const changed = grid.slice();
    changed[index] = value;
    return boardCost(changed);
  }

  const slots = Array.from({length: grid.length}, (_, index) => index).filter(index => grid[index] !== null);
  const hidden = slots.filter(index => grid[index] === 'hidden');
  function expectedFlipCost(index: number) {
    return odds.reduce((sum, chance, rank) => chance ? sum + chance * placementCost(index, rank - 2) : sum, 0);
  }
  if (table.phase === 'reveal') {
    let best = legal[0], lowest = Infinity;
    for (const action of legal) {
      if (action.type !== 'flip') continue;
      const cost = expectedFlipCost(action.index);
      if (cost < lowest) { best = action; lowest = cost; }
    }
    return best;
  }

  const reveal = Math.min(...hidden.map(expectedFlipCost));
  function bestSwap(value: number) {
    return Math.min(...slots.map(index => placementCost(index, value)));
  }
  if (table.phase === 'draw' && table.discardTop !== null) {
    const blind = odds.reduce((sum, chance, rank) =>
      chance ? sum + chance * Math.min(reveal, bestSwap(rank - 2)) : sum, 0);
    const take = bestSwap(table.discardTop);
    return take <= blind && take < boardCost(grid) ? {type: 'take'} : {type: 'draw'};
  }

  let best = legal[0], lowest = Infinity;
  for (const action of legal) {
    const cost = action.type === 'swap' && table.heldValue !== null
      ? placementCost(action.index, table.heldValue) : reveal;
    if (cost < lowest) { best = action; lowest = cost; }
  }
  return best;
}
