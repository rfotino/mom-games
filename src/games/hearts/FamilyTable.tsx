import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { Cue, GameProps, Settings } from '../../shared/types';
import { flyToSeat } from './motion';
import { queenOfSpades, winnerOf } from './rules';
import type { HeartsRoomAction, HeartsRoomGame } from './room-types';
import { HeartsTable, seatKeys } from './Table';

interface Props {
  game: HeartsRoomGame;
  humans: number;
  isHost: boolean;
  move: (action: HeartsRoomAction) => void;
  blocked: boolean;
  settings: Settings;
  sound: GameProps['sound'];
  notice: ComponentChildren;
  roomTools: ComponentChildren;
}

type Flight =
  | {kind:'pass'; view:HeartsRoomGame; cards:number[]; height:number}
  | {kind:'collect'; view:HeartsRoomGame; delay:number};

function loadDraft(key: string, hand: number[]): number[] {
  try {
    const cards: unknown = JSON.parse(sessionStorage.getItem(key) || '[]');
    if (Array.isArray(cards) && cards.length <= 3 && new Set(cards).size === cards.length &&
      cards.every(card => hand.includes(card))) return cards;
  } catch {}
  return [];
}

function changeSound(old: HeartsRoomGame, next: HeartsRoomGame): Cue | undefined {
  if (old.runId !== next.runId || old.handNumber !== next.handNumber) return 'draw';
  if (old.phase !== 'over' && next.phase === 'over') return winnerOf(next.scores) === next.seat ? 'win' : 'good';
  if (!old.passReady[next.seat] && next.passReady[next.seat]) return 'draw';
  const played = next.history.slice(old.history.length).flatMap(trick => trick.plays).concat(next.trick)
    .slice(old.trick.length);
  if (played.some(p => p.card === queenOfSpades)) return 'queen';
  if (!old.broken && next.broken) return 'hearts';
  if (next.history.length > old.history.length) return 'trick';
  if (played.length) return 'card';
}

function FamilyHand({game,humans,isHost,move,blocked,settings,sound,notice,roomTools}: Props) {
  const surface = useRef<HTMLDivElement>(null);
  const previous = useRef(game);
  const barHeight = useRef(0);
  const draftKey = 'parlor.hearts.family.pass.' + game.runId + '.' + game.seat;
  const [draft,setDraft] = useState(() => game.phase === 'passing' && !game.passReady[game.seat]
    ? loadDraft(draftKey + '.' + game.handNumber, game.hand) : []);
  const [flight,setFlight] = useState<Flight | null>(null);
  const fast = game.finishing[game.seat] || settings.speed === 'fast';
  const moving = settings.speed !== 'instant' && !settings.reducedMotion && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  const selfReady = game.passReady[game.seat];

  useLayoutEffect(() => {
    const old = previous.current;
    previous.current = game;
    if (old === game) return;
    if (old.handNumber !== game.handNumber) {
      setDraft([]);
      setFlight(null);
    }
    if (document.hidden) { setFlight(null); return; }
    const cue = changeSound(old, game);
    if (cue) sound(cue);
    if (!moving || old.handNumber !== game.handNumber) return;
    if (old.phase === 'passing' && !old.passReady[game.seat] && selfReady) {
      const cards = draft.length === 3 && draft.every(card => game.sent.includes(card)) ? draft : game.sent;
      setFlight({kind:'pass',view:old,cards,height:barHeight.current});
    } else if (game.history.length === old.history.length + 1) {
      const completed = game.history[old.history.length];
      const view = {...old, phase:'trick' as const, trick:completed.plays, turn:completed.winner,
        hand:old.hand.filter(card => !completed.plays.some(p => p.seat === game.seat && p.card === card)),
        broken:game.broken, legal:[], canFinish:false};
      setFlight({kind:'collect',view,delay:old.phase === 'trick' ? 30 : fast ? 130 : 340});
    }
  }, [game,fast,moving,selfReady,sound,draft]);

  useLayoutEffect(() => {
    if (!flight) return;
    if (!moving) { setFlight(null); return; }
    let live = true;
    let animations: Animation[] = [];
    const target = flight.kind === 'pass' ? flight.view.recipient : flight.view.turn;
    const offset = (target - flight.view.seat + 4) % 4;
    const timer = window.setTimeout(() => {
      animations = flight.kind === 'pass'
        ? flyToSeat(surface.current,seatKeys[offset],'pass',fast ? 280 : 540,fast ? 38 : 70)
        : flyToSeat(surface.current,seatKeys[offset],'collect',fast ? 180 : 330,fast ? 12 : 20);
      void Promise.allSettled(animations.map(a => a.finished)).then(() => {
        if (live) setFlight(null);
      });
    }, flight.kind === 'collect' ? flight.delay : 0);
    return () => {
      live = false;
      clearTimeout(timer);
      animations.forEach(a => a.cancel());
    };
  }, [flight,moving,fast]);

  useLayoutEffect(() => {
    if (game.phase !== 'passing' || selfReady) {
      try { sessionStorage.removeItem(draftKey + '.' + game.handNumber); } catch {}
      if (draft.length) setDraft([]);
    }
  }, [draftKey,game.handNumber,game.phase,selfReady,draft.length]);

  function select(card: number) {
    if (blocked || flight || game.phase !== 'passing' || selfReady || !game.hand.includes(card)) return;
    const selected = draft.includes(card);
    if (!selected && draft.length === 3) return;
    const cards = selected ? draft.filter(c => c !== card) : [...draft,card];
    setDraft(cards);
    try { sessionStorage.setItem(draftKey + '.' + game.handNumber, JSON.stringify(cards)); } catch {}
    sound('card');
  }

  return <HeartsTable family match={flight?.view ?? game} humans={humans} surface={surface} settings={settings}
    sending={flight?.kind === 'pass' ? flight : null} draft={flight?.kind === 'pass' ? flight.cards : draft}
    blocked={blocked || !!flight} notice={notice} roomTools={roomTools}
    onDraft={select} onPass={height => {barHeight.current = height; move({type:'pass',cards:draft});}}
    onPlay={card => move({type:'play',card})} onNext={() => move({type:'next'})}
    onReset={isHost ? () => move({type:'rematch'}) : undefined} onFinish={() => move({type:'finish'})}/>;
}

export function HeartsFamilyTable(props: Props) {
  return <FamilyHand key={props.game.runId + '/' + props.game.seat} {...props}/>;
}
