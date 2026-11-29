import { FamilyRoom, type OnlineProps } from '../../shared/FamilyRoom';
import { CardFace } from '../../shared/PlayingCard';
import { HeartsFamilyTable } from './FamilyTable';
import { queenOfSpades, twoOfClubs } from './rules';
import type { HeartsRoomAction, HeartsRoomGame } from './room-types';

export default function OnlineHearts(props: OnlineProps) {
  return <FamilyRoom<HeartsRoomGame, HeartsRoomAction> {...props} variant="hearts" title="Hearts"
    illustration={[twoOfClubs,queenOfSpades,39].map(card=>
      <span key={card} class="family-playing-card"><CardFace card={card}/></span>)}
    seatOrder={game=>game.humanSeats}
    seatNames={game=>game.names}
    renderTable={table=><HeartsFamilyTable {...table}/>}
  />;
}
