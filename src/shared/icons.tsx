const shapes:Record<string,string>={
  grid:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  stats:'M4 20V11h4v9 M10 20V4h4v16 M16 20v-7h4v7',
  sets:'M3 6h7m4 0h7 M3 12h12m4 0h2 M3 18h3m4 0h11 M10 3v6m5 0v6M6 15v6',
  sound:'M3 9h4l5-4v14l-5-4H3z M16 8q4 4 0 8m3-11q7 7 0 14',
  mute:'M3 9h4l5-4v14l-5-4H3z M16 9l6 6m0-6-6 6',
  spark:'m12 2 2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5z',
  check:'m3 12 6 6L21 6', info:'M12 10v7m0-11v1 M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',
  trophy:'M7 3h10v5q0 6-5 6T7 8z M7 5H3v2q0 4 5 4m9-6h4v2q0 4-5 4m-4 3v5m-4 2h8',
  calendar:'M4 6h16v15H4z M4 10h16M8 3v5m8-5v5',play:'m7 3 14 9-14 9z',
  refresh:'M20 4v6h-6 M19.6 9a8 8 0 1 0 .1 5.8',
  expand:'M8 3H3v5 M16 3h5v5 M21 16v5h-5 M8 21H3v-5',
  contract:'M3 8h5V3 M21 8h-5V3 M16 21v-5h5 M8 21v-5H3',
  back:'m15 5-7 7 7 7', flag:'M5 21V3q4-3 7 0t7 0v10q-4 3-7 0t-7 0',
  download:'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',clock:'M12 7v6l4 2 M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0'
};
export function Icon({name,size=20}:{name:string;size?:number}){return <svg aria-hidden="true" viewBox="0 0 24 24" width={size} height={size} fill={name==='play'?'currentColor':'none'} stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d={shapes[name]}/></svg>}
