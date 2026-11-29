export function cloneFace(face: Element) {
  const clone = face.cloneNode(true) as HTMLElement;
  const index = face.querySelector<HTMLElement>('.pc-index');
  const copy = clone.querySelector<HTMLElement>('.pc-index');
  if (index && copy) {
    const style = getComputedStyle(index);
    copy.style.fontSize = style.fontSize;
    copy.style.top = style.top;
  }
  return clone;
}
