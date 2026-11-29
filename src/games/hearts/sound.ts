import type { Cue } from '../../shared/types';
import { queenOfSpades, type Match } from './rules';

export function tableSound(previous: Match, next: Match): Cue | undefined {
  if (next === previous) return;
  if (next.runId !== previous.runId || next.hand !== previous.hand) return 'draw';
  if (previous.phase === 'passing') {
    if (!previous.passReady[0] && next.passReady[0]) return 'draw';
    if (!previous.passReady[0] && previous.draft !== next.draft) return 'card';
    return;
  }
  if (previous.phase === 'trick') return 'trick';
  if (previous.phase !== 'play' || next.trick.length <= previous.trick.length) return;
  if (next.trick.at(-1)?.card === queenOfSpades) return 'queen';
  if (!previous.broken && next.broken) return 'hearts';
  return 'card';
}
