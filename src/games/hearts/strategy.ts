import {deck, suitOf} from '../../shared/cards';
import {rng} from '../../shared/random';
import {legalCards, passOffset, penalties, queenOfSpades, scoreHand, valueOf, winningPlay,
  type Level, type Observation, type Play, type Trick} from './rules';

function mixed<T>(items:readonly T[],random:()=>number):T[] {
  const copy=[...items];
  for(let i=copy.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[copy[i],copy[j]]=[copy[j],copy[i]]}
  return copy;
}
export function passChoice(o:Observation,level:Level,seed:string):number[] {
  const cards=mixed(o.hand,rng(seed));
  const count=[0,0,0,0];for(const c of cards)count[suitOf(c)]++;
  function danger(c:number){
    const suit=suitOf(c),rank=valueOf(c);
    if(level==='Easy')return rank+penalties(c)*.8;
    const dangerousSpade=suit===2&&rank>=12;
    const canCover=count[2]>=5&&cards.some(k=>k===queenOfSpades);
    const shorten=(suit===0||suit===1)?Math.max(0,4-count[suit])*3.1:0;
    const neighbor=passOffset(o.handNumber)===3&&suit===3?1:0;
    return rank+shorten+neighbor+(dangerousSpade&&!canCover?15:0)+(suit===3&&rank>=11?3:0)-
      (canCover&&suit===2?7:0);
  }
  return cards.sort((a,b)=>danger(b)-danger(a)).slice(0,3);
}
interface Knowledge {voids:boolean[][];onlyPenalties:boolean[];seen:Set<number>}
export function knowledge(history:Trick[],current:Play[]):Knowledge {
  const voids=Array.from({length:4},()=>[false,false,false,false]);
  const onlyPenalties=[false,false,false,false],seen=new Set<number>();
  let broken=false;
  [...history.map(t=>t.plays),current].forEach((trick,idx)=>{
    trick.forEach(({seat,card},i)=>{
      const suit=suitOf(card),led=suitOf(trick[0].card);
      if(i&&suit!==led){voids[seat][led]=true;if(idx===0&&penalties(card)>0)onlyPenalties[seat]=true}
      if(!i&&!broken&&suit===3)for(let s=0;s<3;s++)voids[seat][s]=true;
      if(suit===3)broken=true;
      seen.add(card);
    });
  });
  return {voids,onlyPenalties,seen};
}
export function sampleHands(o:Observation,known:Knowledge,random:()=>number):number[][]|null {
  const hands:number[][]=[[],[],[],[]];hands[o.seat]=[...o.hand];
  const used=new Set([...o.hand,...known.seen]);
  for(const c of o.sent)if(!used.has(c)){hands[o.recipient].push(c);used.add(c)}
  const free:number[]=[];
  for(let seat=0;seat<4;seat++){
    if(hands[seat].length>o.sizes[seat])return null;
    for(let s=hands[seat].length;s<o.sizes[seat];s++)free.push(seat);
  }
  const slots=mixed(free,random), assigned=slots.map(()=>-1);
  const choices=(c:number)=>slots.flatMap((seat,i)=>!known.voids[seat][suitOf(c)]&&
    (!known.onlyPenalties[seat]||penalties(c)>0)?[i]:[]);
  const pending=mixed(deck.filter(c=>!used.has(c)),random).map(card=>({card,allowed:choices(card)}))
    .sort((a,b)=>a.allowed.length-b.allowed.length);
  if(pending.length!==slots.length)return null;
  function place(at:number,visited:Set<number>):boolean {
    const available=pending[at].allowed;
    for(const slot of available)if(assigned[slot]===-1){assigned[slot]=at;return true}
    for(const slot of available){if(visited.has(slot))continue;visited.add(slot);
      if(place(assigned[slot],visited)){assigned[slot]=at;return true}}
    return false;
  }
  for(let i=0;i<pending.length;i++)if(!place(i,new Set()))return null;
  assigned.forEach((i,slot)=>hands[slots[slot]].push(pending[i].card));
  return hands;
}
function preference(card:number,hand:number[],trick:Play[],seat:number,known:Knowledge,points:number[],standard:boolean){
  const rank=valueOf(card),suit=suitOf(card),penalty=penalties(card);
  const moon=standard?points.findIndex((n,i)=>n>=8&&points.every((v,j)=>i===j||v===0)):-1;
  if(!trick.length){
    const short=hand.filter(c=>suitOf(c)===suit).length;
    const voided=standard&&known.voids.some((v,i)=>i!==seat&&v[suit]);
    const flushQueen=standard&&suit===2&&rank<12&&!known.seen.has(queenOfSpades)&&!hand.includes(queenOfSpades);
    return -rank-(voided?4:0)+(standard&&short<=2?2:0)+(flushQueen?4:0);
  }
  const winning=winningPlay(trick),led=suitOf(trick[0].card);
  const takes=suit===led&&rank>valueOf(winning.card),last=trick.length===3;
  const pointsOnTable=trick.reduce((n,p)=>n+penalties(p.card),0);
  if(!takes){
    const dump=suit!==led&&standard&&suit===2&&!known.seen.has(queenOfSpades)&&rank>=13;
    const feedMoon=winning.seat===moon&&moon!==seat&&penalty;
    return 22+rank*.7+penalty*(feedMoon?-5:3)+(dump?7:0);
  }
  if(standard&&moon>=0&&moon!==seat&&winning.seat===moon&&pointsOnTable>0&&last&&penalty===0)
    return 40+rank-pointsOnTable;
  if(!pointsOnTable&&!penalty&&last)return 23+rank*.9;
  return -rank*.5-(penalty+pointsOnTable)*2;
}
function ranked(o:Observation,known:Knowledge,legal:number[],standard:boolean,random:()=>number):number[] {
  return mixed(legal,random).map(card=>({card,score:preference(card,o.hand,o.trick,o.seat,known,o.points,standard)}))
    .sort((a,b)=>b.score-a.score).map(item=>item.card);
}
function rollout(o:Observation,world:number[][],firstCard:number):number[] {
  const hands=world.map(h=>[...h]),points=[...o.points];
  let trick=[...o.trick],turn=o.seat,card=firstCard,first=o.history.length===0,broken=o.broken;
  for(let step=0;step<52;step++){
    const hand=hands[turn];hand.splice(hand.indexOf(card),1);trick.push({seat:turn,card});
    if(suitOf(card)===3)broken=true;
    if(trick.length===4){
      turn=winningPlay(trick).seat;
      points[turn]+=trick.reduce((n,p)=>n+penalties(p.card),0);
      first=false;trick=[];
    }else turn=(turn+1)%4;
    if(!hands[turn].length)break;
    const legal=legalCards(hands[turn],trick,first,broken);
    let best=-Infinity;card=legal[0];
    const winner=trick.length?winningPlay(trick):null;
    for(const c of legal){
      const r=valueOf(c),off=winner&&suitOf(c)!==suitOf(trick[0].card);
      const safe=winner&&(off||r<valueOf(winner.card));
      const last=trick.length===3&&!trick.some(p=>penalties(p.card));
      const v=safe?22+r+penalties(c)*3:last&&!penalties(c)?20+r:-r-penalties(c)*2;
      if(v>best){best=v;card=c}
    }
  }
  return scoreHand(points);
}
export function playChoice(o:Observation,level:Level,seed:string):number {
  const legal=legalCards(o.hand,o.trick,o.history.length===0,o.broken);
  if(legal.length===1)return legal[0];
  if(!legal.length)throw Error('Seat has no legal card');
  const known=knowledge(o.history,o.trick),random=rng(seed);
  const options=ranked(o,known,legal,level!=='Easy',random);
  if(level!=='Hard')return options[0];
  const candidates=[...new Set([...options.slice(0,4),options.at(-1)!])];
  const totals=candidates.map(()=>0);
  for(let i=0;i<6;i++){
    const world=sampleHands(o,known,random);if(!world)break;
    candidates.forEach((card,j)=>{
      const result=rollout(o,world,card);
      const rivals=result.map((n,s)=>s===o.seat?Infinity:n+o.scores[s]);
      totals[j]+=result[o.seat]-.14*Math.min(...rivals);
    });
  }
  return candidates[totals.indexOf(Math.min(...totals))];
}

