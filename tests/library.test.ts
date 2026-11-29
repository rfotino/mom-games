import { afterEach, expect, it, vi } from 'vitest';
import { Library, loadSettings, migrate } from '../src/shared/storage';
import { defaults } from '../src/shared/types';

afterEach(() => vi.unstubAllGlobals());
it('migrates the original save envelope without regenerating its position', () => {
  const state = { runId: 'round-3', board: [2, 9] };
  expect(
    migrate({ game: 'mines', slot: 'mines', version: 1, data: state })
  ).toEqual({
    game: 'mines',
    slot: 'mines',
    version: 2,
    revision: 0,
    state,
    runId: 'round-3',
    summary: 'In progress',
    completed: false,
  });
  expect(
    migrate({ game: 'mines', slot: 'mines', version: 9, data: state })
  ).toBeNull();
  expect(
    migrate({
      game: 'mines',
      slot: 'mines',
      version: 1,
      data: state,
      revision: -1,
    })
  ).toBeNull();
});
it('recovers usable preferences from partially invalid settings', () => {
  expect(loadSettings({ volume: 8, speed: 'quick', theme: 'dark', cardSize: 'unknown' })).toEqual({
    ...defaults,
    theme: 'dark',
    volume: 1,
  });
});
it('defaults missing volume to full gain and retains explicit volume and mute preferences', () => {
  expect(loadSettings(null)).toMatchObject({ volume: 1, muted: false });
  expect(loadSettings({ muted: true })).toMatchObject({ volume: 1, muted: true });
  expect(loadSettings({ volume: 0 })).toMatchObject({ volume: 0, muted: false });
  expect(loadSettings({ volume: 0.5, muted: true })).toMatchObject({ volume: 0.5, muted: true });
});

it('retains terminal results exactly once without persistent storage', async () => {
  vi.stubGlobal('window', new EventTarget());
  const lib = new Library();
  await lib.open();
  expect(lib.warning).toContain('this tab only');
  const channel = lib.channel('mines', 'mines');
  const state = { runId: 'round1' },
    result = { won: true, label: 'Cleared' };
  channel.save(state, 'Cleared');
  channel.finish(result);
  channel.finish(result);
  await lib.settled();
  expect(lib.results.size).toBe(1);
  expect(lib.saves.get('mines')).toMatchObject({
    revision: 1,
    completed: true,
    state,
  });
  channel.save({ runId: 'round2' }, 'New board');
  await lib.settled();
  expect(lib.saves.get('mines')?.completed).toBe(false);
});

it('credits a round bonus once against the original score and completion date', async () => {
  vi.stubGlobal('window', new EventTarget());
  const lib = new Library();
  const channel = lib.channel('words', 'words');
  const state = { runId: 'round1' };
  const result = { won: true, label: 'Rack complete · 32 points', value: 32 };
  channel.save(state, 'Complete', result);
  await lib.settled();
  const original = lib.results.get('words/round1')!;
  const earned = { ...result, value: 40, bonusPoints: 8 };
  channel.save(state, 'Bonus solved', earned);
  channel.save(state, 'Bonus solved', earned);
  await lib.settled();
  expect(lib.results.size).toBe(1);
  expect(lib.results.get(original.id)).toEqual({
    ...original,
    label: 'Rack complete · 32 points + 8 bonus',
    value: 40,
    bonusPoints: 8,
  });
  channel.save({ runId: 'round2' }, 'Next round');
  await lib.settled();
  expect(lib.results.size).toBe(1);
  expect(lib.saves.get('words')?.completed).toBe(false);
});
