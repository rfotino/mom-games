import type { RefObject } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';

interface Keys {
  enabled: () => boolean;
  letter: (letter: string) => void;
  erase: () => void;
  clear: () => void;
  enter: () => void;
}

export function useWordKeys(table: RefObject<HTMLElement>, keys: Keys) {
  const current = useRef(keys);
  current.current = keys;
  useLayoutEffect(() => {
    const handle = (event: KeyboardEvent) => {
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (event.defaultPrevented || event.metaKey || event.altKey || event.ctrlKey || event.isComposing ||
        document.querySelector('dialog[open]') ||
        target?.isContentEditable || target?.closest('input,select,textarea,[role="dialog"]')) return;
      if (event.key === 'Enter') {
        const primary = table.current?.querySelector<HTMLButtonElement>('button[aria-keyshortcuts="Enter"]');
        const control = target?.closest('button,a,summary');
        if (control && control !== primary) return;
        if (!primary && !current.current.enabled()) return;
        event.preventDefault();
        if (event.repeat) return;
        if (primary) primary.click();
        else current.current.enter();
        return;
      }
      if (!current.current.enabled()) return;
      if (/^[a-z]$/i.test(event.key)) {
        event.preventDefault();
        current.current.letter(event.key.toLowerCase());
      } else if (event.key === 'Backspace') {
        event.preventDefault();
        current.current.erase();
      } else if (event.key === 'Escape') {
        event.preventDefault();
        current.current.clear();
      }
    };
    document.addEventListener('keydown', handle);
    return () => document.removeEventListener('keydown', handle);
  }, []);
}
