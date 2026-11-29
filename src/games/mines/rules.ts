import { shuffled } from '../../shared/random';
export interface Config {
  width: number;
  height: number;
  mines: number;
  mode: 'classic' | 'logic';
  preset: string;
}
export const presets: Record<string, Config> = Object.fromEntries(
  [
    ['Beginner', 9, 9, 10],
    ['Intermediate', 16, 16, 40],
    ['Expert', 30, 16, 99],
  ].map(([name, width, height, mines]) => [
    name,
    {
      width: Number(width),
      height: Number(height),
      mines: Number(mines),
      mode: 'classic',
      preset: String(name),
    },
  ]),
);
export type Board = {
  version: 1;
  runId: string;
  seed: string;
  config: Config;
  cells: number[];
  marks: number[];
  phase: 'ready' | 'playing' | 'won' | 'lost';
  elapsed: number;
  explosion: number;
};
export function validConfig(c: Config) {
  if (
    !c ||
    !Number.isInteger(c.width) ||
    c.width < 5 ||
    c.width > 40 ||
    !Number.isInteger(c.height) ||
    c.height < 5 ||
    c.height > 40 ||
    !Number.isInteger(c.mines) ||
    c.mines < 1 ||
    c.mines >= c.width * c.height
  )
    return false;
  if (c.preset === 'Custom') return c.mode === 'classic';
  const preset = Object.hasOwn(presets, c.preset)
    ? presets[c.preset]
    : undefined;
  return (
    !!preset &&
    c.width === preset.width &&
    c.height === preset.height &&
    c.mines === preset.mines &&
    (c.mode === 'classic' || c.mode === 'logic')
  );
}
export function newBoard(c: Config, seed: string, runId: string): Board {
  if (!validConfig(c)) throw Error('Invalid minefield dimensions');
  return {
    version: 1,
    runId,
    seed,
    config: { ...c },
    cells: [],
    marks: Array(c.width * c.height).fill(0),
    phase: 'ready',
    elapsed: 0,
    explosion: -1,
  };
}
export function neighbors(index: number, { width, height }: Config): number[] {
  const out: number[] = [],
    x = index % width,
    y = Math.floor(index / width);
  for (let row = Math.max(0, y - 1); row <= Math.min(height - 1, y + 1); row++)
    for (
      let col = Math.max(0, x - 1);
      col <= Math.min(width - 1, x + 1);
      col++
    ) {
      const n = row * width + col;
      if (n !== index) out.push(n);
    }
  return out;
}
export function layout(
  c: Config,
  seed: string,
  opening: number,
  attempt = 0,
): number[] {
  const total = c.width * c.height,
    safe = neighbors(opening, c);
  const blocked = new Set(
    c.mines <= total - safe.length - 1 ? [opening, ...safe] : [opening],
  );
  const remaining = Array.from({ length: total }, (_, i) => i).filter(
    (i) => !blocked.has(i),
  );
  const selected = shuffled(
    remaining,
    seed + '/' + opening + '/' + attempt,
  ).slice(0, c.mines);
  const cells: number[] = Array(total).fill(0);
  for (const i of selected) cells[i] = -1;
  for (const i of selected)
    for (const n of neighbors(i, c)) if (cells[n] >= 0) cells[n]++;
  return cells;
}
export function flag(board: Board, index: number): Board {
  if (
    board.phase === 'won' ||
    board.phase === 'lost' ||
    !Number.isInteger(index) ||
    index < 0 ||
    index >= board.marks.length ||
    board.marks[index] === 1
  )
    return board;
  const marks = [...board.marks];
  marks[index] = marks[index] === 2 ? 0 : 2;
  return { ...board, marks };
}
export function reveal(
  board: Board,
  index: number,
  openingCells?: number[],
): Board {
  const cells = board.phase === 'ready' ? openingCells : board.cells;
  if (
    board.phase === 'lost' ||
    board.phase === 'won' ||
    !Number.isInteger(index) ||
    index < 0 ||
    index >= board.marks.length ||
    board.marks[index] === 2 ||
    !cells ||
    cells.length !== board.marks.length ||
    (board.phase === 'ready' && cells[index] < 0)
  )
    return board;
  const near = neighbors(index, board.config),
    open = board.marks[index] === 1;
  if (
    open &&
    (cells[index] === 0 ||
      near.filter((n) => board.marks[n] === 2).length !== cells[index])
  )
    return board;
  const todo = open ? near.filter((n) => !board.marks[n]) : [index];
  if (!todo.length) return board;
  const marks = [...board.marks];
  let explosion = -1;
  while (todo.length) {
    const n = todo.pop()!;
    if (marks[n]) continue;
    marks[n] = 1;
    if (cells[n] < 0) {
      explosion = n;
      break;
    }
    if (cells[n] === 0)
      todo.push(...neighbors(n, board.config).filter((m) => !marks[m]));
  }
  const won =
    marks.filter((x) => x === 1).length === marks.length - board.config.mines;
  return {
    ...board,
    cells,
    marks,
    explosion,
    phase: explosion >= 0 ? 'lost' : won ? 'won' : 'playing',
  };
}
interface Group {
  indices: number[];
  count: number;
}
export function deductions(
  c: Config,
  visible: readonly number[],
): { safe: Set<number>; mines: Set<number> } {
  const groups: Group[] = [],
    hidden: number[] = [],
    safe = new Set<number>(),
    mines = new Set<number>();
  let flagged = 0;
  visible.forEach((v, i) => {
    if (v === -3) {
      flagged++;
      return;
    }
    if (v === -2) {
      hidden.push(i);
      return;
    }
    const near = neighbors(i, c),
      indices = near.filter((n) => visible[n] === -2);
    if (indices.length)
      groups.push({
        indices,
        count: v - near.filter((n) => visible[n] === -3).length,
      });
  });
  function known(indices: number[], count: number) {
    if (!indices.length) return;
    if (count === 0) indices.forEach((i) => safe.add(i));
    if (count === indices.length) indices.forEach((i) => mines.add(i));
  }
  const remaining = c.mines - flagged;
  known(hidden, remaining);
  for (const g of groups) {
    known(g.indices, g.count);
    const outside = remaining - g.count;
    if (
      hidden.length > g.indices.length &&
      (outside === 0 || outside === hidden.length - g.indices.length)
    )
      known(
        hidden.filter((i) => !g.indices.includes(i)),
        outside,
      );
  }
  if (!safe.size && !mines.size)
    for (const g of groups)
      for (const h of groups) {
        if (
          g.indices.length < h.indices.length &&
          g.indices.every((i) => h.indices.includes(i))
        )
          known(
            h.indices.filter((i) => !g.indices.includes(i)),
            h.count - g.count,
          );
      }
  return { safe, mines };
}
export function certified(
  c: Config,
  cells: number[],
  opening: number,
): boolean {
  let b = reveal(newBoard(c, '', 'proof'), opening, cells);
  while (b.phase === 'playing') {
    const observed = b.marks.map((m, i) =>
      m === 1 ? cells[i] : m === 2 ? -3 : -2,
    );
    const d = deductions(c, observed);
    if (!d.safe.size && !d.mines.size) return false;
    for (const i of d.mines) {
      if (cells[i] !== -1) return false;
      b = flag(b, i);
    }
    for (const i of d.safe) {
      if (cells[i] < 0) return false;
      if (b.marks[i] === 0) b = reveal(b, i);
    }
  }
  return b.phase === 'won';
}
export function restored(x: unknown): x is Board {
  if (!x || typeof x !== 'object') return false;
  const b = x as Board;
  if (
    b.version !== 1 ||
    typeof b.runId !== 'string' ||
    typeof b.seed !== 'string' ||
    !Number.isFinite(b.elapsed) ||
    b.elapsed < 0 ||
    !validConfig(b.config) ||
    !['ready', 'playing', 'won', 'lost'].includes(b.phase) ||
    !Number.isInteger(b.explosion)
  )
    return false;
  const total = b.config.width * b.config.height;
  if (
    !Array.isArray(b.marks) ||
    b.marks.length !== total ||
    !Array.isArray(b.cells)
  )
    return false;
  for (const mark of b.marks)
    if (mark !== 0 && mark !== 1 && mark !== 2) return false;
  if (b.phase === 'ready')
    return !b.cells.length && b.explosion === -1 && !b.marks.includes(1);
  if (b.cells.length !== total) return false;
  let mines = 0,
    safeOpen = 0,
    exploded = -1;
  for (let i = 0; i < total; i++) {
    if (b.cells[i] === -1) {
      mines++;
      if (b.marks[i] === 1) {
        if (exploded >= 0) return false;
        exploded = i;
      }
    } else {
      if (
        b.cells[i] !==
        neighbors(i, b.config).filter((n) => b.cells[n] === -1).length
      )
        return false;
      if (b.marks[i] === 1) safeOpen++;
    }
  }
  if (mines !== b.config.mines || !safeOpen || b.explosion !== exploded)
    return false;
  if (b.phase === 'lost') return exploded >= 0;
  return (
    exploded === -1 &&
    (b.phase === 'won' ? safeOpen === total - mines : safeOpen < total - mines)
  );
}
