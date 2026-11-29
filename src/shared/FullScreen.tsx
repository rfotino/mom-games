import { createContext } from 'preact';
import { useContext, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Icon } from './icons';

interface TableScreen {
  expanded: boolean;
  toggle: (button: HTMLButtonElement) => void;
}
export const FullScreenContext = createContext<TableScreen | null>(null);

export function useGameFullScreen(atTable: boolean): TableScreen {
  const [expanded, setExpanded] = useState(false);
  const requested = useRef(false);
  const native = useRef(false);
  const opener = useRef<HTMLButtonElement | null>(null);
  const scroll = useRef(0);

  function leave() {
    requested.current = false;
    setExpanded(false);
    if (document.fullscreenElement === document.documentElement) {
      void document.exitFullscreen().catch(() => {});
    }
  }

  useLayoutEffect(() => {
    const changed = () => {
      if (document.fullscreenElement === document.documentElement) {
        if (requested.current) native.current = true;
      } else if (native.current) {
        native.current = false;
        requested.current = false;
        setExpanded(false);
      }
    };
    document.addEventListener('fullscreenchange', changed);
    return () => document.removeEventListener('fullscreenchange', changed);
  }, []);

  useLayoutEffect(() => {
    if (!atTable && requested.current) leave();
  }, [atTable]);

  useLayoutEffect(() => {
    if (!expanded) {
      const previous = opener.current;
      opener.current = null;
      if (previous && atTable) {
        const target = previous.isConnected && previous.getClientRects().length ? previous :
          Array.from(document.querySelectorAll<HTMLButtonElement>('.game-screen-button')).find(button => button.getClientRects().length);
        target?.focus({preventScroll: true});
        window.scrollTo(0, scroll.current);
      }
      return;
    }
    window.scrollTo(0, 0);
    document.getElementById('main')?.focus({preventScroll: true});
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.querySelector('dialog[open]')) return;
      e.preventDefault();
      e.stopPropagation();
      leave();
    };
    window.addEventListener('keydown', escape, true);
    return () => window.removeEventListener('keydown', escape, true);
  }, [expanded, atTable]);

  function toggle(button: HTMLButtonElement) {
    if (requested.current) { leave(); return; }
    opener.current = button;
    scroll.current = window.scrollY;
    requested.current = true;
    setExpanded(true);
    if (document.fullscreenEnabled && typeof document.documentElement.requestFullscreen === 'function' && !document.fullscreenElement) {
      void document.documentElement.requestFullscreen().then(() => {
        if (!requested.current) {
          if (document.fullscreenElement === document.documentElement) leave();
        } else if (document.fullscreenElement === document.documentElement) {
          native.current = true;
        } else {
          requested.current = false;
          setExpanded(false);
        }
      }).catch(() => {});
    }
  }
  return {expanded, toggle};
}

export function FullScreenButton({navigation = false}: {navigation?: boolean}) {
  const screen = useContext(FullScreenContext);
  if (!screen) return null;
  const label = screen.expanded ? 'Exit full screen' : 'Full screen';
  return <button type="button" class={'game-screen-button' + (navigation ? ' screen-nav' : '')}
    title={label} aria-label={label} onClick={e => screen.toggle(e.currentTarget)}>
    <Icon name={screen.expanded ? 'contract' : 'expand'} size={19}/><span>{label}</span>
  </button>;
}
