import { describe, expect, it } from 'vitest';
import { deck, suitOf } from '../src/shared/cards';
import { bid, collect, legalCards, newMatch, nextHand, observe, play, restored, scoreHand, winnerOf, winningPlay,
  type Match, type Observation } from '../src/games/spades/rules';
import { bidChoice, playChoice } from '../src/games/spades/strategy';

function bidHand(m: Match): Match {
  for (let i=0; i<4; i++) m = bid(m,m.turn,bidChoice(observe(m,m.turn)));
  return m;
}

function completeHand(m: Match): Match {
  let state = bidHand(m);
  for (let i=0; i<52; i++) {
    state = play(state,state.turn,playChoice(observe(state,state.turn)));
    if (state.phase === 'trick') state = collect(state);
  }
  return state;
}

describe('partnership Spades', () => {
  it('deals 52 unique cards deterministically, rotates dealer, and bids clockwise including nil', () => {
    const start = newMatch('spades','public match id');
    expect(start.hands).toEqual(newMatch('spades','another id').hands);
    expect(start.hands).not.toEqual(newMatch('different deal','public match id').hands);
    expect(start.hands.flat().sort((a,b) => a-b)).toEqual(deck);
    expect(start.hands.map(h => h.length)).toEqual([13,13,13,13]);
    expect(start.dealer).toBe(3);
    expect(bid(start,1,2)).toBe(start);
    for (const count of [-1,14,NaN,1.5]) expect(bid(start,0,count)).toBe(start);
    expect(play(start,0,start.hands[0][0])).toBe(start);
    const nil = bid(start,0,0);
    expect(nil.bids).toEqual([0,null,null,null]);
    expect(nil.turn).toBe(1);
    expect(bid(nil,0,1)).toBe(nil);
    const open = bid(bid(bid(nil,1,4),2,13),3,2);
    expect(open.phase).toBe('play');
    expect(open.turn).toBe(0);
    const second = nextHand(completeHand(start));
    expect(second.handNumber).toBe(2);
    expect(second.dealer).toBe(0);
    expect(second.turn).toBe(1);
    expect(bidHand(second).turn).toBe(1);
    expect(second.hands).not.toEqual(start.hands);
    expect(second.rounds).toHaveLength(1);
    expect(second.taken).toEqual([0,0,0,0]);
    expect(second.bids).toEqual([null,null,null,null]);
  });

  it('follows suit, breaks spades, allows a forced trump lead, and awards the trick to the highest trump', () => {
    expect(legalCards([1,26,37],[],false)).toEqual([1]);
    expect(legalCards([26,37],[],false)).toEqual([26,37]);
    expect(legalCards([1,26],[],true)).toEqual([1,26]);
    expect(legalCards([1,26,27],[{seat:0,card:0}],true)).toEqual([1]);
    expect(legalCards([13,26],[{seat:0,card:0}],false)).toEqual([13,26]);
    expect(winningPlay([{seat:2,card:12},{seat:3,card:39},{seat:0,card:0}]).seat).toBe(0);
    expect(winningPlay([{seat:2,card:0},{seat:3,card:27},{seat:0,card:39},{seat:1,card:26}]).seat).toBe(1);
    const start = bidHand(newMatch('legal','match'));
    const open = play(start,0,start.hands[0].find(c => suitOf(c) !== 2)!);
    expect(play(open,0,open.hands[0][0])).toBe(open);
    expect(observe(open,0).legal).toEqual([]);
    expect(play(open,1,open.trick[0].card)).toBe(open);
    const staged: Match = {...open,hands:[[4],[13,28],[14,26],[10,39]],turn:1,trick:[{seat:0,card:0}]};
    const broken = play(staged,1,28);
    expect(broken.broken).toBe(true);
    const fourth = play(play(broken,2,26),3,10);
    expect(fourth.phase).toBe('trick');
    expect(fourth.turn).toBe(2);
    expect(collect(fourth)).toMatchObject({phase:'play',turn:2,taken:[0,0,1,0],history:[{winner:2}]});
  });

  it('scores the partnership contract, nil bids, and multiple ten-bag penalties independently', () => {
    const score = (bids:number[],taken:number[],bags=[0,0]) => scoreHand(1,bids,taken,[250,310],bags).teams[0];
    expect(score([2,2,3,3],[4,3,2,4],[9,0])).toMatchObject({
      contract:5,tricks:6,contractTricks:6,contractPoints:50,overtricks:1,bagPenalty:-100,bags:0,delta:-49,score:201,
    });
    expect(score([0,3,3,3],[0,5,3,5])).toMatchObject({contractPoints:30,nilPoints:100,delta:130,overtricks:0});
    expect(score([0,3,3,3],[2,4,2,5],[9,0])).toMatchObject({
      contract:3,tricks:4,contractTricks:2,contractPoints:-30,nilPoints:-100,overtricks:2,bagPenalty:-100,bags:1,delta:-228,
    });
    expect(score([3,3,0,3],[4,5,2,2])).toMatchObject({contractPoints:30,nilPoints:-100,overtricks:3,delta:-67});
    expect(score([0,5,0,5],[0,7,0,6])).toMatchObject({contract:0,nilPoints:200,delta:200});
    expect(score([0,0,0,0],[7,0,6,0],[9,0])).toMatchObject({nilPoints:-200,overtricks:13,bagPenalty:-200,bags:2});
    expect(winnerOf([499,480])).toBeNull();
    expect(winnerOf([550,550])).toBeNull();
    expect(winnerOf([500,499])).toBe(0);
    expect(winnerOf([510,527])).toBe(1);
  });

  it('lets every solo and family turn restore with legal ownership and an internally consistent score ledger', () => {
    let m = newMatch('lighthouse','restore');
    for (let hand=0; hand<30 && m.phase !== 'over'; hand++) {
      for (let i=0;i<4;i++) {
        expect(restored(JSON.parse(JSON.stringify(m)))).toBe(true);
        m = bid(m,m.turn,bidChoice(observe(m,m.turn)));
      }
      for (let trick=0; trick<13; trick++) {
        for (let i=0;i<4;i++) {
          const o = observe(m,m.turn);
          const card = playChoice(o);
          expect(o.legal).toContain(card);
          m = play(m,m.turn,card);
          expect(restored(JSON.parse(JSON.stringify(m)))).toBe(true);
        }
        expect(m.phase).toBe('trick');
        m = collect(m);
      }
      expect(restored(m)).toBe(true);
      expect(m.history).toHaveLength(13);
      expect(m.taken.reduce((a,b)=>a+b,0)).toBe(13);
      if (m.phase === 'hand') m = nextHand(m);
    }
    expect(m.phase).toBe('over');
    expect(m.rounds.length).toBe(m.handNumber);
    expect(winnerOf(m.scores)).not.toBeNull();
    expect(nextHand(m)).toBe(m);
    const bad = structuredClone(m);
    bad.rounds[0].teams[0].delta++;
    expect(restored(bad)).toBe(false);
  });

  it('rejects contradictory ownership, bid order, trick winners, turn, and a false trump break', () => {
    const m = newMatch('validation','r');
    expect(restored({...m,bids:[null,3,null,null],turn:1})).toBe(false);
    expect(restored({...m,hands:m.hands.map((h,i)=>i===1?m.hands[0]:h)})).toBe(false);
    expect(restored({...m,broken:true})).toBe(false);
    expect(restored({...m,turn:3})).toBe(false);
    const finished = completeHand(m);
    const history = structuredClone(finished.history);
    history[0].winner = (history[0].winner+1)%4;
    expect(restored({...finished,history})).toBe(false);
    expect(restored({...finished,rounds:[]})).toBe(false);
  });

  it('bots use only detached public information and this seat’s private hand', () => {
    const m = bidHand(newMatch('privacy','opaque room run'));
    const o = observe(m,0);
    expect(o).not.toHaveProperty('hands');
    expect(o).not.toHaveProperty('dealSeed');
    const exchanged = {...m,hands:[m.hands[0],m.hands[2],m.hands[3],m.hands[1]]};
    expect(observe(exchanged,0)).toEqual(o);
    expect(playChoice(observe(exchanged,0))).toBe(playChoice(o));
    const safe = observe(m,0);
    safe.hand.pop(); safe.scores[0] = 1000; safe.bids[0] = 13;
    expect(observe(m,0)).toEqual(o);
  });

  it('sheds high cards under a nil, covers a partner’s nil, and leaves a winning partner in charge', () => {
    const base = observe(bidHand(newMatch('strategy','hand')),3);
    const view = (bids:number[],trick:{seat:number;card:number}[],hand:number[]):Observation =>
      ({...base,bids,seat:3,turn:3,trick,hand,legal:hand,broken:true});
    const underAce = [{seat:0,card:0},{seat:1,card:11},{seat:2,card:6}];
    expect(playChoice(view([3,3,3,0],underAce,[1,12]))).toBe(12);
    const partnerWinning = [{seat:0,card:1},{seat:1,card:11},{seat:2,card:7}];
    expect(playChoice(view([3,0,3,4],partnerWinning,[4,12]))).toBe(12);
    expect(playChoice(view([3,4,3,4],partnerWinning,[4,12]))).toBe(4);
    expect(bidChoice({...base,hand:[26,27,28,29,30,31,32,33,34,35,36,37,38]})).toBe(13);
  });
});
