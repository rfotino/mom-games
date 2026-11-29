import { FullScreenButton } from '../../shared/FullScreen';
import { NewGameButton } from '../../shared/NewGameButton';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { JSX } from 'preact';
import { Icon } from '../../shared/icons';
import { GameDialog } from '../../shared/GameDialog';
import { CardDisplaySettings } from '../../shared/CardDisplaySettings';
import { CardBack, CardFace } from '../../shared/PlayingCard';
import { cardName, rankLabel, suitOf, suits, symbols } from '../../shared/cards';
import { randomSeed } from '../../shared/random';
import type { GameProps } from '../../shared/types';
import certified from './certified.json';
import { nextCertified, unplayedCount, type Collection } from './deals';
import {capacity} from '../freecell/rules';
import { cell, home, index, packet, pile, progress, tab, won, type Draw, type Move, type Pile, type Transfer, type Variant } from './board';
import { append, apply, autoFoundation, newGame, position, repeatedStockPass, restored, rewind, suggestions, type Suggestion, type Session } from './session';
import { wasteCards, type WasteCard } from './waste';
import { animateInitialDeal } from './initialDeal';
import { finishPlan } from './finish';
import { animateFinishMove, celebrateFoundations } from './finishMotion';
import { setCardDragImage } from './dragImage';
import { dropTarget, type HeldFace } from './dropTarget';
import './table.css';

type Selection = Pick<Transfer, 'from' | 'count'>;
interface CardMotion {
  session: Session;
  duration: number;
  origins: {card: number; rect: DOMRect}[];
  priorWaste?: WasteCard[];
}
function label(p: Pile) {
  if (p === 'w') return 'Waste';
  if (p[0] === 'f') return suits[index(p)] + ' foundation';
  return (p[0] === 'c' ? 'Free cell ' : 'Column ') + (index(p) + 1);
}
function glyph(card: number) { return rankLabel(card) + symbols[suitOf(card)]; }
function landingSpots(board: ReturnType<typeof position>, selection: Selection) {
  const destinations = [...board.foundations.map((_, i) => home(i)), ...board.columns.map((_, i) => tab(i)), ...board.cells.map((_, i) => cell(i))];
  return destinations.filter(to => apply(board, {...selection, to}) !== board);
}
function destinationText(board: ReturnType<typeof position>, to: Pile) {
  if (to[0] === 'c') return 'Park';
  if (to[0] === 'f') return 'Collect ' + symbols[index(to)];
  const top = pile(board, to).at(-1);
  return top === undefined ? 'Empty column' : 'On ' + glyph(top);
}
function dealSession(variant: Variant, draw: Draw, collection: Collection, request = '', previous?: Session) {
  const random = crypto.getRandomValues(new Uint32Array(1))[0];
  const seen = {...(previous?.dealBook?.seen ?? {1: '', 3: ''})};
  let seed = request;
  if (variant === 'klondike' && collection === 'verified') {
    const deal = nextCertified(certified[draw], seen[draw], request ? Number(request) : null,
      previous?.seed ?? '', random / 0x100000000);
    seed = deal.seed;
    seen[draw] = deal.seen;
  } else if (!seed) {
    const number = 1 + random % 1_000_000_000;
    seed = String(number);
    if (seed === previous?.seed) seed = String(1 + number % 1_000_000_000);
  }
  const next = newGame(variant, seed, draw, randomSeed());
  if (variant === 'klondike') next.dealBook = {collection, seen};
  return next;
}
function motionMs(settings: GameProps['settings']) {
  if (settings.reducedMotion || settings.speed === 'instant' || matchMedia('(prefers-reduced-motion: reduce)').matches) return 0;
  return settings.speed === 'fast' ? 100 : 220;
}
export function Table({variant, save, onSave, sound, settings}: GameProps & {variant: Variant}) {
  const isFree = variant === 'freecell';
  const defaultCollection = isFree ? 'any' : 'verified';
  const needsDeal = useRef(false);
  const [session, setSession] = useState<Session>(() => {
    if (restored(save, variant)) return save;
    needsDeal.current = true;
    return dealSession(variant, 1, defaultCollection);
  });
  const activeCollection = session.dealBook?.collection ?? defaultCollection;
  const board = useMemo(() => position(session), [session]);
  const live = useRef(session);
  const table = useRef<HTMLDivElement>(null);
  const drag = useRef<{source: Selection; face: HeldFace; destinations: HTMLElement[]} | null>(null);
  const [dropAim, aim] = useState<Pile | undefined>();
  const grab = useRef<{card: number; x: number; y: number} | null>(null);
  const nextFocus = useRef<HTMLButtonElement | Pile | null>(null);
  const [lifted, lift] = useState<Selection | null>(null);
  const [motion, setMotion] = useState<CardMotion | null>(null);
  const flight = motion?.session === session ? motion : null;
  const [selected, select] = useState<Selection | null>(null);
  const [hintIndex, setHintIndex] = useState(-1);
  const [hints, setHints] = useState<Suggestion[]>([]);
  const suggested = hints[hintIndex]?.move;
  const [notice, announce] = useState('');
  const [dialog, setDialog] = useState<'settings' | 'rules' | null>(null);
  const [draw, setDraw] = useState<Draw>(board.draw);
  const [collection, setCollection] = useState<Collection>(activeCollection);
  const [seed, setSeed] = useState('');
  const victory = won(board);
  const [finish, setFinish] = useState<{moves: Move[]; cursor: number} | null>(null);
  const solution = useMemo(() => finish || victory ? null : finishPlan(board), [board, finish, victory]);
  const showWin = victory && !flight;
  const wasWon = useRef(showWin);
  const title = isFree ? 'FreeCell' : 'Solitaire';
  const mode = isFree ? 'FreeCell' : 'Draw ' + board.draw;

  function persist(next: Session, end = position(next)) {
    live.current = next;
    setSession(next);
    const summary = 'Deal #' + next.seed + ' · ' + progress(end) + '/52 collected';
    if (won(end)) {
      onSave(next, summary, {won: true, label: 'Deal #' + next.seed + ' in ' + next.cursor + ' moves', mode: isFree ? 'FreeCell' : 'Draw ' + end.draw, value: next.cursor});
    } else onSave(next, summary);
  }
  useEffect(() => {
    if (!restored(save, variant)) persist(live.current);
  }, []);
  useLayoutEffect(() => {
    if (!needsDeal.current) return;
    needsDeal.current = false;
    const duration = motionMs(settings);
    if (duration && table.current) return animateInitialDeal(table.current, duration);
  }, [session.runId, settings.speed, settings.reducedMotion]);
  useLayoutEffect(() => {
    if (!flight) return;
    const animations: Animation[] = [];
    for (const {card, rect} of flight.origins) {
      const el = table.current?.querySelector<HTMLElement>('[data-card="' + card + '"], [data-waste-card="' + card + '"]');
      const face = el?.querySelector<HTMLElement>('.pc-face');
      if (!face) continue;
      const dest = face.getBoundingClientRect();
      const layer = 5 + animations.length;
      animations.push(face.animate([
        {transform: 'translate(' + (rect.left - dest.left) + 'px,' + (rect.top - dest.top) + 'px)', zIndex: layer},
        {transform: 'none', zIndex: layer},
      ], {duration: flight.duration, easing: 'cubic-bezier(.22,.8,.28,1)'}));
    }
    void Promise.allSettled(animations.map(animation => animation.finished)).then(() => {
      setMotion(current => current === flight ? null : current);
    });
    return () => animations.forEach(animation => animation.cancel());
  }, [flight]);
  useLayoutEffect(() => {
    const previous = nextFocus.current;
    nextFocus.current = null;
    if (!previous || !table.current) return;
    if (typeof previous === 'string') {
      table.current.querySelector<HTMLButtonElement>('[data-pile="' + previous + '"] button:last-child')?.focus();
      return;
    }
    if (table.current.contains(previous) && !previous.disabled) {
      previous.focus();
      return;
    }
    const buttons = Array.from(table.current.querySelectorAll<HTMLButtonElement>('button[data-at]:not(:disabled)'));
    const next = buttons.filter(button => button.dataset.at === previous.dataset.at).at(-1)
      ?? buttons.find(button => button.hasAttribute('data-stock')) ?? buttons[0];
    next?.focus();
  }, [session]);
  function clear() { grab.current = null; drag.current = null; aim(undefined); lift(null); select(null); setHintIndex(-1); setHints([]); }
  function history(direction: -1 | 1, keyboardSource: HTMLButtonElement | null = null) {
    const next = rewind(live.current, direction);
    if (next === live.current) return;
    const after = position(next);
    nextFocus.current = keyboardSource;
    persist(next, after);
    clear();
    if (!won(after)) sound('card');
    announce(direction < 0 ? 'Move undone.' : 'Move restored.');
  }
  function send(move: Move, animate = true) {
    const before = live.current === session ? board : position(live.current);
    const next = append(live.current, move, before);
    if (next === live.current) return false;
    const after = apply(before, move);
    const moved = move === 'draw' ? after.waste.at(-1) : pile(before, move.from).at(-move.count);
    const duration = animate ? motionMs(settings) : 0;
    if (duration && moved !== undefined) {
      if (move === 'draw') {
        const stock = table.current?.querySelector('[data-stock]')?.getBoundingClientRect();
        if (stock) {
          const origins = after.waste.slice(-after.draw).map(card => {
            const previous = table.current?.querySelector('[data-waste-card="' + card + '"], [data-at="w"][data-card="' + card + '"]');
            return {card, rect: previous?.querySelector('.pc-face')?.getBoundingClientRect() ?? stock};
          });
          setMotion({session: next, duration, origins, priorWaste: wasteCards(before.waste, before.draw)});
        }
      } else {
        const rect = table.current?.querySelector('[data-card="' + moved + '"] > .pc-face')?.getBoundingClientRect();
        if (rect) setMotion({session: next, duration, origins: [{card: moved, rect}]});
      }
    }
    clear();
    if (move === 'draw') {
      announce(before.stock.length ? 'Drew ' + Math.min(before.draw,before.stock.length) + ' · ' + glyph(after.waste.at(-1)!) + ' on top.'
        : repeatedStockPass(next,after) ? 'Stock recycled. The same cards return until you move one.' : 'Stock recycled.');
    } else {
      const from = index(move.from);
      const revealed = move.from[0] === 't' && after.hidden[from] < before.hidden[from] ? after.columns[from].at(-1) : undefined;
      announce(cardName(moved!) + ' to ' + label(move.to) + '.' + (revealed !== undefined ? ' Turned up ' + glyph(revealed) + '.' :
        isFree && (move.from[0] === 'c' || move.to[0] === 'c') ? ' ' + after.cells.filter(c=>c===null).length + ' free cells.' : ''));
    }
    if (!won(after)) {
      if (move === 'draw') sound('draw');
      else if (move.to[0] === 'f') sound('foundation');
      else if (move.to[0] === 'c' || move.from[0] === 'c') sound('reserve');
      else sound('card');
    }
    persist(next,after);
    return true;
  }
  useLayoutEffect(() => {
    if (!finish || !table.current) return;
    const remaining = finish.moves.slice(session.cursor - finish.cursor);
    if (!remaining.length || victory) { setFinish(null); return; }
    const duration = motionMs(settings);
    if (!duration) {
      let next = session, end = board;
      for (const move of remaining) {
        next = append(next, move, end);
        end = apply(end, move);
      }
      setFinish(null);
      persist(next, end);
      return;
    }
    return animateFinishMove(table.current, board, remaining[0], duration === 100 ? 90 : 165, () => {
      if (live.current !== session) return;
      const moved = send(remaining[0], false);
      if (!moved || remaining.length === 1) setFinish(null);
    });
  }, [finish, session, settings.speed, settings.reducedMotion]);

  useLayoutEffect(() => {
    const justWon = showWin && !wasWon.current;
    wasWon.current = showWin;
    if (!justWon) return;
    sound('win');
    if (motionMs(settings) && table.current) return celebrateFoundations(table.current, settings.speed === 'fast');
  }, [showWin, settings.speed, settings.reducedMotion]);

  function startFinish() {
    if (!solution?.length) return;
    clear();
    setMotion(null);
    setFinish({moves: solution, cursor: session.cursor});
  }
  function pauseFinish() {
    if (!finish) return;
    setFinish(null);
    announce('Auto-finish paused.');
  }
  function clearSafe() {
    let next = live.current, b = position(next), count = 0;
    for (let move = autoFoundation(b); move; move = autoFoundation(b)) {
      next = append(next, move, b); b = apply(b, move); count++;
    }
    if (!count) {announce('No safe foundation moves available.'); return;}
    clear();
    persist(next, b);
    if (!won(b)) sound('foundation');
    announce(count + (count === 1 ? ' card collected.' : ' cards collected.'));
  }
  function showHint() {
    const options = hintIndex >= 0 ? hints : suggestions(board, session.actions[session.cursor-1], repeatedStockPass(session,board));
    if (!options.length) {
      clear();
      announce(repeatedStockPass(session,board) ? 'The stock is repeating. Undo a move or revisit an earlier waste card.' : 'No useful forward move found. Undo or try another deal.');
      return;
    }
    const next = (hintIndex + 1) % options.length;
    const {move, reason} = options[next];
    setHints(options);
    setHintIndex(next);
    if (move === 'draw') {
      select(null);
      announce('Hint: ' + reason);
    } else {
      select({from:move.from,count:move.count});
      const card = pile(board,move.from).at(-move.count)!;
      announce('Hint: ' + glyph(card) + (move.count > 1 ? ' and its run' : '') + ' to ' + label(move.to) + '. ' + reason);
    }
  }
  const landings = selected ? landingSpots(board, selected) : [];
  const shortcuts = landings.filter(to =>
    (to[0] !== 'c' || landings.find(p => p[0] === 'c') === to) &&
    (to[0] !== 't' || pile(board, to).length || landings.find(p => p[0] === 't' && !pile(board, p).length) === to));
  const movingCard = selected ? packet(board, selected.from, selected.count)[0] : undefined;

  const showShortcuts = !drag.current && shortcuts.length > 0;
  function refused(to: Pile, source = selected) {
    if (!source) return 'Choose a movable card.';
    const moving = packet(board, source.from, source.count);
    if (to[0] === 'c') return moving.length === 1 ? 'Choose an empty free cell.' : 'A free cell takes one card.';
    if (to[0] === 'f') return 'Foundations build in suit from ace to king, one card at a time.';
    if (to[0] === 't' && isFree && moving.length > capacity(board, to)) return 'This move can carry ' + capacity(board, to) + ' cards. Free a cell or column first.';
    if (to[0] === 't' && !pile(board, to).length && !isFree) return 'Only a king or a run starting with a king fills an empty column.';
    return 'Build onto the next higher rank in the opposite color.';
  }
  function choose(p: Pile, count: number, keyboard = false) {
    if (victory) return;
    if (selected && selected.from !== p && send({...selected, to: p})) {
      if (keyboard) nextFocus.current = p;
      return;
    }
    if (selected?.from === p && selected.count === count) {clear(); announce('Selection cleared.'); return;}
    const cards = packet(board, p, count);
    if (!cards.length || (isFree && p[0] === 'f')) {announce(refused(p)); return;}
    select({from: p, count}); setHintIndex(-1);
    const name = cardName(cards[0]) + (count > 1 ? ' and ' + (count - 1) + ' more' : '');
    const choices = landingSpots(board, {from:p, count});
    announce(choices.length ? name + ' selected.' : name + ' has no legal destination.');
  }
  function target(p: Pile) { return landings.includes(p); }
  function dragOver(e: JSX.TargetedDragEvent<HTMLElement>) {
    const held = drag.current;
    if (!held) return;
    e.preventDefault();
    aim(dropTarget(e, held.face, held.destinations));
  }
  function drop(e: JSX.TargetedDragEvent<HTMLElement>) {
    const held = drag.current;
    if (!held) return;
    e.preventDefault();
    const to = dropTarget(e, held.face, held.destinations);
    if (to && send({...held.source, to}, false)) return;
    const hit = (e.target as Element).closest<HTMLElement>('[data-pile]')?.dataset.pile as Pile | undefined;
    clear();
    announce(hit && hit !== held.source.from ? refused(hit, held.source) : 'Drag canceled.');
  }
  function face(p: Pile, card: number, count: number, waste?: WasteCard) {
    const chosen = selected?.from === p && selected.count >= count;
    const movable = packet(board, p, count).length > 0 && !(isFree && p[0] === 'f');
    const top = count === 1;
    const inHand = lifted?.from === p && lifted.count >= count;
    return <button type="button" class={'pat-card pat-face' + (chosen ? ' chosen' : '') + (inHand ? ' pat-lifted' : '')} key={card}
      data-waste-slot={waste?.slot} data-waste-edge={waste?.edged || undefined} data-card={card} data-count={count} data-at={p} aria-pressed={!!chosen} draggable={movable && !victory}
      aria-label={cardName(card) + ', ' + label(p) + (count > 1 ? ', ' + count + ' cards through top' : '')}
      aria-description={p === 'w' && board.draw === 3 && board.waste.length > 1 ? 'Earlier waste cards: ' + board.waste.slice(-3,-1).map(cardName).join(', ') : undefined}
      onPointerDown={e => {
        const rect = e.currentTarget.getBoundingClientRect();
        grab.current = {card, x:e.clientX - rect.left, y:e.clientY - rect.top};
      }}
      onClick={e => choose(p, count, e.detail === 0)} onDragStart={e => {
        if (!movable || victory) {e.preventDefault(); return;}
        const source = {from: p, count};
        select(source); setHintIndex(-1);
        const transfer = e.dataTransfer!;
        transfer.effectAllowed = 'move';
        const run = packet(board, p, count);
        transfer.setData('text/plain', run.map(cardName).join(', '));
        const rect = e.currentTarget.getBoundingClientRect();
        const image = setCardDragImage(transfer, e.currentTarget, run.length, grab.current?.card === card ? grab.current :
          {x:e.clientX - rect.left, y:e.clientY - rect.top});
        const legal = landingSpots(board, source);
        const destinations = [...table.current!.querySelectorAll<HTMLElement>('[data-pile]')]
          .filter(el => legal.includes(el.dataset.pile as Pile));
        drag.current = {source, face:image, destinations};
        requestAnimationFrame(() => { if (drag.current?.source === source) lift(source); });
      }} onDragEnd={() => {
        if (drag.current) {clear(); announce('Drag canceled.');}
      }} onDblClick={() => {
        if (top && p[0] !== 'f') send({from: p, to: home(Math.floor(card / 13)), count: 1});
      }}><CardFace card={card}/></button>;
  }
  function wastePile() {
    if (!board.waste.length) return empty('w', '·');
    const top = board.waste.at(-1)!;
    let layers = wasteCards(board.waste, board.draw);
    if (flight?.priorWaste) {
      const fan = layers.filter(layer => !layer.under);
      layers = [...flight.priorWaste.filter(prior => !fan.some(layer => layer.card === prior.card)), ...fan];
    }
    return <>
      <span class="pat-card pat-waste-guide" aria-hidden="true">·</span>
      {layers.map(layer => layer.card === top ? face('w', top, 1, layer) :
        <span key={layer.card} class={'pat-card pat-waste-layer' + (layer.narrowIndex ? ' pat-fan-index' : '')}
          aria-hidden="true" data-waste-card={layer.card} data-waste-slot={layer.slot} data-waste-edge={layer.edged || undefined}>
          <CardFace card={layer.card}/>
        </span>)}
    </>;
  }
  function empty(p: Pile, mark: string) {
    return <button type="button" class="pat-card pat-space" data-at={p} data-count="0"
      aria-label={'Empty ' + label(p)} onClick={e => choose(p, 0, e.detail === 0)}>{mark}</button>;
  }
  function group(p: Pile, body: JSX.Element | JSX.Element[], extra = '') {
    const hinted = suggested && suggested !== 'draw' && suggested.to === p;
    return <div class={'pat-pile ' + extra + (target(p) ? ' legal' : '') + (hinted || dropAim === p ? ' hinted' : '')}
      data-pile={p} key={p} onClick={e => {
        if (selected && target(p) && !(e.target as HTMLElement).closest('button')) send({...selected,to:p});
      }}>{body}</div>;
  }
  function key(e: JSX.TargetedKeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Escape') {clear(); announce('Selection cleared.'); return;}
    const el = e.target as HTMLElement, p = el.dataset.at;
    if (e.key.toLowerCase() === 'z' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      history(e.shiftKey ? 1 : -1, el.closest<HTMLButtonElement>('button[data-at]'));
      return;
    }
    if (!p || !e.key.startsWith('Arrow')) return;
    const enabled = Array.from(table.current?.querySelectorAll<HTMLButtonElement>('button[data-at]:not(:disabled)') ?? []);
    let dest: HTMLButtonElement | undefined;
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      const group = enabled.filter(button => button.dataset.at === p);
      dest = group[group.indexOf(el as HTMLButtonElement) + (e.key === 'ArrowDown' ? 1 : -1)];
    } else {
      const row = el.closest('.pat-row');
      const piles = [...new Set(enabled.filter(button => button.closest('.pat-row') === row).map(button => button.dataset.at))];
      const next = piles[piles.indexOf(p) + (e.key === 'ArrowRight' ? 1 : -1)];
      const choices = enabled.filter(button => button.dataset.at === next);
      dest = choices.find(button => button.dataset.count === el.dataset.count) ?? choices.at(-1);
    }
    if (dest) {e.preventDefault(); dest.focus();}
  }
  const collectionSeeds = certified[draw];
  const verified = !isFree && collection === 'verified';
  const entry = seed ? Number(seed) : null;
  const validEntry = entry === null || (Number.isInteger(entry) && entry >= 1 && entry <= collectionSeeds.length);
  function dealDescription() {
    if (!verified) return 'Leave blank for a random deal from one billion numbers, or enter a deal number to replay it.';
    const total = collectionSeeds.length.toLocaleString();
    if (!validEntry) return 'Enter a collection entry from 1 to ' + total + '.';
    if (entry !== null) return 'Entry ' + entry.toLocaleString() + ' · Deal #' + collectionSeeds[entry - 1];
    const remaining = unplayedCount(collectionSeeds.length, session.dealBook?.seen[draw] ?? '');
    if (!remaining) return 'All entries played. Leave blank to start a new shuffle.';
    return remaining.toLocaleString() + ' unplayed of ' + total + '. Leave blank to pick an unplayed deal.';
  }
  function startDeal(nextDraw: Draw, nextCollection: Collection, requested = '') {
    const next = dealSession(variant, nextDraw, nextCollection, requested, live.current);
    needsDeal.current = true;
    setFinish(null); clear(); setDialog(null); sound('draw'); announce('Deal #' + next.seed + ' is ready.'); persist(next);
  }
  function dealAgain() { startDeal(board.draw, activeCollection); }
  function openSettings() {
    pauseFinish(); setSeed(''); setDraw(board.draw); setCollection(activeCollection); setDialog('settings');
  }
  return <section class={'pat-game ' + (isFree ? 'pat-free' : 'pat-klondike')}>
    <header class="pat-heading"><h1>{title}</h1>
      <div class="pat-actions">
          <FullScreenButton/>
        <button class="pat-utility" type="button" aria-label="Rules" title="Rules" aria-haspopup="dialog" onClick={() => { pauseFinish(); setDialog('rules'); }}>
          <Icon name="info" size={19}/><span>Rules</span></button>
        <button class="pat-utility" type="button" aria-label="Deal settings" title="Deal settings" aria-haspopup="dialog" onClick={openSettings}>
          <Icon name="sets" size={19}/><span>Settings</span></button>
        <NewGameButton newItem="deal" onClick={dealAgain}/>
      </div>
    </header>
    {dialog === 'rules' && <GameDialog title={title + ' rules'} onClose={() => setDialog(null)}>
      <p>Collect all four suits from ace to king. Build columns down one rank, alternating red and black.</p>
      <p>{isFree ? 'Store one card in each free cell. Any card can start an empty column. Move an ordered run when there are enough spare cells and empty columns to carry it one card at a time.'
        : 'Only a king can fill an empty column. Draw from the stock and play the top waste card. Recycle the waste whenever the stock empties. You may return a foundation card to a column.'}</p>
      <p>Tap a card and a highlighted destination, or drag between piles. For a run, select its highest rank. Tab between cards or use arrows within the board. Enter or Space selects. Escape clears the selection. A hint highlights one move and explains its value. Next hint shows another. Collect sends safe cards to their foundations. When the remaining deal has a verified finish, choose Auto-finish to watch it play out. Pause returns the table to you.</p>
    </GameDialog>}
    {dialog === 'settings' && <GameDialog title="Deal settings" onClose={() => setDialog(null)}>
      <CardDisplaySettings table/>
      <form class="pat-setup" onSubmit={e => {
        e.preventDefault();
        if (!verified || validEntry) startDeal(draw, collection, seed);
      }}>
        {!isFree && <><label>Draw<select aria-label="Draw" value={draw} onChange={e => {setDraw(Number(e.currentTarget.value) as Draw); setSeed('');}}>
          <option value="1">1 card</option><option value="3">3 cards</option></select></label>
          <label>Collection<select aria-label="Collection" value={collection} onChange={e => {setCollection(e.currentTarget.value === 'verified' ? 'verified' : 'any'); setSeed('');}}>
            <option value="any">All numbered deals</option><option value="verified">Certified winnable ({collectionSeeds.length.toLocaleString()})</option></select></label></>}
        {verified ? <label class="pat-number">Collection entry<input type="number" min="1" max={collectionSeeds.length} step="1" inputMode="numeric" value={seed}
          placeholder="Random" onInput={e => setSeed(e.currentTarget.value)} /></label>
          : <label class="pat-number">Deal number<input value={seed} inputMode="numeric" pattern="[0-9]{1,10}" maxLength={10} placeholder="Random" onInput={e => setSeed(e.currentTarget.value)}/></label>}
        <p class="pat-deal-detail" role="status">{dealDescription()}</p>
        <div class="pat-form-actions">
          <button type="button" onClick={() => setDialog(null)}>Cancel</button>
          <NewGameButton type="submit" disabled={verified && !validEntry}>Start deal</NewGameButton>
        </div>
      </form>
    </GameDialog>}
    <div class="pat-felt" onDragOver={dragOver} onDrop={drop} onDragLeave={e => {
      if (drag.current && !e.currentTarget.contains(e.relatedTarget as Node | null)) aim(undefined);
    }}>
      <div class="pat-score">{showWin ? <h2>All four suits collected!</h2> : <span>{mode} <b>·</b> Deal #{session.seed}</span>}<span>{session.cursor} {session.cursor === 1 ? 'move' : 'moves'} <b>·</b> {victory && flight ? 51 : progress(board)}/52</span></div>
      <div class="pat-scroll" key={session.runId}><div class="pat-board" ref={table} inert={!!finish} onKeyDown={key}>
        <div class="pat-row pat-pile-captions"><span>{isFree ? board.cells.filter(c => c === null).length + ' free cells' : 'Stock & waste'}</span><span>Foundations</span></div>
        <div class="pat-row pat-upper">
        {isFree ? board.cells.map((c, i) => group(cell(i), <>
          {i === 0 && <span class="pat-card pat-deck-start" aria-hidden="true"><CardBack/></span>}
          {c === null ? empty(cell(i), '◇') : face(cell(i), c, 1)}
        </>))
          : <><div class={'pat-pile' + (suggested === 'draw' ? ' hinted' : '')}><button class={'pat-card ' + (board.stock.length ? 'pat-stock' : 'pat-space')}
              data-stock="" data-at="stock" disabled={victory || !board.stock.length && !board.waste.length}
              aria-label={board.stock.length ? 'Draw from stock, ' + board.stock.length + ' cards' : 'Recycle waste'}
              onClick={() => send('draw')}>{board.stock.length ? <><CardBack/><span class="pat-stock-count">{board.stock.length}</span></> : '↻'}</button></div>
            {group('w', wastePile(), 'pat-waste')}<div class="pat-spacer"/></>}
        {board.foundations.map((n, i) => group(home(i), n ? <>
          {n > 1 && <span class="pat-card pat-foundation-under" aria-hidden="true"><CardFace card={i * 13 + n - 2}/></span>}
          {face(home(i), i * 13 + n - 1, 1)}
        </> : empty(home(i), symbols[i]), 'pat-home'))}
        </div>
        <div class="pat-row pat-columns">{board.columns.map((col, i) => group(tab(i), col.length ? col.map((c, j) => j < board.hidden[i]
          ? <span class="pat-card pat-hidden" key={c} aria-hidden="true"><CardBack/></span> : face(tab(i), c, col.length - j)) : empty(tab(i),'◇')))}
          {showWin && <div class="pat-win-display"><span aria-hidden="true">♣ ♦ ♠ ♥</span><strong>Deal won!</strong></div>}
        </div>
      </div></div>
      <div class="pat-tools"><button disabled={!!finish || session.cursor === 0} onClick={() => history(-1)}>↶ Undo</button>
        <button disabled={!!finish || session.cursor === session.actions.length} onClick={() => history(1)}>↷ Redo</button>
        {showWin ? <NewGameButton class="pat-deal-again" onClick={dealAgain}>Deal again</NewGameButton> : <>
          <button disabled={!!finish} onClick={showHint}>{hintIndex < 0 || hints.length < 2 ? 'Hint' : 'Next hint'}</button>
          {finish || solution ? <button type="button" class="pat-auto-finish"
            aria-label={finish ? 'Pause auto-finish' : 'Auto-finish'} onClick={finish ? pauseFinish : startFinish}>
            {finish ? 'Pause' : 'Auto-finish'}</button>
            : <button disabled={!autoFoundation(board)} aria-label="Collect safe foundation cards" onClick={clearSafe}>Collect</button>}</>}
      </div>
      <div class="pat-feedback">
        <p class="pat-notice" role="status" aria-live="polite">
          {showWin ? mode + ' · Deal #' + session.seed + ' complete.' : victory ? 'Collecting the last card…' : finish ? 'Auto-finishing the deal…' : notice || 'Select a card or an ordered run.'}
        </p>
        {showShortcuts && selected && movingCard !== undefined &&
          <div class="pat-landings" role="group" aria-label={'Destinations for ' + cardName(movingCard)}>
            <strong aria-hidden="true">{glyph(movingCard)}{selected.count>1?' +'+(selected.count-1):''} →</strong>
            {shortcuts.map(to=><button key={to} type="button" aria-label={'Move ' + cardName(movingCard) + ' to ' + label(to)}
              onClick={e=>{
                const keyboard = e.detail === 0;
                if (send({...selected,to}) && keyboard) nextFocus.current = to;
              }}>{destinationText(board,to)}</button>)}
          </div>}
      </div>
    </div>
  </section>;
}

