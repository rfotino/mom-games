import type { ComponentChildren, RefObject } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { FullScreenButton } from '../../shared/FullScreen';
import { NewGameButton } from '../../shared/NewGameButton';
import { GameDialog } from '../../shared/GameDialog';
import { CardDisplaySettings } from '../../shared/CardDisplaySettings';
import { Icon } from '../../shared/icons';
import { CardFace } from '../../shared/PlayingCard';
import { cardName, rankLabel, suitOf, suits, symbols } from '../../shared/cards';
import type { Settings } from '../../shared/types';
import { directions, levels, names as botNames, passOffset, penalties, scoreHand, winnerOf, winningPlay, type Level } from './rules';
import type { HeartsRoomGame } from './room-types';
import { TableSheet } from './TableSheet';
import { trackSeatPositions } from './motion';
import './hearts.css';

export const seatKeys = ['south', 'west', 'north', 'east'] as const;

function Portrait({ name, seat, human }: {name: string; seat: number; human: boolean}) {
  if (human) return <span aria-hidden="true" class="ht-portrait ht-monogram" data-seat={seat}>{Array.from(name)[0]}</span>;
  return <img class="ht-portrait" src={'./art/hearts-' + botNames[seat].toLowerCase() + '.webp'} width={46} height={46} alt=""/>;
}

function Player({ seat, name, serverSeat, human, points, total, active, receiving = false }: {
  seat: typeof seatKeys[number]; name: string; serverSeat: number; human: boolean;
  points: number; total: number; active: boolean; receiving?: boolean;
}) {
  return <div class={'ht-seat ht-' + seat + (active ? ' ht-active' : '')}
    data-player={human ? 'human' : 'computer'}
    data-receiving={receiving || undefined}>
    {seat !== 'south' && <Portrait name={name} seat={serverSeat} human={human}/>}
    <span title={name + (human ? '' : ' · Computer') + ' · ' + total + ' match points'}>
      <b>{name}</b>
      <small aria-label={points + ' points taken this hand'}>{points} {points === 1 ? 'pt' : 'pts'}</small>
    </span>
  </div>;
}

interface Props {
  match: HeartsRoomGame;
  humans: number;
  settings: Settings;
  surface: RefObject<HTMLDivElement>;
  draft: number[];
  sending: {height: number} | null;
  onDraft: (card: number) => void;
  onPass: (height: number) => void;
  onPlay: (card: number) => void;
  onNext: () => void;
  onReset?: (level: Level) => void;
  onFinish: () => void;
  onPause?: (paused: boolean) => void;
  family?: boolean;
  blocked?: boolean;
  notice?: ComponentChildren;
  roomTools?: ComponentChildren;
}

export function HeartsTable({match, humans, settings, surface, draft, sending, onDraft, onPass, onPlay, onNext,
    onReset, onFinish, onPause, family = false, blocked = false, notice, roomTools}: Props) {
  const [panel,setPanel] = useState<'help' | 'scores' | 'settings' | 'review' | null>(null);
  const [level,setLevel] = useState<Level>(match.level);
  const [reviewIndex,setReviewIndex] = useState(0);
  const self = match.seat;
  const names = match.names.map((name, i) => i === self ? 'You' : name === 'You' ? 'You (player)' : name);
  const takeText = (seat: number) => seat === self ? 'You take the trick' : names[seat] + ' takes the trick';
  const winnersText = (seat: number) => seat === self ? 'You win the match' : names[seat] + ' wins the match';
  const finishing = match.finishing[self] && (match.phase === 'play' || match.phase === 'trick');
  const tableSpeed = finishing ? 'fast' : settings.speed;
  useLayoutEffect(() => trackSeatPositions(surface.current!, seatKeys), [surface]);
  useLayoutEffect(() => { onPause?.(panel !== null); }, [panel, onPause]);
  useLayoutEffect(() => {
    setPanel(current => current === 'review' ? null : current);
  }, [match.handNumber,match.runId]);
  const handBar = useRef<HTMLDivElement>(null);
  const returnToHand = useRef(false);
  useEffect(() => {
    if (
      returnToHand.current &&
      !sending && !blocked && !finishing &&
      ((match.phase === 'passing' && !match.passReady[self]) ||
        (match.phase === 'play' && match.turn === self))
    ) {
      returnToHand.current = false;
      const active = document.activeElement;
      if (
        !active ||
        active === document.body ||
        handBar.current?.contains(active)
      )
        handBar.current
          ?.querySelector<HTMLButtonElement>('button:enabled')
          ?.focus({ preventScroll: true });
    }
  }, [match, sending, blocked, finishing]);
  const choosing = !sending && match.phase === 'passing' && !match.passReady[self];
  const legal = finishing ? [] : match.legal;
  const target = match.recipient;
  const dir = directions[(match.handNumber - 1) % 4];
  const end = match.phase === 'hand' || match.phase === 'over';
  const resultPoints = scoreHand(match.points);
  const NextHandButton = match.phase === 'over' ? NewGameButton : 'button';
  const last = match.history.at(-1);
  const tableCards = match.trick;
  const best = tableCards.length ? winningPlay(tableCards) : null;
  const lead = match.trick[0];
  const nextDirection = directions[match.handNumber % directions.length];
  const stake = match.trick.reduce((sum, p) => sum + penalties(p.card), 0);
  const receivedFrom = (self + 4 - passOffset(match.handNumber)) % 4;
  const received = !match.history.length && match.phase !== 'passing' ? match.received : [];
  const shortCard = (card: number) => rankLabel(card) + symbols[suitOf(card)];
  const canFollow =
    lead && match.hand.some((card) => suitOf(card) === suitOf(lead.card));
  const status = choosing
    ? 'Pass three cards ' + dir
    : match.phase === 'passing'
      ? sending ? 'Passing to ' + names[target] : family ? 'Pass sent to ' + names[target] : 'Exchanging cards'
      : match.phase === 'trick'
        ? takeText(match.turn)
        : match.phase === 'over'
          ? winnersText(winnerOf(match.scores)!)
          : match.phase === 'hand'
            ? 'Hand ' + match.handNumber + ' complete'
            : match.turn === self
              ? 'Your turn'
              : names[match.turn] + ' to play';
  const subtitle = choosing
    ? draft.length === 3
      ? 'Ready to send.'
      : 3 - draft.length + ' more to choose.'
    : match.phase === 'passing'
      ? sending
        ? draft.map(shortCard).join(' · ')
        : family ? 'Waiting for ' + match.names.filter((_, i) => !match.passReady[i]).join(' and ') + ' to pass.' : 'The other players are passing their cards.'
      : match.phase === 'play' && match.turn === self
        ? lead
          ? canFollow
            ? 'Follow ' + suits[suitOf(lead.card)].toLowerCase() + '.'
            : 'Void in ' +
              suits[suitOf(lead.card)].toLowerCase() +
              ' · choose a discard.'
          : !match.history.length
            ? 'Open with the two of clubs.'
            : match.broken
              ? 'Choose a card to lead.'
              : 'Lead a non-heart if possible.'
        : end
          ? match.points.includes(26)
            ? names[match.points.indexOf(26)] + ' shot the moon!'
            : match.phase === 'over'
              ? 'Lowest total · ' + Math.min(...match.scores) + ' points'
              : nextDirection === 'hold'
                ? 'Keep your cards next hand.'
                : 'Pass ' + nextDirection + ' next hand.'
          : 'Trick ' + Math.min(13, match.history.length + 1) + ' of 13';
  const review = match.history[reviewIndex];
  function showReview() {
    setReviewIndex(match.history.length - 1);
    setPanel('review');
  }
  const scoresTable = (compact = false) => (
    <table aria-label={compact ? 'Hand ' + match.handNumber + ' scores' : undefined}>
      <thead>
        <tr>
          <th>Player</th>
          <th>{compact ? 'Hand' : end ? 'Hand score' : 'Points taken'}</th>
          <th>{compact ? 'Total' : 'Match total'}</th>
        </tr>
      </thead>
      <tbody>
        {[0, 1, 2, 3]
          .sort((a, b) => match.scores[a] - match.scores[b] || a - b)
          .map((i) => (
            <tr key={i}>
              <th scope="row">
                <span class="ht-score-name">
                  {!compact && i !== self && <Portrait name={names[i]} seat={i} human={match.humanSeats?.includes(i) ?? i < humans}/>}
                  {names[i]}
                </span>
              </th>
              <td>{compact ? '+' : ''}{end ? resultPoints[i] : match.points[i]}</td>
              <td>{match.scores[i]}</td>
            </tr>
          ))}
      </tbody>
    </table>
  );
  function startMatch(difficulty: Level) {
    onReset?.(difficulty);
    setPanel(null);
  }
  function toggle(which: typeof panel) {
    setPanel(panel === which ? null : which);
  }
  return (
    <section
      class={family ? 'ht-game ht-family' : 'ht-game'}
      data-speed={tableSpeed}
      data-finishing={finishing || undefined}
      data-still={settings.reducedMotion || undefined}
    >
      <header class="ht-header">
        <h1>Hearts</h1>
        <div class="ht-actions">
          <FullScreenButton/>
          <button class="ht-utility" aria-label="Rules" title="Rules" aria-haspopup="dialog" onClick={() => toggle('help')}>
            <Icon name="info" size={19} /><span>Rules</span>
          </button>
          <button
            class="ht-score-trigger" aria-label="Scores" title="Scores"
            aria-expanded={panel === 'scores'}
            onClick={() => toggle('scores')}
          >
            <Icon name="stats" size={19}/><span>Scores</span>
          </button>
          <button
            class="ht-utility" aria-label="Game settings" title="Game settings" aria-haspopup="dialog"
            onClick={() => { setLevel(match.level); toggle('settings'); }}
          >
            <Icon name="sets" size={19} /><span>Game settings</span>
          </button>
          {family ? roomTools : <NewGameButton newItem="match" onClick={() => startMatch(match.level)}/>}
        </div>
      </header>
      {notice}
      {panel === 'help' && (
        <GameDialog title="Rules" onClose={() => setPanel(null)}>
          <p>
            Keep your score low. Each heart is worth one penalty point. The
            queen of spades is worth thirteen. Capture all 26 in a hand to shoot
            the moon and give 26 to each opponent.
          </p>
          <p>
            Pass three cards left, right, then across. Every fourth hand, keep
            your cards. The two of clubs opens play. Follow the first suit
            whenever possible. On the first trick you may discard a penalty only
            when forced. Leading hearts requires a heart to have been played,
            unless your hand holds only hearts.
          </p>
          <p>
            The highest card of the led suit takes the trick and leads next.
            Once someone reaches 100, the unique lowest score wins. A tie for
            lowest extends the match. Use Tab or the arrow keys to choose a
            card, then Enter or Space. Once all 26 penalty points have been
            assigned, {family ? 'Finish my cards plays your remaining turns automatically. Other players can choose their own cards.' : 'Finish hand plays out the remaining cards at fast speed.'}
          </p>
        </GameDialog>
      )}
      {panel === 'settings' && (
        <GameDialog title="Game settings" onClose={() => setPanel(null)}>
          <CardDisplaySettings table/>
          {!family && <form
            class="ht-new"
            onSubmit={(e) => {
              e.preventDefault();
              startMatch(level);
            }}
          >
            <label>
              Opponent difficulty
              <select
                value={level}
                onChange={(e) => setLevel(e.currentTarget.value as Level)}
              >
                {levels.map((l) => (
                  <option key={l}>{l}</option>
                ))}
              </select>
            </label>
            <NewGameButton type="submit">Start new match</NewGameButton>
            <button type="button" onClick={() => setPanel(null)}>Cancel</button>
          </form>}
        </GameDialog>
      )}
      {panel === 'scores' && (
        <TableSheet title="Match scores" close={() => setPanel(null)}>
          <div class="ht-scores">{scoresTable()}</div>
        </TableSheet>
      )}
      {panel === 'review' && review && (
        <TableSheet
          title={'Trick ' + (reviewIndex + 1) + ' of ' + match.history.length}
          close={() => setPanel(null)}
        >
          <div class="ht-review">
            <strong>
              {takeText(review.winner)} · +{review.points}{' '}
              {review.points === 1 ? 'point' : 'points'}
            </strong>
            <div class="ht-review-cards">
              {review.plays.map(({ seat, card }, i) => (
                <div
                  key={seat}
                  class={seat === review.winner ? 'ht-review-winner' : ''}
                >
                  <span role="img" aria-label={cardName(card)}>
                    <CardFace card={card} />
                  </span>
                  <b>{names[seat]}</b>
                  <small>
                    {i === 0
                      ? 'Led'
                      : seat === review.winner
                        ? 'Took trick'
                        : shortCard(card)}
                  </small>
                </div>
              ))}
            </div>
            {match.history.length > 1 && (
              <div class="ht-review-nav">
                <button
                  disabled={!reviewIndex}
                  onClick={() => setReviewIndex((i) => i - 1)}
                >
                  Previous trick
                </button>
                <button
                  disabled={reviewIndex === match.history.length - 1}
                  onClick={() => setReviewIndex((i) => i + 1)}
                >
                  Next trick
                </button>
              </div>
            )}
          </div>
        </TableSheet>
      )}
      <div class="ht-surface" ref={surface} data-phase={match.phase} data-seat={self} data-turn={match.turn}>
        <div class="ht-court">
          <div class="ht-table-meta">
            <span title={match.level}>
              Hand {match.handNumber}
              <span class="ht-stage-name">
                {' '}
                <em>·</em>{' '}
                {end || match.phase === 'passing'
                  ? family ? 'Family table' : match.level
                  : 'Trick ' + Math.min(13, match.history.length + 1) + '/13'}
              </span>
            </span>
            {!family && <a class="ht-family-link" href="#/hearts/online" aria-label="Play with family"><span class="ht-full-family-name">Play with family</span><span class="ht-short-family-name">Family</span></a>}
            {last && (
              <button
                class="ht-review-open"
                onClick={showReview}
                aria-label="Review last trick"
              >
                Last trick
              </button>
            )}
            <span
              class={'ht-hearts-status' + (match.broken ? ' ht-broken' : '')}
            >
              ♥ <span class="ht-hearts-noun">Hearts </span>
              {match.broken ? 'broken' : 'unbroken'}
            </span>
          </div>
          <div class="ht-arena">
            {[1, 2, 3].map(offset => (self + offset) % 4).map((i) => (
              <Player
                key={i}
                seat={seatKeys[(i - self + 4) % 4]} name={names[i]} serverSeat={i} human={match.humanSeats?.includes(i) ?? i < humans}
                points={match.points[i]}
                total={match.scores[i]}
                active={match.phase === 'play' && match.turn === i}
                receiving={match.phase === 'passing' && i === target}
              />
            ))}
            <Player
              seat="south" name="You" serverSeat={self} human
              points={match.points[self]}
              total={match.scores[self]}
              active={choosing || (match.phase === 'play' && match.turn === self)}
            />
            {match.phase === 'passing' ? (
              <div
                class="ht-pass-tray"
                data-sending={sending ? '' : undefined}
                data-sent={match.passReady[self] && !sending ? '' : undefined}
              >
                <div class="ht-pass-address">
                  <span class="ht-route-arrow" aria-hidden="true">
                    {dir === 'right' ? '→' : dir === 'left' ? '←' : '↑'}
                  </span>
                  <strong title={names[target]}>
                    {match.passReady[self] && !sending ? 'Sent to ' : 'To '}
                    {names[target]}
                  </strong>
                </div>
                <div
                  class="ht-pass-slots"
                  role="group"
                  aria-label="Cards to pass"
                >
                  {[0, 1, 2].map((i) => {
                    const card = match.passReady[self]
                      ? match.sent[i]
                      : draft[i];
                    return (
                      <span class="ht-pass-slot" key={i}>
                        {card === undefined ? (
                          <span aria-label={'Empty pass slot ' + (i + 1)}>
                            +
                          </span>
                        ) : (
                          <button
                            disabled={!choosing || blocked}
                            onClick={() => onDraft(card)}
                            aria-label={
                              choosing
                                ? 'Remove ' + cardName(card) + ' from pass'
                                : cardName(card) + ' to ' + names[target]
                            }
                          >
                            <CardFace card={card} />
                          </button>
                        )}
                      </span>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div
                role="group"
                aria-label={end ? 'Cleared table' : 'Current trick'}
              >
                <div class="ht-trick-well" aria-hidden="true">
                  <span>♥</span>
                </div>
                {tableCards.map(({ seat, card }) => (
                  <div
                    class={
                      'ht-played ht-played-' +
                      seatKeys[(seat - self + 4) % 4] +
                      (best?.card === card ? ' ht-current-best' : '') +
                      (match.phase === 'trick' ? ' ht-collect' : '')
                    }
                    key={card}
                    role="img"
                    aria-label={names[seat] + ' played ' + cardName(card)}
                  >
                    <CardFace card={card} />
                  </div>
                ))}
              </div>
            )}
          </div>
          <div class="ht-trick-note">
            {match.phase === 'passing' ? '' : end && last
              ? names[last.winner] +
                ' took the last trick · ' +
                last.points +
                (last.points === 1 ? ' pt' : ' pts')
              : match.phase === 'trick'
                ? takeText(match.turn) + ' · +' + stake
                : best
                  ? (best.seat === self
                      ? 'You’re winning'
                      : names[best.seat] + ' is winning') +
                    ' · ' +
                    shortCard(best.card) +
                    ' · ' +
                    stake +
                    (stake === 1 ? ' pt' : ' pts')
                  : last
                    ? 'Last trick · ' +
                      names[last.winner] +
                      ' +' +
                      last.points
                    : 'Opening trick'}
          </div>
        </div>
        <div
          class="ht-player-bar"
          style={sending ? { minHeight: sending.height } : undefined}
        >
          <div class="ht-status" role="status" aria-live="polite">
            {end ? (
              <h2>{status}</h2>
            ) : (
              <strong>{finishing ? (family ? 'Playing your cards' : 'Finishing hand') : status}</strong>
            )}
            <small>
              {finishing ? 'Trick ' + Math.min(13, match.history.length + 1) + ' of 13' : subtitle}
            </small>
            {match.phase === 'over' && !onReset && <small>Waiting for the host to start another match.</small>}
            {match.trick.length > 0 &&
              (match.turn === self || match.phase === 'trick') && (
                <span class="ht-spoken">
                  Cards on the table:{' '}
                  {match.trick
                    .map((p) => names[p.seat] + ' played ' + cardName(p.card))
                    .join(', ')}
                  .
                </span>
              )}
          </div>
          {!finishing && match.canFinish && (
            <button
              type="button"
              class="ht-pass-btn"
              disabled={blocked}
              onClick={() => { returnToHand.current = false; onFinish(); }}
            >
              {family ? 'Finish my cards' : 'Finish hand'}
            </button>
          )}
          {end && (match.phase !== 'over' || onReset) && (
            <NextHandButton
              class="ht-pass-btn"
              aria-label={match.phase === 'over' ? 'Play another match' : 'Deal next hand'}
              disabled={blocked}
              onClick={(event) => {
                returnToHand.current = event.detail === 0;
                if (match.phase === 'over') startMatch(match.level);
                else onNext();
              }}
            >
              {match.phase === 'over' ? <>Play<span class="ht-long-replay-label"> another match</span></> : 'Deal next hand'}
            </NextHandButton>
          )}
          {choosing && (
            <button
              class="ht-pass-btn"
              disabled={draft.length !== 3 || blocked}
              onClick={(event) => {
                returnToHand.current = event.detail === 0;
                onPass(event.currentTarget.parentElement!.getBoundingClientRect().height);
              }}
            >
              Pass {draft.length}/3
            </button>
          )}
        </div>
        {end ? (
          <div class="ht-result ht-scores">
            {family ? scoresTable(true) : <table aria-label={'Hand ' + match.handNumber + ' scores'}>
              <thead>
                <tr>
                  <td />
                  {names.map((name, seat) => (
                    <th scope="col" key={seat} title={name}>
                      {name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row">This hand</th>
                  {resultPoints.map((points, seat) => (
                    <td key={seat}>+{points}</td>
                  ))}
                </tr>
                <tr>
                  <th scope="row">Match total</th>
                  {match.scores.map((points, seat) => (
                    <td key={seat}>{points}</td>
                  ))}
                </tr>
              </tbody>
            </table>}
          </div>
        ) : (
          <div
            class="ht-hand"
            style={{ '--ht-hand-count': match.hand.length }}
            key={match.handNumber + '/' + match.runId}
            ref={handBar}
            role="group"
            aria-label="Your hand"
            onKeyDown={(e) => {
              const buttons = Array.from(
                handBar.current?.querySelectorAll<HTMLButtonElement>(
                  'button:not(:disabled)',
                ) ?? [],
              );
              const at = buttons.indexOf(e.target as HTMLButtonElement);
              if (
                at < 0 ||
                !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)
              )
                return;
              e.preventDefault();
              const dest =
                e.key === 'Home'
                  ? 0
                  : e.key === 'End'
                    ? buttons.length - 1
                    : (at + (e.key === 'ArrowLeft' ? -1 : 1) + buttons.length) %
                      buttons.length;
              buttons[dest]?.focus();
            }}
          >
            {match.hand.map((card, i) => {
              const selected = draft.includes(card),
                enabled = !blocked && (choosing
                  ? draft.length < 3 || selected
                  : legal.includes(card));
              return (
                <button
                  type="button"
                  class={
                    'ht-card' +
                    (selected ? ' ht-selected' : '') +
                    (enabled ? ' ht-legal' : '') +
                    (match.phase === 'passing' &&
                    !choosing &&
                    (selected || match.sent.includes(card))
                      ? ' ht-sent'
                      : '')
                  }
                  key={card}
                  style={{ '--ht-i': i }}
                  aria-label={
                    cardName(card) +
                    (received.includes(card)
                      ? ', received from ' + names[receivedFrom]
                      : '')
                  }
                  aria-pressed={choosing ? selected : undefined}
                  disabled={!enabled}
                  data-card={card}
                  onClick={(e) => {
                    if (!choosing && e.detail === 0)
                      returnToHand.current = true;
                    if (choosing) onDraft(card);
                    else onPlay(card);
                  }}
                >
                  <CardFace card={card} />
                  {received.includes(card) && (
                    <i class="ht-received-mark" aria-hidden="true" />
                  )}
                </button>
              );
            })}
          </div>
        )}
        {received.length > 0 && (
          <p class="ht-receipt">
            From {names[receivedFrom]}{' '}
            <strong>{received.map(shortCard).join(' · ')}</strong>
          </p>
        )}
      </div>
    </section>
  );
}
