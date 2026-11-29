export const suits = ['Clubs', 'Diamonds', 'Spades', 'Hearts'] as const;
export const symbols = ['♣', '♦', '♠', '♥'] as const;
export const deck = Array.from({length: 52}, (_, index) => index);
export const suitOf = (card: number) => Math.floor(card / 13);
export const rankOf = (card: number) => card % 13 + 1;
export const isRed = (card: number) => suitOf(card) % 2 === 1;
export function rankLabel(card: number) {
  const rank = rankOf(card);
  return ({1: 'A', 11: 'J', 12: 'Q', 13: 'K'} as Record<number, string>)[rank] ?? String(rank);
}
export function cardName(card: number) {
  const rank = rankOf(card);
  const name = ({1: 'Ace', 11: 'Jack', 12: 'Queen', 13: 'King'} as Record<number, string>)[rank] ?? String(rank);
  return name + ' of ' + suits[suitOf(card)];
}
