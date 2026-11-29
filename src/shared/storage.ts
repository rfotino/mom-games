import { progressSummary } from '../games/words/progress';
import wordLexicon from '../games/words/lexiconVersion.json';
import { catalog } from './catalog';
import { randomSeed } from './random';
import { defaults, type GameId, type Result, type Settings } from './types';

export interface Saved {
  version: 2;
  slot: string;
  game: GameId;
  revision: number;
  runId: string;
  state: unknown;
  summary: string;
  completed: boolean;
  writer?: string;
}
export interface Entry extends Result {
  id: string;
  game: GameId;
  at: number;
}
const games = catalog.map(game => game.id);
function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
export function migrate(value: unknown): Saved | null {
  if (
    !object(value) ||
    !games.includes(value.game as GameId) ||
    value.slot !== value.game || typeof value.slot !== 'string'
  )
    return null;
  const state = value.version === 1 ? value.data : value.state;
  if ((value.version !== 1 && value.version !== 2) || !object(state))
    return null;
  const revision = Number(value.revision ?? 0);
  if (!Number.isSafeInteger(revision) || revision < 0) return null;
  let summary = String(value.summary ?? 'In progress');
  if (value.game === 'words' && (state.phase === 'playing' || state.phase === 'expired')) {
    const targets = state.version === 1 ? state.targets : state.suggestions;
    if (Array.isArray(targets) && Array.isArray(state.found) && typeof state.size === 'number') {
      const label = state.phase === 'expired' ? 'Time up' : state.size + ' tiles';
      summary = progressSummary({ suggestions: targets, found: state.found }, label);
    }
  }
  return {
    version: 2,
    slot: value.slot,
    game: value.game as GameId,
    revision,
    runId: String(value.runId ?? state.runId ?? value.slot),
    state,
    summary,
    completed: value.completed === true,
    ...(typeof value.writer === 'string' ? { writer: value.writer } : {}),
  };
}
export function loadSettings(data: unknown): Settings {
  if (!object(data)) return { ...defaults };
  return {
    theme:
      data.theme === 'dark' || data.theme === 'light' ? data.theme : 'system',
    cardSize: data.cardSize === 'compact' || data.cardSize === 'large' ? data.cardSize : 'standard',
    largePrint: data.largePrint === true,
    speed:
      data.speed === 'fast' || data.speed === 'instant' ? data.speed : 'normal',
    volume:
      typeof data.volume === 'number' && Number.isFinite(data.volume)
        ? Math.min(1, Math.max(0, data.volume))
        : defaults.volume,
    muted: data.muted === true,
    reducedMotion: data.reducedMotion === true,
  };
}
function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
function finished(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? Error('Storage transaction aborted'));
  });
}
interface Preferences {
  id: 'settings';
  value: Settings;
  updated: number;
}
const preferenceJournal = 'parlor.settings.pending';
function pendingPreferences(): Preferences | undefined {
  try {
    const raw = JSON.parse(sessionStorage.getItem(preferenceJournal) ?? 'null');
    if (
      raw?.id === 'settings' &&
      Number.isSafeInteger(raw.updated) &&
      raw.updated > 0 &&
      object(raw.value)
    )
      return {
        id: 'settings',
        value: loadSettings(raw.value),
        updated: raw.updated,
      };
  } catch {}
}
function storePreferences(
  db: IDBDatabase,
  record: Preferences,
  recover = false
) {
  const tx = db.transaction('preferences', 'readwrite');
  const done = finished(tx);
  const store = tx.objectStore('preferences');
  if (recover) {
    const latest = store.get(record.id);
    latest.onsuccess = () => {
      if ((latest.result?.updated ?? 0) < record.updated) store.put(record);
    };
  } else {
    store.put(record);
    tx.commit?.();
  }
  return done.then(() => {
    try {
      if (sessionStorage.getItem(preferenceJournal) === JSON.stringify(record))
        sessionStorage.removeItem(preferenceJournal);
    } catch {}
  });
}
interface Write {
  record: Saved;
  expected: number;
  expectedWriter?: string;
  entry?: Entry;
}
const journalPrefix = 'parlor.pending.';
function journalKey(write: Write) {
  return (
    journalPrefix +
    write.record.writer +
    '.' +
    write.record.slot +
    '.' +
    write.record.revision
  );
}
function journal(write: Write) {
  try {
    sessionStorage.setItem(journalKey(write), JSON.stringify(write));
  } catch {}
}
function forget(write: Write) {
  try {
    sessionStorage.removeItem(journalKey(write));
  } catch {}
}
function pendingWrites(): Write[] {
  try {
    return Object.keys(sessionStorage)
      .filter((k) => k.startsWith(journalPrefix))
      .flatMap((key) => {
        try {
          const raw = JSON.parse(sessionStorage.getItem(key) || 'null');
          const record = migrate(raw?.record);
          if (!record || !record.writer || record.revision !== raw.expected + 1)
            return [];
          const write = {
            record,
            expected: raw.expected,
            expectedWriter: raw.expectedWriter,
            entry: raw.entry,
          };
          return journalKey(write) === key ? [write] : [];
        } catch {
          return [];
        }
      })
      .sort((a, b) => a.record.revision - b.record.revision);
  } catch {
    return [];
  }
}
function creditResult(previous: Entry | undefined, earned: Entry): Entry {
  if (!previous) return earned;
  const points = earned.bonusPoints;
  if (
    !previous.won ||
    !earned.won ||
    previous.value === undefined ||
    previous.bonusPoints !== undefined ||
    points === undefined ||
    !Number.isSafeInteger(points) ||
    points <= 0
  )
    return previous;
  return {
    ...previous,
    bonusPoints: points,
    value: previous.value + points,
    label: previous.label + ' + ' + points + ' bonus',
  };
}
function storeWrite(
  db: IDBDatabase,
  write: Write,
  isBlocked: () => boolean
): Promise<{ conflict?: Saved | null; entry?: Entry }> {
  const tx = db.transaction(['saves', 'results'], 'readwrite');
  const done = finished(tx),
    store = tx.objectStore('saves');
  const query = store.get(write.record.slot);
  let conflict: Saved | null | undefined;
  let entry: Entry | undefined;
  query.onsuccess = () => {
    if (isBlocked()) return;
    const old = migrate(query.result);
    if (
      old &&
      old.writer === write.record.writer &&
      old.revision >= write.record.revision
    )
      return;
    if (
      (old?.revision ?? 0) !== write.expected ||
      (write.expectedWriter !== undefined &&
        old?.writer !== write.expectedWriter)
    ) {
      conflict = old;
      return;
    }
    store.put(write.record);
    const earned = write.entry;
    if (earned) {
      const results = tx.objectStore('results'),
        existing = results.get(earned.id);
      existing.onsuccess = () => {
        entry = creditResult(existing.result, earned);
        if (entry !== existing.result) results.put(entry);
      };
    }
  };
  return done.then(() => ({ conflict, entry }));
}
export class Library {
  db?: IDBDatabase;
  saves = new Map<string, Saved>();
  results = new Map<string, Entry>();
  settings = loadSettings(null);
  warning = '';
  private tail: Promise<void> = Promise.resolve();
  private settingsUpdated = 0;
  private changed() {
    window.dispatchEvent(new Event('parlor-change'));
  }
  private unavailable() {
    this.db?.close();
    this.db = undefined;
    this.warning =
      'Progress is available in this tab only. Browser storage is unavailable.';
    this.changed();
  }
  async open() {
    try {
      const req = indexedDB.open('parlor-games', 2);
      req.onupgradeneeded = () => {
        for (const [key, path] of [
          ['saves', 'slot'],
          ['results', 'id'],
          ['preferences', 'id'],
        ])
          if (!req.result.objectStoreNames.contains(key))
            req.result.createObjectStore(key, { keyPath: path });
      };
      this.db = await request(req);
      this.db.onversionchange = () => this.unavailable();
      const conflicted = new Set<string>();
      for (const write of pendingWrites()) {
        const writer = write.record.writer!;
        const { conflict } = await storeWrite(this.db, write, () =>
          conflicted.has(writer)
        );
        if (conflict !== undefined) {
          conflicted.add(writer);
          this.warning =
            'Another tab saved this game. The latest saved position is open.';
        }
        forget(write);
      }
      const interrupted = pendingPreferences();
      if (interrupted) await storePreferences(this.db, interrupted, true);
      const tx = this.db.transaction(['saves', 'results', 'preferences']);
      const [saves, results, prefs] = await Promise.all([
        request(tx.objectStore('saves').getAll()),
        request(tx.objectStore('results').getAll()),
        request(tx.objectStore('preferences').get('settings')),
      ]);
      for (const raw of saves) {
        const save = migrate(raw);
        if (!save) continue;
        const state = save.state;
        if (save.game === 'words' && object(state) &&
          (state.version === 1 || state.version === 2 ||
            ((state.version === 3 || state.version === 4) && state.lexicon !== wordLexicon.version)) &&
          (state.phase === 'playing' || state.phase === 'expired')) {
          const rules = await import('../games/words/rules').catch(() => undefined);
          const board = rules?.restorePuzzle(state);
          if (board) {
            const label = board.phase === 'expired' ? 'Time up' : board.size + ' tiles';
            save.summary = progressSummary(board, label);
          }
        }
        this.saves.set(save.slot, save);
      }
      for (const entry of results) {
        if (entry.mode !== 'Daily') this.results.set(entry.id, entry);
      }
      this.settings = loadSettings(prefs?.value);
      if (Number.isSafeInteger(prefs?.updated))
        this.settingsUpdated = prefs.updated;
    } catch {
      this.unavailable();
    }
  }
  settled() {
    return this.tail;
  }
  updateSettings(next: Settings) {
    const value = loadSettings(next);
    this.settings = value;
    if (this.db) {
      this.settingsUpdated = Math.max(Date.now(), this.settingsUpdated + 1);
      const record: Preferences = {
        id: 'settings',
        value,
        updated: this.settingsUpdated,
      };
      try {
        sessionStorage.setItem(preferenceJournal, JSON.stringify(record));
      } catch {}
      try {
        const done = storePreferences(this.db, record).catch(() =>
          this.unavailable()
        );
        this.tail = Promise.all([this.tail, done]).then(() => {});
      } catch {
        this.unavailable();
      }
    }
    this.changed();
    return this.tail;
  }
  channel(slot: string, game: GameId) {
    let current = this.saves.get(slot),
      blocked = false;
    const initial = current?.state;
    const writer = randomSeed();
    let pending: Write | undefined;
    const entryFor = (id: string, result: Result): Entry => ({
      ...result,
      id: game + '/' + id,
      game,
      at: Date.now(),
    });
    const save = (state: unknown, summary: string, result?: Result) => {
      if (blocked) return;
      const id =
        object(state) && typeof state.runId === 'string'
          ? state.runId
          : (current?.runId ?? slot);
      const expected = current?.revision ?? 0;
      const record: Saved = {
        version: 2,
        slot,
        game,
        state,
        summary,
        runId: id,
        revision: expected + 1,
        writer,
        completed: !!result || !!(current?.runId === id && current.completed),
      };
      const write: Write = {
        record,
        expected,
        expectedWriter: current?.writer,
        entry: result && entryFor(id, result),
      };
      current = record;
      pending = write;
      this.saves.set(slot, record);
      if (this.db) journal(write);
      this.changed();
      const task = Promise.resolve().then(async () => {
        let stored: Entry | undefined;
        if (pending === write) pending = undefined;
        if (this.db && !blocked) {
          try {
            const { conflict, entry } = await storeWrite(
              this.db,
              write,
              () => blocked
            );
            stored = entry;
            if (conflict !== undefined) {
              blocked = true;
              if (conflict) this.saves.set(slot, conflict);
              else this.saves.delete(slot);
              this.warning =
                'Another tab saved this game. Reopen it from the game room to use the latest position.';
              this.changed();
            }
            forget(write);
          } catch {
            this.unavailable();
          }
        } else if (blocked) forget(write);
        if (!blocked && write.entry) {
          const previous = this.results.get(write.entry.id);
          const entry = stored ?? creditResult(previous, write.entry);
          if (previous !== entry) {
            this.results.set(entry.id, entry);
            this.changed();
          }
        }
      });
      this.tail = Promise.all([this.tail, task]).then(() => {});
    };
    const finish = (result: Result) => {
      if (!current || current.completed || blocked) return;
      if (pending && pending.record === current) {
        pending.entry = entryFor(current.runId, result);
        current.completed = true;
        if (this.db) journal(pending);
        this.changed();
      } else save(current.state, current.summary, result);
    };
    return { initial, save, finish };
  }
}
export const library = new Library();
