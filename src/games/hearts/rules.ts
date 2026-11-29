import {deck, rankOf, suitOf} from '../../shared/cards';
import {shuffled} from '../../shared/random';

export type Level = 'Easy' | 'Standard' | 'Hard';
export type Phase = 'passing' | 'play' | 'trick' | 'hand' | 'over';
export interface Play {seat:number;card:number}
export interface Trick {plays:Play[];winner:number;points:number}
export interface Match {
  version:1;runId:string;dealSeed:string;aiSeed:string;level:Level;hand:number;
  phase:Phase;turn:number;hands:number[][];scores:number[];points:number[];
  trick:Play[];history:Trick[];broken:boolean;passes:number[][];passReady:boolean[];draft:number[];
}
export interface Observation {
  seat:number;hand:number[];handNumber:number;sizes:number[];scores:number[];points:number[];
  trick:Play[];history:Trick[];broken:boolean;sent:number[];recipient:number;
}
export const levels:Level[] = ['Easy','Standard','Hard'];
export const names = ['You','Wren','Jules','Mira'];
export const directions = ['left','right','across','hold'] as const;
export const passOffset = (hand:number) => [1,3,2,0][(hand-1)%4];
export const valueOf = (card:number) => rankOf(card) === 1 ? 14 : rankOf(card);
export const twoOfClubs = 1;
export const queenOfSpades = 37;
export const penalties = (card:number) => suitOf(card)===3 ? 1 : card===queenOfSpades ? 13 : 0;
export const sorted = (cards:number[]) => [...cards].sort((a,b)=>suitOf(a)-suitOf(b)||valueOf(a)-valueOf(b));

function deal(match:Match, hand:number):Match {
  const pack = shuffled(deck, 'hearts/deal/v1/'+match.dealSeed+'/'+hand);
  const hands = Array.from({length:4},(_,s)=>sorted(pack.slice(s*13,s*13+13)));
  const turn = hands.findIndex(cards=>cards.includes(twoOfClubs));
  return {...match,hand,hands,turn,phase:passOffset(hand)?'passing':'play',broken:false,
    points:[0,0,0,0],trick:[],history:[],passes:[[],[],[],[]],passReady:[false,false,false,false],draft:[]};
}
export function newMatch(dealSeed:string,aiSeed:string,runId:string,level:Level='Standard'):Match {
  const first:Match = {version:1,runId,dealSeed,aiSeed,level,hand:1,phase:'passing',turn:0,
    hands:[],scores:[0,0,0,0],points:[],trick:[],history:[],broken:false,passes:[],passReady:[],draft:[]};
  return deal(first,1);
}
export function draftPass(m:Match,card:number):Match {
  if(m.phase!=='passing'||m.passReady[0]||!m.hands[0].includes(card))return m;
  if(m.draft.includes(card))return {...m,draft:m.draft.filter(c=>c!==card)};
  return m.draft.length<3 ? {...m,draft:[...m.draft,card]} : m;
}
export function pass(m:Match,seat:number,cards:number[]):Match {
  if(m.phase!=='passing'||!m.hands[seat]||m.passReady[seat]||cards.length!==3||
    new Set(cards).size!==3||!cards.every(c=>m.hands[seat].includes(c)))return m;
  const passes = m.passes.map((group,i)=>i===seat?[...cards]:group);
  const passReady = m.passReady.map((ready,i)=>i===seat||ready);
  if(!passReady.every(Boolean))return {...m,passes,passReady};
  const offset = passOffset(m.hand);
  const hands = m.hands.map((hand,i)=>sorted([...hand.filter(c=>!passes[i].includes(c)),...passes[(i+4-offset)%4]]));
  return {...m,phase:'play',hands,turn:hands.findIndex(h=>h.includes(twoOfClubs)),passes,passReady,draft:[]};
}
export function legalCards(hand:readonly number[],trick:readonly Play[],first:boolean,broken:boolean):number[] {
  if(!trick.length) {
    if(first)return hand.includes(twoOfClubs)?[twoOfClubs]:[];
    const nonHearts=hand.filter(c=>suitOf(c)!==3);
    return !broken&&nonHearts.length?nonHearts:[...hand];
  }
  const following = hand.filter(c=>suitOf(c)===suitOf(trick[0].card));
  if(following.length)return following;
  if(first){const clean=hand.filter(c=>penalties(c)===0);if(clean.length)return clean}
  return [...hand];
}
export function winningPlay(trick:readonly Play[]):Play {
  return trick.reduce((best,p)=>suitOf(p.card)===suitOf(trick[0].card)&&valueOf(p.card)>valueOf(best.card)?p:best);
}
export function play(m:Match,seat:number,card:number):Match {
  if(m.phase!=='play'||seat!==m.turn||!legalCards(m.hands[seat],m.trick,m.history.length===0,m.broken).includes(card))return m;
  const trick=[...m.trick,{seat,card}];
  return {...m,trick,broken:m.broken||suitOf(card)===3,
    hands:m.hands.map((h,i)=>i===seat?h.filter(c=>c!==card):h),
    phase:trick.length===4?'trick':'play',turn:trick.length===4?winningPlay(trick).seat:(seat+1)%4};
}
export function canFinishHand(m: Match): boolean {
  if (m.phase !== 'play' && m.phase !== 'trick') return false;
  if (m.phase === 'trick' && m.history.length === 12) return false;
  const captured = m.points.reduce((sum, points) => sum + points, 0);
  const assigned = m.phase === 'trick'
    ? m.trick.reduce((sum, p) => sum + penalties(p.card), 0)
    : 0;
  return captured + assigned === 26;
}
export function scoreHand(points:number[]):number[] {
  const shooter=points.indexOf(26);
  return shooter<0?[...points]:points.map((_,i)=>i===shooter?0:26);
}
export function winnerOf(scores:number[]):number|null {
  const bottom=Math.min(...scores);
  return Math.max(...scores)>=100&&scores.filter(s=>s===bottom).length===1?scores.indexOf(bottom):null;
}
export function collect(m:Match):Match {
  if(m.phase!=='trick')return m;
  const winner=winningPlay(m.trick).seat, taken=m.trick.reduce((sum,p)=>sum+penalties(p.card),0);
  const points=m.points.map((v,i)=>v+(i===winner?taken:0));
  const history=[...m.history,{plays:m.trick,winner,points:taken}];
  const done=history.length===13;
  const scores=done?scoreHand(points).map((v,i)=>v+m.scores[i]):m.scores;
  return {...m,scores,points,history,turn:winner,trick:[],phase:done?(winnerOf(scores)===null?'hand':'over'):'play'};
}
export const nextHand = (m:Match) => m.phase==='hand'?deal(m,m.hand+1):m;
export function observe(m:Match,seat:number):Observation {
  return {seat,hand:[...m.hands[seat]],handNumber:m.hand,sizes:m.hands.map(h=>h.length),scores:[...m.scores],
    points:[...m.points],trick:m.trick.map(p=>({...p})),history:m.history.map(t=>({...t,plays:t.plays.map(p=>({...p}))})),
    broken:m.broken,sent:[...m.passes[seat]],recipient:(seat+passOffset(m.hand))%4};
}
const seatNumber=(value:unknown)=>Number.isInteger(value)&&Number(value)>=0&&Number(value)<4;
const cardNumber=(value:unknown)=>Number.isInteger(value)&&Number(value)>=0&&Number(value)<52;
const cardList=(value:unknown):value is number[]=>Array.isArray(value)&&value.every(cardNumber);
const isPlay=(value:unknown):value is Play=>{
  if(!value||typeof value!=='object')return false;
  const p=value as Play;return seatNumber(p.seat)&&cardNumber(p.card);
};
function validPlays(value:unknown):value is Play[]{
  return Array.isArray(value)&&value.length<=4&&value.every((p,i)=>isPlay(p)&&(!i||p.seat===(value[i-1].seat+1)%4));
}
export function restored(value:unknown):value is Match {
  if(!value||typeof value!=='object')return false;
  const m=value as Match;
  const scores=(v:unknown)=>Array.isArray(v)&&v.length===4&&v.every(n=>Number.isSafeInteger(n)&&n>=0);
  if(m.version!==1||typeof m.runId!=='string'||typeof m.dealSeed!=='string'||typeof m.aiSeed!=='string'||
    !levels.includes(m.level)||!Number.isSafeInteger(m.hand)||m.hand<1||!['passing','play','trick','hand','over'].includes(m.phase)||
    !seatNumber(m.turn)||typeof m.broken!=='boolean'||!Array.isArray(m.hands)||m.hands.length!==4||!m.hands.every(cardList)||
    !scores(m.points)||!scores(m.scores)||!validPlays(m.trick)||!Array.isArray(m.history)||m.history.length>13||
    !cardList(m.draft)||m.draft.length>3||!Array.isArray(m.passReady)||m.passReady.length!==4||!m.passReady.every(b=>typeof b==='boolean')||
    !Array.isArray(m.passes)||m.passes.length!==4||!m.passes.every((p,i)=>cardList(p)&&p.length===(m.passReady[i]?3:0)))return false;
  const points=[0,0,0,0],played:Play[]=[];
  for(const t of m.history){
    if(!t||!validPlays(t.plays)||t.plays.length!==4||winningPlay(t.plays).seat!==t.winner)return false;
    const total=t.plays.reduce((n,p)=>n+penalties(p.card),0);
    if(total!==t.points)return false;
    points[t.winner]+=total;played.push(...t.plays);
  }
  if(!points.every((n,i)=>n===m.points[i]))return false;
  played.push(...m.trick);
  const cards=[...m.hands.flat(),...played.map(p=>p.card)];
  if(cards.length!==52||new Set(cards).size!==52||m.broken!==played.some(p=>suitOf(p.card)===3))return false;
  if(!m.hands.every((h,i)=>h.length+played.filter(p=>p.seat===i).length===13))return false;
  if(m.phase==='passing')return passOffset(m.hand)!==0&&!m.passReady.every(Boolean)&&played.length===0&&
    new Set(m.draft).size===m.draft.length&&m.draft.every(c=>m.hands[0].includes(c))&&
    m.passes.every((p,i)=>new Set(p).size===p.length&&p.every(c=>m.hands[i].includes(c)));
  if(m.draft.length||m.passReady.some(ready=>ready!==(passOffset(m.hand)!==0)))return false;
  if(m.phase==='hand'||m.phase==='over')return m.history.length===13&&m.trick.length===0&&
    (m.phase==='over')===(winnerOf(m.scores)!==null);
  if(m.history.length>=13)return false;
  if(m.phase==='trick')return m.trick.length===4&&winningPlay(m.trick).seat===m.turn;
  const lead=m.history.at(-1)?.winner??m.hands.findIndex(h=>h.includes(twoOfClubs));
  return m.trick.length<4&&m.turn===(m.trick.length?(m.trick.at(-1)!.seat+1)%4:lead);
}
