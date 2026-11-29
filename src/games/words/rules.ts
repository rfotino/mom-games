import lexicon from './lexicon.json' with { type: 'json' };
import { rng, shuffled } from '../../shared/random';
import { targetCount } from './progress';
import { returnedOrder } from './wordBoard';

export { targetCount };

const difficulties = ['Easy', 'Standard', 'Hard'] as const;
type Difficulty = (typeof difficulties)[number];
export type Size = 5 | 6 | 7 | 8;
export const sizes: Size[] = [5, 6, 7, 8];
const legacyGenerator = 'rack-1';
export const generatorVersion = 'rack-2';
export const lexiconVersion = lexicon.version;
const targetWords = new Set(lexicon.target.split(' '));
const index = new Map<string, string[]>();
export const signature = (word: string) => [...word].sort().join('');
for (const word of [...targetWords, ...lexicon.extra.split(' ')]) {
  const key = signature(word);
  const group = index.get(key);
  if (group) group.push(word);
  else index.set(key, [word]);
}

export function subsetSignatures(rack: string): string[] {
  let subsets = [''];
  for (const match of signature(rack).matchAll(/(.)\1*/g)) {
    const before = subsets;
    subsets = [...before];
    for (let count = 1; count <= match[0].length; count++) {
      const suffix = match[1].repeat(count);
      for (const sub of before) subsets.push(sub + suffix);
    }
  }
  return subsets.filter((s) => s.length >= 3);
}

export function solveRack(rack: string) {
  return subsetSignatures(rack).flatMap((s) => index.get(s) ?? []);
}

function legacyPool(difficulty: Difficulty, size: Size) {
  return lexicon.bank[difficulty][String(size) as '5' | '6' | '7' | '8'].split(
    ' '
  );
}

export interface Options {
  minSize: Size;
  maxSize: Size;
  maxWords: number;
  timed: boolean;
}
export const defaultOptions: Options = {
  minSize: 6,
  maxSize: 8,
  maxWords: 60,
  timed: false,
};

const rackCounts = new Map<string, number>();
for (const size of sizes) {
  const racks = new Set(difficulties.flatMap(difficulty => legacyPool(difficulty, size)));
  for (const rack of racks) {
    const total = subsetSignatures(rack).reduce((count, key) => count + (index.get(key)?.length ?? 0), 0);
    rackCounts.set(rack, total);
  }
}
export const maxWordCap = Math.ceil(Math.max(...rackCounts.values()) / 10) * 10;
type RackLimits = Pick<Options, 'minSize' | 'maxSize' | 'maxWords'>;

function validLimits({minSize, maxSize, maxWords}: RackLimits) {
  return sizes.includes(minSize) && sizes.includes(maxSize) && minSize <= maxSize &&
    Number.isSafeInteger(maxWords) && maxWords >= 10 && maxWords <= maxWordCap && maxWords % 10 === 0;
}

export function matchingRacks(options: RackLimits): string[] {
  const matches: string[] = [];
  if (validLimits(options)) {
    for (const [rack, count] of rackCounts) {
      if (rack.length >= options.minSize && rack.length <= options.maxSize && count <= options.maxWords)
        matches.push(rack);
    }
  }
  return matches;
}

function pick<T>(items: readonly T[], next: () => number): T {
  return items[Math.floor(next() * items.length)];
}

function casualRack(options: Options, recent: string[], next: () => number) {
  const eligible = matchingRacks(options);
  if (!eligible.length) throw new RangeError('No racks match these settings.');
  const played = new Set(recent);
  const fresh = eligible.filter(rack => !played.has(rack));
  if (!fresh.length) {
    const eligibleSet = new Set(eligible);
    return recent.find(rack => eligibleSet.has(rack))!;
  }
  const availableSizes = [...new Set(fresh.map(rack => rack.length))];
  const recentSizes = recent.slice(-availableSizes.length).map(rack => rack.length);
  const missingSizes = availableSizes.filter(size => !recentSizes.includes(size));
  const size = pick(missingSizes.length ? missingSizes : availableSizes, next);
  return pick(fresh.filter(rack => rack.length === size), next);
}

interface Tiles {
  rack: string;
  order: number[];
  selection: number[];
  shuffles: number;
}
interface Bonus extends Tiles {
  answers: string[];
  open: boolean;
  solved: string | null;
}
export interface WordGame extends Tiles, Options {
  version: 4;
  runId: string;
  seed: string;
  generator: string;
  lexicon: string;
  difficulty?: Difficulty;
  size: Size;
  deadline: number | null;
  bonus?: Bonus;
  goal: number;
  winningCount?: number;
  suggestions: string[];
  accepted: string[];
  found: string[];
  hints: Record<string, number>;
  recent: string[];
  phase: 'playing' | 'won' | 'expired' | 'exploring';
}

function roundTargets(solution: string[]) {
  return solution
    .filter(word => targetWords.has(word))
    .sort((a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0));
}

export function createPuzzle(
  seed: string,
  options: Options = defaultOptions,
  now = 0,
  recent: string[] = []
): WordGame {
  const generator = generatorVersion;
  const identity = [generator, lexicon.dealVersion, 'casual', seed].join('/');
  const next = rng(identity + '/puzzle');
  const {minSize, maxSize, maxWords, timed} = options;
  const rack = casualRack(options, recent, next);
  const size = rack.length as Size;
  const solved = solveRack(rack);
  const targets = roundTargets(solved);
  const order = shuffled(
    Array.from({ length: size }, (_, i) => i),
    identity + '/layout'
  );
  return {
    version: 4,
    runId: seed,
    seed,
    generator,
    lexicon: lexiconVersion,
    minSize,
    maxSize,
    maxWords,
    size,
    timed,
    deadline: timed ? now + 180000 : null,
    rack,
    order,
    selection: [],
    shuffles: 0,
    goal: targets.length,
    suggestions: targets,
    accepted: solved.sort(),
    found: [],
    hints: {},
    recent: [...recent.filter((s) => s !== rack), rack].slice(-16),
    phase: 'playing',
  };
}

export function restorePuzzle(value: unknown): WordGame | null {
  const board = readPuzzle(value);
  if (board?.phase === 'exploring' && targetCount(board) === board.goal)
    return { ...board, phase: 'won', selection: [] };
  return board;
}

function readPuzzle(value: unknown): WordGame | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const words = (v: unknown): v is string[] =>
    Array.isArray(v) &&
    v.every((w) => typeof w === 'string' && /^[a-z]{3,8}$/.test(w)) &&
    new Set(v).size === v.length;
  let b: Partial<Omit<WordGame, 'version'>> & { version?: number };
  if (raw.version === 1) {
    const { targets, bonuses, found, extras, ...base } = raw;
    if (
      !words(targets) ||
      !words(bonuses) ||
      !words(found) ||
      !words(extras) ||
      !found.every((word) => targets.includes(word)) ||
      !extras.every((word) => bonuses.includes(word))
    )
      return null;
    const discoveries = [...new Set([...found, ...extras])];
    b = {
      ...(base as Partial<WordGame>),
      version: 2,
      goal: targets.length,
      suggestions: targets,
      accepted: [...new Set([...targets, ...bonuses])].sort(),
      found: discoveries,
    };
    if (b.phase === 'playing' && found.length === targets.length)
      b = { ...b, phase: 'won', selection: [] };
    if (b.phase === 'won') b.winningCount = discoveries.length;
  } else b = raw as typeof b;
  if (b.version === 4 && b.lexicon !== lexiconVersion && typeof b.maxWords === 'number' &&
    Number.isSafeInteger(b.maxWords) && b.maxWords % 10 === 0 && b.maxWords > maxWordCap)
    b = { ...b, maxWords: maxWordCap };
  const ids = (v: unknown): v is number[] =>
    Array.isArray(v) &&
    v.every((i) => Number.isInteger(i) && i >= 0 && i < (b.size ?? 0)) &&
    new Set(v).size === v.length;
  if (
    (b.version !== 2 && b.version !== 3 && b.version !== 4) ||
    typeof b.runId !== 'string' ||
    typeof b.seed !== 'string' ||
    typeof b.lexicon !== 'string' ||
    typeof b.generator !== 'string' ||
    !sizes.includes(b.size as Size) ||
    ((b.version !== 4 || b.difficulty !== undefined) && !difficulties.includes(b.difficulty as Difficulty)) ||
    (b.version === 4 && !validLimits(b as RackLimits)) ||
    typeof b.rack !== 'string' ||
    !/^[a-z]+$/.test(b.rack) ||
    b.rack.length !== b.size ||
    !ids(b.order) ||
    b.order.length !== b.size ||
    !ids(b.selection) ||
    !Number.isInteger(b.shuffles) ||
    typeof b.timed !== 'boolean' ||
    (b.timed ? !Number.isFinite(b.deadline) : b.deadline !== null) ||
    !words(b.suggestions) ||
    !b.suggestions.length ||
    !words(b.accepted) ||
    !words(b.found) ||
    !words(b.recent) ||
    b.goal !== b.suggestions.length ||
    !b.suggestions.every((w) => b.accepted!.includes(w)) ||
    !b.found.every((w) => b.accepted!.includes(w)) ||
    !b.hints ||
    typeof b.hints !== 'object' ||
    !Object.entries(b.hints).every(
      ([w, n]) =>
        b.suggestions!.includes(w) &&
        Number.isInteger(n) &&
        n >= 0 &&
        n < w.length
    ) ||
    !['playing', 'won', 'expired', 'exploring'].includes(b.phase ?? '')
  )
    return null;
  if (b.winningCount !== undefined && (
    !Number.isInteger(b.winningCount) || b.winningCount < (b.version === 2 ? b.goal : 1) ||
    b.winningCount > b.found.length || (b.phase !== 'won' && b.phase !== 'exploring')
  )) return null;
  if (b.bonus !== undefined) {
    const bonus = b.bonus;
    if (
      !bonus ||
      (b.phase !== 'won' && b.phase !== 'exploring') ||
      typeof bonus.rack !== 'string' ||
      !/^[a-z]+$/.test(bonus.rack) ||
      bonus.rack.length !== b.size ||
      signature(bonus.rack) === signature(b.rack) ||
      !ids(bonus.order) ||
      bonus.order.length !== b.size ||
      !ids(bonus.selection) ||
      !Number.isInteger(bonus.shuffles) ||
      bonus.shuffles < 0 ||
      typeof bonus.open !== 'boolean' ||
      !words(bonus.answers) ||
      !bonus.answers.length ||
      !bonus.answers.every(
        (word) => signature(word) === signature(bonus.rack)
      ) ||
      !(bonus.solved === null || bonus.answers.includes(bonus.solved))
    )
      return null;
  }
  const needsVocabularyUpdate = (b.generator === legacyGenerator || b.generator === generatorVersion) &&
    (b.version === 2 || b.lexicon !== lexiconVersion);
  if (b.version === 4 && !needsVocabularyUpdate) return b as WordGame;
  const upgraded = { ...defaultOptions, ...b, version: 4 } as WordGame;
  if (!needsVocabularyUpdate) return upgraded;

  const solved = solveRack(upgraded.rack);
  const suggestions = roundTargets(solved);
  if (!suggestions.some(word => word.length === upgraded.size)) return upgraded;
  if (hasWon(upgraded))
    upgraded.winningCount ??= Math.min(upgraded.goal, upgraded.found.length);
  else if (upgraded.phase === 'playing' && suggestions.every(word => upgraded.found.includes(word))) {
    upgraded.phase = 'won';
    upgraded.winningCount = upgraded.found.length;
    upgraded.selection = [];
  }
  upgraded.lexicon = lexiconVersion;
  upgraded.suggestions = suggestions;
  upgraded.goal = suggestions.length;
  upgraded.accepted = [...new Set([...solved, ...upgraded.found])].sort();
  upgraded.hints = Object.fromEntries(
    Object.entries(upgraded.hints).filter(([word]) => suggestions.includes(word))
  );
  return upgraded;
}

export function bonusWords(b: WordGame) {
  return b.found.filter(word => !b.suggestions.includes(word));
}

export function advanceAt(goal: number) {
  return Math.max(1, Math.min(goal - 2, Math.ceil(goal * 0.75)));
}

export function canAdvance(b: WordGame) {
  return b.phase !== 'playing' || targetCount(b) >= advanceAt(b.goal);
}

export function nextRound(b: WordGame, seed: string, now: number): WordGame {
  return canAdvance(b) ? replaceRound(b, b, seed, now) : b;
}

export function replaceRound(b: WordGame, options: Options, seed: string, now: number) {
  if (!matchingRacks(options).length) return b;
  const recent = [
    ...b.recent.filter((rack) => rack !== b.rack && rack !== b.bonus?.rack),
    b.rack,
    ...(b.bonus ? [b.bonus.rack] : []),
  ];
  return createPuzzle(seed, options, now, recent.slice(-16));
}

export const hasWon = (b: WordGame) =>
  b.phase === 'won' || b.phase === 'exploring';
export const canCompose = (b: WordGame) =>
  b.bonus?.open
    ? !b.bonus.solved
    : b.phase === 'playing' || b.phase === 'exploring';
export const workingTiles = (b: WordGame): Tiles =>
  b.bonus?.open ? b.bonus : b;
export const bonusPoints = (b: WordGame) => b.bonus?.solved?.length ?? 0;
export function recordPoints(b: WordGame) {
  const words = hasWon(b) ? b.found.slice(0, b.winningCount ?? b.goal) : b.found;
  return words.reduce((sum, word) => sum + word.length, 0) + bonusPoints(b);
}

function patchTiles(
  b: WordGame,
  patch: Partial<Pick<Tiles, 'selection' | 'order' | 'shuffles'>>
): WordGame {
  return b.bonus?.open
    ? { ...b, bonus: { ...b.bonus, ...patch } }
    : { ...b, ...patch };
}
export function setSelection(b: WordGame, selection: number[]): WordGame {
  return patchTiles(b, { selection });
}

export function returnSubmittedTiles(b: WordGame, submitted: number[]): WordGame {
  return patchTiles(b, { order: returnedOrder(workingTiles(b).order, submitted), selection: [] });
}

function bonusOrder(
  rack: string,
  answers: readonly string[],
  seed: string,
  previous?: number[]
) {
  const ids = shuffled(
    Array.from({ length: rack.length }, (_, i) => i),
    seed
  );
  const prior = previous?.map((id) => rack[id]).join('');
  function pick(prefix: number[], remaining: number[]): number[] | undefined {
    if (!remaining.length) {
      const display = prefix.map((id) => rack[id]).join('');
      return display !== prior && !answers.includes(display)
        ? prefix
        : undefined;
    }
    for (const id of remaining) {
      const order = pick(
        [...prefix, id],
        remaining.filter((other) => other !== id)
      );
      if (order) return order;
    }
  }
  return pick([], ids) ?? previous ?? ids;
}

export function openBonus(b: WordGame): WordGame {
  if (!hasWon(b) || b.bonus?.solved || b.bonus?.open) return b;
  if (b.bonus) return { ...b, bonus: { ...b.bonus, open: true } };
  const dealVersion = b.lexicon === lexiconVersion ? lexicon.dealVersion : b.lexicon;
  const key = [b.generator, dealVersion, b.runId, b.rack, 'bonus-1'].join('/');
  const original = signature(b.rack);
  const racks = b.difficulty
    ? legacyPool(b.difficulty, b.size)
    : matchingRacks({minSize: b.size, maxSize: b.size, maxWords: b.maxWords});
  const choices = racks.filter(rack => rack !== original);
  if (!choices.length) return b;
  const fresh = choices.filter((rack) => !b.recent.includes(rack));
  const pool = fresh.length ? fresh : choices;
  const rack = pool[Math.floor(rng(key)() * pool.length)];
  const answers = [...index.get(rack)!];
  return {
    ...b,
    bonus: {
      rack,
      answers,
      order: bonusOrder(rack, answers, key + '/tiles'),
      selection: [],
      shuffles: 0,
      open: true,
      solved: null,
    },
  };
}

export function canPlayOn(b: WordGame) {
  if (b.bonus?.open) return !b.bonus.solved || targetCount(b) < b.goal;
  return b.phase === 'won' && targetCount(b) < b.goal;
}

export function playOn(b: WordGame): WordGame {
  if (!canPlayOn(b)) return b;
  return {
    ...b,
    phase: targetCount(b) < b.goal ? 'exploring' : 'won',
    ...(b.bonus?.open ? { bonus: { ...b.bonus, open: false } } : {}),
  };
}

export function selectTile(b: WordGame, id: number): WordGame {
  const tiles = workingTiles(b);
  if (!canCompose(b) || !tiles.order.includes(id)) return b;
  return setSelection(
    b,
    tiles.selection.includes(id)
      ? tiles.selection.filter((i) => i !== id)
      : [...tiles.selection, id]
  );
}

export function typeLetter(b: WordGame, letter: string): WordGame {
  const tiles = workingTiles(b);
  const id = tiles.order.find(
    (i) =>
      tiles.rack[i] === letter.toLowerCase() && !tiles.selection.includes(i)
  );
  return id === undefined ? b : selectTile(b, id);
}

export function shuffleRack(b: WordGame): WordGame {
  if (!canCompose(b)) return b;
  const tiles = workingTiles(b);
  const shuffles = tiles.shuffles + 1;
  const seed = b.seed + '/shuffle/' + shuffles;
  if (b.bonus?.open)
    return patchTiles(b, {
      order: bonusOrder(tiles.rack, b.bonus.answers, seed, tiles.order),
      shuffles,
    });
  const order = shuffled(b.order, seed);
  if (order.every((id, i) => b.rack[id] === b.rack[b.order[i]])) {
    const other = order.findIndex((i) => b.rack[i] !== b.rack[order[0]]);
    if (other >= 0) [order[0], order[other]] = [order[other], order[0]];
  }
  return { ...b, order, shuffles };
}

export function revealHint(b: WordGame, word?: string): WordGame {
  const canHint = (w: string) =>
    b.suggestions.includes(w) &&
    !b.found.includes(w) &&
    (b.hints[w] ?? 0) < w.length - 1;
  const target = word
    ? canHint(word)
      ? word
      : undefined
    : b.suggestions.find(canHint);
  if (!canCompose(b) || b.bonus?.open || !target) return b;
  return { ...b, hints: { ...b.hints, [target]: (b.hints[target] ?? 0) + 1 } };
}

export function tick(b: WordGame, now: number): WordGame {
  return b.phase === 'playing' && b.deadline !== null && now >= b.deadline
    ? { ...b, phase: 'expired', selection: [] }
    : b;
}

export function submit(b: WordGame): {
  state: WordGame;
  kind:
    | 'discovery'
    | 'extra'
    | 'bonus'
    | 'all-tiles'
    | 'duplicate'
    | 'invalid'
    | 'short'
    | 'finished';
  word: string;
} {
  const tiles = workingTiles(b);
  const word = tiles.selection.map((i) => tiles.rack[i]).join('');
  if (!canCompose(b)) return { state: b, kind: 'finished', word };
  if (b.bonus?.open) {
    if (word.length !== tiles.rack.length)
      return { state: b, kind: 'all-tiles', word };
    if (!b.bonus.answers.includes(word))
      return { state: b, kind: 'invalid', word };
    return {
      state: { ...b, bonus: { ...b.bonus, solved: word, selection: [] } },
      kind: 'bonus',
      word,
    };
  }
  if (word.length < 3) return { state: b, kind: 'short', word };
  if (b.found.includes(word))
    return { state: { ...b, selection: [] }, kind: 'duplicate', word };
  if (!b.accepted.includes(word)) return { state: b, kind: 'invalid', word };
  const found = [...b.found, word];
  const target = b.suggestions.includes(word);
  const complete = target && b.suggestions.every(w => found.includes(w));
  return {
    state: {
      ...b, selection: [], found, phase: complete ? 'won' : b.phase,
      ...(complete && b.phase === 'playing' ? { winningCount: found.length } : {}),
    },
    kind: target ? 'discovery' : 'extra',
    word,
  };
}
