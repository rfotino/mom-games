export type GameId = 'words' | 'hearts' | 'spades' | 'columns' | 'solitaire' | 'freecell' | 'mines';
export type Cue = 'tap' | 'shuffle' | 'good' | 'bad' | 'win' | 'card' | 'draw'
  | 'foundation' | 'reserve' | 'trick' | 'hearts' | 'queen' | 'reveal' | 'flag' | 'blast';
export interface Settings {
  theme: 'system' | 'light' | 'dark';
  cardSize: 'compact' | 'standard' | 'large';
  largePrint: boolean;
  speed: 'normal' | 'fast' | 'instant';
  muted: boolean;
  volume: number;
  reducedMotion: boolean;
}
export interface Result {
  won: boolean;
  label: string;
  value?: number;
  bonusPoints?: number;
  mode?: string;
}
export interface GameProps {
  save: unknown;
  onSave: (state: unknown, summary: string, result?: Result) => void;
  onFinish: (result: Result) => void;
  settings: Settings;
  sound: (cue: Cue) => void;
  onExit: () => void;
}
export const defaults: Settings = {
  theme: 'system',
  cardSize: 'standard',
  largePrint: false,
  speed: 'normal',
  muted: false,
  volume: 1,
  reducedMotion: false,
};
