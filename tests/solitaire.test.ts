import {describe, expect, it} from 'vitest';
import fc from 'fast-check';
import certificates from '../data/klondike/certificates.json';
import certified from '../src/games/solitaire/certified.json';
import {replay} from '../tools/klondike/certificates';
import {capacity, freecell, playFreecell, singleSteps} from '../src/games/freecell/rules';
import {nextCertified, unplayedCount} from '../src/games/solitaire/deals';
import {klondike, playKlondike} from '../src/games/solitaire/rules';
import {home, safeFoundation, tab, type Board, type Transfer} from '../src/games/solitaire/board';
import {append, apply, autoFoundation, hint, newGame, position, restored, rewind, repeatedStockPass, suggestions, visibleMoves} from '../src/games/solitaire/session';

function allCards(b: Board) {
  return [...b.columns.flat(), ...b.stock, ...b.waste, ...b.cells.filter((x): x is number => x !== null),
    ...b.foundations.flatMap((n,suit) => Array.from({length:n}, (_,i) => suit*13+i))].sort((a,z) => a-z);
}
describe('Klondike', () => {
  it('keeps cards and draw order through empty stock and unlimited redeals', () => {
    fc.assert(fc.property(fc.string(),fc.constantFrom(1 as const,3 as const), (seed,draw) => {
      let b = klondike(seed,draw);
      const stock = b.stock;
      for (let pass=0; pass<3; pass++) {
        while (b.stock.length) {
          const top=b.stock.at(-Math.min(draw,b.stock.length));
          b=playKlondike(b,'draw');
          expect(b.waste.at(-1)).toBe(top);
        }
        expect(allCards(b)).toEqual(Array.from({length:52},(_,i)=>i));
        b=playKlondike(b,'draw');
        expect(b.stock).toEqual(stock); expect(b.waste).toEqual([]);
      }
    }), {numRuns:20});
  });
  it('certifies every published number on its actual draw mode and uses both stock and redeals', () => {
    const layouts = new Set<string>();
    for (const draw of [1,3] as const) {
      const list=certificates[draw];
      expect(list.map(x=>x.seed)).toEqual(certified[draw]);
      expect(list).toHaveLength(1024);
      expect(new Set(list.map(x=>x.seed)).size).toBe(list.length);
      expect(list.some(x=>x.certificate.split(' ').includes('R'))).toBe(true);
      for (const {seed, certificate} of list) {
        const board = klondike(seed,draw);
        layouts.add([...board.columns.flat(), ...board.stock].join(','));
        expect(replay(seed,draw,certificate).length).toBeGreaterThan(52);
      }
    }
    expect(layouts.size).toBe(2048);
    expect(certified[1].some(seed=>certified[3].includes(seed))).toBe(false);
  });
  it('deals unplayed entries until the collection is exhausted and keeps manual replays available', () => {
    const seeds = ['1000', '1005', '1011'];
    const manual = nextCertified(seeds, '', 2, '', 0);
    expect(manual).toEqual({seed:'1005', seen:'010'});
    expect(nextCertified(seeds, manual.seen, 2, manual.seed, 0)).toEqual(manual);
    const second = nextCertified(seeds, manual.seen, null, manual.seed, .9);
    const third = nextCertified(seeds, second.seen, null, second.seed, 0);
    expect([manual.seed, second.seed, third.seed]).toEqual(['1005','1011','1000']);
    expect(unplayedCount(seeds.length, third.seen)).toBe(0);
    const fresh = nextCertified(seeds, third.seen, null, third.seed, 0);
    expect(fresh.seed).toBe('1005');
    expect(unplayedCount(seeds.length, fresh.seen)).toBe(2);
    expect(() => nextCertified(seeds, '', 4, '', 0)).toThrow();
  });
  it('leaves hidden cards and unseen stock out of hint decisions', () => {
    fc.assert(fc.property(fc.string(),seed=>{
      const b=klondike(seed,3), other=structuredClone(b);
      const hidden=other.columns.flatMap((c,i)=>c.slice(0,b.hidden[i])).concat(other.stock).reverse();
      for (const [i,c] of other.columns.entries()) for (let j=0;j<b.hidden[i];j++) c[j]=hidden.pop()!;
      other.stock=hidden;
      expect(hint(b)).toEqual(hint(other));
    }),{numRuns:40});
  });
  it('restricts empty columns to kings and never transfers a hidden card',()=>{
    const b=klondike('fixtures');
    b.columns=[[7,6],[12],[],[],[],[],[]]; b.hidden=[1,0,0,0,0,0,0];
    expect(playKlondike(b,{from:tab(0),to:tab(2),count:1})).toBe(b);
    expect(playKlondike(b,{from:tab(0),to:tab(2),count:2})).toBe(b);
    expect(playKlondike(b,{from:tab(1),to:tab(2),count:1}).columns[2]).toEqual([12]);
  });
  it('moves only conservative foundation candidates automatically',()=>{
    const b=klondike('safe');
    b.columns=[[4],[],[],[],[],[],[]];b.hidden.fill(0); b.foundations=[4,1,2,4];
    expect(playKlondike(b,{from:tab(0),to:home(0),count:1})).not.toBe(b);
    expect(safeFoundation(b,4)).toBe(false); expect(autoFoundation(b)).toBeUndefined();
    b.foundations=[4,4,3,4]; expect(autoFoundation(b)).toEqual({from:'t0',to:'f0',count:1});
  });
});
describe('FreeCell',()=>{
  it('excludes the empty destination and proves every supported run by legal individual transfers',()=>{
    for(let free=0;free<=4;free++) for(let spaces=0;spaces<=3;spaces++) for(const destEmpty of [true,false]) {
      for(let n=1;n<=12;n++){
        const b=freecell('capacity');
        const run=Array.from({length:n},(_,i)=>(12-i-1)+(i%2)*13);
        b.columns=[run,destEmpty?[]:[25],...Array.from({length:6},(_,i)=>i<spaces?[]:[38])];
        b.cells=Array.from({length:4},(_,i)=>i<free?null:0);
        const m:Transfer={from:'t0',to:'t1',count:n};
        expect(capacity(b,m.to)).toBe((free+1)*2**spaces);
        const grouped=playFreecell(b,m);
        if(n>capacity(b,m.to)){expect(grouped).toBe(b);expect(singleSteps(b,m)).toEqual([]);continue;}
        expect(grouped).not.toBe(b);
        let single=b;
        for(const step of singleSteps(b,m)){expect(step.count).toBe(1);const next=playFreecell(single,step);expect(next).not.toBe(single);single=next;}
        expect(single).toEqual(grouped);
      }
    }
  });
  it('deals all cards deterministically and preserves them through seeded legal play',()=>{
    fc.assert(fc.property(fc.string(),fc.array(fc.nat(),{maxLength:18}),(seed,choices)=>{
      let b=freecell(seed);
      expect(b).toEqual(freecell(seed));
      expect(b.columns.map(c=>c.length)).toEqual([7,7,7,7,6,6,6,6]);
      for(const n of choices){const legal=visibleMoves(b);if(!legal.length)break;b=playFreecell(b,legal[n%legal.length]);}
      expect(allCards(b)).toEqual(Array.from({length:52},(_,i)=>i));
    }),{numRuns:25});
  });
});
describe('solitaire sessions',()=>{
  it('restores redo after reload and removes the superseded branch when a different move is accepted',()=>{
    const start=newGame('klondike','two',1,'fixture');
    const a=append(start,'draw'), b=append(a,'draw');
    const back=rewind(b,-1), restoredSave=JSON.parse(JSON.stringify(back));
    expect(restored(restoredSave,'klondike')).toBe(true);
    expect(position(rewind(restoredSave,1))).toEqual(position(b));
    const alternative=visibleMoves(position(back))[0];
    expect(alternative).toBeDefined();
    const replaced=append(back,alternative);
    expect(replaced.actions).toEqual(['draw',alternative]);
    expect(rewind(replaced,1)).toBe(replaced);
    expect(position(replaced)).toEqual(apply(position(back),alternative));
    expect(restored({...back,actions:['nonsense']},'klondike')).toBe(false);
    expect(restored({...back,actions:[{from:'w',to:'f1',count:99}]},'klondike')).toBe(false);
    expect(restored(back,'freecell')).toBe(false);
  });
});


describe('solitaire coaching', () => {
  it('skips symmetric reserve cells, unhelpful reversals and repeated stock cycles', () => {
    const b=freecell('coach');
    b.columns=[[0,7],[18],[36],[24],[22],[12],[31],[41]];
    const choices=suggestions(b);
    const parked=choices.filter(s=>s.move!=='draw' && s.move.from==='t0' && s.move.to.startsWith('c'));
    expect(parked).toHaveLength(1);
    expect(parked[0].reason).toContain('uncover the next foundation');
    const move=parked[0].move as Transfer;
    const prior=structuredClone(b);
    prior.columns[0]=[21,7];
    const next=apply(prior,move);
    const inverse={from:move.to,to:move.from,count:1};
    expect(apply(next,inverse)).not.toBe(next);
    expect(suggestions(next).some(s=>JSON.stringify(s.move)===JSON.stringify(inverse))).toBe(true);
    expect(suggestions(next,move).some(s=>JSON.stringify(s.move)===JSON.stringify(inverse))).toBe(false);
    for(const level of [1,3] as const) {
      let s=newGame('klondike','1000',level,'coach');
      for(let i=0; i<24/level; i++)s=append(s,'draw');
      expect(repeatedStockPass(s,position(s))).toBe(false);
      s=append(s,'draw');
      const repeat=repeatedStockPass(s,position(s));
      expect(repeat).toBe(true);
      expect(suggestions(position(s),'draw',repeat).some(x=>x.move==='draw')).toBe(false);
      expect(position(s).stock).toHaveLength(24);
    }
  });
  it('gives only legal suggestions with a visible explanation', () => {
    fc.assert(fc.property(fc.string(),seed=>{
      for(const b of [freecell(seed),klondike(seed,3)]){
        const options=suggestions(b);
        const moves=options.map(x=>JSON.stringify(x.move));
        expect(new Set(moves).size).toBe(moves.length);
        for(const x of options){expect(x.reason.length).toBeGreaterThan(0);expect(apply(b,x.move)).not.toBe(b);}
      }
    }),{numRuns:30});
  });
});
