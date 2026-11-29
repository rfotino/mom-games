import { collect, legalCards, newMatch, pass, penalties, play, type Match } from '../../src/games/hearts/rules';

export function nextFixtureCard(match: Match) {
  return legalCards(match.hands[match.turn], match.trick, !match.history.length, match.broken)
    .sort((a, b) => penalties(b) - penalties(a) || b - a)[0];
}

export function lastScoringTrick() {
  let before = newMatch('last-points/4', 'finish seats', 'finish-run', 'Easy');
  for (let seat = 0; seat < 4; seat++) before = pass(before, seat, before.hands[seat].slice(0, 3));
  for (let i = 0; i < 27; i++) {
    before = play(before, before.turn, nextFixtureCard(before));
    if (before.phase === 'trick') before = collect(before);
  }
  const card = nextFixtureCard(before);
  const complete = play(before, before.turn, card);
  return { before, card, complete, captured: collect(complete) };
}
