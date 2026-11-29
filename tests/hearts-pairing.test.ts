import {expect, it} from 'vitest';
import {collect,newMatch,observe,pass,play,type Level} from '../src/games/hearts/rules';
import {passChoice,playChoice} from '../src/games/hearts/strategy';

it('compares three difficulty levels on fixed paired deals with rotated seats',()=>{
  const lineup:Level[]=['Easy','Standard','Hard','Standard'];
  const totals:Record<Level,{points:number;hands:number}>={Easy:{points:0,hands:0},Standard:{points:0,hands:0},Hard:{points:0,hands:0}};
  for(let deal=0;deal<16;deal++)for(let rotation=0;rotation<4;rotation++){
    const seats=lineup.map((_,s)=>lineup[(s+rotation)%4]);
    let m=newMatch('paired/'+deal,'independent/'+deal,'paired');
    for(let s=0;s<4;s++)m=pass(m,s,passChoice(observe(m,s),seats[s],m.aiSeed+'/pass/'+s));
    for(let i=0;i<52;i++){
      const seat=m.turn,choice=playChoice(observe(m,seat),seats[seat],m.aiSeed+'/play/'+i);
      const next=play(m,seat,choice);expect(next).not.toBe(m);m=next.phase==='trick'?collect(next):next;
    }
    expect(m.phase).toBe('hand');
    seats.forEach((level,s)=>{totals[level].points+=m.scores[s];totals[level].hands++});
  }
  console.info('Hearts paired scores (lower is better)',totals);
  expect(totals.Hard.hands).toBe(64);
});

