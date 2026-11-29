import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { randomSeed } from '../../shared/random';
import type { GameProps } from '../../shared/types';
import { canFinishHand, collect, draftPass, legalCards, names, newMatch, nextHand, observe, pass, passOffset,
  play, restored, winnerOf, type Level, type Match } from './rules';
import type { Decision } from './bot.worker';
import { flyToSeat } from './motion';
import { tableSound } from './sound';
import { HeartsTable, seatKeys } from './Table';

const fresh = (level: Level) =>
  newMatch(randomSeed(), randomSeed(), randomSeed(), level);
const trickNumber = (m: Match) => Math.min(13, m.history.length + 1);
const summary = (m: Match) =>
  m.phase === 'over'
    ? 'Match finished · ' + m.scores[0] + ' points'
    : 'Hand ' +
      m.hand +
      ' · ' +
      (m.phase === 'passing'
        ? 'Passing cards'
        : m.phase === 'hand'
          ? 'Hand complete'
          : 'Trick ' + trickNumber(m));
export default function Hearts({ save, onSave, settings, sound }: GameProps) {
  const [position, setPosition] = useState<Match>(() =>
    restored(save) ? save : fresh('Standard'),
  );
  const [sending, setSending] = useState<{ match: Match; height: number } | null>(null);
  const match = sending?.match ?? position;
  const [systemStill, setSystemStill] = useState(() =>
    matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  const [paused, setPaused] = useState(false);
  const [error, setError] = useState('');
  const [finishing, setFinishing] = useState(false);
  const tableSpeed = finishing ? 'fast' : settings.speed;
  const moving =
    tableSpeed !== 'instant' && !settings.reducedMotion && !systemStill;
  const state = useRef(position),
    surface = useRef<HTMLDivElement>(null),
    worker = useRef<Worker>(),
    serial = useRef(0);
  function apply(next: Match) {
    if (next === state.current) return;
    const old = state.current;
    state.current = next;
    setPosition(next);
    if (next.runId !== old.runId) setSending(null);
    if (
      next.runId !== old.runId ||
      next.phase === 'hand' ||
      next.phase === 'over'
    )
      setFinishing(false);
    if (next.phase === 'over' && old.phase !== 'over') {
      const won = winnerOf(next.scores) === 0;
      onSave(next, summary(next), {
        won,
        mode: next.level,
        value: next.scores[0],
        label:
          (won ? 'Match won' : 'Match finished') +
          ' · ' +
          next.scores[0] +
          ' points',
      });
      sound(won ? 'win' : 'good');
    } else {
      onSave(next, summary(next));
      const cue = tableSound(old, next);
      if (cue) sound(cue);
    }
  }
  useLayoutEffect(() => {
    if (!restored(save)) onSave(state.current, summary(state.current));
    return () => worker.current?.terminate();
  }, []);
  useEffect(() => {
    const preference = matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setSystemStill(preference.matches);
    preference.addEventListener('change', update);
    update();
    return () => preference.removeEventListener('change', update);
  }, []);
  useLayoutEffect(() => {
    if (!sending) return;
    const fast = tableSpeed === 'fast';
    const flights = moving
      ? flyToSeat(
          surface.current,
          seatKeys[passOffset(sending.match.hand)],
          'pass',
          fast ? 280 : 540,
          fast ? 38 : 70,
        )
      : [];
    let live = true;
    void Promise.allSettled(flights.map((flight) => flight.finished)).then(() => {
      if (live) setSending(null);
    });
    return () => {
      live = false;
      flights.forEach((flight) => flight.cancel());
    };
  }, [sending, moving, tableSpeed]);
  useLayoutEffect(() => {
    const m = position,
      instant = tableSpeed === 'instant',
      fast = tableSpeed === 'fast';
    const speed = (slow: number, quick: number) =>
      instant ? 0 : fast ? quick : slow;
    if (paused || (sending && m.phase !== 'passing')) return;
    if (m.phase === 'trick') {
      let live = true;
      let flights: Animation[] = [];
      const timer = window.setTimeout(() => {
        if (state.current !== m) return;
        if (moving) {
          flights = flyToSeat(
            surface.current,
            seatKeys[m.turn],
            'collect',
            speed(330, 180),
            speed(20, 12),
          );
        }
        void Promise.allSettled(flights.map((flight) => flight.finished)).then(() => {
          if (live && state.current === m) apply(collect(m));
        });
      }, speed(750, 310));
      return () => {
        live = false;
        clearTimeout(timer);
        flights.forEach((flight) => flight.cancel());
      };
    }
    let seat = -1;
    if (m.phase === 'passing' && m.passReady[0])
      seat = m.passReady.findIndex((r) => !r);
    if (m.phase === 'play' && (m.turn !== 0 || finishing)) seat = m.turn;
    if (seat < 0) return;
    const action = m.phase === 'passing' ? 'pass' : 'play';
    const seed = [
      m.aiSeed,
      m.hand,
      seat,
      action,
      m.history.length,
      m.trick.length,
    ].join('/');
    const request: Decision = {
      id: ++serial.current,
      observation: observe(m, seat),
      level: m.level,
      seed,
      action,
    };
    let alive = true,
      delay = 0,
      delayedChoice: number | number[] | undefined,
      ready = false;
    const finish = (choice: number | number[]) => {
      if (!alive || state.current !== m) return;
      if (!ready) {
        delayedChoice = choice;
        return;
      }
      apply(
        Array.isArray(choice) ? pass(m, seat, choice) : play(m, seat, choice),
      );
    };
    const fallback = async () => {
      const strategy = await import('./strategy');
      if (!alive || state.current !== m) return;
      setError('Using the local opponent while the worker is unavailable.');
      finish(
        action === 'pass'
          ? strategy.passChoice(request.observation, m.level, seed)
          : strategy.playChoice(request.observation, m.level, seed),
      );
    };
    delay = window.setTimeout(
      () => {
        ready = true;
        if (delayedChoice !== undefined) finish(delayedChoice);
      },
      action === 'pass' ? speed(115, 35) : speed(420, 120),
    );
    const receive = (
      event: MessageEvent<{ id: number; choice: number | number[] }>,
    ) => {
      if (event.data.id === request.id) finish(event.data.choice);
    };
    const failed = () => {
      worker.current?.terminate();
      worker.current = undefined;
      if (alive) void fallback();
    };
    try {
      worker.current ??= new Worker(
        new URL('./bot.worker.ts', import.meta.url),
        { type: 'module' },
      );
      worker.current.addEventListener('message', receive);
      worker.current.addEventListener('error', failed);
      worker.current.postMessage(request);
    } catch {
      failed();
    }
    return () => {
      alive = false;
      clearTimeout(delay);
      worker.current?.removeEventListener('message', receive);
      worker.current?.removeEventListener('error', failed);
    };
  }, [position, tableSpeed, paused, finishing, moving, sending]);
  const view = observe(match, 0);
  const receivedFrom = (4 - passOffset(match.hand)) % 4;
  return <HeartsTable match={{
    ...view, runId: match.runId, names, phase: match.phase, turn: match.turn, passReady: match.passReady,
    level: match.level, received: match.phase === 'passing' ? [] : match.passes[receivedFrom],
    legal: match.turn === 0 && match.phase === 'play' ? legalCards(view.hand, match.trick, !match.history.length, match.broken) : [],
    canFinish: canFinishHand(match), finishing: [finishing, false, false, false],
  }} humans={1} settings={settings} surface={surface} sending={sending} draft={match.draft}
    onPause={setPaused} onFinish={() => { if (canFinishHand(state.current)) setFinishing(true); }}
    onDraft={card => apply(draftPass(state.current,card))} onPlay={card => apply(play(state.current,0,card))}
    onPass={height => {
      if (state.current !== match) return;
      const next = pass(match,0,match.draft);
      if (next === match) return;
      if (moving) setSending({match,height});
      apply(next);
    }}
    onNext={() => apply(nextHand(state.current))} onReset={level => { apply(fresh(level)); setError(''); }}
    notice={error && <p role="status">{error}</p>}/>;
}
