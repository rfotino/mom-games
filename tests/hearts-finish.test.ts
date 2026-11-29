import { describe, expect, it } from 'vitest';
import { canFinishHand, collect, newMatch, nextHand, play, restored, type Match } from '../src/games/hearts/rules';
import { lastScoringTrick, nextFixtureCard } from './fixtures/hearts-finish';

describe('Finish hand availability', () => {
  it('waits until the last scoring trick has a known winner', () => {
    const { before, complete, captured } = lastScoringTrick();
    expect(before.turn).toBe(0);
    expect(before.trick).toHaveLength(3);
    expect(before.points.reduce((a, b) => a + b, 0)).toBe(25);
    expect(canFinishHand(before)).toBe(false);
    expect(complete.phase).toBe('trick');
    expect(canFinishHand(complete)).toBe(true);
    expect(captured.points).toEqual([0, 0, 22, 4]);
    expect(canFinishHand(captured)).toBe(true);
  });

  it('keeps every remaining legal play available until the final trick is complete', () => {
    const { captured } = lastScoringTrick();
    let match: Match = captured;
    for (let i = 0; i < 24; i++) {
      expect(canFinishHand(match)).toBe(true);
      match = play(match, match.turn, nextFixtureCard(match));
      if (match.phase === 'trick') {
        expect(canFinishHand(match)).toBe(i < 23);
        match = collect(match);
      }
    }
    expect(restored(match)).toBe(true);
    expect(match.phase).toBe('hand');
    expect(match.history).toHaveLength(13);
    expect(match.points).toEqual(captured.points);
    expect(canFinishHand(match)).toBe(false);
    expect(canFinishHand(nextHand(match))).toBe(false);
    expect(canFinishHand(newMatch('first', 'first', 'first'))).toBe(false);
  });
});
