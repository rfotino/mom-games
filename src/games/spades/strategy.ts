import { deck, suitOf } from '../../shared/cards';
import { partnerOf, teamOf, trump, valueOf, winningPlay, type Observation } from './rules';

export function bidChoice(o: Observation): number {
  let expected = 0, nilRisk = 0;
  const trumps = o.hand.filter(card => suitOf(card) === trump);
  let shortSuits = 0;
  for (let suit = 0; suit < 4; suit++) {
    const ranks = o.hand.filter(card => suitOf(card) === suit).map(valueOf).sort((a,b) => b-a);
    if (suit !== trump) shortSuits += Math.max(0,2-ranks.length);
    for (const [index,rank] of ranks.entries()) {
      const missingAbove = 14 - rank - index;
      if (suit === trump) {
        expected += Math.max(0,1 - .26 * missingAbove - .09 * index);
        if (rank + index >= 13) nilRisk += 1.25;
      } else {
        const protection = Math.min(ranks.length,3) / 3;
        if (rank >= 11) expected += Math.max(0,1 - .4 * missingAbove) *
          Math.max(.1,(rank === 14 ? .98 : .35 + .65 * protection) - .26 * index);
        if (rank >= 10) nilRisk += ranks.length === 1 ? .42 : Math.max(0,(rank - 10) * .19 - .13 * (ranks.length-index-1));
      }
    }
  }
  expected += Math.min(Math.max(0,trumps.length-1),shortSuits) * .55 + .7 * Math.max(0,trumps.length-3);
  nilRisk += Math.max(0,trumps.length - 2) * .75;
  if (o.bids[partnerOf(o.seat)] !== 0 && expected < 1.25 && nilRisk < .95) return 0;
  return Math.max(1,Math.min(13,Math.round(expected)));
}

function contractRemaining(o: Observation, seat: number): number {
  const players = [seat,partnerOf(seat)];
  return players.reduce((need,p) => need + (o.bids[p] ?? 0) - (o.bids[p] ? o.taken[p] : 0),0);
}

function winnerValue(o: Observation, seat: number): number {
  const ourSide = teamOf(seat) === teamOf(o.seat);
  let value: number;
  if (o.bids[seat] === 0) {
    value = o.taken[seat] === 0 ? -28 : -6;
  } else {
    const need = contractRemaining(o,seat);
    const remaining = 13-o.history.length;
    value = need > 0 ? (need <= remaining ? 9 + 5 * need / remaining : 1) : -2.5 - o.bags[teamOf(seat)] * .35;
  }
  return ourSide ? value : -value;
}

export function playChoice(o: Observation): number {
  if (!o.legal.length) throw new Error('No card to play for this seat.');
  if (o.legal.length === 1) return o.legal[0];
  const seen = new Set(o.hand);
  const voids = Array.from({length:4},() => [false,false,false,false]);
  let broken = false;
  for (const trick of [...o.history.map(t => t.plays),o.trick]) {
    for (const [index,p] of trick.entries()) {
      seen.add(p.card);
      const suit = suitOf(p.card), lead = suitOf(trick[0].card);
      if (index > 0 && suit !== lead) voids[p.seat][lead] = true;
      if (index === 0 && suit === trump && !broken) voids[p.seat] = [true,true,false,true];
      broken ||= suit === trump;
    }
  }
  const unknown = deck.filter(card => !seen.has(card));
  const outstanding = [0,1,2,3].map(suit => unknown.filter(card => suitOf(card) === suit));
  const utilities = [0,1,2,3].map(seat => winnerValue(o,seat));
  const nil = o.bids[o.seat] === 0 && o.taken[o.seat] === 0;
  const partnerNil = o.bids[partnerOf(o.seat)] === 0 && o.taken[partnerOf(o.seat)] === 0;
  const need = contractRemaining(o,o.seat) > 0 || partnerNil;

  function preference(card: number): number {
    const trick = [...o.trick,{seat:o.seat,card}];
    const winner = winningPlay(trick), lead = suitOf(trick[0].card), winningSuit = suitOf(winner.card);
    const high = outstanding[winningSuit].filter(other => valueOf(other) > valueOf(winner.card)).length;
    const followers = 4-trick.length;
    let utility = utilities[winner.seat];
    for (let step=1; step<=followers; step++) {
      const seat = (o.seat + step) % 4;
      const share = o.sizes[seat] / Math.max(1,unknown.length);
      const holds = (n: number) => 1 - (1 - share) ** n;
      const mayFollow = voids[seat][lead] ? 0 : holds(outstanding[lead].length);
      const mayTrump = voids[seat][trump] || lead === trump ? 0 : 1-mayFollow;
      let overtake = winningSuit === lead && !voids[seat][lead] ? holds(high) : 0;
      overtake += mayTrump * holds(winningSuit === trump ? high : outstanding[trump].length);
      const winningForSeat = teamOf(seat) === teamOf(winner.seat);
      const winningNil = o.bids[winner.seat] === 0 && o.taken[winner.seat] === 0;
      const avoiding = o.bids[seat] === 0 || contractRemaining(o,seat) <= 0;
      const willing = winningNil ? (winningForSeat ? .97 : .20) : (avoiding || winningForSeat ? .28 : .85);
      const chance = Math.min(.98,overtake * willing);
      utility += chance * (utilities[seat] - utility);
    }
    const suit = suitOf(card), rank = valueOf(card);
    const higher = outstanding[suit].filter(other => valueOf(other) > rank).length;
    const futureStrength = rank / 14 + 2.4 / (1 + higher) + (suit === trump ? 1.25 : 0);
    if (nil) return utility + futureStrength * 1.2;
    const singleton = o.hand.filter(c => suitOf(c) === suit).length === 1;
    const shortSuitBonus = suit !== trump && singleton && o.hand.some(c => suitOf(c) === trump) ? .65 : 0;
    return utility + (need ? -1 : .65) * futureStrength + shortSuitBonus;
  }

  let best = o.legal[0], score = preference(best);
  for (const card of o.legal.slice(1)) {
    const candidate = preference(card);
    if (candidate > score) { best = card; score = candidate; }
  }
  return best;
}
