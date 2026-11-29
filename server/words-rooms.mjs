import { randomBytes } from 'node:crypto';
import {
  bonusPoints, bonusWords, canAdvance, canCompose, canPlayOn, createPuzzle, defaultOptions, hasWon, matchingRacks,
  openBonus, playOn, replaceRound, restorePuzzle, revealHint, setSelection, submit, targetCount, workingTiles,
} from '../src/games/words/rules.ts';

const id = () => randomBytes(12).toString('hex');
const roundId = /^[0-9a-f]{24}$/;
const stageOf = puzzle => puzzle.bonus?.open ? 'bonus' : 'main';

function limits(value) {
  if (!value || typeof value !== 'object' || Object.keys(value).length !== 3) return null;
  const {minSize, maxSize, maxWords} = value;
  const options = {minSize, maxSize, maxWords};
  return matchingRacks(options).length ? options : null;
}

export function parseWordsMove(action) {
  const {type} = action;
  if (type !== 'start' && (typeof action.roundId !== 'string' || !roundId.test(action.roundId))) return null;
  const base = type === 'start' ? {type} : {type, roundId:action.roundId};
  const extraFields = Object.keys(action).length - Object.keys(base).length;
  if (type === 'start' || type === 'next' || type === 'settings') {
    if (!extraFields && type !== 'settings') return base;
    const options = limits(action.options);
    if (!options) return null;
    if (extraFields === 1) return {...base, options};
    if (type === 'settings' && extraFields === 2 && Number.isSafeInteger(action.settingsRevision) && action.settingsRevision > 0)
      return {...base, options, settingsRevision:action.settingsRevision};
    return null;
  }
  if ((type === 'bonus' || type === 'explore') && !extraFields) return base;
  if (type === 'hint') {
    if (!extraFields) return base;
    if (extraFields === 1 && Number.isSafeInteger(action.slot) && action.slot >= 0) return {...base, slot:action.slot};
  }
  if (type === 'submit' && extraFields === 2 && ['main', 'bonus'].includes(action.stage) &&
      typeof action.word === 'string' && /^[a-z]{0,8}$/i.test(action.word))
    return {...base, stage:action.stage, word:action.word.toLowerCase()};
  return null;
}

function deal(room, puzzle) {
  return {match:puzzle, round:(room.round ?? 0) + 1, roundId:id(), stageRevision:room.revision + 1,
    finders:[], bonusFinder:null, lastFind:null, lastJoinSeat:null, nextOptions:undefined, settingsRevision:room.revision + 1};
}

export function startWords(room, action) {
  return deal(room, createPuzzle(id(), {...defaultOptions, ...action.options}));
}

export function restoreWordsRecord(room) {
  const puzzle = restorePuzzle(room.match);
  const validSeat = seat => Number.isInteger(seat) && seat >= 0 && seat < room.players.length;
  const valid = puzzle && !puzzle.timed && puzzle.phase !== 'expired' && roundId.test(room.roundId) &&
    Number.isSafeInteger(room.round) && room.round >= 1 && Number.isSafeInteger(room.stageRevision) &&
    (room.nextOptions === undefined || limits(room.nextOptions)) && room.stageRevision > 0 && room.stageRevision <= room.revision && Array.isArray(room.finders) &&
    (room.settingsRevision === undefined || (Number.isSafeInteger(room.settingsRevision) &&
      room.settingsRevision > 0 && room.settingsRevision <= room.revision)) &&
    (room.lastJoinSeat == null || validSeat(room.lastJoinSeat)) &&
    room.finders.length === puzzle.found.length && room.finders.every(validSeat) &&
    (puzzle.bonus?.solved ? validSeat(room.bonusFinder) : room.bonusFinder === null) &&
    (puzzle.found.length === 0 ? room.lastFind === null : validSeat(room.lastFind?.seat) &&
      (room.lastFind.word === puzzle.bonus?.solved || puzzle.found.includes(room.lastFind.word)));
  if (valid) room.match = puzzle;
  return valid;
}

export function wordsView(room, _seat, reply = null) {
  const puzzle = room.match;
  const tiles = workingTiles(puzzle);
  const finders = new Map(puzzle.found.map((word, index) => [word, room.finders[index]]));
  const slots = puzzle.suggestions.map(word => ({
    length:word.length, hint:word.slice(0, puzzle.hints[word] ?? 0), word:finders.has(word) ? word : '',
    seat:finders.get(word) ?? null,
  }));
  const stage = stageOf(puzzle);
  const {minSize, maxSize, maxWords, size} = puzzle;
  return {
    roundId:room.roundId, round:room.round, stage, phase:puzzle.phase,
    rack:tiles.order.map(index => tiles.rack[index]).join(''), slots,
    extras:bonusWords(puzzle).map(word => ({word, seat:finders.get(word)})), found:targetCount(puzzle),
    goal:puzzle.goal, points:puzzle.found.reduce((sum, word) => sum + word.length, bonusPoints(puzzle)),
    canAdvance:canAdvance(puzzle),
    canHint:stage === 'main' && canCompose(puzzle) && slots.some(slot => !slot.word && slot.hint.length < slot.length - 1),
    canBonus:hasWon(puzzle) && stage === 'main' && !puzzle.bonus?.solved &&
      (Boolean(puzzle.bonus) || matchingRacks({minSize:size, maxSize:size, maxWords}).length > 1),
    canExplore:canPlayOn(puzzle),
    solvedBonus:puzzle.bonus?.solved ? {word:puzzle.bonus.solved, seat:room.bonusFinder} : null,
    lastActivity:room.lastJoinSeat != null ? {type:'join', seat:room.lastJoinSeat} :
      room.lastFind ? {type:'find', ...room.lastFind} : null,
    settingsRevision:room.settingsRevision,
    options:{minSize, maxSize, maxWords}, nextOptions:room.nextOptions ?? {minSize, maxSize, maxWords}, lastFind:room.lastFind, reply,
  };
}

export function sameWordsStage(room, seat, expected, action) {
  if (!room.match || action.roundId !== room.roundId || expected < room.stageRevision || expected >= room.revision) return false;
  switch (action.type) {
    case 'submit': return action.stage === stageOf(room.match);
    case 'hint': return stageOf(room.match) === 'main' && expected >= (room.players[seat].receipt?.applied ?? 0);
    case 'next': return expected >= room.settingsRevision;
    case 'settings':
    case 'bonus':
    case 'explore': return true;
    default: return false;
  }
}

function submitWord(room, seat, action) {
  const puzzle = room.match;
  if (action.stage !== stageOf(puzzle)) return null;
  const {word} = action;
  const bonus = action.stage === 'bonus';
  const finder = bonus
    ? (puzzle.bonus.solved === word ? room.bonusFinder : undefined)
    : room.finders[puzzle.found.indexOf(word)];
  if (finder !== undefined) return {reply:{kind:'duplicate', word, seat:finder}};

  const tiles = workingTiles(puzzle);
  const available = [...tiles.order], selection = [];
  for (const letter of word) {
    const index = available.findIndex(tile => tiles.rack[tile] === letter);
    if (index < 0) return {reply:{kind:'invalid', word, seat:null}};
    selection.push(available.splice(index, 1)[0]);
  }
  const result = submit(setSelection(puzzle, selection));
  const credited = ['discovery', 'extra', 'bonus'].includes(result.kind);
  const reply = {kind:result.kind, word, seat:credited ? seat : null};
  if (!credited) return {reply};
  return {match:result.state, lastFind:{word,seat}, lastJoinSeat:null, reply, ...(bonus ? {bonusFinder:seat} : {finders:[...room.finders, seat]})};
}

export function moveWords(room, seat, action) {
  if (action.roundId !== room.roundId) return null;
  const puzzle = room.match;
  if (action.type === 'submit') return submitWord(room, seat, action);
  if (action.type === 'hint') {
    if (action.slot !== undefined && action.slot >= puzzle.suggestions.length) return null;
    const hinted = revealHint(puzzle, puzzle.suggestions[action.slot]);
    return hinted === puzzle ? null : {match:hinted};
  }
  if (action.type === 'settings') return {nextOptions:action.options, settingsRevision:room.revision + 1};
  if (action.type === 'next' && canAdvance(puzzle))
    return deal(room, replaceRound(puzzle, {...puzzle, ...(room.nextOptions ?? action.options)}, id(), 0));
  if (action.type === 'bonus' || action.type === 'explore') {
    const next = action.type === 'bonus' ? openBonus(puzzle) : playOn(puzzle);
    return next === puzzle ? null : {match:next, stageRevision:room.revision + 1};
  }
  return null;
}
