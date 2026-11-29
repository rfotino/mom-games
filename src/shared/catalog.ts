import type { GameId } from './types';

export const columnsName = 'Fly Low';

export const catalog: {
  id: GameId;
  name: string;
  kind: 'Word' | 'Cards' | 'Logic';
  description: string;
}[] = [
  {
    id: 'words',
    name: 'Word Scramble',
    kind: 'Word',
    description: 'Find words on your own or with family.',
  },
  {
    id: 'hearts',
    name: 'Hearts',
    kind: 'Cards',
    description: 'Dodge the queen, solo or with family.',
  },
  {
    id: 'spades',
    name: 'Spades',
    kind: 'Cards',
    description: 'Bid with your partner and take tricks.',
  },
  {
    id: 'columns',
    name: columnsName,
    kind: 'Cards',
    description: 'Plays by SKYJO rules. Lowest score wins.',
  },
  {
    id: 'solitaire',
    name: 'Solitaire',
    kind: 'Cards',
    description: 'Draw one or three. Build up the suits.',
  },
  {
    id: 'freecell',
    name: 'FreeCell',
    kind: 'Cards',
    description: 'Use four open cells to free the aces.',
  },
  {
    id: 'mines',
    name: 'Minesweeper',
    kind: 'Logic',
    description: 'Flag mines and uncover safe squares.',
  },
];
