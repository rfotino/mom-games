import { render } from 'preact';
import { CardBack, CardFace } from '../../shared/PlayingCard';
import { index, packet, type Board, type Move } from './board';
import { wasteCards } from './waste';
import './finish-motion.css';

function stageOver(table: HTMLElement) {
  const stage = document.createElement('div');
  stage.className = 'pat-motion-stage';
  stage.inert = true;
  stage.setAttribute('aria-hidden', 'true');
  table.closest('.pat-felt')!.append(stage);
  return stage;
}

function bounds(el: Element) {
  return (el.querySelector('.pc-face, .pc-back') ?? el).getBoundingClientRect();
}

function flyingCard(stage: HTMLElement, start: DOMRect, card: number | null) {
  const piece = document.createElement('span');
  piece.className = 'pat-card pat-flying-card';
  const area = stage.getBoundingClientRect();
  Object.assign(piece.style, {
    left: (start.left - area.left) + 'px', top: (start.top - area.top) + 'px',
    width: start.width + 'px', height: start.height + 'px',
  });
  render(card === null ? <CardBack/> : <CardFace card={card}/>, piece);
  stage.append(piece);
  return piece;
}

export function animateFinishMove(table: HTMLElement, board: Board, move: Move, duration: number, landed: () => void) {
  const stage = stageOver(table);
  stage.classList.add('pat-finish-move');
  const stock = table.querySelector('[data-stock]');
  const recycling = move === 'draw' && !board.stock.length;
  const from = move === 'draw' ? (recycling ? table.querySelector('[data-at="w"]') : stock)
    : table.querySelector('[data-at="' + move.from + '"][data-count="' + move.count + '"]');
  const target = move === 'draw' ? (recycling ? stock : table.querySelector('.pat-waste .pat-card'))
    : table.querySelector('[data-pile="' + move.to + '"] button:last-child');
  if (!from || !target) { stage.remove(); throw Error('Missing pile for a verified finish move'); }

  const start = bounds(from), dest = bounds(target);
  const faces = move === 'draw' ? (recycling ? [null] : board.stock.slice(-board.draw).reverse()) : packet(board, move.from, move.count);
  const fan = move === 'draw' && !recycling ? wasteCards([...board.waste, ...board.stock.slice(-board.draw).reverse()], board.draw) : [];
  const wasteWidth = table.querySelector('.pat-waste')?.getBoundingClientRect().width ?? 0;
  const previous = target.previousElementSibling;
  const tableauStep = move !== 'draw' && move.to[0] === 't' && board.columns[index(move.to)].length
    ? (previous ? dest.top - bounds(previous).top : Math.min(34, Math.max(18, target.clientWidth * .29))) : 0;
  const animations: Animation[] = [];
  const picked: Element[] = [];
  let source: Element | null = from;
  for (const [i, card] of faces.entries()) {
    const rect = move === 'draw' || !source ? start : bounds(source);
    const piece = flyingCard(stage, rect, card);
    const layer = fan.find(item => item.card === card);
    const dx = dest.left - rect.left + (layer ? wasteWidth * layer.slot / 4 + (layer.edged ? 3 : 0) : 0);
    const dy = dest.top - start.top + tableauStep;
    const path = (x: number, y: number, angle: number) => 'translate(' + x + 'px,' + y + 'px) rotate(' + angle + 'deg)';
    animations.push(piece.animate([
      { transform: path(0, 0, 0) },
      { transform: path(dx * .52, dy * .52 - Math.min(18, start.height * .13), dx < 0 ? -3 : 3), offset: .52 },
      { transform: path(dx, dy, 0) },
    ], { duration, delay: i * 15, easing: 'cubic-bezier(.35,.02,.38,1)', fill: 'both' }));
    if (move !== 'draw' && source) {
      source.classList.add('pat-finish-source');
      picked.push(source);
      source = source.nextElementSibling;
    }
  }
  let active = true;
  const cleanup = () => {
    active = false;
    animations.forEach(animation => animation.cancel());
    picked.forEach(el => el.classList.remove('pat-finish-source'));
    stage.remove();
  };
  void Promise.all(animations.map(animation => animation.finished)).then(() => {
    if (active) { cleanup(); landed(); }
  }, () => {});
  return cleanup;
}

export function celebrateFoundations(table: HTMLElement, fast: boolean) {
  const stage = stageOver(table);
  stage.classList.add('pat-victory-cascade');
  const columns = table.querySelector('.pat-columns')!.getBoundingClientRect();
  const animations: Animation[] = [];
  for (const [suit, home] of table.querySelectorAll('.pat-home button').entries()) {
    const origin = bounds(home);
    for (const [i, rank] of [11, 12, 13].entries()) {
      const card = flyingCard(stage, origin, suit * 13 + rank - 1);
      const x = columns.left + columns.width * (.1 + suit * .235 + (i - 1) * .035) - origin.left - origin.width / 2;
      const y = columns.top + columns.height * .67 - origin.top - origin.height / 2;
      const spin = (suit % 2 === 0 ? -1 : 1) * (11 + i * 5);
      const frame = (x: number, y: number, rotation: number, scale: number) =>
        'translate(' + x + 'px,' + y + 'px) rotate(' + rotation + 'deg) scale(' + scale + ')';
      animations.push(card.animate([
        { transform: frame(0, 0, 0, 1), opacity: 0 },
        { transform: frame(x * .17, -origin.height * .14, spin * .3, .96), opacity: 1, offset: .18 },
        { transform: frame(x * .73, y * .56, spin, .83), opacity: 1, offset: .62 },
        { transform: frame(x, y, spin * 1.4, .7), opacity: 0 },
      ], { duration: fast ? 620 : 1030, delay: (i * 120 + suit * 55) * (fast ? .6 : 1), fill: 'both', easing: 'ease-in' }));
    }
  }
  const cleanup = () => { animations.forEach(a => a.cancel()); stage.remove(); };
  void Promise.all(animations.map(a => a.finished)).then(cleanup, () => {});
  return cleanup;
}
