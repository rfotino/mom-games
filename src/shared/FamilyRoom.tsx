import type { ComponentChildren, JSX } from 'preact';
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { GameDialog } from './GameDialog';
import { FullScreenButton } from './FullScreen';
import { Icon } from './icons';
import { readRoomSetting, requestRoom, RoomError, seatKey, writeRoomSetting, type FamilyGame, type FamilyView } from './family-client';
import type { GameProps, Settings } from './types';
import './family-room.css';

export interface OnlineProps {
  roomId?: string;
  settings: Settings;
  sound: GameProps['sound'];
}
export interface FamilyTableProps<Game, Action> {
  game: Game;
  players: string[];
  humans: number;
  activeSeats?: number[];
  isHost: boolean;
  blocked: boolean;
  settings: Settings;
  sound: GameProps['sound'];
  move: (action: Action) => Promise<FamilyView<Game> | undefined>;
  notice: ComponentChildren;
  roomTools: ComponentChildren;
}

interface Props<Game, Action> extends OnlineProps {
  variant: FamilyGame;
  title: string;
  illustration: ComponentChildren;
  createSettings?: ComponentChildren;
  createOptions?: object;
  renderTable: (props: FamilyTableProps<Game, Action>) => ComponentChildren;
  renderRoomPlayers?: (room: FamilyView<Game>, game: Game, connected: boolean) => ComponentChildren;
  seatOrder?: (game: Game) => number[];
  seatNames?: (game: Game) => string[];
  onUpdate?: (room: FamilyView<Game>, sound: GameProps['sound']) => void;
}

const roomPath = (variant: FamilyGame, id: string) => '#/' + variant + '/room/' + id;
const unavailable = 'Connection lost. Reconnecting to your table…';
const checkingMove = 'Checking whether that move reached the table…';

function Invite({path,title}: {path:string;title:string}) {
  const link = new URL(location.href);
  link.search = '';
  link.hash = path;
  const url = link.href;
  const field = useRef<HTMLInputElement>(null);
  const [feedback,setFeedback] = useState('');
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setFeedback('Link copied.');
    } catch {
      field.current?.focus();
      field.current?.select();
      setFeedback('Select Copy to copy the invitation.');
    }
  }
  async function share() {
    try { await navigator.share({title:title + ' · Mom Games',url}); }
    catch (error) { if (!(error instanceof DOMException && error.name === 'AbortError')) await copy(); }
  }
  return <div class="family-invite">
    <label>Invitation link<input ref={field} readOnly type="text" value={url} onFocus={e=>e.currentTarget.select()}/></label>
    <div class="family-invite-tools">
      {typeof navigator.share === 'function' && <button type="button" onClick={share}>Share invite</button>}
      <button type="button" onClick={copy}>Copy link</button>
      <span role="status">{feedback}</span>
    </div>
  </div>;
}

function Roster<Game>({room, names = room.players, seatOrder}: {room:FamilyView<Game>; names?:string[]; seatOrder?:number[]}) {
  return <ol class="family-roster" aria-label="Players in room">
    {names.map((name,seat) => {
      if (room.activeSeats && !room.activeSeats.includes(seat)) return null;
      const player = seatOrder ? seatOrder.indexOf(seat) : seat;
      const computer = player < 0 || player >= room.players.length;
      return <li key={seat}>
        <span class="family-monogram" data-seat-color={seat % 8} aria-hidden="true">{Array.from(name)[0]}</span>
        <strong>{name}</strong>
        {computer && <small>Computer</small>}{player === room.host && <small>Host</small>}{player === room.seat && <small>You</small>}
      </li>;
    })}
  </ol>;
}

export function FamilyRoom<Game, Action>({roomId,settings,sound,variant,title,illustration,createSettings,createOptions,renderTable,renderRoomPlayers,seatNames,seatOrder,onUpdate}: Props<Game, Action>) {
  const fourSeats = variant === 'hearts' || variant === 'spades';
  const sharedWords = variant === 'words';
  const pollMs = variant === 'columns' ? 1000 : 480;
  const capacity = fourSeats ? 4 : 8;
  const base = '#/' + variant;
  const [room,setRoom] = useState<FamilyView<Game> | null>(null);
  const [name,setName] = useState(()=>readRoomSetting(variant,'name'));
  const [pending,setPending] = useState(false);
  const [problem,setProblem] = useState('');
  const [connected,setConnected] = useState(navigator.onLine);
  const [missing,setMissing] = useState(false);
  const [showRoom,setShowRoom] = useState(false);
  const alive = useRef(true), sending = useRef(false), reading = useRef(false);
  const epoch = useRef(0), retryAt = useRef(0), last = useRef<FamilyView<Game> | null>(null);
  const currentSound = useRef(sound);
  currentSound.current = sound;

  function accept(next: FamilyView<Game>) {
    const old = last.current;
    if (old && next.id === old.id) {
      if (next.revision < old.revision) return;
      if (next.revision === old.revision) {
        if (!sharedWords && (next.seat === old.seat || old.seat !== null)) return;
        if (sharedWords && old.seat === next.seat && old.activeSeats?.length === next.activeSeats?.length &&
          next.activeSeats?.every((seat, i) => seat === old.activeSeats?.[i])) return;
      }
    }
    last.current = next;
    setRoom(next);
    if (next.seat !== null) writeRoomSetting(variant,'recent',next.id);
    if (old && next.game && old.revision !== next.revision && !document.hidden)
      onUpdate?.(next,currentSound.current);
  }

  const refresh = useCallback(async (force = false) => {
    if (!roomId || !alive.current || reading.current || sending.current || document.hidden ||
      (!force && Date.now() < retryAt.current)) return;
    if (!navigator.onLine) { setConnected(false); return; }
    const at = epoch.current;
    reading.current = true;
    try {
      const token = readRoomSetting(variant,'seat.' + roomId);
      let state: FamilyView<Game>;
      try { state = await requestRoom<Game>(variant,'/' + roomId,token); }
      catch (error) {
        if (!(error instanceof RoomError && error.status === 401 && token)) throw error;
        state = await requestRoom<Game>(variant,'/' + roomId,'');
      }
      if (!alive.current || epoch.current !== at) return;
      retryAt.current = 0;
      setMissing(false);
      setConnected(true);
      setProblem(previous=>previous === checkingMove ? '' : previous);
      accept(state);
    } catch (error) {
      if (!alive.current || epoch.current !== at) return;
      if (error instanceof RoomError && error.status === 404) {
        setMissing(true);
        setConnected(true);
        if (readRoomSetting(variant,'recent') === roomId) writeRoomSetting(variant,'recent','');
        retryAt.current = Infinity;
      } else {
        setConnected(false);
        retryAt.current = Date.now() + 3000;
      }
    } finally { reading.current = false; }
  },[roomId,variant,onUpdate]);

  useEffect(()=>{
    alive.current = true;
    const online = () => {
      if (roomId) void refresh(true);
      else setConnected(navigator.onLine);
    };
    const offline = () => setConnected(false);
    online();
    const timer = roomId ? window.setInterval(()=>void refresh(),pollMs) : undefined;
    window.addEventListener('online',online);
    window.addEventListener('offline',offline);
    document.addEventListener('visibilitychange',online);
    return () => {
      alive.current = false;
      clearInterval(timer);
      window.removeEventListener('online',online);
      window.removeEventListener('offline',offline);
      document.removeEventListener('visibilitychange',online);
    };
  },[roomId,refresh,pollMs]);

  async function submit(path:string, key:string, payload:unknown, signingIn=false) {
    if (sending.current) return;
    sending.current = true;
    epoch.current++;
    setPending(true);
    setProblem('');
    let reconcile = false;
    try {
      const token = seatKey(variant,key);
      const next = await requestRoom<Game>(variant,path,token,payload);
      if (signingIn) {
        writeRoomSetting(variant,'seat.' + next.id,token);
        writeRoomSetting(variant,'recent',next.id);
        if (next.seat !== null) writeRoomSetting(variant,'name',next.players[next.seat]);
        if (!roomId) writeRoomSetting(variant,'creating','');
      }
      if (!alive.current) return;
      setConnected(true);
      if (!roomId) { location.hash = roomPath(variant,next.id); return; }
      accept(next);
      return next;
    } catch (error) {
      if (!alive.current) return;
      if (error instanceof RoomError && error.status < 500) {
        setProblem(error.message);
        reconcile = true;
      } else {
        setProblem(signingIn ? 'Couldn’t reach the room. Check your connection and try again.' : checkingMove);
        if (roomId) { setConnected(false); reconcile = true; }
      }
    } finally {
      sending.current = false;
      if (alive.current) {
        setPending(false);
        if (reconcile) void refresh(true);
      }
    }
  }
  function join(event:JSX.TargetedSubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const clean = name.trim();
    if (!clean || (sharedWords && full)) return;
    const payload = !roomId && createOptions ? {name:clean, options:createOptions} : {name:clean};
    void submit(roomId ? '/' + roomId + '/join' : '',roomId ? 'seat.' + roomId : 'creating',payload,true);
  }
  async function move(action: Action | {type:'start'}) {
    if (!roomId || !room || room.seat === null || !connected || missing) return;
    return submit('/' + roomId + '/move','seat.' + roomId,{revision:room.revision,action});
  }
  async function leave() {
    if (!roomId || sending.current) return;
    epoch.current++;
    sending.current = true;
    setPending(true);
    try {
      if (navigator.onLine) await requestRoom(variant, '/' + roomId + '/leave', readRoomSetting(variant,'seat.' + roomId), {});
    } catch {
      // A lost connection releases Word Scramble presence when its lease expires.
    } finally {
      if (alive.current) location.hash = base + '/online';
    }
  }
  const activeCount = room?.activeSeats?.length ?? room?.players.length ?? 0;
  const full = activeCount >= capacity;
  const presenceLabel = connected ? activeCount + ' online' : 'Offline';
  const nameForm = <form class="family-name" onSubmit={join}>
    <label>Your name<input required value={name} onInput={e=>setName(e.currentTarget.value)} maxLength={24}
      autoComplete="nickname" placeholder="Name at the table"/></label>
    <button type="submit" class="family-primary" disabled={pending || !name.trim() || !connected || (sharedWords && full)}>{roomId ? 'Join room' : 'Create room'}</button>
  </form>;
  const notice = <>{!connected && <div class="family-notice" role="status">
    {roomId ? unavailable : 'Connect to the internet to create a room.'}
    {roomId && <button type="button" onClick={()=>void refresh(true)}>Retry</button>}
  </div>}{problem && <div class="family-notice" role="alert">{problem}
    <button type="button" onClick={()=>setProblem('')} aria-label="Dismiss message">×</button>
  </div>}</>;
  if (roomId && room?.seat !== null && room?.game && !missing) {
    return <>
      {renderTable({game:room.game,players:room.players,humans:activeCount,activeSeats:room.activeSeats,isHost:room.seat===room.host,
        blocked:pending || !connected,move,settings,sound,notice:sharedWords && showRoom ? null : notice,
        roomTools:<button class={sharedWords ? 'family-room-button ws-invite' : 'family-room-button'} type="button"
          aria-label={sharedWords ? presenceLabel + ', view players and invite' : 'Room'} aria-haspopup="dialog" onClick={()=>setShowRoom(true)}>
          {sharedWords ? <><b class="ws-online-count" data-offline={!connected || undefined}>{presenceLabel}</b><small>Invite</small></> : 'Room'}</button>})}
      {showRoom && <GameDialog title={sharedWords ? 'Players and invites' : 'Family table'} onClose={()=>setShowRoom(false)}>
        {renderRoomPlayers && renderRoomPlayers(room,room.game,connected)}
        {!sharedWords && <p>Return to this link in the same browser to reclaim your seat.</p>}
        <Invite path={roomPath(variant,roomId)} title={title}/>
        {!renderRoomPlayers && <Roster room={room} names={seatNames?.(room.game)} seatOrder={seatOrder?.(room.game)}/>}
        {sharedWords && <div class="family-exit">{notice}
          <button type="button" disabled={pending} onClick={()=>void leave()}>Leave room</button>
          <small>You can return with the same link.</small>
        </div>}
      </GameDialog>}
    </>;
  }

  const recent = readRoomSetting(variant,'recent');
  return <section class="family-lobby" data-game={variant}>
    <header class="family-heading"><h1>{title}</h1><FullScreenButton/></header>
    <div class="family-lobby-table">
      <div class="family-illustration" aria-hidden="true">
        {illustration}
      </div>
      <div class="family-lobby-content">
        <h2>{missing ? 'Room unavailable' : sharedWords && roomId ? 'Join Word Scramble' : room?.seat != null ? 'Waiting room' : 'Play with family'}</h2>
        {notice}
        {missing ? <p>This room has expired or the invitation is incorrect. Ask for a fresh link or <a href={base + '/online'}>create a room</a>.</p>
          : !roomId ? <>
              <p>{sharedWords ? 'Start finding words right away. Share the room link so family can join your rack whenever they like.' : fourSeats ? 'Play ' + title + ' with 2–4 people, including you. Computer players fill the open seats when you start.' :
                'Create a private table for 2–8 players. Send the invitation to your group chat so everyone can join.'} {variant === 'spades' && 'The host and first guest play as partners.'}</p>
              {createSettings ? <div class="family-create">{nameForm}{createSettings}</div> : nameForm}
              {/^[a-f0-9]{24}$/.test(recent) && <a class="family-return" href={roomPath(variant,recent)}>Return to your last room</a>}
            </> : !room ? <p role="status">{connected ? 'Opening your room…' : 'Your seat is saved in this browser.'}</p>
          : room.seat === null ? <>
              <p>{sharedWords ? (full ? 'Eight people are playing. A place will open up when someone leaves.' : 'Enter your name to join the shared rack.') :
                room.started ? 'The game has started. Returning players can reopen the link in the browser they joined with.' :
                room.players.length >= capacity ? (fourSeats ? 'This table has four players and is full.' : 'This table has eight players and is full.') : 'Join ' + room.players[room.host ?? 0] + ' for a game of ' + title + '.'}</p>
              {(sharedWords || (!room.started && !full)) && nameForm}
              <Roster room={room}/>
            </> : <>
              <p>{room.seat===room.host ? 'Share the invitation and start when everyone is here.' : 'You have a seat. ' + room.players[room.host ?? 0] + ' will start the match.'}</p>
              <Invite path={roomPath(variant,roomId)} title={title}/>
              <div class="family-seats-heading"><h3>At the table</h3><span>{room.players.length} of {capacity}</span></div>
              <Roster room={room}/>
              {variant === 'spades' && room.players.length >= 2 && <p>{room.players[0]} and {room.players[1]} play as partners.</p>}
              {fourSeats && room.players.length >= 2 && room.players.length < capacity &&
                <p class="family-fill">{capacity - room.players.length === 1 ? 'One computer player will join' : 'Two computer players will join'} when the match starts.</p>}
              {room.seat===room.host && <div class="family-start"><button type="button" class="family-primary" disabled={pending || !connected || room.players.length<2} onClick={()=>void move({type:'start'})}>Start match</button>
                {room.players.length<2 && <small>One more player needed.</small>}</div>}
            </>}
      </div>
    </div>
    <a class="family-solo" href={base}><Icon name="back" size={16}/> Back to solo game</a>
  </section>;
}
