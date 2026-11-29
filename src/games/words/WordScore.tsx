import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Icon } from '../../shared/icons';
import './word-score.css';

export interface WordAward {
  id: number;
  points: number;
  tiles: number[];
  total?: number;
}

interface Props {
  total: number;
  team?: boolean;
  award?: WordAward;
}

function skipMotion() {
  const { motion, speed } = document.documentElement.dataset;
  return document.hidden || motion === 'reduced' || speed === 'instant' ||
    matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function sendStar(layer: HTMLElement, id: number, from: DOMRect, to: DOMRect,
  origin: DOMRect, duration: number, delay: number) {
  const star = document.createElement('i');
  star.className = 'ws-score-flight';
  star.dataset.tileId = String(id);
  const x0 = from.left + from.width / 2 - origin.left, y0 = from.top + from.height / 2 - origin.top;
  const x1 = to.left + to.width / 2 - origin.left, y1 = to.top + to.height / 2 - origin.top;
  const dx = x1 - x0, dy = y1 - y0;
  const lift = Math.min(28, Math.hypot(dx, dy) * .13);
  const path = [0, .2, .4, .6, .8, 1].map(t => {
    const x = x0 + t * dx, y = y0 + t * dy - 4 * lift * t * (1 - t);
    const angle = Math.atan2(dy - 4 * lift * (1 - 2 * t), dx) * 180 / Math.PI;
    return { offset:t, transform:`translate(${x}px, ${y}px) rotate(${angle}deg) scale(${1 - .4*t})`,
      opacity:t === 0 ? 0 : 1 };
  });
  layer.append(star);
  const flight = star.animate(path, {duration, delay, easing:'cubic-bezier(.34,.04,.72,.9)'});
  flight.onfinish = () => star.remove();
  return flight;
}

interface PendingArrival {
  points: number;
  endsAt: number;
  flight?: Animation;
}

export function WordScore({total, award, team = false}: Props) {
  const [shown, setShown] = useState(total);
  const [busy, setBusy] = useState(false);
  const value = useRef(total);
  const latest = useRef(total);
  latest.current = Math.max(total, award?.total ?? total);
  const layer = useRef<HTMLElement>(null);
  const badge = useRef<HTMLSpanElement>(null);
  const lastAward = useRef(award?.id);
  const arrivals = useRef<PendingArrival[]>([]);
  const frame = useRef<number | undefined>(undefined);

  function show(n: number) {
    if (value.current !== n) {
      value.current = n;
      setShown(n);
    }
  }

  function outstandingPoints() {
    return arrivals.current.reduce((sum, arrival) => sum + arrival.points, 0);
  }

  function clearArrivals() {
    if (frame.current !== undefined) cancelAnimationFrame(frame.current);
    frame.current = undefined;
    for (const arrival of arrivals.current) arrival.flight?.cancel();
    arrivals.current = [];
    layer.current?.replaceChildren();
  }

  function settle() {
    clearArrivals();
    setBusy(false);
    show(latest.current);
  }

  function schedule() {
    if (frame.current === undefined) frame.current = requestAnimationFrame(advance);
  }

  function advance(now: number) {
    frame.current = undefined;
    if (skipMotion()) { settle(); return; }
    arrivals.current = arrivals.current.filter(({flight, endsAt}) => flight
      ? flight.playState !== 'finished' && flight.playState !== 'idle'
      : now < endsAt);
    show(latest.current - outstandingPoints());
    setBusy(arrivals.current.length > 0);
    if (arrivals.current.length) schedule();
  }

  useLayoutEffect(() => {
    const onVisibilityChange = () => { if (document.hidden) settle(); };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      clearArrivals();
    };
  }, []);

  useLayoutEffect(() => {
    const previous = lastAward.current;
    lastAward.current = award?.id;
    if (skipMotion() || (!award && previous !== undefined)) { settle(); return; }
    if (!award || previous === award.id) {
      if (value.current !== latest.current) schedule();
      return;
    }

    const effects = layer.current, mark = badge.current;
    const table = mark?.closest('.ws-table');
    const icon = mark?.querySelector('svg');
    const uncounted = Math.max(0, Math.min(award.points, latest.current - value.current - outstandingPoints()));
    if (!effects || !table || !icon || !uncounted) { schedule(); return; }

    const speed = document.documentElement.dataset.speed === 'fast' ? .7 : 1;
    const steps = award.tiles.length || uncounted;
    const duration = (award.tiles.length ? 355 : 90) * speed;
    const stagger = Math.min(52, 225 / Math.max(1, steps - 1)) * speed;
    const origin = effects.getBoundingClientRect(), destination = icon.getBoundingClientRect();
    const started = performance.now();
    for (let i = 0; i < steps; i++) {
      const id = award.tiles[i], delay = i * stagger;
      const tile = id === undefined ? undefined : table.querySelector<HTMLElement>('.ws-compose [data-tile="' + id + '"]') ??
        table.querySelector<HTMLElement>('.ws-rack [data-tile="' + id + '"]');
      const flight = tile && id !== undefined
        ? sendStar(effects, id, tile.getBoundingClientRect(), destination, origin, duration, delay) : undefined;
      const points = Math.floor(uncounted * (i + 1) / steps) - Math.floor(uncounted * i / steps);
      arrivals.current.push({points, endsAt:started + duration + delay, flight});
    }
    setBusy(true);
    show(latest.current - outstandingPoints());
    schedule();
  }, [award?.id, total]);

  return <span class="ws-score" ref={badge} role="status" aria-live="off" aria-busy={busy}
    aria-label={(team ? 'Team score: ' : 'Score: ') + total + ' points'} data-total={total}>
    <Icon name="spark" size={15}/>
    <b class="ws-score-count" aria-hidden="true" style={{minWidth:String(total).length + 'ch'}}>{shown}</b>
    {team ? ' team pts' : ' pts'}
    <i ref={layer} class="ws-score-effects" aria-hidden="true"/>
  </span>;
}
