import { useEffect, useRef, useState } from 'preact/hooks';
import type { RefObject } from 'preact';
import type { Board } from './rules';
import { visibleSquare } from './square';

interface Frame {
  x: number;
  y: number;
  width: number;
  height: number;
}
interface Props {
  board: Board;
  scroller: RefObject<HTMLDivElement>;
  onFocus: (i: number) => void;
}
const clamp = (v: number, max: number) => Math.max(0, Math.min(max, v));

export function BoardOverview({ board, scroller, onFocus }: Props) {
  const [overflow, setOverflow] = useState(false),
    [open, setOpen] = useState(false);
  const [frame, setFrame] = useState<Frame>({
    x: 0,
    y: 0,
    width: 1,
    height: 1,
  });
  const dialog = useRef<HTMLDialogElement>(null);
  const { width, height } = board.config;
  useEffect(() => {
    const field = scroller.current,
      grid = field?.firstElementChild;
    if (!field || !grid) return;
    const size = () =>
      setOverflow(
        field.scrollWidth > field.clientWidth + 1 ||
          field.scrollHeight > field.clientHeight + 1,
      );
    const observer = new ResizeObserver(size);
    observer.observe(field);
    observer.observe(grid);
    size();
    return () => observer.disconnect();
  }, [scroller, width, height]);
  useEffect(() => {
    const d = dialog.current;
    if (!d || !open) return;
    d.showModal();
    return () => d.close();
  }, [open]);
  function inspect() {
    const field = scroller.current;
    const first = field?.querySelector<HTMLElement>('[data-cell="0"]');
    const second = field?.querySelector<HTMLElement>('[data-cell="1"]');
    if (!first || !second || !field) return;
    const cell = first.getBoundingClientRect(),
      rect = field.getBoundingClientRect();
    const pitch = second.getBoundingClientRect().x - cell.x;
    const cols = Math.min(width, field.clientWidth / pitch),
      rows = Math.min(height, field.clientHeight / pitch);
    setFrame({
      x: clamp((rect.x - cell.x) / pitch, width - cols),
      y: clamp((rect.y - cell.y) / pitch, height - rows),
      width: cols,
      height: rows,
    });
    setOpen(true);
  }
  function go(x: number, y: number) {
    const field = scroller.current;
    const index =
      clamp(Math.floor(y), height - 1) * width +
      clamp(Math.floor(x), width - 1);
    const cell = field?.querySelector<HTMLButtonElement>(
      '[data-cell="' + index + '"]',
    );
    if (!field || !cell) return;
    const target = cell.getBoundingClientRect(),
      box = field.getBoundingClientRect();
    field.scrollTo(
      field.scrollLeft +
        target.x +
        target.width / 2 -
        box.x -
        field.clientWidth / 2,
      field.scrollTop +
        target.y +
        target.height / 2 -
        box.y -
        field.clientHeight / 2,
    );
    dialog.current?.close();
    setOpen(false);
    onFocus(index);
    cell.focus({ preventScroll: true });
  }
  if (!overflow) return null;
  return (
    <>
      <button
        type="button"
        class="mine-map-open"
        onClick={inspect}
        aria-label="Board overview"
      >
        Map
      </button>
      {open && (
        <dialog
          ref={dialog}
          class="mine-map-dialog"
          aria-label="Board overview"
          onCancel={(e) => {
            e.preventDefault();
            setOpen(false);
          }}
        >
          <h2>Board overview</h2>
          <p>
            Tap an area to move there. With a keyboard, move the frame with the
            arrows and press Enter.
          </p>
          <button
            class="mine-map"
            aria-label="Choose an area of the field"
            style={{
              width: 'min(100%, ' + (44 * width) / height + 'svh)',
              aspectRatio: width + '/' + height,
            }}
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              if (!e.detail)
                go(frame.x + frame.width / 2, frame.y + frame.height / 2);
              else
                go(
                  ((e.clientX - r.x) / r.width) * width,
                  ((e.clientY - r.y) / r.height) * height,
                );
            }}
            onKeyDown={(e) => {
              const stepX = Math.max(1, Math.floor(frame.width / 2)),
                stepY = Math.max(1, Math.floor(frame.height / 2));
              const dx =
                e.key === 'ArrowLeft'
                  ? -stepX
                  : e.key === 'ArrowRight'
                    ? stepX
                    : 0;
              const dy =
                e.key === 'ArrowUp'
                  ? -stepY
                  : e.key === 'ArrowDown'
                    ? stepY
                    : 0;
              if (dx || dy) {
                e.preventDefault();
                setFrame({
                  ...frame,
                  x: clamp(frame.x + dx, width - frame.width),
                  y: clamp(frame.y + dy, height - frame.height),
                });
              }
            }}
          >
            <svg
              aria-hidden="true"
              viewBox={'0 0 ' + width + ' ' + height}
              preserveAspectRatio="none"
            >
              {board.marks.map((_, i) => {
                const square = visibleSquare(board, i);
                return square !== 'covered' && (
                  <rect key={i} class={'map-' + square}
                    x={(i % width) + 0.06} y={Math.floor(i / width) + 0.06}
                    width=".88" height=".88" />
                );
              })}
              <rect
                x={frame.x + 0.08}
                y={frame.y + 0.08}
                width={Math.max(0, frame.width - 0.16)}
                height={Math.max(0, frame.height - 0.16)}
                fill="#d3ad671a"
                stroke="#ffe7a4"
                strokeWidth="2.5"
                vectorEffect="non-scaling-stroke"
              />
            </svg>
          </button>
          <div class="mine-map-legend">
            <span>
              <i class="map-view" />
              In view
            </span>
            <span>
              <i class="map-open" />
              Open
            </span>
            <span>
              <i class="map-flag" />
              Flag
            </span>
            {board.phase === 'lost' && <>
              <span><i class="map-mine" />Mine</span>
              <span><i class="map-blast" />Hit</span>
              {board.marks.some((mark, i) => mark === 2 && board.cells[i] >= 0) &&
                <span><i class="map-wrong-flag" />Incorrect flag</span>}
            </>}
          </div>
          <button onClick={() => setOpen(false)}>Back to field</button>
        </dialog>
      )}
    </>
  );
}
