import { FamilyRoom, type OnlineProps } from '../../shared/FamilyRoom';
import type { FamilyView } from '../../shared/family-client';
import { columnsName } from '../../shared/catalog';
import { ColumnsTable } from './Table';
import { tone } from './faces';
import type { RoomAction, RoomGame } from './room-types';
import './online.css';

function roomSound(room: FamilyView<RoomGame>, sound: OnlineProps['sound']) {
  const game = room.game;
  if (!game?.last) return;
  const ended = game.phase === 'over';
  const won = ended && room.seat !== null && game.scores[room.seat] === Math.min(...game.scores);
  sound(won ? 'win' : ended || game.phase === 'roundOver' || game.last.cleared.length ? 'good' :
    game.last.type === 'deal' ? 'shuffle' : game.last.type === 'take' || game.last.type === 'draw' ? 'draw' : 'card');
}

export default function OnlineColumns(props: OnlineProps) {
  return <FamilyRoom<RoomGame, RoomAction> {...props} variant="columns" title={columnsName} onUpdate={roomSound}
    illustration={[0,4,9].map(value=><span key={value} class="lc-card" data-tone={tone(value)}><b class="lc-number">{value}</b></span>)}
    renderTable={({game,players,isHost,move,blocked,settings,notice,roomTools})=>
      <ColumnsTable match={game} names={players.map((name,seat)=>seat===game.seat ? 'You' : name)} family
        blocked={blocked} settings={settings} move={move} onNext={()=>move({type:'next'})}
        onReset={isHost ? ()=>move({type:'rematch'}) : undefined} notice={notice} roomTools={roomTools}/>}
  />;
}
