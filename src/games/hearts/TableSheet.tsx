import { useEffect, useRef } from 'preact/hooks';
import type { ComponentChildren } from 'preact';

export function TableSheet({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ComponentChildren;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      class="ht-sheet"
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <h2>{title}</h2>
      {children}
      <button class="ht-sheet-close" onClick={close}>
        Back to hand
      </button>
    </dialog>
  );
}
