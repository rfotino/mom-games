import type { ComponentChildren, JSX } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { CardDisplaySettings } from '../../shared/CardDisplaySettings';
import { FullScreenButton } from '../../shared/FullScreen';
import { columnsName } from '../../shared/catalog';
import { GameDialog } from '../../shared/GameDialog';
import { NewGameButton } from '../../shared/NewGameButton';
import { Icon } from '../../shared/icons';
import { library } from '../../shared/storage';
import type { Settings } from '../../shared/types';
import { legalActions, type Action } from './rules';
import type { RoomGame } from './room-types';
import { tone, type Face } from './faces';
import '../../shared/playing-card.css';
import './columns.css';

type Panel = 'rules' | 'settings' | 'scores' | null;

function number(value: number) {
  return String(value).replace('-', '−');
}

function FaceMark({value}: {value: Face}) {
  if (typeof value === 'number') return <b class="lc-number">{number(value)}</b>;
  if (value === 'hidden') return <span class="lc-back-mark" aria-hidden="true">◇</span>;
  return null;
}

function points(grid: Face[]) {
  return grid.reduce<number>((sum, card) => sum + (typeof card === 'number' ? card : 0), 0);
}

function shown(grid: Face[]) {
  return grid.filter(card => typeof card === 'number').length;
}

function Seat({seat, grid, slots, onCard, turn, opening, inspect, name, self = false, family}: {
  seat: number; grid: Face[]; slots?: Set<number>; onCard?: (slot: number, keyboard: boolean) => void;
  turn: boolean; opening: boolean; inspect?: () => void; name: string; self?: boolean; family: boolean;
}) {
  const up = opening ? shown(grid) : 0;
  const total = points(grid);
  const heading = <>
    {!self && (family ? <span class="family-monogram" data-seat-color={seat} aria-hidden="true">{Array.from(name)[0]}</span> : <img src={'./art/hearts-' + name.toLowerCase() + '.webp'} width={36} height={36} alt=""/>)}
    <span class="lc-name">{self ? turn ? <span class="lc-turn-flag">Your turn</span> : 'Your cards' : name}</span>
    {opening ? <span class="lc-subtotal" data-ready={up === 2 || undefined} title={up + ' of 2 cards revealed. Showing ' + total}>
      {up === 2 ? <>Ready · <b>{total}</b></> : <>{up}/2 up</>}
    </span> : <span class="lc-subtotal" title="Sum of the numbers showing">Showing <b>{total}</b></span>}
    {inspect && <span class="lc-view-icon"><Icon name="expand" size={12}/></span>}
  </>;
  function arrow(event: JSX.TargetedKeyboardEvent<HTMLButtonElement>, index: number) {
    const steps: Record<string,number> = {ArrowLeft:-1, ArrowRight:1, ArrowUp:-4, ArrowDown:4};
    const delta = steps[event.key];
    if (!delta || !slots) return;
    event.preventDefault();
    const cards = event.currentTarget.parentElement!.children;
    for (let i=1; i<=12; i++) {
      const target = (index + delta*i + 48) % 12;
      if (slots.has(target)) {
        (cards[target] as HTMLButtonElement).focus();
        break;
      }
    }
  }
  const cards = <span class="lc-grid">
      {grid.map((value,index) => {
        const label = 'Row ' + (Math.floor(index / 4) + 1) + ', column ' + (index % 4 + 1) + ', ' +
          (value === null ? 'cleared' : value === 'hidden' ? 'face down' : number(value));
        return self ? <button key={index} type="button" class="lc-card" data-tone={tone(value)} data-slot={index}
          aria-label={label} disabled={!slots?.has(index)} onClick={e => onCard?.(index,e.detail === 0)} onKeyDown={e=>arrow(e,index)}>
          <FaceMark value={value}/>
        </button> : <span key={index} class="lc-card" data-tone={tone(value)} data-slot={index} role="img" aria-label={label}><FaceMark value={value}/></span>;
      })}
  </span>;
  const content = <><span class="lc-seat-head">{heading}</span>{cards}</>;
  return <section class={'lc-seat ' + (self ? 'lc-self' : 'lc-rival')} data-seat={seat} data-active={turn || undefined} aria-label={self ? 'Your grid' : name + '’s grid'}>
    {inspect ? <button class="lc-inspect-button" onClick={inspect} type="button" aria-label={'Inspect ' + name + '’s cards'}>{content}</button> : content}
  </section>;
}

export function standing(scores: number[], self: number, names: string[]) {
  const low = Math.min(...scores);
  const won = scores.flatMap((value, seat) => value === low ? [seat] : []);
  if (won.length > 1) return won.map(seat => names[seat]).join(' & ') + ' share the win';
  return won[0] === self ? 'You win the match' : names[won[0]] + ' wins the match';
}

function ScoreTable({match, names}: {match: RoomGame; names: string[]}) {
  const round = match.history.at(-1);
  return <table class="lc-scores">
    <thead><tr><th scope="col">Player</th><th scope="col">{round ? 'Round ' + round.round : 'Round'}</th><th scope="col">Total</th></tr></thead>
    <tbody>{names.map((name,seat) => {
      const doubled = round && round.points[seat] !== round.raw[seat];
      return <tr key={seat} data-you={seat === match.seat || undefined}><th scope="row">{name}</th>
        <td>{doubled && <small>{number(round.raw[seat])} × 2 = </small>}{round ? number(round.points[seat]) : '—'}</td>
        <td><strong>{number(match.scores[seat])}</strong></td></tr>;
    })}</tbody>
  </table>;
}

function eventText(match: RoomGame, names: string[]) {
  const e = match.last;
  if (e.cleared.length) {
    const c = e.cleared[0];
    return names[c.seat] + ' cleared a column of ' + number(c.value) + 's.';
  }
  const who = names[e.seat];
  if (e.type === 'deal') return 'Lowest score wins.';
  if (e.type === 'draw') return who + ' drew from the stock.';
  if (e.type === 'take') return who + ' took the ' + number(match.heldValue!) + '.';
  if (e.type === 'discard') return who + ' discarded ' + number(match.discardTop!) + '.';
  const c = e.index === null ? null : match.grids[e.seat][e.index];
  if (typeof c === 'number' && e.type === 'swap') return who + ' placed ' + number(c) + ' and discarded ' + number(match.discardTop!) + '.';
  if (typeof c === 'number') return who + ' turned up ' + number(c) + '.';
  return '';
}

function instructions(match: RoomGame, names: string[]) {
  const you = match.turn === match.seat;
  if (match.phase === 'roundOver' || match.phase === 'over') return '';
  if (match.phase === 'opening') {
    return ['Reveal two of your cards', 'Reveal one more card', 'Your cards are ready'][shown(match.grids[match.seat])];
  }
  if (!you) return names[match.turn] + '’s turn';
  if (match.phase === 'draw') return 'Draw a card or take the discard';
  if (match.phase === 'reveal') return 'Turn over one face-down card';
  return match.source === 'discard'
    ? 'Choose one of your cards to swap'
    : 'Swap in ' + number(match.heldValue!) + ' or discard it';
}

function openingStatus(match: RoomGame, names: string[]) {
  const waiting = names.filter((_,seat) => shown(match.grids[seat]) < 2);
  if (shown(match.grids[match.seat]) === 2 && waiting.length === 1)
    return 'Waiting for ' + waiting[0] + ' to reveal.';
  return (names.length - waiting.length) + ' of ' + names.length + ' players ready.';
}

function motion(table: HTMLElement, old: RoomGame, next: RoomGame, duration: number) {
  const animations: Animation[] = [];
  const ghosts: HTMLElement[] = [];
  const root = table.getBoundingClientRect();
  const cell = (seat: number, index: number) => table.querySelector<HTMLElement>('[data-seat="' + seat + '"] [data-slot="' + index + '"]');
  const pile = (key: string) => table.querySelector<HTMLElement>('.lc-' + key + ' .lc-card');
  function fly(from: HTMLElement | null, to: HTMLElement | null, value: Face, delay=0) {
    if (!from || !to) return;
    const rect = (element: HTMLElement) => {
      const visible = element.getBoundingClientRect();
      if (visible.width) return visible;
      const summary = element.closest('.lc-rival')?.querySelector('.lc-seat-head')?.getBoundingClientRect();
      if (!summary?.width) return visible;
      const size = Math.min(summary.height * .7, summary.width);
      return new DOMRect(summary.left + (summary.width - size * .84) / 2, summary.top + (summary.height - size) / 2, size * .84, size);
    };
    const a = rect(from), b = rect(to);
    if (!a.width || !b.width) return;
    const ghost = document.createElement('span');
    ghost.className = 'lc-card lc-flight';
    ghost.dataset.tone = tone(value);
    ghost.setAttribute('aria-hidden','true');
    const mark = document.createElement('b');
    mark.className = typeof value === 'number' ? 'lc-number' : 'lc-back-mark';
    mark.textContent = typeof value === 'number' ? number(value) : '◇';
    ghost.append(mark);
    Object.assign(ghost.style,{left:(a.left-root.left)+'px',top:(a.top-root.top)+'px',width:a.width+'px',height:a.height+'px'});
    table.append(ghost);
    ghosts.push(ghost);
    const animation = ghost.animate([
      {transform:'translate(0,0) scale(1) rotate(-4deg)',opacity:0},
      {opacity:1,offset:.09},
      {opacity:1,offset:.9},
      {transform:'translate('+(b.left-a.left)+'px,'+(b.top-a.top)+'px) scale('+b.width/a.width+','+b.height/a.height+')',opacity:0},
    ],{duration,delay,easing:'cubic-bezier(.2,.65,.25,1)',fill:'both'});
    animation.onfinish = () => ghost.remove();
    animations.push(animation);
  }
  const e = next.last;
  const target = e.index === null ? null : cell(e.seat,e.index);
  if (e.type === 'draw' || e.type === 'take') {
    const value = next.heldValue ?? 'hidden';
    fly(pile(e.type === 'draw' ? 'stock' : 'discard'),pile('held'),value);
  } else if (e.type === 'discard') fly(pile('held'),pile('discard'),next.discardTop);
  else if (e.type === 'swap') {
    const previous = old.grids[e.seat][e.index!];
    const placed = next.grids[e.seat][e.index!];
    fly(target,pile('discard'),previous === 'hidden' && !e.cleared.length ? next.discardTop : previous);
    const cleared = e.cleared.find(c => c.seat === e.seat && c.column === e.index! % 4);
    fly(pile('held'),target,old.heldValue ?? placed ?? cleared?.value ?? 'hidden',30);
  }
  for (let seat=0; seat<next.grids.length; seat++) {
    next.grids[seat].forEach((card,index) => {
      if (typeof card !== 'number' || typeof old.grids[seat][index] === 'number' || (e.type === 'swap' && seat === e.seat && index === e.index)) return;
      const revealed = cell(seat,index);
      if (revealed) animations.push(revealed.animate([
        {transform:'perspective(220px) rotateY(85deg)'}, {transform:'perspective(220px) rotateY(0)'},
      ], {duration, delay: seat === e.seat && index === e.index ? 0 : 90 + index * 20, fill:'backwards'}));
    });
  }
  for (const c of e.cleared) {
    for (let row=0; row<3; row++) fly(cell(c.seat,row*4+c.column),pile('discard'),c.value,Math.round(duration*.7)+row*45);
  }
  return () => {
    for (const animation of animations) animation.cancel();
    for (const ghost of ghosts) ghost.remove();
  };
}

export interface TableProps {
  match: RoomGame;
  names: string[];
  settings: Settings;
  move: (action: Action) => void;
  onNext: () => void;
  onReset?: () => void;
  onPause?: (paused: boolean) => void;
  family?: boolean;
  blocked?: boolean;
  notice?: ComponentChildren;
  roomTools?: ComponentChildren;
}

export function ColumnsTable({match, names, settings, move, onNext, onReset, onPause, family = false,
  blocked = false, notice, roomTools}: TableProps) {
  const [panel, setPanel] = useState<Panel>(null);
  const [inspect, setInspect] = useState<number | null>(null);
  const table = useRef<HTMLDivElement>(null);
  const previous = useRef<RoomGame | null>(null);
  const focusGrid = useRef(false);
  const ended = match.phase === 'roundOver' || match.phase === 'over';
  const opening = match.phase === 'opening';
  const activeSeat = opening || ended ? undefined : match.turn;
  const actions = blocked || panel || inspect !== null ? [] : legalActions(match);
  const slots = new Set(actions.flatMap(a => 'index' in a ? [a.index] : []));
  const can = (kind: Action['type']) => actions.some(a => a.type === kind);
  const rivals = names.map((_, index) => (index + match.seat + 1) % names.length).filter(seat=>seat !== match.seat);

  useLayoutEffect(()=>{ onPause?.(panel !== null || inspect !== null); },[panel,inspect,onPause]);
  useLayoutEffect(()=>{
    if (!focusGrid.current || blocked) return;
    focusGrid.current = false;
    const target = table.current?.querySelector<HTMLElement>('.lc-self button:enabled') ??
      table.current?.querySelector<HTMLElement>('.lc-stock:enabled, .lc-status, .lc-scoreboard button:enabled');
    target?.focus({preventScroll:true});
  },[match.revision,blocked]);
  useLayoutEffect(()=>{
    const old = previous.current;
    previous.current = match;
    if (!old || !table.current || old.round !== match.round || old.revision >= match.revision ||
      (old.revision + 1 !== match.revision && !(old.phase === 'opening' && match.last.type === 'open')) ||
      settings.reducedMotion || settings.speed === 'instant' || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    return motion(table.current,old,match,settings.speed === 'fast' ? 145 : 310);
  },[match.revision, match.round, settings.reducedMotion, settings.speed]);

  const draw = match.heldValue ?? (match.source ? 'hidden' : null);
  const discardAction = can('discard') ? 'discard' : can('take') ? 'take' : undefined;
  const discardLabel = discardAction === 'discard' ? 'Discard here' : discardAction === 'take' ? 'Take discard' : 'Discard';
  const discardName = discardAction === 'discard' ? 'Discard here, drawn card ' + number(match.heldValue!) :
    discardAction === 'take' ? 'Take discard ' + number(match.discardTop!) :
    match.discardTop === null ? 'Discard pile, empty' : 'Discard pile, ' + number(match.discardTop);
  function chooseDiscardPile(event: JSX.TargetedMouseEvent<HTMLButtonElement>) {
    if (!discardAction) return;
    focusGrid.current = event.detail === 0;
    move({type:discardAction});
  }
  const scoreRound = match.history.at(-1);
  return <section class={family ? 'lc-game lc-family-table' : 'lc-game'}>
    <header class="lc-header"><h1>{columnsName}</h1><div class="lc-tools">
      <FullScreenButton/>
      <button type="button" title="Rules" aria-label="Rules" aria-haspopup="dialog" onClick={()=>setPanel('rules')}><Icon name="info" size={18}/><span>Rules</span></button>
      <button type="button" title="Game settings" aria-label="Game settings" aria-haspopup="dialog" onClick={()=>setPanel('settings')}><Icon name="sets" size={18}/><span>Game settings</span></button>
      {family ? roomTools : <NewGameButton newItem="match" onClick={onReset!}/>}
    </div></header>
    {notice}
    <div ref={table} class="lc-table" data-phase={match.phase} data-turn={activeSeat} data-closer={match.closer ?? undefined}>
      <div class="lc-table-head"><b>Round {match.round}</b>{match.closer !== null && !ended && <span class="lc-final-tag">Final turns</span>}
        {!family && <a class="lc-family-link" href="#/columns/online">Play with family</a>}
        <button type="button" aria-haspopup="dialog" onClick={()=>setPanel('scores')}><Icon name="stats" size={16}/> Scores</button>
      </div>
      <div class="lc-opponents" data-crowded={rivals.length > 3 || undefined} style={family ? {'--lc-rivals': rivals.length} : undefined}>
        {rivals.map(seat=><Seat key={seat} seat={seat} name={names[seat]} family={family} grid={match.grids[seat]} opening={opening} turn={activeSeat===seat} inspect={()=>setInspect(seat)}/>)}
      </div>
      <div class="lc-play">
        <div class="lc-center">
          {ended ? <section class="lc-scoreboard" aria-label="Round scoring">
            <h2>{match.phase==='over' ? standing(match.scores,match.seat,names) : 'Round ' + match.round + ' complete'}</h2>
            {scoreRound && <p>{names[scoreRound.closer]} closed the round.</p>}
            <ScoreTable match={match} names={names}/>
            {match.phase === 'over' ? (onReset ? <button class="lc-primary" disabled={blocked} onClick={onReset}><Icon name="refresh" size={16}/> Play again</button> : <p>Waiting for the host to deal again.</p>) : <button class="lc-primary" disabled={blocked} onClick={onNext}>Next round <span aria-hidden="true">→</span></button>}
          </section> : <>
            <div class="lc-status" tabIndex={-1} role="status" aria-live="polite" aria-atomic="true">
              <h2>{instructions(match,names)}</h2>
              <p>{opening ? openingStatus(match,names) : discardAction === 'discard' ? 'Choose a card in your grid or the discard pile.' : eventText(match,names)}</p>
            </div>
          </>}
          <div class="lc-piles" aria-label="Table piles" role="group" data-quiet={ended || undefined}>
            <button class="lc-stock lc-pile" aria-label="Draw from stock" type="button" disabled={!can('draw')} onClick={e=>{
              focusGrid.current = e.detail === 0;
              move({type:'draw'});
            }}>
              <span class="lc-card" data-tone="back"><FaceMark value="hidden"/></span><span class="lc-pile-label">{can('draw') ? 'Draw' : 'Stock'}</span>
            </button>
            <button class="lc-discard lc-pile" type="button" aria-label={discardName} disabled={!discardAction} onClick={chooseDiscardPile}>
              <span class="lc-card" data-tone={tone(match.discardTop)}><FaceMark value={match.discardTop}/></span><span class="lc-pile-label">{discardLabel}</span>
            </button>
            <div class="lc-held lc-pile" aria-label={match.source ? 'Held card '+(draw==='hidden' ? 'face down' : draw) : 'No card held'}>
              <span class="lc-card" data-tone={tone(draw)}><FaceMark value={draw}/></span>
              <span class="lc-pile-label">{match.source ? match.turn !== match.seat ? names[match.turn]+'’s draw' : 'Your card' : 'Drawn card'}</span>
            </div>
          </div>
        </div>
        <Seat seat={match.seat} self name={names[match.seat]} family={family} grid={match.grids[match.seat]} opening={opening} turn={activeSeat===match.seat} slots={slots} onCard={(index,keyboard)=>{
          focusGrid.current = keyboard;
          const action = actions.find(a=>'index' in a && a.index===index);
          if (action) move(action);
        }}/>
      </div>
    </div>
    {panel === 'rules' && <GameDialog title="Rules" onClose={()=>setPanel(null)}>
      <p>{columnsName} uses the rules of Magilano’s SKYJO. Keep your total low over several rounds. Each number is worth its printed value, from −2 to 12.</p>
      <p>Everyone reveals two cards from their own grid at the same time. Once everyone is ready, the highest opening sum starts the first round. On your turn, take the visible discard and swap it with any of your cards, or draw from the stock. After drawing from the stock, choose a card in your grid to replace it. To give up the draw instead, choose the discard pile, then turn over one of your face-down cards.</p>
      <p>Three equal numbers face up in a vertical column clear together and score zero. When someone reveals their last card, each other player gets one final turn. Reveal the remaining cards, clear any matching columns and add up the round.</p>
      <p>If the player who closed has a positive round score and someone ties or beats it, the closer’s round score doubles. The closer opens the next round. When any total reaches 100, the lowest total wins. Players tied for lowest share the win.</p>
    </GameDialog>}
    {panel === 'settings' && <GameDialog title="Game settings" onClose={()=>setPanel(null)}>
      <CardDisplaySettings table/>
      <label class="lc-setting"><strong>Play speed</strong><select value={settings.speed} onChange={e=>library.updateSettings({...library.settings,speed:e.currentTarget.value as Settings['speed']})}>
        <option value="normal">Normal</option><option value="fast">Fast</option><option value="instant">Instant</option>
      </select></label>
    </GameDialog>}
    {panel === 'scores' && <GameDialog title="Scores" onClose={()=>setPanel(null)}>
      <p>{match.phase === 'over' ? standing(match.scores,match.seat,names) : 'Lowest total wins when a player reaches 100.'}</p>
      <ScoreTable match={match} names={names}/>
    </GameDialog>}
    {inspect !== null && <GameDialog title={names[inspect] + '’s cards'} onClose={()=>setInspect(null)}>
      <div class="lc-inspect"><Seat seat={inspect} name={names[inspect]} family={family} grid={match.grids[inspect]} opening={opening} turn={activeSeat===inspect}/></div>
    </GameDialog>}
  </section>;
}
