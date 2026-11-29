import { FamilyRoom, type OnlineProps } from '../../shared/FamilyRoom';
import { CardFace } from '../../shared/PlayingCard';
import { SpadesTable } from './Table';
import type { SpadesRoomAction, SpadesRoomGame } from './room-types';

export default function OnlineSpades(props: OnlineProps) {
  return <FamilyRoom<SpadesRoomGame, SpadesRoomAction> {...props} variant="spades" title="Spades"
    illustration={[37, 38, 26].map(card => <span key={card} class="family-playing-card"><CardFace card={card}/></span>)}
    seatNames={game => game.names} seatOrder={game => game.humanSeats}
    renderTable={({game, settings, sound, blocked, isHost, move, roomTools, notice}) =>
      <SpadesTable family game={game} settings={settings} sound={sound} blocked={blocked}
        onBid={n => move({type:'bid', bid:n})} onPlay={card => move({type:'play', card})}
        onNext={() => move({type:'next'})} onReset={isHost ? () => move({type:'rematch'}) : undefined}
        roomTools={roomTools} notice={notice}/>}
  />;
}
