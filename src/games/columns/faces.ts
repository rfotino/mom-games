export type Face = number | 'hidden' | null;

export function tone(value: Face) {
  if (value === 'hidden') return 'back';
  if (value === null) return 'empty';
  if (value < 0) return 'indigo';
  if (value === 0) return 'aqua';
  if (value < 5) return 'leaf';
  if (value < 9) return 'honey';
  return 'coral';
}
