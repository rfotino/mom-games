import type { Draw } from './board';

export interface WasteCard {
  card: number;
  slot: number;
  under: boolean;
  edged: boolean;
  narrowIndex: boolean;
}

export function wasteCards(waste: number[], draw: Draw): WasteCard[] {
  const fan = waste.slice(-draw);
  const under = waste.at(-fan.length - 1);
  const layers: WasteCard[] = [];
  if (under !== undefined) layers.push({ card: under, slot: 0, under: true, edged: false, narrowIndex: false });
  fan.forEach((card, slot) => layers.push({
    card, slot, under: false, edged: draw === 1 && under !== undefined,
    narrowIndex: draw === 3 && slot !== fan.length - 1,
  }));
  return layers;
}
