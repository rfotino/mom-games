import { Component, createRef, type ComponentChildren, type JSX } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';

export interface WordMessage {
  text: string;
  tone: string;
  id: number;
  flash?: 'valid' | 'duplicate' | 'invalid';
  word?: string;
}

interface Props {
  rack: string;
  order: number[];
  selection: number[];
  submitted: boolean;
  duplicate: (word: string) => string;
  disabled?: boolean;
  minimum: number;
  message: WordMessage;
  prompt: string;
  outcome?: ComponentChildren;
  result?: ComponentChildren;
  actions?: ComponentChildren;
  onChoose: (id: number, edit?: boolean) => void;
  onShuffle: () => void;
  onEnter: () => void;
  onErase: () => void;
  onClear: () => void;
  onTraceStep: () => void;
  onDraft: (ids: number[]) => void;
  onCancel: () => void;
}

interface TrayProps { layout: string; count: number; children: ComponentChildren }
interface TileSnapshot {
  previous: Map<string, DOMRect>;
  focusId?: string;
  duration: number;
}

class LetterTrays extends Component<TrayProps> {
  private root = createRef<HTMLDivElement>();
  private flights: Animation[] = [];

  getSnapshotBeforeUpdate(previous: TrayProps): TileSnapshot | null {
    if (previous.layout === this.props.layout) return null;
    const region = this.root.current!;
    const focused = document.activeElement;
    const focusId = focused instanceof HTMLButtonElement && region.contains(focused) ? focused.dataset.tile : undefined;
    const {motion, speed} = document.documentElement.dataset;
    const duration = motion === 'reduced' || speed === 'instant' || matchMedia('(prefers-reduced-motion: reduce)').matches
      ? 0 : speed === 'fast' ? 90 : 155;
    const positions = new Map<string, DOMRect>();
    if (duration) {
      for (const tile of region.querySelectorAll<HTMLButtonElement>('[data-tile]'))
        positions.set(tile.dataset.tile!, tile.getBoundingClientRect());
    }
    this.stopFlights();
    return {previous: positions, focusId, duration};
  }
  componentDidUpdate(_props: TrayProps, _state: unknown, snapshot: TileSnapshot | null) {
    if (!snapshot) return;
    const tiles = this.root.current!.querySelectorAll<HTMLButtonElement>('[data-tile]');
    for (const tile of tiles) {
      const id = tile.dataset.tile!;
      if (snapshot.focusId === id && document.activeElement === document.body && !tile.disabled)
        tile.focus({preventScroll:true});
      const from = snapshot.previous.get(id);
      if (!from) continue;
      const to = tile.getBoundingClientRect();
      if (!to.width || !to.height) continue;
      const x = from.left - to.left, y = from.top - to.top;
      if (Math.abs(x) + Math.abs(y) + Math.abs(from.width - to.width) + Math.abs(from.height - to.height) < 1)
        continue;
      this.flights.push(tile.animate([
        {transform: `translate(${x}px, ${y}px) scale(${from.width / to.width}, ${from.height / to.height})`, zIndex: '2'},
        {transform: 'none', zIndex: '2'},
      ], {duration:snapshot.duration, easing:'cubic-bezier(.2,.72,.25,1)'}));
    }
  }
  private stopFlights() {
    for (const flight of this.flights) flight.cancel();
    this.flights = [];
  }
  componentWillUnmount() { this.stopFlights(); }
  render({count, children}: TrayProps) {
    return <div class="ws-letter-trays" ref={this.root} style={{'--rack-count':count}}>{children}</div>;
  }
}

interface TrayPress {
  pointer: number;
  tray: HTMLDivElement;
  start: number;
  before: number[];
}

type RackSwipe = TrayPress & {kind: 'rack'; last: number; path?: number[]};
type WordDrag = TrayPress & {kind: 'word'; x: number; y: number; moved: boolean};

function moveLetter(ids: number[], from: number, to: number) {
  const result = ids.slice();
  const [letter] = result.splice(from, 1);
  result.splice(to, 0, letter);
  return result;
}

function dropPosition(drag: WordDrag, x: number, y: number) {
  const row = drag.tray;
  const bounds = row.getBoundingClientRect();
  const first = row.children[0] as HTMLElement;
  const step = (row.children[1] as HTMLElement).offsetLeft - first.offsetLeft;
  const index = Math.round((x - bounds.left - first.offsetLeft - first.offsetWidth / 2) / step);
  const inside = x >= bounds.left - 6 && x <= bounds.right + 6 && y >= bounds.top - 10 && y <= bounds.bottom + 10;
  const to = inside ? Math.max(0, Math.min(index, drag.before.length - 1)) : -1;
  return {to, step, slotLeft: first.offsetLeft + step * to, width: first.offsetWidth};
}

type DragPreview = ReturnType<typeof dropPosition> & {from: number; dx: number; dy: number};

export function WordInput({
  rack, order, selection, submitted, duplicate, disabled = false,
  minimum, message, prompt, outcome, result, actions, onChoose, onShuffle,
  onEnter, onErase, onClear, onTraceStep, onDraft, onCancel,
}: Props) {
  const gesture = useRef<RackSwipe | WordDrag>();
  const [drag, setDrag] = useState<DragPreview | null>(null);
  const keyboardTile = useRef<number>();
  const canReorder = !disabled && !submitted && selection.length > 1;
  const ignoreClick = useRef(false);
  function stopGesture() {
    const g = gesture.current;
    gesture.current = undefined;
    if ((g?.kind === 'rack' && g.path) || (g?.kind === 'word' && g.moved)) ignoreClick.current = true;
    if (g?.kind === 'word' && g.moved) setDrag(null);
    if (g?.tray.hasPointerCapture(g.pointer)) g.tray.releasePointerCapture(g.pointer);
    return g;
  }
  function cancelGesture() {
    const g = stopGesture();
    if (g?.kind === 'rack' && g.path && !disabled) {
      onDraft(g.before);
      onCancel();
    }
  }
  const cancel = useRef(cancelGesture);
  cancel.current = cancelGesture;
  useLayoutEffect(() => {
    const releaseOutside = (event: PointerEvent) => {
      if (gesture.current?.pointer === event.pointerId) cancel.current();
    };
    const blur = () => cancel.current();
    const interrupt = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && gesture.current?.kind === 'word' && gesture.current.moved) event.preventDefault();
      stopGesture();
    };
    const visibility = () => { if (document.hidden) blur(); };
    window.addEventListener('pointerup', releaseOutside);
    window.addEventListener('pointercancel', releaseOutside);
    window.addEventListener('blur', blur);
    window.addEventListener('keydown', interrupt, true);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      window.removeEventListener('pointerup', releaseOutside);
      window.removeEventListener('pointercancel', releaseOutside);
      window.removeEventListener('blur', blur);
      window.removeEventListener('keydown', interrupt, true);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, []);
  useLayoutEffect(() => {
    const g = gesture.current;
    if (!g) return;
    if (disabled || (g.kind === 'word' ? submitted || g.before !== selection : g.path && (submitted || g.path !== selection)))
      stopGesture();
  }, [disabled, selection, submitted]);

  function startTrace(event: JSX.TargetedPointerEvent<HTMLDivElement>, kind: 'word' | 'rack') {
    if (!event.isPrimary || event.button !== 0 || disabled) return;
    const start = (event.target as Element).closest<HTMLElement>('[data-tile]')?.dataset.tile;
    if (start === undefined || (kind === 'word' && !canReorder)) return;
    stopGesture();
    ignoreClick.current = false;
    keyboardTile.current = undefined;
    const press = {pointer:event.pointerId, tray:event.currentTarget, start:Number(start), before:submitted ? [] : selection};
    gesture.current = kind === 'word'
      ? {...press, kind, x:event.clientX, y:event.clientY, moved:false}
      : {...press, kind, last:press.start};
  }
  function moveTrace(event: JSX.TargetedPointerEvent<HTMLDivElement>) {
    const g = gesture.current;
    if (!g || g.pointer !== event.pointerId || g.tray !== event.currentTarget) return;
    if (!(event.buttons & 1)) { cancelGesture(); return; }
    const {clientX, clientY} = event;
    if (g.kind === 'word') {
      const dx = clientX - g.x, dy = clientY - g.y;
      if (!g.moved) {
        if (Math.hypot(dx, dy) < 6) return;
        g.tray.setPointerCapture(g.pointer);
        g.moved = true;
      }
      setDrag({...dropPosition(g, clientX, clientY), from:g.before.indexOf(g.start), dx, dy});
      return;
    }
    const slots = event.currentTarget.querySelectorAll<HTMLElement>('[data-rack-slot]');
    const slot = Array.from(slots).find(node => {
      const bounds = node.getBoundingClientRect();
      return clientX >= bounds.left && clientX <= bounds.right && clientY >= bounds.top && clientY <= bounds.bottom;
    });
    if (!slot) return;
    const tile = Number(slot.dataset.rackSlot);
    if (tile === g.last) return;
    if (!g.path) {
      event.currentTarget.setPointerCapture(event.pointerId);
      g.path = [...g.before, g.start];
    }
    const index = g.path.indexOf(tile);
    g.path = index < 0 ? [...g.path, tile] : g.path.slice(0, index + 1);
    g.last = tile;
    onDraft(g.path);
    onTraceStep();
  }
  function endTrace(event: JSX.TargetedPointerEvent<HTMLDivElement>, cancelled = false) {
    const g = gesture.current;
    if (!g || g.pointer !== event.pointerId || g.tray !== event.currentTarget) return;
    if (g.kind === 'word') {
      const from = g.before.indexOf(g.start);
      const to = g.moved && !cancelled && canReorder && selection === g.before
        ? dropPosition(g, event.clientX, event.clientY).to : -1;
      stopGesture();
      if (to >= 0) {
        if (to !== from) onDraft(moveLetter(g.before, from, to));
        g.tray.closest<HTMLElement>('.ws-table')?.focus({preventScroll:true});
      }
      return;
    }
    const bounds = g.tray.getBoundingClientRect();
    if (cancelled || event.clientX < bounds.left || event.clientX > bounds.right ||
        event.clientY < bounds.top || event.clientY > bounds.bottom) {
      cancelGesture();
      return;
    }
    stopGesture();
    if (!disabled && g.path && g.path.length >= 3) onEnter();
  }
  function wordKey(event: JSX.TargetedKeyboardEvent<HTMLDivElement>) {
    const target = (event.target as Element).closest<HTMLButtonElement>('button[data-tile]');
    if (!target || !canReorder || event.defaultPrevented || event.isComposing ||
        event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const id = Number(target.dataset.tile);
    if (event.key === 'Enter' && keyboardTile.current === id) {
      event.preventDefault();
      if (!event.repeat) {
        event.currentTarget.closest<HTMLElement>('.ws-table')?.focus({preventScroll:true});
        onEnter();
      }
      return;
    }
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const from = selection.indexOf(id);
    const to = from + (event.key === 'ArrowLeft' ? -1 : 1);
    if (from < 0 || to < 0 || to >= selection.length) return;
    onDraft(moveLetter(selection, from, to));
    keyboardTile.current = id;
  }

  function wordBlur(event: JSX.TargetedFocusEvent<HTMLDivElement>) {
    const tile = event.target;
    queueMicrotask(() => {
      if (document.activeElement !== tile) keyboardTile.current = undefined;
    });
  }

  const lostCapture = (event: JSX.TargetedPointerEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget) endTrace(event, true);
  };
  const draft = outcome ? [] : selection;
  const word = draft.map(id => rack[id]).join('');
  const confirmed = !!message.flash && message.word === word;
  const known = submitted || confirmed ? '' : duplicate(word);
  const flash = confirmed ? message.flash : known ? 'duplicate' : undefined;
  const feedback = confirmed ? message.text : known || message.text || (word ? 'Current word: ' + word.toUpperCase() : prompt);

  function tile(id: number, index: number, picked: boolean) {
    let translate: string | undefined;
    const lifted = picked && drag?.from === index;
    if (picked && drag) {
      if (lifted) translate = drag.dx + 'px ' + drag.dy + 'px';
      else if (drag.to >= 0 && index > drag.from && index <= drag.to) translate = -drag.step + 'px';
      else if (drag.to >= 0 && index < drag.from && index >= drag.to) translate = drag.step + 'px';
    }
    return <button type="button" key={id} data-tile={id}
      class={picked ? 'ws-tile ws-picked' : 'ws-tile'}
      style={{'--ws-tile-position':index, translate}}
      data-lifted={lifted || undefined} data-flash={picked ? flash : undefined}
      aria-keyshortcuts={picked && canReorder ? 'ArrowLeft ArrowRight' : undefined}
      data-confirmed={picked && confirmed ? '' : undefined}
      aria-label={picked ? 'Remove ' + rack[id].toUpperCase() : 'Tile ' + (index + 1) + ': ' + rack[id].toUpperCase()}
      aria-pressed={picked} disabled={disabled || !!outcome}
      onPointerDown={() => { ignoreClick.current = false; }}
      onClick={e => {
        if (e.detail !== 0 && ignoreClick.current) {
          ignoreClick.current = false;
          return;
        }
        onChoose(id, picked);
      }}>{rack[id]}</button>;
  }
  return <>
    <LetterTrays count={rack.length} layout={rack + '/' + order.join(',') + '/' + draft.join(',') + '/' + !!outcome}>
      {outcome || <div class="ws-entry-line">
        <div class="ws-compose" role="group" aria-label="Current word"
          aria-description={canReorder ? 'Drag letters to reorder them, or focus a letter and use the left and right arrow keys.' : undefined}
          data-editable={canReorder || undefined} data-reordering={!!drag || undefined}
          style={drag && drag.to >= 0 ? {'--drop-left':drag.slotLeft + 'px', '--drop-width':drag.width + 'px'} : undefined}
          onPointerDown={e => startTrace(e, 'word')} onPointerMove={moveTrace} onPointerUp={e => endTrace(e)}
          onPointerCancel={e => endTrace(e, true)} onLostPointerCapture={lostCapture}
          onKeyDown={wordKey} onFocusOut={wordBlur}>
          {Array.from({length:rack.length}, (_, index) => draft[index] === undefined
            ? <span key={'empty' + index} class="ws-placeholder" aria-hidden="true"/>
            : tile(draft[index], index, true))}
        </div>
      </div>}
      <div class="ws-rack" data-count={rack.length} role="group" aria-label="Letter rack"
        onPointerDown={e => startTrace(e, 'rack')} onPointerMove={moveTrace}
        onPointerUp={e => endTrace(e)} onPointerCancel={e => endTrace(e, true)}
        onLostPointerCapture={lostCapture}>
        {order.map((id, index) => <span key={id} class="ws-rack-slot" data-rack-slot={id}>
          {!draft.includes(id) && tile(id, index, false)}
        </span>)}
      </div>
    </LetterTrays>
    {outcome ? result : <>
      <div class="ws-actions">
        <button
          type="button"
          onClick={onShuffle} disabled={disabled}
          aria-label="Shuffle tiles"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24">
            <path d="M3 7h3c4 0 7 10 11 10h4m-4-4 4 4-4 4M3 17h3c1.5 0 3-1.5 4.5-4M13 9c1.5-1.5 2.5-2 4-2h4m-4-4 4 4-4 4" />
          </svg>
          Shuffle
        </button>
        <button
          type="button"
          class="ws-enter"
          aria-label="Submit word"
          disabled={disabled || selection.length < minimum}
          onClick={() => onEnter()}
        >
          Submit <span aria-hidden="true">↵</span>
        </button>
        <button type="button" disabled={disabled || !selection.length}
          onClick={onErase} aria-label="Erase last letter" title="Erase last letter">
          <svg aria-hidden="true" viewBox="0 0 24 24">
            <path d="m3 12 6-7h12v14H9z m9-3 6 6m0-6-6 6" />
          </svg>
        </button>
        <button type="button" disabled={disabled || !selection.length}
          onClick={onClear} aria-label="Clear word" title="Clear word">Clear</button>
      </div>
      <div class={'ws-feedback ' + (known ? 'duplicate' : message.tone)} role="status" aria-live="polite" aria-atomic="true">
        <span key={message.id}>{feedback}</span>
      </div>
      {actions}
    </>}
  </>;
}
