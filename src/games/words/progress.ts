interface RoundWords {
  suggestions: readonly string[];
  found: readonly string[];
}

export function targetCount(round: RoundWords) {
  const found = new Set(round.found);
  return round.suggestions.filter(word => found.has(word)).length;
}

export function progressSummary(round: RoundWords, label: string) {
  return label + ' · ' + targetCount(round) + '/' + round.suggestions.length + ' words';
}
