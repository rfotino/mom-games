import { useState } from 'preact/hooks';
import { FamilyRoom, type OnlineProps } from '../../shared/FamilyRoom';
import { GameDialog } from '../../shared/GameDialog';
import { readRoomSetting, writeRoomSetting } from '../../shared/family-client';
import { Icon } from '../../shared/icons';
import { defaultOptions, matchingRacks } from './rules';
import { RoundSettings } from './RoundSettings';
import { WordsFamilyTable } from './FamilyTable';
import { RoomPlayers } from './RoomPlayers';
import type { WordsRoomAction, WordsRoomGame, WordsRoomOptions } from './room-types';
import './words.css';

function readWordsRoomOptions(): WordsRoomOptions {
  try {
    const saved = JSON.parse(readRoomSetting('words', 'rackOptions'));
    if (saved && matchingRacks(saved).length) {
      const { minSize, maxSize, maxWords } = saved;
      return { minSize, maxSize, maxWords };
    }
  } catch {}
  const { minSize, maxSize, maxWords } = defaultOptions;
  return { minSize, maxSize, maxWords };
}

function WordsRoomSettings({ options, settingsRevision, onSave, lobby = false, disabled = false }: {
  options: WordsRoomOptions;
  settingsRevision?: number;
  onSave: (options: WordsRoomOptions, expected?: number) => boolean | Promise<boolean>;
  lobby?: boolean;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [openedRevision, setOpenedRevision] = useState<number>();
  const [unconfirmed, setUnconfirmed] = useState(false);
  const [saving, setSaving] = useState(false);
  async function save({minSize, maxSize, maxWords}: WordsRoomOptions) {
    setSaving(true);
    try {
      const saved = await onSave({minSize, maxSize, maxWords}, unconfirmed ? settingsRevision : openedRevision);
      if (saved) setOpen(false);
      else setUnconfirmed(true);
    } catch {
      setUnconfirmed(true);
    } finally {
      setSaving(false);
    }
  }
  return <>
    <button type="button" class="ws-family-settings" aria-label="Game settings" title="Game settings"
      aria-haspopup="dialog" disabled={disabled || saving} onClick={() => {
        setOpenedRevision(settingsRevision);
        setUnconfirmed(false);
        setOpen(true);
      }}>
      <Icon name="sets" size={18}/><span>Game settings</span>
    </button>
    {open && <GameDialog title="Game settings" onClose={() => setOpen(false)}>
      <p>{lobby ? 'Choose the rack your family will start with.' : 'These settings apply to the next round your family plays.'}</p>
      {unconfirmed && <p class="family-notice" role="alert">
        Couldn’t confirm your change. The room currently uses {options.minSize === options.maxSize ? options.minSize :
          options.minSize + '–' + options.maxSize} letters and up to {options.maxWords} words. Save again to apply your choices.
      </p>}
      <RoundSettings board={{ ...options, timed: false }} family action="Save settings" saving={saving}
        onCancel={() => setOpen(false)} onStart={save}/>
    </GameDialog>}
  </>;
}

export default function OnlineWords(props: OnlineProps) {
  const [options, setOptions] = useState(readWordsRoomOptions);
  function saveOptions(value: WordsRoomOptions) {
    setOptions(value);
    writeRoomSetting('words', 'rackOptions', JSON.stringify(value));
    return true;
  }
  return <FamilyRoom<WordsRoomGame, WordsRoomAction> {...props} variant="words" title="Word Scramble"
    illustration={<div class="family-word-tiles">{Array.from('TEAM', letter => <b key={letter}>{letter}</b>)}</div>}
    createSettings={<WordsRoomSettings options={options} onSave={saveOptions} lobby/>} createOptions={options}
    renderRoomPlayers={(room, game, connected) => <RoomPlayers room={room} game={game} connected={connected}/>}
    renderTable={table => <WordsFamilyTable {...table} key={table.game.roundId + '/' + table.game.stage}
      settingsControl={<WordsRoomSettings options={table.game.nextOptions} settingsRevision={table.game.settingsRevision}
        disabled={table.blocked} onSave={async (value, settingsRevision) => {
          const updated = await table.move({type:'settings', roundId:table.game.roundId, settingsRevision, options:value});
          return Boolean(updated?.game);
        }}/>}/>}
  />;
}
