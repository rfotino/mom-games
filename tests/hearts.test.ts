import {describe,expect,it} from 'vitest';
import fc from 'fast-check';
import {deck, suitOf} from '../src/shared/cards';
import {rng} from '../src/shared/random';
import {collect,draftPass,legalCards,levels,newMatch,nextHand,observe,pass,passOffset,
  play,queenOfSpades,restored,scoreHand,twoOfClubs,winnerOf,winningPlay,type Match,type Level} from '../src/games/hearts/rules';
import {knowledge,passChoice,playChoice,sampleHands} from '../src/games/hearts/strategy';

function exchange(m:Match,level:Level='Standard') {
  for(let s=0;s<4;s++)m=pass(m,s,passChoice(observe(m,s),level,'pass/'+s));
  return m;
}
describe('Hearts rules',()=>{
  it('uses four ordered pass directions, keeps 52 unique cards, and rejects invalid passes',()=>{
    fc.assert(fc.property(fc.string(),seed=>{
      const first=newMatch(seed,'bot','id'),m=exchange(first);
      expect(restore(m)).toEqual(m);
      expect(first.hands).toEqual(newMatch(seed,'different bots','id').hands);
      expect(first.hands).toEqual(m.hands.map((h,i)=>[...h.filter(c=>!m.passes[(i+3)%4].includes(c)),...m.passes[i]].sort((a,b)=>first.hands[i].indexOf(a)-first.hands[i].indexOf(b))));
      expect(m.turn).toBe(m.hands.findIndex(h=>h.includes(twoOfClubs)));
      expect(new Set(m.hands.flat()).size).toBe(52);
      expect(pass(first,0,[0,0,0])).toBe(first);
      const d=draftPass(first,first.hands[0][1]);expect(restore(d).draft).toEqual([first.hands[0][1]]);
      expect(draftPass(d,d.draft[0]).draft).toEqual([]);
    }),{numRuns:20});
    let m=newMatch('x','y','z');
    for(let hand=1;hand<=4;hand++){
      expect(passOffset(hand)).toBe([1,3,2,0][hand-1]);
      expect(m.phase).toBe(hand===4?'play':'passing');
      const d=m.phase==='passing'?exchange(m):m;
      m=nextHand({...d,phase:'hand'});
    }
  });
  it('rejects damaged saved tricks and contradictory card ownership',()=>{
    const m=exchange(newMatch('restore','ai','id'));
    expect(restored({...m,trick:[null]})).toBe(false);
    expect(restored({...m,history:[{plays:[],winner:0,points:0}]})).toBe(false);
    expect(restored({...m,hands:m.hands.map((h,i)=>i===0?h.map(()=>h[0]):h)})).toBe(false);
    expect(restored({...m,turn:(m.turn+1)%4})).toBe(false);
  });
  it('enforces club opening, following, clean discards, and unbroken leads',()=>{
    expect(legalCards([twoOfClubs,0],[],true,false)).toEqual([twoOfClubs]);
    const trick=[{seat:3,card:twoOfClubs}];
    expect(legalCards([2,13,queenOfSpades,39],trick,true,false)).toEqual([2]);
    expect(legalCards([13,queenOfSpades,39],trick,true,false)).toEqual([13]);
    expect(legalCards([queenOfSpades,39],trick,true,false)).toEqual([queenOfSpades,39]);
    expect(legalCards([38,39],[],false,false)).toEqual([38]);
    expect(legalCards([39],[],false,false)).toEqual([39]);
    expect(legalCards([38,39],[],false,true)).toEqual([38,39]);
    let m=exchange(newMatch('opening','bots','run'));expect(play(m,(m.turn+1)%4,twoOfClubs)).toBe(m);
    expect(play(m,m.turn,m.hands[m.turn].find(c=>c!==twoOfClubs)!)).toBe(m);
    expect(winningPlay([{seat:2,card:12},{seat:3,card:39},{seat:0,card:0}]).seat).toBe(0);
  });
  it('counts penalties, the moon and unique low score at 100',()=>{
    expect(scoreHand([0,26,0,0])).toEqual([26,0,26,26]);
    expect(scoreHand([2,10,13,1])).toEqual([2,10,13,1]);
    expect(winnerOf([20,99,30,40])).toBeNull();
    expect(winnerOf([20,100,20,30])).toBeNull();
    expect(winnerOf([21,100,20,30])).toBe(2);
    const m=exchange(newMatch('moon','bot','run'));
    const final:Match={...m,phase:'trick',trick:[{seat:0,card:queenOfSpades},{seat:1,card:39},{seat:2,card:38},{seat:3,card:40}],
      history:Array.from({length:12},()=>({winner:2,points:0,plays:[]})),points:[0,0,11,0],scores:[85,84,5,73]};
    const result=collect(final);expect(result.scores).toEqual([111,110,5,99]);expect(result.phase).toBe('over');
  });
});
function restore(m:Match) {const clone=JSON.parse(JSON.stringify(m));expect(restored(clone)).toBe(true);return clone as Match}
describe('Hearts opponents',()=>{
  it('keeps all levels legal, samples possible deals, and records 26 points per hand',()=>{
    for(const level of levels){
      let m=exchange(newMatch('paired',level,level),level);
      for(let turn=0;turn<52;turn++){
        const o=observe(m,m.turn),seed='decision/'+turn,known=knowledge(o.history,o.trick);
        const hands=sampleHands(o,known,rng(seed));expect(hands).not.toBeNull();
        expect(hands!.map(h=>h.length)).toEqual(o.sizes);
        expect(new Set([...hands!.flat(),...known.seen]).size).toBe(52);
        for(const i of [0,1,2,3])for(const c of hands![i])expect(known.voids[i][suitOf(c)]).toBe(false);
        for(const c of o.sent)if(!known.seen.has(c))expect(hands![o.recipient]).toContain(c);
        const c=playChoice(o,level,seed);
        expect(legalCards(o.hand,o.trick,!o.history.length,o.broken)).toContain(c);
        const next=play(m,o.seat,c);expect(next).not.toBe(m);m=next.phase==='trick'?collect(next):next;
        expect(restored(m)).toBe(true);
        expect([...m.hands.flat(),...m.trick.map(p=>p.card),...m.history.flatMap(t=>t.plays.map(p=>p.card))].sort((a,b)=>a-b)).toEqual(deck);
      }
      expect(m.phase).toBe('hand');expect(m.history.length).toBe(13);expect(m.points.reduce((a,b)=>a+b)).toBe(26);
    }
  });
  it('keeps decisions unchanged when unseen cards or the deal seed change',()=>{
    let m=exchange(newMatch('hidden','bots','run'));
    m=play(m,m.turn,twoOfClubs);const s=m.turn,o=observe(m,s);
    const hands=m.hands.map(h=>[...h]);
    const a=(s+1)%4,b=(s+2)%4;
    const ia=hands[a].findIndex(c=>!o.sent.includes(c)),ib=hands[b].findIndex(c=>!o.sent.includes(c));
    [hands[a][ia],hands[b][ib]]=[hands[b][ib],hands[a][ia]];
    const other=observe({...m,dealSeed:'changed',hands},s);
    expect(other).toEqual(o);
    for(const l of levels)expect(playChoice(o,l,'fixed')).toBe(playChoice(other,l,'fixed'));
    expect('dealSeed' in o||'hands' in o||'aiSeed' in o).toBe(false);
  });
});

