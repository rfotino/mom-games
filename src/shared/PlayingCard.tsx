import {isRed, rankLabel, rankOf, suitOf, symbols} from './cards';
import './playing-card.css';

type PipRow = [height: number, count: 1 | 2];

const pipRows: Record<number, PipRow[]> = {
  1: [[50, 1]],
  2: [[11, 1], [89, 1]],
  3: [[11, 1], [50, 1], [89, 1]],
  4: [[11, 2], [89, 2]],
  5: [[11, 2], [50, 1], [89, 2]],
  6: [[11, 2], [50, 2], [89, 2]],
  7: [[11, 2], [30.5, 1], [50, 2], [89, 2]],
  8: [[11, 2], [30.5, 1], [50, 2], [69.5, 1], [89, 2]],
  9: [[11, 2], [37, 2], [50, 1], [63, 2], [89, 2]],
  10: [[11, 2], [24, 1], [37, 2], [63, 2], [76, 1], [89, 2]],
};

const pipShapes = [
  'M-1.8 3.2C-7.8 8.2-12.2 .7-7.8-2.1c1.5-1 3.1-.9 4.4-.2C-8-7.4-4.2-10 0-10s8 3.3 3.4 7.7c1.3-.7 3.1-.8 4.4.2 4.6 3-.1 10.4-6 5.3.3 2.2 1.3 4.2 3.2 6.3H-5c1.9-2.1 2.9-4.1 3.2-6.3Z',
  'M0-10 8.3 0 0 10-8.3 0Z',
  'M0-10C-2.8-6.3-9.2-2.2-9.2 2c0 4.2 4.6 6.2 7.7 2.2-.2 1.9-1.1 3.8-3.2 5.8h9.4C2.6 8 1.7 6.1 1.5 4.2 4.6 8.2 9.2 6.2 9.2 2 9.2-2.2 2.8-6.3 0-10Z',
  'M0 9.7C-2.1 6.8-9.4 1.5-9.4-4c0-5.7 6.6-7.2 9.4-2.4C2.8-11.2 9.4-9.7 9.4-4 9.4 1.5 2.1 6.8 0 9.7Z',
];

function Pips({ rank, suit }: { rank: number; suit: number }) {
  const scale = rank === 1 ? 2.25 : 1;
  return <svg class="pc-pips" viewBox="0 0 64 100" aria-hidden="true">
    {pipRows[rank].map(([y, count]) => (count === 1 ? [32] : [14, 50]).map(x =>
      <path key={x + '/' + y} d={pipShapes[suit]}
        transform={'translate(' + x + ' ' + y + ') rotate(' + (y > 50 ? 180 : 0) + ') scale(' + scale + ')'}/>
    ))}
  </svg>;
}
function Court({rank, symbol}:{rank:number;symbol:string}) {
  const crown = rank === 13 ? 'M22 21l-4-13 9 5 6-9 6 9 10-5-5 13z'
    : rank === 12 ? 'M23 20l-2-9 7 3 5-8 5 8 7-3-2 9z'
    : 'M20 19q7-15 20-9l7 5-14-1-4 6z';
  return <svg class="pc-court" viewBox="0 0 64 86" aria-hidden="true">
    <path d="M32 2 59 20v46L32 84 5 66V20z" fill="none" stroke="currentColor" stroke-width=".8"/>
    <path d="M8 64q3-14 16-20l8 5 10-4 12 9 2 11-24 15z" fill="currentColor"/>
    <path d="M17 60l9-9 8 14 9-13 5 4-14 19z" fill="#ddb56b"/>
    <path d="M23 19h20l-1 8 4 9-6 1-2 9-5 5-9-8-4-13z" fill="#edcc9f" stroke="#39362c" stroke-width="1.2"/>
    <path d="M22 20q-7 6-4 18l-4 6 13-1-1-15 7-8z" fill="#534339"/>
    <path d="M36 26l5 1-4 2m1 11 4-1" fill="none" stroke="#39362c" stroke-width="1.4"/>
    {rank===13&&<path d="M27 34l6 5 6-3 3 2-4 8-7 4-5-8z" fill="#534339"/>}
    {rank===12&&<circle cx="28" cy="35" r="2.1" fill="#c99c46"/>}
    <path d={crown} fill="#dab25d" stroke="#635033" stroke-width="1.3"/>
    <path d="M21 21h23" stroke="#635033" stroke-width="2.4"/>
    <text x="13" y="66" font-size="12" fill="#fff7dc">{symbol}</text>
  </svg>;
}
export function CardFace({card}:{card:number}) {
  const rank = rankOf(card), suit = suitOf(card), symbol = symbols[suit];
  const index = <><b>{rankLabel(card)}</b><i>{symbol}</i></>;
  return <span class={'pc-face' + (isRed(card)?' pc-red':'')} data-suit={symbol} aria-hidden="true">
    <span class="pc-index">{index}</span>
    {rank > 10 ? <Court rank={rank} symbol={symbol}/> : <Pips rank={rank} suit={suit}/>}
    <span class="pc-index pc-bottom">{index}</span>
  </span>;
}
export function CardBack() {
  return <span class="pc-back" aria-hidden="true"><span>✧</span></span>;
}
