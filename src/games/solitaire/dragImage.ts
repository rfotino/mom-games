import { cloneFace } from './cloneFace';

export function setCardDragImage(
  transfer: DataTransfer,
  source: HTMLButtonElement,
  count: number,
  grab: { x: number; y: number }
) {
  const first = source.getBoundingClientRect();
  const preview = document.createElement('div');
  preview.className = 'pat-drag-run';
  preview.setAttribute('aria-hidden', 'true');
  preview.inert = true;
  const faces = document.createElement('div');
  faces.className = 'pat-drag-faces';
  faces.style.width = first.width + 'px';
  preview.append(faces);
  let bottom = first.bottom;
  let leadHeight = first.height;
  let card: Element | null = source;
  for (let i = 0; i < count && card; i++, card = card.nextElementSibling) {
    const face = card.querySelector('.pc-face');
    if (!face) continue;
    const rect = face.getBoundingClientRect();
    if (i === 0) leadHeight = rect.height;
    const layer = document.createElement('span');
    layer.className = 'pat-card';
    layer.style.top = (rect.top - first.top) + 'px';
    layer.append(cloneFace(face));
    faces.append(layer);
    bottom = rect.bottom;
  }
  const height = bottom - first.top;
  const scale = Math.min(1, innerHeight / height, innerWidth / first.width);
  const width = first.width * scale;
  const shownHeight = height * scale;
  faces.style.transform = 'scale(' + scale + ')';
  Object.assign(preview.style, {
    left: Math.max(0, Math.min(first.left, innerWidth - width)) + 'px',
    top: Math.max(0, Math.min(first.top, innerHeight - shownHeight)) + 'px',
    width: width + 'px',
    height: shownHeight + 'px',
  });
  source.closest('.pat-game')!.append(preview);
  const x = Math.round(grab.x * scale), y = Math.round(grab.y * scale);
  transfer.setDragImage(preview, x, y);
  requestAnimationFrame(() => preview.remove());
  return {x, y, width, height: leadHeight * scale};
}
