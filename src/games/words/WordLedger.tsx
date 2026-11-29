import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';

interface Discovery { word: string; finder?: string }
interface Slot extends Discovery { key: string; length: number; hint: string }
interface Props {
  slots: Slot[];
  extras: Discovery[];
  found: number;
  goal: number;
  fresh: string;
  reveal: string;
  duplicateWord?: string;
  validWord?: string;
  duplicatePulse?: number;
  controls: ComponentChildren;
  children?: ComponentChildren;
}

function revealVertically(pane: HTMLElement, item: HTMLElement) {
  const bounds = item.getBoundingClientRect(), view = pane.getBoundingClientRect();
  if (bounds.top < view.top) pane.scrollTop += bounds.top - view.top;
  else if (bounds.bottom > view.bottom) pane.scrollTop += bounds.bottom - view.bottom;
}

function revealHorizontally(shelf: HTMLElement, item: HTMLElement) {
  const bounds = item.getBoundingClientRect(), view = shelf.getBoundingClientRect();
  if (bounds.left < view.left) shelf.scrollLeft += bounds.left - view.left;
  else if (bounds.right > view.right) shelf.scrollLeft += bounds.right - view.right;
}

export function WordLedger({ slots, extras, found, goal, fresh, reveal, duplicateWord, validWord, duplicatePulse, controls, children }: Props) {
  const ledger = useRef<HTMLDivElement>(null);
  const bonusShelf = useRef<HTMLUListElement>(null);
  const [scrollable, setScrollable] = useState(false);
  const groups = new Map<number, Slot[]>();
  for (const slot of slots) {
    if (!groups.has(slot.length)) groups.set(slot.length, []);
    groups.get(slot.length)!.push(slot);
  }

  useLayoutEffect(() => {
    const pane = ledger.current!;
    const measure = () => setScrollable(pane.scrollHeight > pane.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(pane);
    observer.observe(pane.firstElementChild!);
    return () => observer.disconnect();
  }, []);
  const markedWord = validWord ?? duplicateWord;
  const mark = validWord ? 'valid' : 'duplicate';
  const target = slots.find(slot => slot.key === reveal);
  useLayoutEffect(() => {
    const pane = ledger.current;
    if (!target || !pane) return;
    const item = pane.querySelector<HTMLElement>('[data-slot="' + CSS.escape(target.key) + '"]');
    if (item && !markedWord) revealVertically(pane, item);
  }, [reveal, target?.hint, target?.word]);
  useLayoutEffect(() => {
    const shelf = bonusShelf.current;
    const word = shelf?.querySelector<HTMLElement>('.ws-fresh');
    if (shelf && word && !markedWord) revealHorizontally(shelf, word);
  }, [fresh, extras.length]);
  useLayoutEffect(() => {
    if (!markedWord) return;
    const pane = ledger.current, shelf = bonusShelf.current;
    const selector = '[data-flash]';
    const item = pane?.querySelector<HTMLElement>(selector);
    const extra = shelf?.querySelector<HTMLElement>(selector);
    if (pane && item) revealVertically(pane, item);
    else if (shelf && extra) revealHorizontally(shelf, extra);
  }, [markedWord, mark, duplicatePulse]);
  function jumpToLength(length: number) {
    const pane = ledger.current;
    const group = pane?.querySelector<HTMLElement>('[data-group="' + length + '"]');
    if (pane && group) pane.scrollTop += group.getBoundingClientRect().top - pane.getBoundingClientRect().top;
  }
  return <section class="ws-ledger" aria-label="Found words">
    <div class="ws-ledger-title">
      <h2>Round words</h2><strong>{found} / {goal}</strong>{controls}
    </div>
    {scrollable && <nav class="ws-length-jumps" aria-label="Word lengths">
      <span>Word lengths</span>
      {Array.from(groups.keys(), length => <button key={length} type="button" aria-label={'Jump to ' + length + '-letter words'}
        onClick={() => jumpToLength(length)}>{length}</button>)}
    </nav>}
    <div ref={ledger} class="ws-discoveries" role="list" aria-label="Round word slots" tabIndex={scrollable ? 0 : undefined}>
      <div role="presentation">
        {Array.from(groups, ([length, answers]) => <div key={length} data-group={length} class="ws-word-group"
          role="presentation" style={{ '--ws-length': length }}>
          <span class="ws-length-label" aria-hidden="true">{length} letters</span>
          <ol class="ws-group-words" role="presentation">
            {answers.map(slot => <li key={slot.key} role="listitem" data-length={length} data-slot={slot.key}
              data-flash={slot.word === markedWord ? mark : undefined}
              data-submitted={slot.word === duplicateWord ? duplicatePulse : undefined}
              data-word={slot.word || undefined} class={slot.word && slot.word === fresh ? 'ws-fresh' : ''}
              title={slot.finder ? slot.word.toUpperCase() + ' · ' + slot.finder : undefined}
              aria-label={slot.word ? slot.word + (slot.finder ? ', found by ' + slot.finder : '')
                : length + ' letters' + (slot.hint ? ', starts with ' + slot.hint.toUpperCase() : ', open')}>
              {slot.word ? <strong class="ws-slot-word" aria-hidden="true">{slot.word}</strong> :
                <span aria-hidden="true" class="ws-slot-letters" data-hint={slot.hint ? '' : undefined}>
                  {Array.from({length}, (_, i) => <i key={i}>{slot.hint[i] || ''}</i>)}
                </span>}
            </li>)}
          </ol>
        </div>)}
      </div>
    </div>
    {extras.length > 0 && <div class="ws-more">
      <h3>Bonus words <small>{extras.length}</small></h3>
      <ul ref={bonusShelf} aria-label="Bonus words" tabIndex={0}>
        {extras.map(({word, finder}) => <li key={word} data-word={word}
          data-flash={word === markedWord ? mark : undefined}
          data-submitted={word === duplicateWord ? duplicatePulse : undefined}
          title={finder ? word.toUpperCase() + ' · ' + finder : undefined}
          aria-label={finder ? word + ', found by ' + finder : undefined}
          class={word === fresh ? 'ws-fresh' : ''}>{word}</li>)}
      </ul>
    </div>}
    {children}
  </section>;
}
