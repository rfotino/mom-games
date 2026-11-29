import type { JSX } from 'preact';
import { useEffect, useRef } from 'preact/hooks';

type Track = { index: number; id: number; x: number; y: number; timer: number };
export function useFlagHold(flag: (index: number) => void) {
  const tracking = useRef<Track>();
  const consumed = useRef<number>();
  function cancel() {
    if (tracking.current) clearTimeout(tracking.current.timer);
    tracking.current = undefined;
  }
  useEffect(() => cancel, []);
  function commit(index: number) {
    cancel();
    consumed.current = index;
    flag(index);
  }
  return {
    down(
      index: number,
      e: JSX.TargetedPointerEvent<HTMLButtonElement>,
      covered: boolean,
    ) {
      cancel();
      consumed.current = undefined;
      if (
        !covered ||
        e.pointerType === 'mouse' ||
        !e.isPrimary ||
        e.button !== 0
      )
        return;
      tracking.current = {
        index,
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        timer: window.setTimeout(() => commit(index), 460),
      };
    },
    move(e: JSX.TargetedPointerEvent<HTMLButtonElement>) {
      const t = tracking.current;
      if (
        t &&
        e.pointerId === t.id &&
        Math.hypot(e.clientX - t.x, e.clientY - t.y) > 8
      ) {
        consumed.current = t.index;
        cancel();
      }
    },
    cancel,
    context(index: number) {
      if (consumed.current === index) return;
      if (tracking.current?.index === index) commit(index);
      else flag(index);
    },
    suppress(index: number) {
      if (consumed.current !== index) return false;
      consumed.current = undefined;
      return true;
    },
  };
}
