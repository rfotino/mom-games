import type { Pile } from './board';

export interface HeldFace {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function dropTarget(event: DragEvent, face: HeldFace, destinations: HTMLElement[]): Pile | undefined {
  const hit = event.target as Element;
  if (hit.closest('.pat-tools, .pat-score, .pat-feedback')) return;
  const direct = hit.closest<HTMLElement>('.pat-pile');
  if (direct && destinations.includes(direct)) return direct.dataset.pile as Pile;

  const x = event.clientX, y = event.clientY;
  const left = x - face.x, top = y - face.y;
  const reach = Math.max(8, Math.min(28, face.width * .22));
  let winner: HTMLElement | undefined, best = 0, second = 0;
  for (const destination of destinations) {
    const rect = destination.getBoundingClientRect();
    const width = Math.max(0, Math.min(left + face.width, rect.right) - Math.max(left, rect.left));
    const height = Math.max(0, Math.min(top + face.height, rect.bottom) - Math.max(top, rect.top));
    const covered = width * height / (face.width * face.height);
    const dx = Math.max(rect.left - x, x - rect.right, 0);
    const dy = Math.max(rect.top - y, y - rect.bottom, 0);
    const distance = Math.hypot(dx, dy);
    const nearEdge = distance < reach && (!direct || covered >= .25);
    if (!nearEdge && covered < (direct ? .52 : .34)) continue;
    const score = covered + .3 * Math.max(0, 1 - distance / reach);
    if (score > best) {
      second = best;
      best = score;
      winner = destination;
    } else second = Math.max(second, score);
  }
  if (winner && (second === 0 || best - second > .07)) return winner.dataset.pile as Pile;
}
