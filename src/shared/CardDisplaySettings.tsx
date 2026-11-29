import { library } from './storage';
import type { Settings } from './types';

export function CardDisplaySettings({table = false}: {table?: boolean}) {
  const settings = library.settings;
  const controls = <>
    <label class="setting">
      <strong>Card size</strong>
      <select value={settings.cardSize} onChange={e => library.updateSettings({
        ...library.settings, cardSize: e.currentTarget.value as Settings['cardSize'],
      })}>
        <option value="compact">Compact</option>
        <option value="standard">Standard</option>
        <option value="large">Large</option>
      </select>
    </label>
    <label class="setting">
      <strong>Large-print faces</strong>
      <input type="checkbox" checked={settings.largePrint} onChange={e => library.updateSettings({
        ...library.settings, largePrint: e.currentTarget.checked,
      })}/>
    </label>
  </>;
  return table ? <div class="card-display-settings">
    {controls}<small>Applies immediately to all card games.</small>
  </div> : controls;
}
