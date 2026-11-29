import type { FamilyView } from '../../shared/family-client';
import type { WordsRoomGame } from './room-types';

export function RoomPlayers({room, game, connected}: {room: FamilyView<WordsRoomGame>; game: WordsRoomGame; connected: boolean}) {
  const points = room.players.map(() => 0);
  for (const slot of game.slots)
    if (slot.seat !== null) points[slot.seat] += slot.word.length;
  for (const extra of game.extras) points[extra.seat] += extra.word.length;
  if (game.solvedBonus) points[game.solvedBonus.seat] += game.solvedBonus.word.length;

  const active = room.activeSeats ?? room.players.map((_, seat) => seat);
  const away = points.flatMap((score, seat) => score && !active.includes(seat) ? [seat] : []);
  function player(seat: number) {
    const name = room.players[seat], score = points[seat];
    return <li key={seat}>
      <span aria-hidden="true" class="family-monogram" data-seat-color={seat % 8}>{Array.from(name)[0]}</span>
      <span class="ws-person-name"><strong>{name}</strong>{seat === room.seat && <small> · You</small>}</span>
      <span class="ws-person-score">{score} {score === 1 ? 'pt' : 'pts'}</span>
    </li>;
  }

  return <section class="ws-people" aria-label={'Round ' + game.round + ' scores'}>
    <div class="ws-people-heading"><h3>{active.length} {connected ? 'online' : 'last seen online'}</h3><span>Round {game.round} points</span></div>
    <ul class="ws-people-list" aria-label="Players in room">{active.map(player)}</ul>
    {away.length > 0 && <>
      <h3 class="ws-people-away">Away</h3>
      <ul class="ws-people-list" aria-label="Away players">{away.map(player)}</ul>
    </>}
  </section>;
}
