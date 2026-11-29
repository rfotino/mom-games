import type { JSX } from 'preact';
import { Icon } from './icons';

type Props = JSX.ButtonHTMLAttributes<HTMLButtonElement> & {newItem?: string; primary?: boolean};

export function NewGameButton({type = 'button', class: className, newItem, primary = true, children, ...props}: Props) {
  const label = newItem ? 'New ' + newItem : undefined;
  return <button type={type} class={'new-game-button' + (primary ? ' primary-game-action' : '') + (className ? ' ' + className : '')}
    aria-label={label} title={label} {...props}>
    <Icon name="refresh" size={18}/>
    <span>{newItem ? <>New <span class="new-game-noun">{newItem}</span></> : children}</span>
  </button>;
}
