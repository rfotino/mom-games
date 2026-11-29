import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { randomSeed } from '../../shared/random';
import type { GameProps } from '../../shared/types';
import { bid, collect, newMatch, nextHand, observe, play, restored, winnerOf, type Match } from './rules';
import { bidChoice, playChoice } from './strategy';
import { SpadesTable } from './Table';

const fresh = () => newMatch(randomSeed(), randomSeed());
const names = ['You', 'Wren', 'Jules', 'Mira'];

function summary(m: Match) {
  return m.phase === 'over' ? 'Match complete · ' + m.scores[0] + ' points'
    : 'Hand ' + m.handNumber + ' · ' + (m.phase === 'bidding' ? 'Bidding' : m.phase === 'hand'
      ? 'Hand complete' : 'Trick ' + Math.min(13, m.history.length + 1));
}

export default function Spades({save, onSave, settings, sound}: GameProps) {
  const [match, setMatch] = useState<Match>(() => restored(save) ? save : fresh());
  const [paused, setPaused] = useState(false);
  const current = useRef(match);

  function apply(next: Match) {
    const previous = current.current;
    if (next === previous) return;
    current.current = next;
    setMatch(next);
    const finished = next.phase === 'over' && previous.phase !== 'over';
    const won = finished && winnerOf(next.scores) === 0;
    onSave(next, summary(next), finished ? {won, value:next.scores[0], mode:'Partnership',
      label:(won ? 'Match won' : 'Match finished') + ' · ' + next.scores[0] + ' points'} : undefined);
  }

  useLayoutEffect(() => {
    if (!restored(save)) onSave(current.current, summary(current.current));
  }, []);

  useEffect(() => {
    const gathering = match.phase === 'trick';
    const botTurn = (match.phase === 'bidding' || match.phase === 'play') && match.turn !== 0;
    if (paused || (!gathering && !botTurn)) return;
    const delay = settings.speed === 'instant' ? 0 : settings.speed === 'fast'
      ? gathering ? 360 : 190 : gathering ? 820 : 620;
    const timer = window.setTimeout(() => {
      if (current.current !== match) return;
      if (gathering) { apply(collect(match)); return; }
      const observation = observe(match, match.turn);
      apply(match.phase === 'bidding' ? bid(match, match.turn, bidChoice(observation))
        : play(match, match.turn, playChoice(observation)));
    }, delay);
    return () => clearTimeout(timer);
  }, [match, paused, settings.speed]);

  return <SpadesTable game={{...observe(match, 0), names, humanSeats:[0]}} settings={settings} sound={sound}
    onPause={setPaused} onBid={n => apply(bid(current.current, 0, n))}
    onPlay={card => apply(play(current.current, 0, card))} onNext={() => apply(nextHand(current.current))}
    onReset={() => apply(fresh())}/>;
}
