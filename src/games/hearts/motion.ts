function seatTarget(table: HTMLElement, seat: string) {
  const badge = table.querySelector<HTMLElement>('.ht-seat.ht-' + seat);
  return badge?.querySelector<HTMLElement>('.ht-portrait') ?? badge;
}

export function trackSeatPositions(surface: HTMLElement, seats: readonly string[]) {
  const arena = surface.querySelector<HTMLElement>('.ht-arena')!;
  const targets = seats.map(seat => seatTarget(arena, seat)!);
  const place = () => {
    const bounds = arena.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;
    for (const [i, target] of targets.entries()) {
      const box = target.getBoundingClientRect();
      const variable = '--ht-entry-' + seats[i];
      arena.style.setProperty(variable + '-x', (box.left + box.width / 2 - bounds.left) + 'px');
      arena.style.setProperty(variable + '-y', (box.top + box.height / 2 - bounds.top) + 'px');
    }
  };
  place();
  const observer = new ResizeObserver(place);
  observer.observe(arena);
  for (const target of targets) observer.observe(target.closest('.ht-seat')!);
  return () => observer.disconnect();
}

function flightPoses(card: HTMLElement, target: DOMRect, spread: number): Keyframe[] {
  const start = card.getBoundingClientRect();
  const x = target.left + target.width / 2 + spread * Math.min(4, target.width / 10) - start.left - start.width / 2;
  const y = target.top + target.height / 2 - start.top - start.height / 2;
  const base = getComputedStyle(card).transform;
  const pose = (progress: number, lift: number, scale: number) =>
    'translate(' + x * progress + 'px, ' + (y * progress - lift) + 'px) ' +
    (base === 'none' ? '' : base + ' ') +
    'rotate(' + spread * 7 * progress + 'deg) scale(' + scale + ')';
  return [
    { transform: pose(0, 0, 1), opacity: 1 },
    { offset: 0.24, transform: pose(0.16, 7, 1.02), opacity: 1 },
    { offset: 0.84, transform: pose(0.93, 2, 0.54), opacity: 1 },
    { transform: pose(1, 0, 0.36), opacity: 0 },
  ];
}

export function flyToSeat(
  surface: HTMLElement | null,
  seat: string,
  action: 'pass' | 'collect',
  duration: number,
  stagger: number,
): Animation[] {
  if (!surface) return [];
  const landing = seatTarget(surface, seat);
  if (!landing) return [];
  const target = landing.getBoundingClientRect();
  const source = action === 'pass' ? '.ht-pass-slot button' : '.ht-played';
  const cards = Array.from(surface.querySelectorAll<HTMLElement>(source));
  if (!cards.length) return [];
  const spread = (index: number) => index - (cards.length - 1) / 2;
  const flights = cards.map((card, index) =>
    card.animate(flightPoses(card, target, spread(index)), {
      id: 'hearts-' + action,
      duration,
      delay: index * stagger,
      easing: 'cubic-bezier(.35,.05,.3,1)',
      fill: 'both',
    }),
  );
  const arena = surface.querySelector('.ht-arena')!;
  let size = arena.getBoundingClientRect();
  const observer = new ResizeObserver(() => {
    const next = arena.getBoundingClientRect();
    if (size.width === next.width && size.height === next.height) return;
    size = next;
    const target = landing.getBoundingClientRect();
    flights.forEach((flight, i) => {
      const effect = flight.effect as KeyframeEffect;
      effect.setKeyframes([]);
      effect.setKeyframes(flightPoses(cards[i], target, spread(i)));
    });
  });
  observer.observe(arena);
  void Promise.allSettled(flights.map(flight => flight.finished)).then(() => observer.disconnect());
  return flights;
}
