export function seatOrder(kind, capacity) {
  return kind === 'spades' ? [0, 2, 1, 3] : Array.from({length:capacity}, (_, seat) => seat);
}

export function tableSeats(room) {
  return room.tableSeats ?? seatOrder(room.kind, room.players.length).slice(0, room.players.length);
}

export function clockwiseMembers(room) {
  const positions = tableSeats(room);
  return room.players.map((_, member) => member).sort((a, b) => positions[a] - positions[b]);
}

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
