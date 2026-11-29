import type { FamilyView } from '../../shared/family-client';
import type { Observation } from './rules';

export type SpadesRoomAction =
  | { type: 'start' | 'next' | 'rematch' }
  | { type: 'bid'; bid: number }
  | { type: 'play'; card: number };

export interface SpadesRoomGame extends Observation {
  names: string[];
  humanSeats: number[];
}

export type SpadesRoomView = FamilyView<SpadesRoomGame>;
