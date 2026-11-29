import { tone } from './games/columns/faces';
import type { GameId } from './shared/types';
import { CardFace, CardBack } from './shared/PlayingCard';

const minePreview = [
  '',
  '1',
  '⚑',
  '',
  '2',
  '1',
  '',
  '',
  '2',
  '⚑',
  '2',
  '',
  '1',
  '1',
  '1',
  '',
  '',
  '',
  '',
  '',
];

function Cards({ game }: { game: 'hearts' | 'spades' | 'solitaire' | 'freecell' }) {
  if (game === 'freecell') {
    return (
      <div class="mini-cells">
        <div class="mini-cell-row">
          {[null, 0, null, null].map((card, i) => (
            <span key={i}>{card !== null && <CardFace card={card} />}</span>
          ))}
        </div>
        <div class="mini-columns">
          {[18, 4, 42, 2].map((card) => (
            <span key={card}>
              <CardFace card={card} />
            </span>
          ))}
        </div>
      </div>
    );
  }
  const cards = game === 'hearts' ? [39, 46, 37] : game === 'spades' ? [37, 38, 26] : [-1, 12, 24, 10];
  return (
    <div class={'mini-cards mini-' + game}>
      {cards.map((card, i) => (
        <span key={card} style={{ '--i': i }}>
          {card < 0 ? <CardBack /> : <CardFace card={card} />}
        </span>
      ))}
    </div>
  );
}

export function Preview({ game }: { game: GameId }) {
  return (
    <div class={'preview preview-' + game} aria-hidden="true">
      {game === 'words' ? (
        <div class="preview-tiles">
          {Array.from('WORD', (letter) => (
            <span key={letter}>{letter}</span>
          ))}
        </div>
      ) : game === 'columns' ? (
        <div class="preview-number-grid">
          {[2, null, 7, 11, null, -1, 7, null, 0, null, 7, 3].map((value, i) => (
            <span key={i} data-tone={tone(value ?? 'hidden')}>{value ?? '◇'}</span>
          ))}
        </div>
      ) : game === 'mines' ? (
        <div class="preview-field">
          {minePreview.map((v, i) => (
            <span key={i} data-face={v}>
              {v}
            </span>
          ))}
        </div>
      ) : (
        <Cards game={game} />
      )}
    </div>
  );
}
