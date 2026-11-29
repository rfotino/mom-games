export type Collection = 'any' | 'verified';
export interface DealBook {
  collection: Collection;
  seen: { 1: string; 3: string };
}

export function unplayedCount(size: number, seen: string) {
  return size - (seen.slice(0, size).match(/1/g)?.length ?? 0);
}

export function nextCertified(
  seeds: readonly string[], seen: string, entry: number | null, previous: string, random: number
) {
  let marks = seen.slice(0, seeds.length).padEnd(seeds.length, '0');
  if (entry === null && !marks.includes('0')) marks = '0'.repeat(seeds.length);
  let i: number;
  if (entry !== null) {
    if (!Number.isInteger(entry) || entry < 1 || entry > seeds.length) throw Error('Unknown collection entry');
    i = entry - 1;
  } else {
    const unplayed = seeds.filter((_, j) => marks[j] === '0');
    const choices = unplayed.length > 1 ? unplayed.filter(seed => seed !== previous) : unplayed;
    i = seeds.indexOf(choices[Math.floor(random * choices.length)]);
  }
  return {seed: seeds[i], seen: marks.slice(0, i) + '1' + marks.slice(i + 1)};
}
