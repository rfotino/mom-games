import type { ComponentChildren } from 'preact';
import { Icon } from '../../shared/icons';
import { NewGameButton } from '../../shared/NewGameButton';

interface Props {
  bonus?: () => void;
  next?: () => void;
  resumeBonus?: boolean;
  result: boolean;
  disabled?: boolean;
  children?: ComponentChildren;
}

export function WordRoundActions({bonus, next, resumeBonus, result, disabled, children}: Props) {
  const shortcut = result ? 'Enter' : undefined;
  const key = result && <kbd class="ws-result-key" aria-hidden="true">Enter</kbd>;
  return <div class="ws-round-actions">
    {bonus && <button type="button" class="ws-finish primary-game-action" disabled={disabled}
      aria-keyshortcuts={shortcut} onClick={bonus}>
      <Icon name="spark" size={18}/>{resumeBonus ? 'Resume bonus' : 'Play bonus word'}{key}
    </button>}
    {next && <NewGameButton primary={!bonus} class={bonus ? 'ws-finish ws-secondary' : 'ws-finish'}
      disabled={disabled} aria-keyshortcuts={bonus ? undefined : shortcut} onClick={next}>
      Next round{!bonus && key}
    </NewGameButton>}
    {children}
  </div>;
}
