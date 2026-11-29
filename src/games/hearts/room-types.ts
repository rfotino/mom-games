import type { FamilyView } from '../../shared/family-client';
import type { Level, Observation, Phase } from './rules';

export type HeartsRoomAction =
  | { type: 'start' | 'next' | 'rematch' | 'finish' }
  | { type: 'pass'; cards: number[] }
  | { type: 'play'; card: number };

export interface HeartsRoomGame extends Observation {
  humanSeats?: number[];
  runId: string;
  phase: Phase;
  turn: number;
  names: string[];
  level: Level;
  received: number[];
  passReady: boolean[];
  legal: number[];
  canFinish: boolean;
  finishing: boolean[];
}

export type HeartsRoomView = FamilyView<HeartsRoomGame>;
