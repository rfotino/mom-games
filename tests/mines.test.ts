import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import {
  presets,
  newBoard,
  layout,
  reveal,
  flag,
  neighbors,
  certified,
  deductions,
  restored,
  validConfig,
  type Config,
} from '../src/games/mines/rules';

function custom(width: number, height: number, mines: number): Config {
  return { width, height, mines, preset: 'Custom', mode: 'classic' };
}
function field(c: Config, bombs: number[]) {
  return Array.from({ length: c.width * c.height }, (_, i) =>
    bombs.includes(i)
      ? -1
      : neighbors(i, c).filter((n) => bombs.includes(n)).length,
  );
}
describe('minefield', () => {
  it('keeps the first opening safe, has the requested mine count and correct clues', () =>
    fc.assert(
      fc.property(fc.string(), fc.integer({ min: 0, max: 80 }), (seed, i) => {
        const c = presets.Beginner,
          cells = layout(c, seed, i);
        expect(cells).toEqual(layout(c, seed, i));
        expect(cells[i]).toBe(0);
        expect(cells.filter((n) => n < 0)).toHaveLength(c.mines);
        cells.forEach((v, n) => {
          if (v >= 0)
            expect(v).toBe(neighbors(n, c).filter((x) => cells[x] < 0).length);
        });
      }),
    ));
  it('validates custom extremes, configured presets and no-guess eligibility', () => {
    for (const c of [
      custom(5, 5, 24),
      custom(40, 40, 1599),
      custom(40, 5, 1),
    ]) {
      expect(validConfig(c)).toBe(true);
      for (const open of [0, c.width * c.height - 1]) {
        const cells = layout(c, 'dense', open);
        expect(cells.filter((n) => n === -1)).toHaveLength(c.mines);
        expect(cells[open]).toBeGreaterThanOrEqual(0);
        expect(restored(reveal(newBoard(c, 'dense', 'id'), open, cells))).toBe(
          true,
        );
      }
    }
    for (const c of [
      custom(4, 5, 1),
      custom(5, 41, 1),
      custom(5, 5, 0),
      custom(5, 5, 25),
      custom(5.5, 5, 1),
      { ...custom(5, 5, 1), mode: 'logic' as const },
      { ...presets.Expert, mines: 1 },
      { ...presets.Expert, preset: 'constructor' },
    ]) {
      expect(validConfig(c)).toBe(false);
      expect(() => newBoard(c, '', '')).toThrow();
    }
    Object.values(presets).forEach((c) =>
      expect(validConfig({ ...c, mode: 'logic' })).toBe(true),
    );
  });
  it('flags block reveals, invalid coordinates leave state intact, and no move can substitute the active layout', () => {
    const c = custom(5, 5, 1),
      cells = field(c, [0]),
      before = newBoard(c, 'a', 'b'),
      blocked = flag(before, 1);
    expect(reveal(blocked, 1, cells)).toBe(blocked);
    for (const i of [-1, 25, 0.5, NaN]) {
      expect(reveal(before, i, cells)).toBe(before);
      expect(flag(before, i)).toBe(before);
    }
    expect(reveal(before, 0, cells)).toBe(before);
    const active = reveal(before, 1, cells);
    expect(reveal(active, 0, field(c, [24])).phase).toBe('lost');
  });
  it('requires the exact flag count for chording, opens safe neighbors and exposes wrong flags', () => {
    const c = custom(5, 5, 1),
      cells = field(c, [0]),
      b = reveal(newBoard(c, 'a', 'b'), 1, cells);
    expect(reveal(b, 1)).toBe(b);
    const wrong = flag(b, 2),
      lost = reveal(wrong, 1);
    expect(lost.phase).toBe('lost');
    expect(lost.explosion).toBe(0);
    expect(reveal(lost, 20)).toBe(lost);
    expect(flag(lost, 2)).toBe(lost);
    const won = reveal(flag(b, 0), 1);
    expect(won.phase).toBe('won');
    expect(won.marks.filter((m) => m === 1)).toHaveLength(24);
    expect(flag(won, 0)).toBe(won);
    expect(restored(lost)).toBe(true);
    expect(restored(won)).toBe(true);
  });
  it('uses proper clue subsets and proven flags, and leaves indistinguishable choices alone', () => {
    const c = custom(4, 2, 2);
    const d = deductions(c, [-2, -2, -2, -2, 1, 1, -2, -2]);
    expect(d.safe).toEqual(new Set([2, 6]));
    expect(d.mines.size).toBe(0);
    const mines = deductions(
      { ...c, mines: 4 },
      [-2, -2, -2, -2, 1, 3, -2, -2],
    );
    expect(mines.mines).toEqual(new Set([2, 6]));
    expect(mines.safe.size).toBe(0);
    const flagged = deductions(custom(3, 1, 1), [-3, 1, -2]);
    expect(flagged.safe).toEqual(new Set([2]));
    const ambiguous = deductions(custom(3, 1, 1), [-2, 1, -2]);
    expect(ambiguous.safe.size + ambiguous.mines.size).toBe(0);
  });
  it('compares an unresolved local frontier with the global mine budget', () => {
    const visible = [-2, 1, -2, -2, -2];
    const safe = deductions(custom(5, 1, 1), visible);
    expect(safe.safe).toEqual(new Set([3, 4]));
    expect(safe.mines.size).toBe(0);
    const mines = deductions(custom(5, 1, 3), visible);
    expect(mines.mines).toEqual(new Set([3, 4]));
    expect(mines.safe.size).toBe(0);
  });
  it('requires a fully proved solution on every no-guess preset and rejects a genuinely ambiguous opening', () => {
    for (const p of Object.values(presets)) {
      const c = { ...p, mode: 'logic' as const },
        open = Math.floor(c.height / 2) * c.width + Math.floor(c.width / 2);
      const solved = Array.from({ length: 80 }, (_, i) => i).some((i) =>
        certified(c, layout(c, 'proof', open, i), open),
      );
      expect(solved, p.preset).toBe(true);
    }
    const dense = custom(5, 5, 12);
    expect(
      certified(
        dense,
        field(dense, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]),
        15,
      ),
    ).toBe(false);
  });
  it('accepts valid versioned saves and rejects corrupt layouts, identities, timers, marks and phase transitions', () => {
    const c = custom(5, 5, 1),
      cells = field(c, [0]),
      ready = newBoard(c, 'seed', 'id');
    const active = reveal(ready, 1, cells),
      lost = reveal(active, 0);
    for (const b of [ready, flag(ready, 1), active, lost])
      expect(restored(JSON.parse(JSON.stringify(b)))).toBe(true);
    for (const broken of [
      null,
      {},
      { ...active, seed: null },
      { ...active, runId: false },
      { ...active, elapsed: -1 },
      { ...active, elapsed: Infinity },
      { ...active, cells: cells.map((n, i) => (i === 1 ? n + 1 : n)) },
      { ...active, cells: cells.map((n) => (n < 0 ? 0 : n)) },
      { ...active, marks: [...active.marks.slice(1), 7] },
      { ...active, phase: 'won' },
      { ...active, phase: 'ready' },
      { ...active, phase: 'lost' },
      { ...lost, explosion: 1 },
      { ...lost, phase: 'playing' },
      { ...ready, marks: active.marks },
    ]) {
      expect(restored(broken)).toBe(false);
    }
  });
});
