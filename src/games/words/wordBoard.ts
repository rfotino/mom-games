export const wordFeedbackHoldMs = 360;

export function returnedOrder(order: readonly number[], submitted: readonly number[]) {
  return [...submitted, ...order.filter(id => !submitted.includes(id))];
}

export function wordSlots(suggestions: string[], found: string[]) {
  const discovered = new Set(found);
  return suggestions.map(suggestion => ({
    suggestion,
    word: discovered.has(suggestion) ? suggestion : '',
    length: suggestion.length,
  })).sort((a, b) => a.length - b.length);
}

export function solvedOrder(rack: string, order: number[], answer: string) {
  const remaining = [...order];
  return [...answer].map((letter) => {
    const index = remaining.findIndex((id) => rack[id] === letter);
    return remaining.splice(index, 1)[0];
  });
}
