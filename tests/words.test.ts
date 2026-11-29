import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { solvedOrder, wordSlots } from '../src/games/words/wordBoard';
import data from '../src/games/words/lexicon.json';
import legacyRack from './e2e/words-v1.json';
import wordLexicon from '../src/games/words/lexiconVersion.json';
import {
  bonusPoints,
  bonusWords,
  recordPoints,
  targetCount,
  canAdvance,
  canPlayOn,
  advanceAt,
  nextRound,
  replaceRound,
  openBonus,
  setSelection,
  workingTiles,
  createPuzzle,
  defaultOptions,
  matchingRacks,
  maxWordCap,
  playOn,
  restorePuzzle,
  returnSubmittedTiles,
  revealHint,
  selectTile,
  shuffleRack,
  signature,
  sizes,
  solveRack,
  submit,
  subsetSignatures,
  tick,
  typeLetter,
  type Size,
  type WordGame,
} from '../src/games/words/rules';

const familiarWords = new Set(data.target.split(' '));
const all = [...familiarWords, ...data.extra.split(' ')];
const bank = [...new Set(Object.values(data.bank).flatMap(bySize =>
  Object.values(bySize).flatMap(racks => racks.split(' '))
))];

function fixedSize(size: Size, maxWords = maxWordCap, timed = false) {
  return {minSize: size, maxSize: size, maxWords, timed};
}
function rackFixture(word: string, timed = false) {
  const rack = signature(word);
  const options = fixedSize(word.length as Size, maxWordCap, timed);
  const others = bank.filter(other => other.length === word.length && other !== rack);
  return createPuzzle('fixture-' + word, options, 8000, others);
}
function v3Save(board: WordGame) {
  const {minSize, maxSize, maxWords, ...previous} = board;
  return {...previous, version: 3, generator: 'rack-1', difficulty: 'Standard'};
}
function counts(text: string) {
  const out = new Uint8Array(26);
  for (const c of text) out[c.charCodeAt(0) - 97]++;
  return out;
}
function playWord(b: WordGame, word: string) {
  return submit([...word].reduce(typeLetter, setSelection(b, [])));
}
describe('Word Scramble', () => {
  it('keeps blank lengths and solved answers in their original target slots', () => {
    const board = rackFixture('evidence');
    expect(board.rack).toBe(signature('evidence'));
    const found = ['vice', 'nice', 'dice', 'vein', 'deceive', 'device'];
    const slots = wordSlots(board.suggestions, found);
    expect(slots.map(s => s.length)).toEqual(board.suggestions.map(word => word.length));
    expect(slots.filter(slot => slot.word).map(slot => slot.word).sort()).toEqual([...found].sort());
    expect(slots.every(slot => slot.word === '' || slot.word === slot.suggestion)).toBe(true);
    expect(slots.at(-1)?.suggestion).toBe('evidence');
    const solved = wordSlots(board.suggestions, [...found, 'evidence']);
    expect(solved.slice(0, -1)).toEqual(slots.slice(0, -1));
    expect(solved.at(-1)?.word).toBe('evidence');
  });
  it('spells the submitted bonus with its actual tile identities, including repeated letters', () => {
    const rack = 'gndnasti';
    const ids = solvedOrder(rack, [3,1,6,0,7,4,2,5], 'standing');
    expect(new Set(ids).size).toBe(8);
    expect(ids.map(i => rack[i]).join('')).toBe('standing');
  });
  it('matches an independent multiset oracle on racks including repeated letters', () => {
    const samples = all.map((w) => [w, counts(w)] as const);
    fc.assert(
      fc.property(fc.integer({ min: 0, max: all.length - 1 }), (i) => {
        const rack = all[i],
          caps = counts(rack);
        expect(solveRack(rack).sort()).toEqual(
          samples
            .filter(([, c]) => c.every((n, i) => n <= caps[i]))
            .map(([w]) => w)
            .sort()
        );
        expect(new Set(subsetSignatures(rack)).size).toBe(
          subsetSignatures(rack).length
        );
      }),
      { numRuns: 22, seed: 1209 }
    );
    expect(subsetSignatures('abcdefgh').length).toBeLessThanOrEqual(256);
  });
  it('keeps regional, uncommon, inflected, common-noun, abbreviation and name decisions stable', () => {
    const familiar = new Set(data.target.split(' ')),
      bonus = new Set(data.extra.split(' ')),
      accepted = new Set(all);
    for (const w of [
      'color',
      'theater',
      'honey',
      'acorn',
      'run',
      'running',
      'went',
      'dogs',
      'mercury',
      'yore',
      'tom',
    ])
      expect(familiar.has(w)).toBe(true);
    for (const w of [
      'colour',
      'theatre',
      'quern',
      'zebu',
      'xylem',
    ])
      expect(bonus.has(w)).toBe(true);
    for (const w of [
      'dogses',
      'paris',
      'april',
      'isbn',
      'asap',
      'usa',
      'shitty',
    ])
      expect(accepted.has(w)).toBe(false);
  });
  it('puts every familiar anagram and a full-length answer on every shipped rack', () => {
    for (const size of sizes) {
      const options = fixedSize(size);
      const pool = matchingRacks(options);
      expect([...pool].sort()).toEqual(bank.filter(rack => rack.length === size).sort());
      for (const rack of pool) {
        const puzzle = createPuzzle('review', options, 0, pool.filter(other => other !== rack));
        expect(puzzle.rack).toBe(rack);
        const solution = solveRack(rack);
        const expected = solution.filter(word => familiarWords.has(word)).sort(
          (a, b) => a.length - b.length || a.localeCompare(b)
        );
        expect(puzzle.suggestions).toEqual(expected);
        expect(puzzle.goal).toBe(expected.length);
        expect(puzzle.accepted).toEqual(solution.sort());
        expect(new Set(expected.map(word => word.length)).size).toBeGreaterThanOrEqual(3);
        expect(expected.at(-1)?.length).toBe(size);
      }
    }
  });
  it('filters the entire bank by letter range and the number of distinct accepted words', () => {
    const wordsPerSignature = new Map<string, number>();
    for (const word of all) {
      const letters = [...word].sort().join('');
      wordsPerSignature.set(letters, (wordsPerSignature.get(letters) ?? 0) + 1);
    }
    const totals = bank.map(rack => {
      const subsets = new Set<string>();
      for (let mask = 1; mask < (1 << rack.length); mask++) {
        let letters = '';
        for (let i = 0; i < rack.length; i++)
          if (mask & (1 << i)) letters += rack[i];
        if (letters.length >= 3) subsets.add(letters);
      }
      const count = [...subsets].reduce((sum, letters) => sum + (wordsPerSignature.get(letters) ?? 0), 0);
      return {rack, count};
    });
    expect(defaultOptions).toEqual({minSize: 6, maxSize: 8, maxWords: 60, timed: false});
    expect(maxWordCap).toBe(Math.ceil(Math.max(...totals.map(entry => entry.count)) / 10) * 10);
    for (const options of [fixedSize(5, 30), fixedSize(6, 10), fixedSize(7, 10),
      fixedSize(8, 60), defaultOptions, {...defaultOptions, minSize: 5 as const, maxWords: maxWordCap}]) {
      const expected = totals
        .filter(({rack, count}) => rack.length >= options.minSize && rack.length <= options.maxSize && count <= options.maxWords)
        .map(({rack}) => rack).sort();
      expect([...matchingRacks(options)].sort()).toEqual(expected);
    }
    const continueRack = rackFixture('continue');
    expect(continueRack.goal).toBeLessThanOrEqual(60);
    expect(continueRack.accepted.length).toBeGreaterThan(60);
    expect(matchingRacks(defaultOptions)).not.toContain(continueRack.rack);
  });
  it('deals all three permitted sizes and honors recent racks until a small pool is exhausted', () => {
    const seenSizes = new Set<number>();
    for (let seed = 0; seed < 40; seed++) {
      const b = createPuzzle(String(seed));
      seenSizes.add(b.size);
      expect(b.rack.length).toBe(b.size);
      expect(b.accepted.length).toBeLessThanOrEqual(defaultOptions.maxWords);
      expect(b.suggestions.some(word => word.length === b.size)).toBe(true);
    }
    expect([...seenSizes].sort()).toEqual([6, 7, 8]);
    const options = fixedSize(6, 10, true);
    expect(matchingRacks(options)).toHaveLength(2);
    const first = createPuzzle('small', options, 100);
    expect(createPuzzle('small', options, 100)).toEqual(first);
    const next = replaceRound(first, options, 'second', 200);
    expect(next.rack).not.toBe(first.rack);
    const again = replaceRound(next, options, 'third', 300);
    expect(again).toMatchObject({...options, rack: first.rack, deadline: 180300});
    expect(again.accepted.length).toBeLessThanOrEqual(10);
    const challenge = openBonus({...first, phase: 'won', found: first.suggestions});
    expect(challenge.bonus!.rack).toBe(next.rack);
    expect(solveRack(challenge.bonus!.rack).length).toBeLessThanOrEqual(10);
    const impossible = fixedSize(8, 10);
    expect(matchingRacks(impossible)).toEqual([]);
    expect(() => createPuzzle('empty', impossible)).toThrow(RangeError);
    expect(replaceRound(again, impossible, 'empty', 400)).toBe(again);
  });
  it('counts PRIME, IMPROV, PRIMED, IMPROVE and PROVIDE as round words on the pictured IMPROVED rack', () => {
    const rack = signature('improved');
    let board = rackFixture('improved');
    expect(board.rack).toBe(rack);
    const discoveries = ['provide', 'prime', 'improv', 'primed', 'improve'];
    for (const word of discoveries) {
      const played = playWord(board, word);
      expect(played.kind).toBe('discovery');
      board = played.state;
    }
    expect(targetCount(board)).toBe(5);
    expect(board.goal).toBeGreaterThan(8);
    expect(recordPoints(board)).toBe(31);
    expect(bonusWords(board)).toEqual([]);
    expect(board.suggestions).toContain('improved');

    const saved = {
      ...v3Save(board), version: 2, lexicon: data.dealVersion, goal: 8,
      suggestions: ['die', 'dim', 'dime', 'doer', 'drive', 'period', 'provide', 'improved'],
      order: [...board.order].reverse(), selection: [1, 3], hints: { drive: 2 },
    };
    const restored = restorePuzzle(saved)!;
    expect(restored).toMatchObject({
      version: 4, rack, runId: saved.runId, order: saved.order, selection: saved.selection,
      hints: saved.hints, found: discoveries, suggestions: board.suggestions, goal: board.goal,
    });
    expect(targetCount(restored)).toBe(5);
    expect(bonusWords(restored)).toEqual([]);
    expect(restorePuzzle(restored)).toBe(restored);
  });
  it('updates an older vocabulary revision on the same v3 rack without changing past discoveries or wins', () => {
    expect({version: data.version, dealVersion: data.dealVersion}).toEqual(wordLexicon);
    const fresh = rackFixture('evidence', true);
    const old = {
      ...v3Save(fresh), lexicon: 'previous-v3-edition',
      suggestions: ['cedi', 'device', 'evidence'], goal: 3,
      accepted: ['cedi', 'device', 'enid', 'evid', 'evidence', 'nice'],
      found: ['nice', 'enid', 'device'], selection: [0, 4], hints: {cedi: 1, device: 2},
    };
    const current = restorePuzzle(old)!;
    expect(current).toMatchObject({
      lexicon: data.version, runId: old.runId, rack: old.rack, deadline: old.deadline,
      selection: old.selection, phase: 'playing', found: old.found, hints: {device: 2},
      suggestions: fresh.suggestions, goal: fresh.goal,
    });
    expect(targetCount(current)).toBe(2);
    expect(bonusWords(current)).toEqual(['enid']);
    expect(current.accepted).not.toContain('evid');
    expect(restorePuzzle(current)).toBe(current);

    const won = {...old, phase: 'exploring', winningCount: 3, found: [...old.found, 'cedi']};
    const updatedWin = restorePuzzle(won)!;
    expect(updatedWin.phase).toBe('exploring');
    expect(recordPoints(updatedWin)).toBe(old.found.join('').length);
    expect(openBonus(updatedWin).bonus?.open).toBe(true);

    const oldHighLimit = {...fresh, lexicon: 'older-uncapped', maxWords: maxWordCap + 10,
      found: ['vein'], selection: [0, 4], hints: {device: 1}};
    const adjusted = restorePuzzle(oldHighLimit)!;
    expect(adjusted).toMatchObject({...oldHighLimit, maxWords: maxWordCap, lexicon: data.version});
    expect(restorePuzzle(adjusted)).toBe(adjusted);
  });
  it('resumes an oversized legacy casual puzzle intact and applies the new defaults only on the following rack', () => {
    const old = v3Save(rackFixture('improved', true));
    const saved = {...old, found: ['mop', 'dive', 'rive'], selection: [1, 3], hints: {move: 2}};
    expect(saved.accepted.length).toBeGreaterThan(defaultOptions.maxWords);
    const current = restorePuzzle(saved)!;
    expect(current).toMatchObject({
      ...defaultOptions, timed: true, size: 8, rack: saved.rack, order: saved.order,
      selection: saved.selection, hints: saved.hints, found: saved.found,
      deadline: saved.deadline, suggestions: saved.suggestions, accepted: saved.accepted,
    });
    const next = replaceRound(current, current, 'new', 15000);
    expect(next).toMatchObject({...defaultOptions, timed: true, deadline: 195000});
    expect(next.accepted.length).toBeLessThanOrEqual(60);
    expect(next.rack).not.toBe(saved.rack);
    expect(restorePuzzle(JSON.parse(JSON.stringify(next)))).toEqual(next);
  });
  it('avoids recently played rack signatures', () => {
    let recent: string[] = [];
    for (let i = 0; i < 40; i++) {
      const b = createPuzzle('same-seed', defaultOptions, 0, recent);
      expect(recent).not.toContain(b.rack);
      recent = b.recent;
    }
  });
  it('returns submitted tile identities to the left and preserves the order of the other tiles on reload', () => {
    const b = { ...rackFixture('evidence'), order: [3, 7, 1, 5, 0, 4, 6, 2] };
    const picked = [4, 1, 3];
    const state = returnSubmittedTiles(setSelection(b, picked), picked);
    expect(state.order).toEqual([4, 1, 3, 7, 5, 0, 6, 2]);
    expect(state.selection).toEqual([]);
    expect(restorePuzzle(state)).toEqual(state);
    const bonus = openBonus({ ...b, found: b.suggestions, phase: 'won' });
    expect(bonus.bonus).toBeDefined();
    const ids = [...bonus.bonus!.order].reverse();
    const afterBonus = returnSubmittedTiles(setSelection(bonus, ids), ids);
    expect(afterBonus.bonus?.order).toEqual(ids);
    expect(afterBonus.order).toEqual(b.order);
  });
  it('uses each physical tile once and preserves selected order through shuffle and restoration', () => {
    let b = { ...createPuzzle('tile', fixedSize(5)), rack: 'eerst', order: [0, 1, 2, 3, 4] };
    b = typeLetter(typeLetter(b, 'E'), 'e');
    expect(b.selection).toEqual([0, 1]);
    expect(typeLetter(b, 'e')).toBe(b);
    b = selectTile(b, 0);
    expect(b.selection).toEqual([1]);
    b = shuffleRack(b);
    expect(b.selection).toEqual([1]);
    expect(new Set(b.order).size).toBe(5);
    const old = {
      ...b,
      generator: 'older',
      lexicon: 'frozen',
      goal: 1,
      suggestions: ['tree'],
      accepted: ['see', 'tree'],
    };
    expect(restorePuzzle(JSON.parse(JSON.stringify(old)))).toEqual(old);
    expect(restorePuzzle({ ...old, order: [0, 0, 2, 3, 4] })).toBeNull();
  });
  it('credits bonus words once, preserves exact targets, and freezes the record on the last target', () => {
    let b = rackFixture('evidence');
    expect(submit(b).kind).toBe('short');
    expect(playWord(b, 'eee').kind).toBe('invalid');
    b = revealHint(revealHint(b, 'end'), 'end');
    expect(b.hints.end).toBe(2);
    expect(revealHint(b, 'end')).toBe(b);
    for (const word of ['vice', 'nice', 'dice', 'vein', 'deceive', 'device']) {
      const played = playWord(b, word);
      expect(played.kind).toBe('discovery');
      b = played.state;
    }
    expect(targetCount(b)).toBe(6);
    expect(bonusWords(b)).toEqual([]);
    expect(recordPoints(b)).toBe(29);
    expect(playWord(b, 'deceive').kind).toBe('duplicate');
    const beforeWin = playWord(b, 'cedi');
    expect(beforeWin.kind).toBe('extra');
    b = beforeWin.state;
    expect(targetCount(b)).toBe(6);
    expect(bonusWords(b)).toEqual(['cedi']);
    expect(canAdvance(b)).toBe(false);
    expect(openBonus(b)).toBe(b);
    for (const word of b.suggestions.filter(word => !b.found.includes(word) && word !== 'evidence'))
      b = playWord(b, word).state;
    expect(b.phase).toBe('playing');
    expect(canAdvance(b)).toBe(true);
    expect(openBonus(b)).toBe(b);
    b = playWord(b, 'evidence').state;
    expect(b).toMatchObject({phase: 'won', winningCount: b.goal + 1});
    const points = b.suggestions.join('').length + 'cedi'.length;
    expect(recordPoints(b)).toBe(points);
    expect(submit(b).kind).toBe('finished');
    const expanded = b.accepted.find(word => !b.found.includes(word))!;
    expect(expanded).toBeDefined();
    expect(canPlayOn(b)).toBe(false);
    expect(playOn(b)).toBe(b);
    expect(playWord(b, expanded).kind).toBe('finished');
    const oldExploration = restorePuzzle({...b, phase:'exploring', selection:[0], found:[...b.found, expanded]})!;
    expect(oldExploration).toMatchObject({phase:'won', selection:[], found:[...b.found, expanded]});
    expect(recordPoints(oldExploration)).toBe(points);
    const challenge = openBonus(b);
    const solved = playWord(challenge, challenge.bonus!.answers[0]).state;
    expect(recordPoints(solved)).toBe(points + solved.size);
    expect(restorePuzzle(JSON.parse(JSON.stringify(solved)))).toEqual(solved);
    expect(restorePuzzle({...b, winningCount: b.found.length + 1})).toBeNull();
  });
  it('keeps an alternative full-length anagram as a bonus until the actual board answer is found', () => {
    const b = rackFixture('badge');
    expect(b.suggestions).toContain('badge');
    const {state, kind} = playWord(b, 'debag');
    expect(kind).toBe('extra');
    expect(targetCount(state)).toBe(0);
    expect(wordSlots(state.suggestions, state.found).find(slot => slot.suggestion === 'badge')?.word).toBe('');
    const solved = playWord(state, 'badge').state;
    expect(targetCount(solved)).toBe(1);
    expect(bonusWords(solved)).toEqual(['debag']);
  });
  it('credits every saved legacy discovery on the CONTINUE rack, preserving the original answers, order, hint and run', () => {
    const b = rackFixture('continue');
    const legacy = legacyRack;
    const upgraded = restorePuzzle(legacy)!;
    expect(upgraded.found).toEqual([
      'continue',
      'cone',
      'coin',
      'tone',
      'tune',
      'unit',
      'cute',
    ]);
    expect(upgraded).toMatchObject({
      version: 4,
      runId: legacy.runId,
      order: legacy.order,
      hints: { not: 1 },
      goal: b.goal,
      phase: 'playing',
      suggestions: b.suggestions,
    });
    expect(targetCount(upgraded)).toBe(7);
    const second = playWord(upgraded, 'not').state;
    expect(targetCount(second)).toBe(8);
    expect(second.phase).toBe('playing');
    expect(
      restorePuzzle({ ...legacy, extras: [...legacy.extras, 'count'] })
        ?.phase
    ).toBe('playing');
    const oldWin = restorePuzzle({...legacy, phase: 'won', found: legacy.targets})!;
    expect(oldWin.winningCount).toBe(legacy.targets.length + legacy.extras.length);
    expect(recordPoints(oldWin)).toBe([...legacy.targets, ...legacy.extras].join('').length);
    expect(restorePuzzle({ ...legacy, phase: 'expired' })?.phase).toBe(
      'expired'
    );
  });
  it('keeps an already awarded v2 win and its historical score through further exploration and the bonus', () => {
    const fresh = rackFixture('evidence');
    const found = ['vice', 'nice', 'dice', 'vein', 'deceive', 'device', 'end', 'ice'];
    const legacy = {
      ...v3Save(fresh), version: 2, lexicon: data.dealVersion, goal: 8, phase: 'exploring',
      suggestions: ['end', 'ice', 'dice', 'even', 'need', 'vein', 'device', 'evidence'],
      found: [...found, 'even'],
    };
    const restored = restorePuzzle(legacy)!;
    expect(restored).toMatchObject({phase: 'exploring', winningCount: 8, goal: fresh.goal, found: legacy.found});
    expect(recordPoints(restored)).toBe(35);
    expect(targetCount(restored)).toBe(9);
    const unfinished = {...restored, phase:'won' as const};
    expect(canPlayOn(unfinished)).toBe(true);
    const exploring = playOn(unfinished);
    expect(exploring.phase).toBe('exploring');
    const completed = exploring.suggestions.filter(word => !exploring.found.includes(word))
      .reduce((board, word) => playWord(board, word).state, exploring);
    expect(completed.phase).toBe('won');
    expect(recordPoints(completed)).toBe(35);
    expect(canPlayOn(completed)).toBe(false);
    const oldHardWin = {...legacy, runId: 'photo-139802', generator: 'rack-1', difficulty: 'Hard', recent: [fresh.rack]};
    expect(openBonus(restorePuzzle(oldHardWin)!).bonus?.rack).toBe('aegnnprt');
    const challenge = openBonus(playWord(restored, 'evidence').state);
    const partial = typeLetter(challenge, challenge.bonus!.answers[0][0]);
    expect(restorePuzzle(JSON.parse(JSON.stringify(partial)))).toEqual(partial);
    const solved = playWord(partial, partial.bonus!.answers[0]).state;
    expect(recordPoints(solved)).toBe(43);
    expect(canPlayOn(solved)).toBe(true);
    expect(playOn(solved)).toMatchObject({phase:'exploring', bonus:{open:false}, found:solved.found});
    const oldBonus = {...legacy, bonus: partial.bonus};
    const resumedBonus = restorePuzzle(oldBonus)!;
    expect(resumedBonus.bonus).toBe(oldBonus.bonus);
    expect(recordPoints(resumedBonus)).toBe(35);
    expect(restorePuzzle(solved)).toEqual(solved);
  });
  it('offers early advance at three quarters or two words remaining and reserves the bonus for completion', () => {
    expect([5, 8, 12, 28, 84].map(advanceAt)).toEqual([3, 6, 9, 21, 63]);
    for (const maxWords of [20, 60, 120]) {
      const options = fixedSize(7, maxWords, true);
      let b = createPuzzle('advance', options, 10);
      for (const word of b.suggestions.slice(0, advanceAt(b.goal) - 1))
        b = playWord(b, word).state;
      expect(canAdvance(b)).toBe(false);
      expect(nextRound(b, 'new', 3000)).toBe(b);
      b = playWord(b, b.suggestions[advanceAt(b.goal) - 1]).state;
      expect(canAdvance(b)).toBe(true);
      expect(openBonus(b)).toBe(b);
      const next = nextRound(b, 'new', 3000);
      expect(next).toMatchObject({
        ...options,
        size: 7,
        deadline: 183000,
        found: [],
        phase: 'playing',
        runId: 'new',
      });
      expect(next.rack).not.toBe(b.rack);
      expect(next.recent).toContain(b.rack);
    }
  });
  it('deals a fresh deterministic full-rack bonus, restores partial attempts and credits exactly one full-length answer', () => {
    let anagrams = 0;
    for (let seed = 0; seed < 40; seed++) {
      const main = createPuzzle(String(seed), fixedSize(5));
      const won = { ...main, found: main.suggestions, phase: 'won' as const };
      expect(openBonus(main)).toBe(main);
      const challenge = openBonus(won),
        bonus = challenge.bonus!;
      expect(openBonus(won)).toEqual(challenge);
      expect(bonus.rack).not.toBe(main.rack);
      const answers = solveRack(bonus.rack).filter(
        (w) => w.length === main.size
      );
      expect(bonus.answers).toEqual(answers);
      if (answers.length > 1) anagrams++;
      let b = challenge;
      for (let i = 0; i < 3; i++) {
        const tiles = workingTiles(b);
        expect(bonus.answers).not.toContain(
          tiles.order.map((id) => tiles.rack[id]).join('')
        );
        expect(b.selection).toEqual([]);
        b = shuffleRack(b);
      }
      const answer = answers.at(-1)!;
      b = typeLetter(b, answer[0]);
      expect(submit(b).kind).toBe('all-tiles');
      expect(canPlayOn(b)).toBe(true);
      const paused = playOn(b);
      expect(paused).toMatchObject({phase:'won', bonus:{open:false}});
      expect(canPlayOn(paused)).toBe(false);
      const restored = openBonus(
        restorePuzzle(JSON.parse(JSON.stringify(paused)))!
      );
      expect(workingTiles(restored).selection).toEqual(
        workingTiles(b).selection
      );
      const attempted = [...answer.slice(1)].reduce(typeLetter, restored);
      const solved = submit(attempted);
      expect(solved.kind).toBe('bonus');
      expect(bonusPoints(solved.state)).toBe(main.size);
      expect(solved.state.found).toEqual(won.found);
      expect(submit(solved.state).state).toBe(solved.state);
      expect(canPlayOn(solved.state)).toBe(false);
      expect(playOn(solved.state)).toBe(solved.state);
      expect(openBonus(solved.state)).toBe(solved.state);
      expect(restorePuzzle(JSON.parse(JSON.stringify(solved.state)))).toEqual(solved.state);
      const repeated = { ...won, recent: matchingRacks(fixedSize(main.size)) };
      expect(openBonus(repeated).bonus!.rack).not.toBe(main.rack);
    }
    expect(anagrams).toBeGreaterThan(0);
  });
  it('expires exactly at its persisted deadline and leaves untimed puzzles alone', () => {
    const b = createPuzzle('clock', { ...defaultOptions, timed: true }, 50);
    expect(tick(b, 180049)).toBe(b);
    expect(tick(b, 180050).phase).toBe('expired');
    const other = createPuzzle('no-clock');
    expect(tick(other, 1e13)).toBe(other);
  });
});
