import { lazy } from 'preact/compat';
import { catalog } from './catalog';

const views = {
  words: lazy(() => import('../games/words')),
  hearts: lazy(() => import('../games/hearts')),
  spades: lazy(() => import('../games/spades')),
  columns: lazy(() => import('../games/columns')),
  solitaire: lazy(() => import('../games/solitaire')),
  freecell: lazy(() => import('../games/freecell')),
  mines: lazy(() => import('../games/mines')),
};
export function gameFor(id: string) {
  const game = catalog.find((item) => item.id === id);
  return game && { ...game, View: views[game.id] };
}
