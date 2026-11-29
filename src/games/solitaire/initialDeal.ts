import { cloneFace } from './cloneFace';

export function animateInitialDeal(table: HTMLElement, duration: number) {
  table.dataset.dealing = '';
  const stock = table.querySelector<HTMLElement>('[data-stock], .pat-deck-start')!;
  const origin = stock.getBoundingClientRect();
  const flights = document.createElement('div');
  flights.className = 'pat-deal-flights';
  flights.setAttribute('aria-hidden', 'true');
  flights.inert = true;
  const felt = table.closest<HTMLElement>('.pat-felt')!;
  felt.append(flights);
  const stage = flights.getBoundingClientRect();
  const columns = Array.from(table.querySelectorAll('.pat-columns > [data-pile]'), pile =>
    Array.from(pile.children, card => {
      const face = card.firstElementChild!;
      return { card, face, rect: face.getBoundingClientRect() };
    })
  );
  const game = felt.closest<HTMLElement>('.pat-game')!;
  const animations: Animation[] = [];
  const gap = (columns.length === 7 ? .11 : .08) * duration;
  function finish() {
    delete table.dataset.dealing;
    for (const animation of animations) animation.cancel();
    for (const column of columns) for (const { card } of column) card.classList.remove('pat-undealt');
    flights.remove();
    game.removeEventListener('pointerdown', finish, true);
    game.removeEventListener('keydown', finish, true);
    window.removeEventListener('resize', finish);
  }
  const depth = Math.max(...columns.map(cards => cards.length));
  for (let row = 0; row < depth; row++) {
    for (const [column, cards] of columns.entries()) {
      const target = cards[row];
      if (!target) continue;
      const { card, face, rect } = target;
      const flight = document.createElement('span');
      flight.className = 'pat-card pat-deal-flight';
      flight.dataset.column = String(column);
      flight.dataset.row = String(row);
      flight.style.width = rect.width + 'px';
      flight.style.height = rect.height + 'px';
      flight.style.left = (rect.left - stage.left) + 'px';
      flight.style.top = (rect.top - stage.top) + 'px';
      flight.append(cloneFace(face));
      flights.append(flight);
      card.classList.add('pat-undealt');
      const launch = 'translate(' + (origin.left - rect.left) + 'px,' + (origin.top - rect.top) + 'px)';
      const animation = flight.animate([
        { transform: launch, opacity: 0 },
        { transform: launch, opacity: 1, offset: .015 },
        { transform: 'none', opacity: 1 },
      ], { duration, delay: animations.length * gap, fill: 'both', easing: 'cubic-bezier(.22,.7,.28,1)' });
      animation.onfinish = () => {
        card.classList.remove('pat-undealt');
        flight.remove();
        if (animation === animations.at(-1)) finish();
      };
      animations.push(animation);
    }
  }
  game.addEventListener('pointerdown', finish, true);
  game.addEventListener('keydown', finish, true);
  window.addEventListener('resize', finish);
  return finish;
}
