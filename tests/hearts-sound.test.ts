import { expect, it } from 'vitest';
import { collect, draftPass, legalCards, newMatch, pass, play, queenOfSpades } from '../src/games/hearts/rules';
import { tableSound } from '../src/games/hearts/sound';

it('plays the first heart and queen once per hand and keeps private bot passes silent', () => {
  let match = newMatch('sound/4', 'opponents', 'paper-check');
  const drafted = draftPass(match, match.hands[0][0]);
  expect(tableSound(match, drafted)).toBe('card');
  expect(tableSound(match, match)).toBeUndefined();
  for (let seat = 0; seat < 4; seat++) {
    const next = pass(match, seat, match.hands[seat].slice(0, 3));
    expect(tableSound(match, next)).toBe(seat === 0 ? 'draw' : undefined);
    match = next;
  }
  const counts = new Map<string, number>();
  const landmarks: [string, number][] = [];
  for (let i = 0; i < 52; i++) {
    const card = legalCards(match.hands[match.turn], match.trick, !match.history.length, match.broken)[0];
    const next = play(match, match.turn, card);
    const cue = tableSound(match, next)!;
    expect(cue).toBe(card === queenOfSpades ? 'queen' : !match.broken && next.broken ? 'hearts' : 'card');
    if (cue !== 'card') landmarks.push([cue, match.history.length + 1]);
    counts.set(cue, (counts.get(cue) ?? 0) + 1);
    match = next;
    if (match.phase === 'trick') {
      const collected = collect(match);
      expect(tableSound(match, collected)).toBe('trick');
      match = collected;
    }
  }
  expect(landmarks).toEqual([['hearts', 9], ['queen', 9]]);
  expect(Object.fromEntries(counts)).toEqual({ card: 50, queen: 1, hearts: 1 });
});
