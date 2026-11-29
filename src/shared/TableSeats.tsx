import type { FamilyGame, FamilyView } from './family-client';

const fourPlaces = ['3 / 2','2 / 1','1 / 2','2 / 3'];
const eightPlaces = ['3 / 2','3 / 1','2 / 1','1 / 1','1 / 2','1 / 3','2 / 3','3 / 3'];

export function TableSeats<Game>({room,variant,selected,choose}: {
  room:FamilyView<Game>; variant:FamilyGame; selected?:number; choose:(seat:number)=>void;
}) {
  const positions = room.tableSeats!;
  const places = variant === 'columns' ? eightPlaces : fourPlaces;
  const joining = room.seat === null;
  const label = joining ? 'Choose a seat' : 'At the table';
  return <section class="family-seat-map" aria-label={label}>
    <h3>{label}</h3>
    {variant === 'spades' && <p>Partners sit across from each other.</p>}
    <ol aria-label="Players in room">
      {places.map((area, seat) => {
        const index = positions.indexOf(seat);
        const occupied = index >= 0;
        const partner = variant === 'spades' ? room.players[positions.indexOf((seat + 2) % 4)] : undefined;
        const chosen = joining && !occupied && selected === seat;
        const detail = variant === 'spades' ? 'Team ' + (seat % 2 === 0 ? 'A' : 'B') : 'Seat ' + (seat + 1);
        const content = <><small>{detail}</small><strong>{occupied ? room.players[index] : chosen ? '✓ Selected' : 'Open'}</strong>
          {occupied && (index === room.seat || index === room.host) && <small>{index === room.seat ? 'You' : 'Host'}</small>}</>;
        return <li key={seat} style={{gridArea:area}} data-occupied={occupied || undefined}>
          {joining && !occupied ? <button type="button" aria-pressed={chosen} onClick={()=>choose(seat)}
            aria-label={'Seat ' + (seat + 1) + (variant === 'spades' ? ', ' + detail + (partner ? ', partner with ' + partner : '') : '')}>
            {content}</button> : <span>{content}</span>}
        </li>;
      })}
    </ol>
  </section>;
}
