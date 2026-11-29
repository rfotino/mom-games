import { useMemo, useState } from 'preact/hooks';
import { NewGameButton } from '../../shared/NewGameButton';
import { matchingRacks, maxWordCap, sizes, type Options, type Size } from './rules';

export function RoundSettings({ board, onStart, onCancel, family = false, saving = false, action = 'Start new round' }: {
  board: Options;
  family?: boolean;
  saving?: boolean;
  action?: string;
  onStart: (options: Options) => void;
  onCancel: () => void;
}) {
  const [options, setOptions] = useState<Options>(() => ({
    minSize: board.minSize,
    maxSize: board.maxSize,
    maxWords: board.maxWords,
    timed: board.timed,
  }));
  const matches = useMemo(() => matchingRacks(options).length, [options]);
  return (
    <form class="ws-setup" aria-busy={saving || undefined} onSubmit={(event) => {
      event.preventDefault();
      if (matches && !saving) onStart(options);
    }}>
      <div class="ws-setup-fields">
        <label>
          Minimum letters
          <select disabled={saving} value={options.minSize} onChange={(event) => {
            const minSize = Number(event.currentTarget.value) as Size;
            setOptions({ ...options, minSize, maxSize: minSize > options.maxSize ? minSize : options.maxSize });
          }}>
            {sizes.map(size => <option key={size} value={size}>{size}</option>)}
          </select>
        </label>
        <label>
          Maximum letters
          <select disabled={saving} value={options.maxSize} onChange={(event) => {
            const maxSize = Number(event.currentTarget.value) as Size;
            setOptions({ ...options, maxSize, minSize: maxSize < options.minSize ? maxSize : options.minSize });
          }}>
            {sizes.map(size => <option key={size} value={size}>{size}</option>)}
          </select>
        </label>
        <label>
          Maximum total words
          <select disabled={saving} value={options.maxWords} aria-describedby="ws-cap-help" onChange={(event) =>
            setOptions({ ...options, maxWords: Number(event.currentTarget.value) })
          }>
            {Array.from({ length: maxWordCap / 10 }, (_, i) => (i + 1) * 10).map(cap =>
              <option key={cap} value={cap}>{cap}</option>
            )}
          </select>
        </label>
        {!family && <label>
          Clock
          <select disabled={saving} value={options.timed ? 'timed' : 'untimed'} onChange={(event) =>
            setOptions({ ...options, timed: event.currentTarget.value === 'timed' })
          }>
            <option value="untimed">Untimed</option>
            <option value="timed">3 minutes</option>
          </select>
        </label>}
      </div>
      <p id="ws-cap-help">The limit includes round words and bonus words.</p>
      <div class="ws-pool-count" role="status" aria-atomic="true">
        <strong>{matches ? matches.toLocaleString('en-US') + (matches === 1 ? ' matching rack' : ' matching racks') : 'No matching racks'}</strong>
        {!matches && <span>Raise the word limit or widen the letter range.</span>}
      </div>
      <div class="ws-setup-actions">
        <NewGameButton type="submit" disabled={!matches || saving}>{saving ? 'Saving…' : action}</NewGameButton>
        <button type="button" onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}
