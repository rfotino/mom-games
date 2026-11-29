import { FullScreenButton } from '../../shared/FullScreen';
import { NewGameButton } from '../../shared/NewGameButton';
import { GameDialog } from '../../shared/GameDialog';
import { RoundSettings } from './RoundSettings';
import { WordRoundActions } from './WordRoundActions';
import { WordLedger } from './WordLedger';
import { WordScore, type WordAward } from './WordScore';
import { useWordKeys } from './useWordKeys';
import { WordInput, type WordMessage } from './WordInput';
import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Icon } from '../../shared/icons';
import { randomSeed } from '../../shared/random';
import type { GameProps, Result } from '../../shared/types';
import {
  bonusPoints,
  bonusWords,
  recordPoints,
  targetCount,
  canAdvance,
  advanceAt,
  canCompose,
  canPlayOn,
  hasWon,
  nextRound,
  replaceRound,
  openBonus,
  setSelection,
  workingTiles,
  playOn,
  createPuzzle,
  defaultOptions,
  restorePuzzle,
  returnSubmittedTiles,
  revealHint,
  selectTile,
  shuffleRack,
  submit,
  tick,
  typeLetter,
  type Options,
  type WordGame,
} from './rules';
import { progressSummary } from './progress';
import { solvedOrder, wordFeedbackHoldMs, wordSlots } from './wordBoard';
import './words.css';

const clock = (ms: number) => {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
};
const wordPoints = (words: string[]) => words.reduce((n, w) => n + w.length, 0);
const score = (b: WordGame) => wordPoints(b.found) + bonusPoints(b);
function winLabel(b: WordGame) {
  return targetCount(b) < b.goal ? 'Round won' : 'Rack complete';
}
function summary(b: WordGame) {
  if (hasWon(b)) {
    const label =
      b.bonus?.open && !b.bonus.solved ? 'Bonus in progress' : winLabel(b);
    return label + ' · ' + score(b) + ' points';
  }
  return progressSummary(b, b.phase === 'expired' ? 'Time up' : b.size + ' tiles');
}
function result(b: WordGame): Result {
  const bonus = bonusPoints(b);
  const value = recordPoints(b);
  return {
    won: hasWon(b),
    label: hasWon(b)
      ? winLabel(b) + ' · ' +
        value +
        ' points' +
        (bonus ? ' (+' + bonus + ' bonus)' : '')
      : summary(b),
    value,
    ...(bonus ? { bonusPoints: bonus } : {}),
    mode: b.size + ' tiles' + (b.timed ? ' · Timed' : ' · Untimed'),
  };
}

interface SoloMessage extends WordMessage {
  held?: { selection: number[]; order: number[] };
}

export default function Words({
  save,
  onSave,
  sound,
}: GameProps) {
  const [board, setBoard] = useState(
    () =>
      restorePuzzle(save) ??
      createPuzzle(randomSeed(), defaultOptions, Date.now())
  );
  const [help, setHelp] = useState(false),
    [setup, setSetup] = useState(false);
  const [now, setNow] = useState(Date.now);
  const [feedback, setFeedback] = useState<SoloMessage>({ text: '', tone: '', id: 0 });
  const [lastFound, setLastFound] = useState('');
  const [award, setAward] = useState<WordAward>();
  const current = useRef(board),
    surface = useRef<HTMLDivElement>(null);
  const reveal = useRef('');
  const tiles = workingTiles(board);
  const bonus = board.bonus;
  const inBonus = bonus?.open === true;
  const bonusPrompt = 'Any ' + board.size + '-letter word earns ' + board.size + ' bonus points.';
  const solvedTargets = targetCount(board);
  const previousWin = hasWon(board) && solvedTargets < board.goal;
  const controls = useRef({ onSave, sound });
  controls.current = { onSave, sound };
  function say(text: string, tone = '', detail?: Pick<SoloMessage, 'flash' | 'word' | 'held'>) {
    setFeedback(v => ({ text, tone, ...detail, id: v.id + 1 }));
  }
  useLayoutEffect(() => {
    if (!feedback.held) return;
    const timer = window.setTimeout(() => {
      setFeedback(v => v.id === feedback.id ? { ...v, held: undefined, flash: undefined } : v);
    }, wordFeedbackHoldMs);
    return () => window.clearTimeout(timer);
  }, [feedback.id]);
  function persist(next: WordGame) {
    const before = current.current;
    if (next === before) return;
    current.current = next;
    setBoard(next);
    const ended =
      before.phase === 'playing' &&
      (next.phase === 'won' || next.phase === 'expired');
    const solvedBonus = !before.bonus?.solved && !!next.bonus?.solved;
    controls.current.onSave(
      next,
      summary(next),
      ended || solvedBonus ? result(next) : undefined
    );
    if (ended || solvedBonus)
      controls.current.sound(next.phase === 'expired' ? 'bad' : 'win');
  }
  function active() {
    const currentTime = Date.now(),
      b = tick(current.current, currentTime);
    persist(b);
    return b;
  }
  function choose(id: number, editing = false) {
    const board = active();
    const before = editing && feedback.held && feedback.flash !== 'valid' ? setSelection(board, feedback.held.selection) : board;
    const next = selectTile(before, id);
    if (next !== before) {
      persist(next);
      say('');
      controls.current.sound('tap');
    }
  }
  function shuffle() {
    const b = active(),
      next = shuffleRack(b);
    if (next !== b) {
      persist(next);
      say('Rack shuffled.');
      controls.current.sound('shuffle');
    }
  }
  function hint(word?: string) {
    const b = active(),
      next = revealHint(b, word);
    if (next === b) {
      say('Every remaining word has its available letters revealed.');
      return;
    }
    const target = next.suggestions.find((w) => next.hints[w] !== b.hints[w])!;
    setLastFound('');
    reveal.current = target;
    persist(next);
    say(
      'Hint for a ' +
        target.length +
        '-letter word: ' +
        target.slice(0, next.hints[target]).toUpperCase() +
        '…'
    );
    controls.current.sound('tap');
  }
  function enter() {
    const b = active();
    const submitted = workingTiles(b);
    if (feedback.held && !submitted.selection.length) return;
    const { state, kind, word } = submit(b),
      upper = word.toUpperCase();
    if (kind === 'finished') return;
    if (kind === 'discovery') reveal.current = word;
    if (kind !== 'short' && kind !== 'all-tiles') persist(returnSubmittedTiles(state, submitted.selection));
    const message = {
      discovery: upper + ' found! +' + word.length,
      extra: upper + ' is a bonus word! +' + word.length + ' pts.',
      bonus: upper + ' solved! +' + word.length + ' bonus points.',
      'all-tiles': 'Use all ' + b.size + ' letters to solve the bonus.',
      duplicate: upper + ' was already found.',
      invalid: upper + ' isn’t in the dictionary. Try another word.',
      short: 'Choose at least three letters.',
    }[kind];
    const foundWord = kind === 'discovery' || kind === 'extra';
    const valid = foundWord || kind === 'bonus';
    if (foundWord) setLastFound(word);
    if (valid) {
      setAward(previous => ({
        id: (previous?.id ?? 0) + 1, points: word.length, tiles: submitted.selection, total: score(state),
      }));
    }
    const flash = valid ? 'valid' : kind === 'duplicate' || kind === 'invalid' ? kind : undefined;
    say(message, valid ? 'success' : kind === 'duplicate' ? 'duplicate' : 'retry', flash && {
      word, flash, held: { selection: submitted.selection, order: submitted.order },
    });
    if (kind !== 'bonus' && !(kind === 'discovery' && state.phase === 'won'))
      controls.current.sound(foundWord ? 'good' : 'bad');
  }
  function erase() {
    if (feedback.flash === 'valid') {
      say('');
      return;
    }
    const b = active();
    const selected = feedback.held?.selection ?? workingTiles(b).selection;
    if (canCompose(b) && selected.length) {
      persist(setSelection(b, selected.slice(0, -1)));
      say('');
    }
  }
  function clear() {
    const b = active();
    if (canCompose(b) && workingTiles(b).selection.length) {
      persist(setSelection(b, []));
      say('Selection cleared.');
    } else if (feedback.held) say('');
  }
  function deal(next: WordGame) {
    if (next === current.current) return;
    persist(next);
    setNow(Date.now());
    setAward(undefined);
    setSetup(false);
    setHelp(false);
    setLastFound('');
    reveal.current = '';
    say('New round ready.');
    surface.current?.focus({ preventScroll: true });
  }
  function startRound(options: Options) {
    deal(replaceRound(active(), options, randomSeed(), Date.now()));
  }
  function changeChallenge(next: WordGame, message: string) {
    persist(next);
    say(message);
    surface.current?.focus({ preventScroll: true });
  }
  useLayoutEffect(() => {
    if (save !== current.current) {
      const migratedWin =
        !!save &&
        typeof save === 'object' &&
        'phase' in save &&
        save.phase === 'playing' &&
        current.current.phase === 'won';
      controls.current.onSave(
        current.current,
        summary(current.current),
        migratedWin ? result(current.current) : undefined
      );
    }
    function advanceClock() {
      if (current.current.phase === 'playing' && current.current.timed) {
        const time = Date.now();
        setNow(time);
        persist(tick(current.current, time));
      }
    }
    advanceClock();
    const timer = window.setInterval(advanceClock, 250);
    document.addEventListener('visibilitychange', advanceClock);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', advanceClock);
    };
  }, []);
  useWordKeys(surface, {
    enabled: () => !setup && !help && canCompose(active()), enter, clear, erase,
    letter: letter => {
      surface.current?.focus({ preventScroll: true });
      const draft = active(),
        next = typeLetter(draft, letter);
      if (next !== draft) {
        persist(next);
        say('');
        controls.current.sound('tap');
      } else say('No available ' + letter.toUpperCase() + ' tile.', 'retry');
    },
  });
  const finished = !canCompose(board);
  const held = board.phase === 'expired' ? undefined : feedback.held;
  const showResult = finished && !held;
  const clue = !showResult && !inBonus
    ? board.suggestions.find(w => board.hints[w] && !board.found.includes(w))
    : undefined;
  const slots = useMemo(
    () => wordSlots(board.suggestions, board.found),
    [board.suggestions, board.found]
  );
  const extras = useMemo(
    () => bonusWords(board).sort((a, b) => a.length - b.length || a.localeCompare(b)),
    [board.suggestions, board.found]
  );
  const solved = inBonus ? bonus.solved : null;
  const displaySelection = held?.selection ?? tiles.selection;
  const displayOrder = held?.order ?? (solved ? solvedOrder(tiles.rack, tiles.order, solved) : tiles.order);
  const draftWord = displaySelection.map(id => tiles.rack[id]).join('');
  const validWord = !inBonus && held && feedback.flash === 'valid' ? feedback.word : undefined;
  const duplicateWord = !showResult && !inBonus && !validWord && board.found.includes(draftWord) ? draftWord : undefined;
  const hintCount = Object.values(board.hints).reduce((a, b) => a + b, 0);
  const canHint = board.suggestions.some(
    (w) => !board.found.includes(w) && (board.hints[w] ?? 0) < w.length - 1
  );
  const returnToRack = canPlayOn(board) && (
    <button type="button" class="ws-finish ws-secondary" onClick={() =>
      changeChallenge(playOn(current.current), inBonus ? 'Back at the main rack.' : 'Keep filling the remaining blanks.')
    }>
      {inBonus ? 'Back to main rack' : 'Keep finding words'}
    </button>
  );
  const bonusAvailable = useMemo(() => openBonus(board) !== board, [board]);
  const advance = () => deal(nextRound(active(), randomSeed(), Date.now()));
  const startBonus = () => changeChallenge(openBonus(current.current), bonusPrompt);
  const roundActions = <WordRoundActions result={showResult}
    bonus={bonusAvailable ? startBonus : undefined} resumeBonus={!!bonus}
    next={canAdvance(board) ? advance : undefined}>
    {showResult && returnToRack}
  </WordRoundActions>;
  return (
    <section class="ws-game" aria-label="Word Scramble">
      <header class="ws-head">
        <h1>Word Scramble</h1>
        <div class="ws-controls">
          <FullScreenButton/>
          <button type="button" aria-label="Rules" title="Rules" aria-haspopup="dialog" onClick={() => setHelp(true)}>
            <Icon name="info" size={19} /><span>Rules</span>
          </button>
          <button type="button" aria-label="Game settings" title="Game settings" aria-haspopup="dialog" onClick={() => setSetup(true)}>
            <Icon name="sets" size={19} /><span>Game settings</span>
          </button>
          <NewGameButton newItem="round" class="ws-new-round" onClick={() => startRound(current.current)}/>
        </div>
      </header>
      {help && (
        <GameDialog title="Rules" onClose={() => setHelp(false)}>
          <p>
            Tap tiles in order or type on your keyboard. You can also swipe
            through tiles and lift to submit. Retrace to an earlier tile to undo
            part of a swipe. Each tile can be used once per word. Drag a letter in the word you’re forming to move it, or focus it and use the left and right arrow keys. Submit with
            Enter, erase a letter with Backspace, or clear with Escape.
          </p>
          <p>
            Find the {board.goal} round words to fill the board. The blanks show
            every familiar answer by length, including at least one that uses
            all {board.size} tiles. Less common dictionary words earn bonus points.
          </p>
          <p>
            Earn one point per letter. After you fill the board, press Enter to play
            the full-rack bonus. Press Enter on the bonus result to start the next round. Your
            record includes the points earned through the win and the solved scramble. New round starts
            over with the current settings. Next round also appears on the table
            after you find {advanceAt(board.goal)} round words. Choose Hint for a letter on the main rack.
            Timed racks last three minutes, including time away. The bonus is
            untimed.
          </p>
        </GameDialog>
      )}
      {setup && (
        <GameDialog title="Game settings" onClose={() => setSetup(false)}>
          <RoundSettings board={board} onStart={startRound} onCancel={() => setSetup(false)} />
        </GameDialog>
      )}
      <div class="ws-layout">
        <div
          class="ws-table"
          data-bonus-solved={showResult && solved ? '' : undefined}
          data-win={showResult && hasWon(board) ? 'true' : undefined}
          data-complete={showResult ? '' : undefined}
          ref={surface}
          tabIndex={-1}
          role={inBonus ? 'region' : 'group'}
          aria-label={inBonus ? 'Bonus word' : 'Letter table'}
        >
          <div class="ws-table-top">
            <span>
              {inBonus
                ? 'Bonus scramble'
                : board.size + ' tiles'}
              {board.timed && board.phase === 'playing' && <span class="ws-clock">
                <Icon name="clock" size={15}/>{clock((board.deadline ?? 0) - now)}
              </span>}
            </span>
            <a class="ws-family-link" href="#/words/online">Play with family</a>
            <WordScore key={board.runId} total={score(board)} award={award}/>
          </div>
          <WordInput key={board.runId + '/' + inBonus} rack={tiles.rack} order={displayOrder} selection={displaySelection}
            submitted={!!held} minimum={inBonus ? board.size : 3}
            message={feedback} prompt={inBonus ? bonusPrompt : 'Tap or swipe a word of 3+ letters.'}
            duplicate={word => !inBonus && board.found.includes(word) ? word.toUpperCase() + ' was already found.' : ''}
            onChoose={choose} onShuffle={shuffle} onEnter={enter} onErase={erase} onClear={clear}
            onTraceStep={() => controls.current.sound('tap')} onCancel={() => say('Swipe canceled.')}
            onDraft={ids => {
              const b = active();
              if (!canCompose(b)) return;
              persist(setSelection(b, ids));
              say('');
            }}
            actions={!finished && bonusAvailable && roundActions}
            disabled={finished}
            outcome={showResult && (
              <div class="ws-entry-line ws-outcome" role="status">
                <h2 class="ws-feedback ws-result-heading">
                  {hasWon(board) && <Icon name="trophy" size={26} />}
                  {solved
                    ? 'Bonus solved!'
                    : board.phase === 'expired'
                      ? 'Time’s up.'
                      : winLabel(board) + '!'}
                </h2>
                {solved && <span class="ws-visually-hidden">{solved.toUpperCase()}, plus {bonusPoints(board)} bonus points.</span>}
              </div>
            )}
            result={(
              <>
                <p class="ws-award">
                  {solved ? (
                    <strong>+{bonusPoints(board)} bonus points</strong>
                  ) : (
                    board.phase === 'won' && (
                      <strong class="ws-winning-word">
                        <Icon name="check" size={16} /> {previousWin ? 'Won under earlier rules' : board.found.at(-1)}
                      </strong>
                    )
                  )}
                  <span class="ws-bonus-total">
                    Round total <strong>{score(board)} points</strong>
                  </span>
                </p>
                {roundActions}
              </>
            )}/>
        </div>
        <WordLedger key={board.runId}
          slots={slots.map(slot => ({ key: slot.suggestion, length: slot.length, word: slot.word,
            hint: !showResult && !inBonus ? slot.suggestion.slice(0, board.hints[slot.suggestion] ?? 0) : '' }))}
          extras={extras.map(word => ({word}))} found={solvedTargets} goal={board.goal}
          fresh={lastFound} reveal={reveal.current} duplicateWord={duplicateWord} validWord={validWord}
          duplicatePulse={held && feedback.flash === 'duplicate' ? feedback.id : undefined}
          controls={<>
            {!finished && !inBonus && !bonusAvailable && canAdvance(board) && (
              <NewGameButton class="ws-next" onClick={advance}>Next round</NewGameButton>
            )}
            {inBonus && !finished && returnToRack}
            {!inBonus && !finished && (
              <button
                type="button"
                class="ws-hint-button"
                aria-label="Hint"
                disabled={!canHint}
                onClick={() => hint()}
              >
                <Icon name="spark" size={15} />
                <span>Hint</span>
              </button>
            )}
          </>}
        >
          {!inBonus && bonus?.solved && (
            <p class="ws-earned">
              Bonus: {bonus.solved.toUpperCase()} · +{bonusPoints(board)} points
            </p>
          )}
          {!board.found.length && board.phase === 'expired' && (
            <span class="ws-visually-hidden">No words found this round.</span>
          )}
          {!inBonus && !showResult && clue && (
            <div class="ws-hints ws-visually-hidden">
              <strong>Hint</strong>
              <span>{clue.length} letters</span>
              <b>
                {clue.slice(0, board.hints[clue])}
                {'·'.repeat(clue.length - board.hints[clue])}
              </b>
              <span class="ws-visually-hidden">
                {hintCount} {hintCount === 1 ? 'letter' : 'letters'} revealed
              </span>
            </div>
          )}
        </WordLedger>
      </div>
    </section>
  );
}
