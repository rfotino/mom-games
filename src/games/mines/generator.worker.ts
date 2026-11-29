import {certified,layout,type Config} from './rules';
self.onmessage=({data}:{data:{config:Config;seed:string;opening:number;batch:number}})=>{
  for(let i=0;i<80;i++){const cells=layout(data.config,data.seed,data.opening,data.batch*80+i);if(certified(data.config,cells,data.opening)){self.postMessage(cells);return}}
  self.postMessage(null);
};
