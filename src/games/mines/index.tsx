import { FullScreenButton } from '../../shared/FullScreen';
import { NewGameButton } from '../../shared/NewGameButton';
import { GameDialog } from '../../shared/GameDialog';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { RefObject } from 'preact';
import { Icon } from '../../shared/icons';
import { randomSeed } from '../../shared/random';
import type { Cue, GameProps, Result } from '../../shared/types';
import {
  newBoard,
  presets,
  validConfig,
  reveal,
  flag,
  layout,
  restored,
  neighbors,
  type Config,
  type Board,
} from './rules';
import { useFlagHold } from './useFlagHold';
import { squareNames, visibleSquare } from './square';
import { BoardOverview } from './BoardOverview';
import './mines.css';
const fresh = (c: Config) => newBoard(c, randomSeed(), randomSeed());
const time = (ms: number) => {
  const s = Math.floor(ms / 1000);
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
};
function FieldClock({
  base,
  started,
  active,
}: {
  base: number;
  started: RefObject<number>;
  active: boolean;
}) {
  const [, refresh] = useState(0);
  useEffect(() => {
    if (!active) return;
    const tick = window.setInterval(() => {
      if (started.current) refresh((n) => n + 1);
    }, 500);
    return () => clearInterval(tick);
  }, [active, started]);
  const elapsed = time(
    base +
      (started.current ? Math.max(0, performance.now() - started.current) : 0),
  );
  return (
    <span aria-label={'Time ' + elapsed}>
      <Icon name="clock" />
      <b>{elapsed}</b>
    </span>
  );
}
export default function Mines({ save, onSave, sound }: GameProps) {
  const [board, setBoard] = useState<Board>(() =>
    restored(save) ? save : fresh(presets.Beginner),
  );
  const [setup, setSetup] = useState(false),
    [help, setHelp] = useState(false),
    [config, setConfig] = useState({ ...board.config }),
    [tool, setTool] = useState<'reveal' | 'flag'>('reveal'),
    [focus, setFocus] = useState(0),
    [pending, setPending] = useState(false),
    [retry, setRetry] = useState(-1),
    [notice, setNotice] = useState(''),
    [inspect, setInspect] = useState(-1);
  const state = useRef(board),
    work = useRef<Worker>(),
    batch = useRef(0),
    started = useRef(0),
    field = useRef<HTMLDivElement>(null),
    grid = useRef<HTMLDivElement>(null);
  const safeTotal = board.marks.length - board.config.mines;
  const cleared = board.marks.reduce(
    (count, mark, i) => count + Number(mark === 1 && board.cells[i] >= 0),
    0,
  );
  const flags = board.marks.filter((n) => n === 2).length;
  function mark(index: number) {
    if (work.current) return;
    const b = state.current,
      next = flag(b, index);
    if (next === b) return;
    settle(next, 'flag');
    setInspect(-1);
    setNotice(
      (next.marks[index] === 2 ? 'Flag placed' : 'Flag removed') +
        ' · R' +
        (Math.floor(index / b.config.width) + 1) +
        ' C' +
        ((index % b.config.width) + 1),
    );
  }
  const hold = useFlagHold(mark);
  const nearby = inspect >= 0 ? neighbors(inspect, board.config) : [];
  function persist(next: Board, result?: Result) {
    state.current = next;
    setBoard(next);
    onSave(
      next,
      next.phase === 'won'
        ? 'Cleared in ' + time(next.elapsed)
        : next.phase === 'lost'
          ? 'Minefield finished'
          : next.config.preset +
            ' · ' +
            next.marks.filter((n) => n === 1).length +
            ' cleared',
      result,
    );
  }
  function settle(next: Board, cue: Cue = 'reveal') {
    const before = state.current;
    if (next === before) return;
    if (started.current)
      next = {
        ...next,
        elapsed:
          next.elapsed + Math.max(0, performance.now() - started.current),
      };
    started.current =
      next.phase === 'playing' && !document.hidden ? performance.now() : 0;
    const ended = next.phase === 'won' || next.phase === 'lost';
    const result = ended
      ? {
          won: next.phase === 'won',
          mode:
            next.config.preset +
            ' · ' +
            next.config.mode +
            (next.config.preset === 'Custom'
              ? ' ' +
                next.config.width +
                '×' +
                next.config.height +
                ' / ' +
                next.config.mines +
                ' mines'
              : ''),
          value: Math.floor(next.elapsed / 1000),
          label:
            next.phase === 'won'
              ? 'Cleared in ' + time(next.elapsed)
              : 'Mine uncovered',
        }
      : undefined;
    persist(next, result);
    if (before.phase === 'ready' && next.phase === 'playing')
      setNotice(
        matchMedia('(pointer: coarse)').matches
          ? 'Hold a square to flag it.'
          : 'Right click or press F to flag.',
      );
    sound(ended ? (next.phase === 'won' ? 'win' : 'blast') : cue);
  }
  useEffect(() => {
    if (state.current.phase === 'playing' && !document.hidden)
      started.current = performance.now();
    if (!restored(save)) persist(state.current);
    const pause = () => {
      if (started.current) {
        const b = {
          ...state.current,
          elapsed: state.current.elapsed + performance.now() - started.current,
        };
        started.current = 0;
        persist(b);
      }
    };
    const visibility = () => {
      if (document.hidden) pause();
      else if (state.current.phase === 'playing')
        started.current = performance.now();
    };
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pagehide', pause);
    return () => {
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', pause);
      pause();
      const worker = work.current;
      work.current = undefined;
      worker?.terminate();
    };
  }, []);
  function cancel() {
    const worker = work.current;
    work.current = undefined;
    worker?.terminate();
    setPending(false);
  }
  function play(i: number, force = false) {
    if (work.current) return;
    const b = state.current;
    setNotice('');
    setInspect(-1);
    if (b.marks[i] === 1 && b.phase === 'playing') {
      const count = b.cells[i],
        around = neighbors(i, b.config);
      if (!count) return;
      const marked = around.filter((n) => b.marks[n] === 2).length;
      const covered = around.filter((n) => b.marks[n] === 0).length;
      if (marked !== count || !covered) {
        setInspect(i);
        setNotice(
          !covered
            ? 'All neighbors accounted for.'
            : marked < count
              ? 'Needs ' +
                (count - marked) +
                ' more ' +
                (count - marked === 1 ? 'flag.' : 'flags.')
              : 'Remove ' +
                (marked - count) +
                ' extra ' +
                (marked - count === 1 ? 'flag.' : 'flags.'),
        );
        return;
      }
    } else if (!force && tool === 'flag') {
      mark(i);
      return;
    }
    if (b.phase !== 'ready') {
      const next = reveal(b, i);
      settle(next);
      if (next !== b && b.marks[i] === 1 && next.phase === 'playing') {
        const opened = next.marks.reduce(
          (n, m, j) => n + Number(m === 1 && b.marks[j] !== 1),
          0,
        );
        setNotice(
          'Opened ' + opened + (opened === 1 ? ' square.' : ' squares.'),
        );
      }
      return;
    }
    if (b.marks[i] === 2) return;
    if (b.config.mode === 'classic') {
      settle(reveal(b, i, layout(b.config, b.seed, i)));
      return;
    }
    setPending(true);
    setRetry(-1);
    try {
      const worker = new Worker(
        new URL('./generator.worker.ts', import.meta.url),
        { type: 'module' },
      );
      work.current = worker;
      worker.onmessage = (event) => {
        if (work.current !== worker) return;
        cancel();
        if (event.data) settle(reveal(state.current, i, event.data));
        else setRetry(i);
      };
      worker.onerror = () => {
        if (work.current !== worker) return;
        cancel();
        setRetry(i);
      };
      worker.postMessage({
        config: b.config,
        seed: b.seed,
        opening: i,
        batch: batch.current++,
      });
    } catch {
      cancel();
      setRetry(i);
    }
  }
  function startBoard(nextConfig: Config) {
    cancel();
    batch.current = 0;
    started.current = 0;
    setRetry(-1);
    hold.cancel();
    setNotice('');
    setInspect(-1);
    setFocus(0);
    setTool('reveal');
    setSetup(false);
    setHelp(false);
    persist(fresh(nextConfig));
  }
  function moveFocus(i: number) {
    setFocus(i);
    grid.current
      ?.querySelector<HTMLButtonElement>('[data-cell="' + i + '"]')
      ?.focus();
  }
  return (
    <section class="mine-game">
      <div class="mine-heading">
        <div>
          <h1>Minesweeper</h1>
        </div>
        <div class="mine-tools">
          <FullScreenButton/>
          <button class="mine-utility" aria-label="Rules" title="Rules" aria-haspopup="dialog" onClick={() => setHelp(true)}>
            <Icon name="info" size={19} /><span>Rules</span>
          </button>
          <button class="mine-utility" aria-label="Game settings" title="Game settings" aria-haspopup="dialog" onClick={() => {
            setConfig({ ...state.current.config });
            setSetup(true);
          }}>
            <Icon name="sets" size={19} /><span>Game settings</span>
          </button>
          <NewGameButton newItem="board" onClick={() => startBoard(state.current.config)}/>
        </div>
      </div>
      {help && (
        <GameDialog title="Rules" onClose={() => setHelp(false)}>
          <p>Reveal every safe square. Numbers count mines in the eight surrounding
          squares. Hold a covered square to flag it. Right click, F, and Flag
          mode also work. Select a revealed number with enough adjacent flags to
          open its remaining neighbors. Use arrow keys to move, Enter to reveal,
          and Space for the selected tool. No guess is available on the three
          presets. Each search checks up to 80 layouts for a logical solution
          from your opening.</p>
        </GameDialog>
      )}
      {setup && (
        <GameDialog title="Game settings" onClose={() => setSetup(false)}>
          <form
            class="mine-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (validConfig(config)) startBoard(config);
            }}
          >
            <label>
              Board size
              <select
                aria-label="Board size"
                value={config.preset}
                onChange={(e) => {
                  const name = e.currentTarget.value;
                  setConfig(
                    name === 'Custom'
                      ? { ...config, preset: name, mode: 'classic' }
                      : { ...presets[name], mode: config.mode },
                  );
                }}
              >
                {[...Object.keys(presets), 'Custom'].map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </label>
            {config.preset === 'Custom' &&
              (['width', 'height', 'mines'] as const).map((k) => (
                <label key={k}>
                  {k}
                  <input
                    type="number"
                    min={k === 'mines' ? 1 : 5}
                    max={k === 'mines' ? config.width * config.height - 1 : 40}
                    value={config[k]}
                    onInput={(e) =>
                      setConfig({ ...config, [k]: Number(e.currentTarget.value) })
                    }
                  />
                </label>
              ))}
            <label>
              Generation
              <select
                aria-label="Generation"
                value={config.mode}
                disabled={config.preset === 'Custom'}
                onChange={(e) =>
                  setConfig({
                    ...config,
                    mode: e.currentTarget.value as Config['mode'],
                  })
                }
              >
                <option value="classic">Classic</option>
                <option value="logic">No guess</option>
              </select>
            </label>
            <NewGameButton type="submit" disabled={!validConfig(config)}>
              Start new board
            </NewGameButton>
            <button type="button" onClick={() => setSetup(false)}>Cancel</button>
          </form>
        </GameDialog>
      )}
      <div class="mine-surface">
        <div class="mine-console">
          <span>
            <Icon name="flag" />
            <b>{board.phase === 'won' ? 0 : board.config.mines - flags}</b>
            <span class="mine-counter-label">left</span>
          </span>
          <FieldClock
            base={board.elapsed}
            started={started}
            active={board.phase === 'playing'}
          />
        </div>
        <div class="mine-controls">
          {pending ? (
            <button onClick={cancel}>Cancel search</button>
          ) : retry >= 0 ? (
            <button onClick={() => play(retry, true)}>Retry generation</button>
          ) : board.phase === 'won' || board.phase === 'lost' ? (
            <NewGameButton onClick={() => startBoard(board.config)}>Play again</NewGameButton>
          ) : (
            <div class="mine-toggle">
              {(['reveal', 'flag'] as const).map((v) => (
                <button
                  aria-pressed={v === tool}
                  onClick={() => {
                    setTool(v);
                    setNotice(
                      v === 'flag'
                        ? 'Tap a covered square to flag.'
                        : 'Tap to reveal · Hold to flag.',
                    );
                    setInspect(-1);
                  }}
                >
                  {v === 'flag' ? '⚑ Flag' : 'Reveal'}
                </button>
              ))}
            </div>
          )}
        </div>
        <div class="mine-readout">
          <div class="mine-status" role="status">
            {pending
              ? 'Finding a board with a proven solution…'
              : retry >= 0
                ? 'No certified board found in this batch.'
                : board.phase === 'won'
                  ? 'Field cleared in ' + time(board.elapsed) + '!'
                  : board.phase === 'lost'
                    ? 'Mine uncovered.'
                    : notice ||
                      (board.phase === 'ready'
                        ? 'Choose an opening square.'
                        : board.config.preset +
                          ' · ' +
                          (board.config.mode === 'logic'
                            ? 'No guess'
                            : 'Classic'))}
          </div>
          <span
            class="mine-progress"
            aria-label={cleared + ' of ' + safeTotal + ' safe squares cleared'}
          >
            <b>{cleared}</b> / {safeTotal} safe
          </span>
          <BoardOverview
            key={board.runId}
            board={board}
            scroller={field}
            onFocus={setFocus}
          />
        </div>
        <progress
          class="mine-meter"
          aria-label="Safe squares cleared"
          value={cleared}
          max={safeTotal}
        />
        <div
          key={board.runId}
          ref={field}
          class={'mine-scroll' + (board.config.height > 9 ? ' tall' : '')}
        >
          <div
            class={'mine-grid' + (board.config.width <= 9 ? ' compact' : '')}
            ref={grid}
            role="group"
            aria-label="Minefield"
            style={{
              '--columns': board.config.width,
              '--rows': board.config.height,
              gridTemplateColumns:
                'repeat(' + board.config.width + ',var(--cell))',
            }}
          >
            {board.marks.map((m, i) => {
              const v = board.cells[i] ?? 0,
                square = visibleSquare(board, i),
                flagged = square === 'flag' || square === 'flagged-mine' || square === 'wrong-flag',
                bomb = board.phase === 'lost' && v < 0,
                shown = square === 'open' || bomb,
                wrong = square === 'wrong-flag';
              return (
                <button
                  type="button"
                  data-cell={i}
                  key={i}
                  class={
                    'mine-cell ' +
                    (shown ? 'open ' : '') +
                    (flagged ? 'flagged ' : '') +
                    (bomb ? 'bomb ' : '') +
                    (wrong ? 'wrong-flag ' : '') +
                    (inspect === i
                      ? 'clue-center '
                      : nearby.includes(i) && m !== 1
                        ? 'clue-neighbor '
                        : '') +
                    (board.explosion === i ? 'blast' : '')
                  }
                  data-value={shown ? v : undefined}
                  tabIndex={focus === i ? 0 : -1}
                  aria-label={
                    'Row ' +
                    (Math.floor(i / board.config.width) + 1) +
                    ', column ' +
                    ((i % board.config.width) + 1) +
                    ', ' +
                    (square === 'open' ? v + ' adjacent mines' : squareNames[square])
                  }
                  onFocus={() => setFocus(i)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    if (!pending) hold.context(i);
                  }}
                  onPointerDown={(e) =>
                    hold.down(
                      i,
                      e,
                      m !== 1 &&
                        !pending &&
                        (board.phase === 'ready' || board.phase === 'playing'),
                    )
                  }
                  onPointerMove={hold.move}
                  onPointerCancel={hold.cancel}
                  onPointerUp={hold.cancel}
                  onClick={(e) => {
                    if (!e.detail || !hold.suppress(i)) play(i);
                  }}
                  onKeyDown={(e) => {
                    const w = board.config.width,
                      h = board.config.height,
                      x = i % w,
                      y = Math.floor(i / w);
                    const dest: Record<string, number> = {
                      ArrowLeft: y * w + Math.max(0, x - 1),
                      ArrowRight: y * w + Math.min(w - 1, x + 1),
                      ArrowUp: Math.max(0, y - 1) * w + x,
                      ArrowDown: Math.min(h - 1, y + 1) * w + x,
                    };
                    if (e.key in dest) {
                      e.preventDefault();
                      moveFocus(dest[e.key]);
                    } else if (e.key.toLowerCase() === 'f') {
                      e.preventDefault();
                      if (!pending) mark(i);
                    } else if (e.key === 'Enter') {
                      e.preventDefault();
                      play(i, true);
                    }
                  }}
                >
                  {wrong
                    ? '×'
                    : flagged
                      ? '⚑'
                      : bomb
                        ? '✹'
                        : m === 1 && v > 0
                          ? v
                          : ''}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
