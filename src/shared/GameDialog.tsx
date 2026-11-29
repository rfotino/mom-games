import type { ComponentChildren } from 'preact';
import { useId, useLayoutEffect, useRef } from 'preact/hooks';
import './game-dialog.css';

interface Props {
  title: string;
  onClose: () => void;
  children: ComponentChildren;
  className?: string;
  closeLabel?: string;
}

export function GameDialog({ title, onClose, children, className = '', closeLabel = 'Close' }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useLayoutEffect(() => {
    const el = dialog.current!;
    const opener = document.activeElement;
    el.showModal();
    return () => {
      el.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);
  return (
    <dialog ref={dialog} class={'game-dialog ' + className} aria-labelledby={titleId}
      onCancel={event => { event.preventDefault(); onClose(); }}>
      <div class="game-dialog-header">
        <h2 id={titleId}>{title}</h2>
        <button type="button" class="game-dialog-close" aria-label={closeLabel} onClick={onClose}>
          <span aria-hidden="true">×</span>
        </button>
      </div>
      <div class="game-dialog-body">{children}</div>
    </dialog>
  );
}
