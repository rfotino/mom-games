import type { FamilyView } from '../../shared/family-client';
import type { Options, submit } from './rules';

export type WordsRoomOptions = Pick<Options, 'minSize' | 'maxSize' | 'maxWords'>;
type Stage = 'main' | 'bonus';

export type WordsRoomAction =
  | {type: 'start'; options?: WordsRoomOptions}
  | {type: 'submit'; roundId: string; stage: Stage; word: string}
  | {type: 'hint'; roundId: string; slot?: number}
  | {type: 'settings'; roundId: string; options: WordsRoomOptions; settingsRevision?: number}
  | {type: 'next'; roundId: string; options?: WordsRoomOptions}
  | {type: 'bonus' | 'explore'; roundId: string};

interface Discovery {
  word: string;
  seat: number;
}

export interface WordsRoomReply {
  kind: ReturnType<typeof submit>['kind'];
  word: string;
  seat: number | null;
}

export interface WordsRoomGame {
  roundId: string;
  round: number;
  stage: Stage;
  phase: 'playing' | 'won' | 'exploring';
  rack: string;
  slots: {length: number; hint: string; word: string; seat: number | null}[];
  extras: Discovery[];
  found: number;
  goal: number;
  points: number;
  canAdvance: boolean;
  canHint: boolean;
  canBonus: boolean;
  canExplore: boolean;
  solvedBonus: Discovery | null;
  lastFind: Discovery | null;
  lastActivity: {type: 'join'; seat: number} | ({type: 'find'} & Discovery) | null;
  options: WordsRoomOptions;
  nextOptions: WordsRoomOptions;
  settingsRevision: number;
  reply: WordsRoomReply | null;
}

export type WordsRoomView = FamilyView<WordsRoomGame>;
