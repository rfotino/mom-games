import {passChoice, playChoice} from './strategy';
import type {Level, Observation} from './rules';

export interface Decision {id:number;observation:Observation;level:Level;seed:string;action:'pass'|'play'}
self.onmessage=({data}:{data:Decision})=>{
  const choice=data.action==='pass'?passChoice(data.observation,data.level,data.seed):
    playChoice(data.observation,data.level,data.seed);
  self.postMessage({id:data.id,choice});
};

