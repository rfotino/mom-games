export function seatNames(players, humanSeats, defaults) {
  const names = [...defaults];
  const taken = new Set(players.map(player => player.name.toLowerCase()));
  for (let seat = 0; seat < names.length; seat++) {
    const human = humanSeats.indexOf(seat);
    if (human >= 0) {
      names[seat] = players[human].name;
      continue;
    }
    const name = defaults[seat];
    let suffix = 1;
    while (taken.has(names[seat].toLowerCase())) {
      names[seat] = suffix === 1 ? name + ' (CPU)' : name + ' (CPU ' + suffix + ')';
      suffix++;
    }
    taken.add(names[seat].toLowerCase());
  }
  return names;
}
