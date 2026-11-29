import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { randomSeed } from '../../shared/random';
import type { GameProps } from '../../shared/types';
import { act, newMatch, nextRound, observe, restored, winners, type Action, type Match } from './rules';
import { botMove } from './strategy';
import { ColumnsTable, standing } from './Table';

const names = ['You', 'Wren', 'Jules', 'Mira'];

function summary(match: Match) {
  if (match.phase === 'over') return standing(match.scores,0,names) + ' · ' + match.scores[0] + ' points';
  return 'Round ' + match.round + ' · ' + (match.phase === 'roundOver' ? 'Round complete' : match.scores[0] + ' match points');
}

export default function LowColumns({save,onSave,settings,sound}: GameProps) {
  const [match,setMatch] = useState<Match>(()=>restored(save) ? save : newMatch(randomSeed(), randomSeed()));
  const current = useRef(match);
  const [paused, setPaused] = useState(false);
  const [visible,setVisible] = useState(!document.hidden);
  const view = {...observe(match,0), revision:match.revision, history:match.history, last:match.last};
  const ended = match.phase === 'roundOver' || match.phase === 'over';
  function apply(next: Match) {
    const old = current.current;
    if (old === next) return;
    current.current = next;
    setMatch(next);
    const finished = next.phase === 'over' && old.phase !== 'over';
    const won = finished && winners(next).includes(0);
    onSave(next,summary(next),finished ? {won, label:summary(next), value:next.scores[0], mode:'Classic'} : undefined);
    const e = next.last;
    if (finished && won) sound('win');
    else if (next.phase === 'roundOver' || next.phase === 'over' || e.cleared.length) sound('good');
    else if (e.type === 'deal') sound('shuffle');
    else if (e.type === 'take' || e.type === 'draw') sound('draw');
    else sound('card');
  }

  function move(action: Action) {
    if (current.current === match && !paused) apply(act(match,0,action));
  }

  useLayoutEffect(()=>{
    if (!restored(save)) onSave(match,summary(match));
  },[]);
  useEffect(()=>{
    const change = () => setVisible(!document.hidden);
    document.addEventListener('visibilitychange',change);
    return () => document.removeEventListener('visibilitychange',change);
  },[]);
  useEffect(()=>{
    if (match.phase !== 'opening' || paused || !visible) return;
    const delay = settings.speed === 'instant' ? 0 : settings.speed === 'fast' ? 160 : 320;
    function reveal() {
      let next = current.current;
      if (document.hidden || next.phase !== 'opening' || next.runId !== match.runId || next.round !== match.round) return;
      for (let seat = 1; seat < next.grids.length; seat++) {
        const shown = next.grids[seat].filter(cell => cell?.up).length;
        if (shown >= 2) continue;
        const choice = botMove(observe(next,seat), [next.runId, next.round, 'opening', seat, shown].join('/'));
        next = act(next,seat,choice);
      }
      apply(next);
    }
    const first = window.setTimeout(reveal,delay);
    const second = window.setTimeout(reveal,delay * 2);
    return () => { clearTimeout(first); clearTimeout(second); };
  },[match.phase,match.runId,match.round,paused,visible,settings.speed]);
  useEffect(()=>{
    if (match.phase === 'opening' || match.turn === 0 || ended || paused || !visible) return;
    const delay = settings.speed === 'instant' ? 0 : settings.speed === 'fast' ? 195 : match.phase === 'draw' ? 730 : 540;
    const timer = window.setTimeout(()=>{
      if (current.current !== match || document.hidden) return;
      const choice = botMove(observe(match,match.turn),[match.runId,match.revision,match.turn].join('/'));
      apply(act(match,match.turn,choice));
    },delay);
    return () => clearTimeout(timer);
  },[match,ended,paused,visible,settings.speed]);
  return <ColumnsTable match={view} names={names} settings={settings} move={move} onPause={setPaused}
    onNext={()=>apply(nextRound(match))} onReset={()=>apply(newMatch(randomSeed(),randomSeed()))}/>;
}
