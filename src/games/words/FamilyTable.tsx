import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { FamilyTableProps } from '../../shared/FamilyRoom';
import { FullScreenButton } from '../../shared/FullScreen';
import { GameDialog } from '../../shared/GameDialog';
import { Icon } from '../../shared/icons';
import { NewGameButton } from '../../shared/NewGameButton';
import { randomSeed, shuffled } from '../../shared/random';
import { WordInput, type WordMessage } from './WordInput';
import { WordRoundActions } from './WordRoundActions';
import { WordLedger } from './WordLedger';
import { WordScore, type WordAward } from './WordScore';
import { returnedOrder, solvedOrder, wordFeedbackHoldMs } from './wordBoard';
import { useWordKeys } from './useWordKeys';
import type { WordsRoomAction, WordsRoomGame } from './room-types';

interface Guess { word: string; ids: number[] }

interface Props extends FamilyTableProps<WordsRoomGame, WordsRoomAction> {
  settingsControl: ComponentChildren;
}

export function WordsFamilyTable({ game, players, move, blocked, notice, roomTools, settingsControl, sound }: Props) {
  const { rack, roundId } = game;
  const [order, setOrder] = useState(() => Array.from(rack, (_, i) => i));
  const [selection, setSelection] = useState<number[]>([]);
  const draft = useRef(selection);
  const rackOrder = useRef(order);
  const submitted = useRef<Guess>();
  const returnTimer = useRef<number>();
  const sending = useRef<WordsRoomGame>();
  const [award, setAward] = useState<WordAward>();
  const [queue, setQueue] = useState<Guess[]>([]);
  const surface = useRef<HTMLDivElement>(null);
  const alive = useRef(true);
  const [rules, setRules] = useState(false);
  const [message, setMessage] = useState<WordMessage>({text: '', tone: '', id: 0});
  const [hintSlot, setHintSlot] = useState('');
  const inBonus = game.stage === 'bonus';
  const solved = inBonus ? game.solvedBonus?.word : undefined;
  const done = inBonus ? !!solved : game.phase === 'won';
  const finishingGuess = submitted.current && (message.flash === 'valid' ||
    (sending.current && submitted.current === queue[0]));
  const showResult = done && !finishingGuess;
  const fullWord = solved || (done && game.slots.find(slot => slot.length === rack.length && slot.word)?.word);
  const displayOrder = showResult && solved ? solvedOrder(rack, order, solved) : order;
  const discoveries = new Map<string, number>();
  for (const slot of game.slots) if (slot.word && slot.seat !== null) discoveries.set(slot.word, slot.seat);
  for (const extra of game.extras) discoveries.set(extra.word, extra.seat);
  const receipt = game.reply;
  const confirmingCredit = sending.current && game !== sending.current && receipt &&
    queue[0]?.word === receipt.word && ['discovery', 'extra', 'bonus'].includes(receipt.kind);
  const scoreTotal = confirmingCredit ? game.points - receipt.word.length : game.points;
  const latest = game.lastFind;
  const activity = game.lastActivity ?? (latest && {type: 'find' as const, ...latest});
  const latestSlot = game.slots.findIndex(slot => slot.word === latest?.word);

  function say(text: string, tone = '', flash?: WordMessage['flash'], word?: string) {
    setMessage(previous => ({text, tone, flash, word, id: previous.id + 1}));
  }
  function changeDraft(ids: number[]) {
    draft.current = ids;
    setSelection(ids);
  }
  function changeOrder(next: number[]) {
    rackOrder.current = next;
    setOrder(next);
  }
  function returnTiles() {
    const guess = submitted.current;
    if (!guess) return;
    clearTimeout(returnTimer.current);
    submitted.current = undefined;
    changeOrder(returnedOrder(rackOrder.current, guess.ids));
    changeDraft([]);
    setMessage(previous => previous.flash ? {...previous, flash:undefined} : previous);
  }
  function choose(id: number, editing = false) {
    if (done) return;
    const before = submitted.current && (!editing || message.flash === 'valid') ? [] : draft.current;
    returnTiles();
    changeDraft(before.includes(id) ? before.filter(tile => tile !== id) : [...before, id]);
    say('');
    sound('tap');
  }
  function erase() {
    const shortened = message.flash === 'valid' ? [] : draft.current.slice(0, -1);
    returnTiles();
    changeDraft(shortened);
    say('');
  }
  function clear() {
    returnTiles();
    changeDraft([]);
    say('Selection cleared.');
  }
  function shuffle() {
    returnTiles();
    const before = rackOrder.current;
    const next = shuffled(before, randomSeed());
    if (next.every((id, i) => rack[id] === rack[before[i]])) {
      const other = next.findIndex(id => rack[id] !== rack[next[0]]);
      if (other >= 0) [next[0], next[other]] = [next[other], next[0]];
    }
    changeOrder(next);
    say('Your tiles were shuffled.');
    sound('shuffle');
  }
  function duplicate(word: string) {
    const seat = inBonus ? undefined : discoveries.get(word);
    return seat === undefined ? '' : word.toUpperCase() + ' was already found by ' + players[seat] + '.';
  }
  function flashGuess(guess: Guess, text: string, flash: NonNullable<WordMessage['flash']>) {
    if (submitted.current !== guess) return;
    const tone = flash === 'valid' ? 'success' : flash === 'duplicate' ? 'duplicate' : 'retry';
    say(text, tone, flash, guess.word);
    if (flash !== 'valid') sound('bad');
    returnTimer.current = window.setTimeout(() => {
      if (submitted.current === guess) returnTiles();
    }, wordFeedbackHoldMs);
  }
  function enter(ids = draft.current) {
    if (done || submitted.current) return;
    const word = ids.map(i => rack[i]).join('');
    if (word.length < (inBonus ? rack.length : 3)) {
      say(inBonus ? 'Use all ' + rack.length + ' letters.' : 'Choose at least three letters.', 'retry');
      return;
    }
    const guess = {word, ids};
    submitted.current = guess;
    const known = duplicate(word);
    if (known) {
      flashGuess(guess, known, 'duplicate');
      return;
    }
    setQueue(previous => [...previous, guess]);
    say('Checking ' + word.toUpperCase() + '…');
  }

  useLayoutEffect(() => {
    if (done) {
      if (!showResult) return;
      if (queue.length) setQueue([]);
      if (submitted.current) returnTiles();
      else if (draft.current.length) changeDraft([]);
      return;
    }
    const guess = queue[0];
    if (!guess || blocked || sending.current) return;
    sending.current = game;
    async function send() {
      const {word} = guess;
      const upper = word.toUpperCase();
      try {
        const response = await move({type:'submit', roundId, stage:game.stage, word});
        if (!alive.current) return;
        const confirmedGame = response?.game;
        const reply = confirmedGame?.reply;
        const onScreen = submitted.current === guess;
        if (!response || !reply) {
          if (onScreen) {
            submitted.current = undefined;
            say('Couldn’t confirm ' + upper + '. You can submit it again.', 'retry');
          }
          return;
        }
        switch (reply.kind) {
          case 'discovery':
          case 'extra':
          case 'bonus':
            setAward(previous => ({
              id:(previous?.id ?? 0) + 1, points:reply.word.length,
              total:confirmedGame.points, tiles:onScreen ? guess.ids : [],
            }));
            if (onScreen) {
              setHintSlot('');
              flashGuess(guess, upper + (reply.kind === 'extra' ? ' is a bonus word! +' : ' found! +') + word.length, 'valid');
            }
            if (reply.kind !== 'bonus' && confirmedGame.phase !== 'won') sound('good');
            break;
          case 'duplicate': {
            const finder = reply.seat === null ? undefined : response.players[reply.seat];
            flashGuess(guess, upper + ' was already found' + (finder ? ' by ' + finder : '') + '.', 'duplicate');
            break;
          }
          case 'invalid':
            flashGuess(guess, upper + ' isn’t in the dictionary.', 'invalid');
            break;
          case 'short':
          case 'all-tiles':
            if (onScreen) {
              submitted.current = undefined;
              say(inBonus ? 'Use all ' + rack.length + ' letters.' : 'Choose at least three letters.', 'retry');
            }
            break;
          case 'finished':
            if (onScreen) {
              returnTiles();
              say('Your family finished this rack.');
            }
            break;
        }
      } finally {
        sending.current = undefined;
        if (alive.current) setQueue(previous => previous.filter(item => item !== guess));
      }
    }
    void send();
  }, [queue, blocked, done, showResult]);

  async function hint() {
    const before = game.slots;
    const response = await move({type:'hint', roundId});
    if (!alive.current || !response?.game) return;
    const index = response.game.slots.findIndex((slot, i) => slot.hint.length > before[i].hint.length);
    if (index < 0) return;
    const slot = response.game.slots[index];
    setHintSlot(String(index));
    say('Shared hint: ' + slot.length + ' letters, starts with ' + slot.hint.toUpperCase() + '.');
    sound('tap');
  }

  useLayoutEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      clearTimeout(returnTimer.current);
    };
  }, []);
  const finished = useRef(done);
  useLayoutEffect(() => {
    if (done && !finished.current && !document.hidden) sound('win');
    finished.current = done;
  }, [done]);
  useWordKeys(surface, {
    enabled: () => !rules && !done,
    letter: letter => {
      surface.current?.focus({preventScroll:true});
      returnTiles();
      const id = rackOrder.current.find(tile => rack[tile] === letter && !draft.current.includes(tile));
      if (id !== undefined) choose(id);
      else say('No available ' + letter.toUpperCase() + ' tile.', 'retry');
    }, clear, erase, enter,
  });

  const word = selection.map(id => rack[id]).join('');
  const duplicateWord = message.flash === 'duplicate' ? message.word :
    !done && !submitted.current && duplicate(word) ? word : undefined;
  const validWord = !inBonus && message.flash === 'valid' ? message.word : undefined;
  const controlsBusy = blocked || queue.length > 0;
  const advance = () => void move({type:'next', roundId});
  const startBonus = () => void move({type:'bonus', roundId});
  const explore = game.canExplore && <button type="button" class="ws-finish ws-secondary" disabled={controlsBusy}
    onClick={() => void move({type:'explore', roundId})}>{inBonus ? 'Back to main rack' : 'Keep finding words'}</button>;
  const roundActions = <WordRoundActions result={showResult} disabled={controlsBusy}
    bonus={game.canBonus ? startBonus : undefined} next={game.canAdvance ? advance : undefined}>
    {showResult && explore}
  </WordRoundActions>;
  return <section class="ws-game ws-family" aria-label="Cooperative Word Scramble">
    <header class="ws-head">
      <h1>Word Scramble</h1>
      <div class="ws-controls">
        <FullScreenButton/>
        <button type="button" aria-label="Rules" title="Rules" aria-haspopup="dialog" onClick={() => setRules(true)}>
          <Icon name="info" size={19}/><span>Rules</span>
        </button>
        {settingsControl}{roomTools}
      </div>
    </header>
    {rules && <GameDialog title="Rules" onClose={() => setRules(false)}>
      <p>Everyone plays at the same time on one rack. Tap tiles, swipe, or type to make a word. Enter submits, Backspace erases a letter, and Escape clears your word. Shuffle rearranges your tiles. Drag a letter in the word you’re forming to move it, or focus it and use the left and right arrow keys.</p>
      <p>Fill the blanks together. Each new word scores one team point per letter. A less common word goes on the bonus list. The first person to submit a word gets credit. Hints reveal a letter for everyone.</p>
      <p>Anyone can join the rack using the invitation link. Once the team fills enough blanks, any player can choose Next round for everyone. Complete the board to unlock a bonus scramble using every tile. On a result, press Enter to play the bonus or start the next round for everyone.</p>
    </GameDialog>}
    {notice}
    <div class="ws-layout">
      <div class="ws-table" ref={surface} tabIndex={-1} role={inBonus ? 'region' : 'group'}
        aria-label={inBonus ? 'Bonus word' : 'Letter table'} data-win={showResult || undefined}
        data-complete={showResult ? '' : undefined} data-bonus-solved={showResult && solved ? '' : undefined}>
        <div class="ws-table-top">
          <span>{inBonus ? 'Bonus scramble' : 'Family round ' + game.round + ' · ' + rack.length + ' tiles'}</span>
          <WordScore total={scoreTotal} award={award} team/>
        </div>
        <WordInput rack={rack} order={displayOrder} selection={showResult ? [] : selection}
          disabled={done} minimum={inBonus ? rack.length : 3} submitted={!!submitted.current}
          duplicate={duplicate} message={message} prompt={inBonus ? 'Find a word using every tile.' : 'Tap, swipe or type a word of 3+ letters.'}
          onChoose={choose} onShuffle={shuffle} onEnter={() => void enter()} onClear={clear} onErase={erase}
          onTraceStep={() => sound('tap')} onCancel={() => say('Swipe canceled.')}
          onDraft={ids => {
            returnTiles();
            changeDraft(ids);
            say('');
          }}
          actions={!done && game.canBonus && roundActions}
          outcome={showResult && <div class="ws-entry-line ws-outcome" role="status">
            <h2 class="ws-feedback ws-result-heading"><Icon name="trophy" size={26}/>{solved ? 'Bonus solved!' : 'Rack complete!'}</h2>
            {fullWord && <span class="ws-visually-hidden">{fullWord.toUpperCase()}</span>}
          </div>}
          result={<>
            <p class="ws-award">
              {solved && game.solvedBonus && <strong>{players[game.solvedBonus.seat]} found {solved.toUpperCase()} · +{solved.length}</strong>}
              <span class="ws-bonus-total">Team total <strong>{game.points} points</strong></span>
            </p>
            <p class="ws-continue-note">Anyone can start {game.canBonus ? 'the bonus word' : 'the next round'}.</p>
            {roundActions}
          </>}
        />
      </div>
      <WordLedger slots={game.slots.map((slot, i) => ({...slot, key:String(i), finder:slot.seat === null ? undefined : players[slot.seat]}))}
        extras={game.extras.map(extra => ({word:extra.word, finder:players[extra.seat]}))}
        validWord={validWord} duplicateWord={duplicateWord} duplicatePulse={message.flash === 'duplicate' ? message.id : undefined}
        fresh={latest?.word ?? ''} reveal={hintSlot || (latestSlot >= 0 ? String(latestSlot) : '')}
        found={game.found} goal={game.goal} controls={<>
          {!done && !game.canBonus && game.canAdvance && <NewGameButton class="ws-next" disabled={controlsBusy}
            onClick={advance}>Next round</NewGameButton>}
          {inBonus && !done && explore}
          {!inBonus && !done && <button class="ws-hint-button" type="button" aria-label="Hint"
            disabled={!game.canHint || controlsBusy} onClick={() => void hint()}><Icon name="spark" size={15}/><span>Hint</span></button>}
        </>}>
        <p class="ws-team-activity" role="status" aria-label="Latest room activity" aria-atomic="true">
          {activity ? <><strong>{players[activity.seat]}</strong>{activity.type === 'join' ? ' joined.' :
            <> found <b>{activity.word.toUpperCase()}</b>.</>}</> : <>Round {game.round} started.</>}
        </p>
      </WordLedger>
    </div>
  </section>;
}
