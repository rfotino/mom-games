import type { FamilyView } from '../../shared/family-client';
import type { Action, Match, Observation, RoundScore } from './rules';

export type RoomAction = Action | { type: 'start' | 'next' | 'rematch' };
export interface RoomGame extends Observation {
  revision: number;
  last: Match['last'];
  history: RoundScore[];
}
export type RoomView = FamilyView<RoomGame>;
