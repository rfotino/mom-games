import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { CardDisplaySettings } from '../../shared/CardDisplaySettings';
import { FullScreenButton } from '../../shared/FullScreen';
import { GameDialog } from '../../shared/GameDialog';
import { NewGameButton } from '../../shared/NewGameButton';
import { CardFace } from '../../shared/PlayingCard';
import { cardName, suitOf, suits } from '../../shared/cards';
import { Icon } from '../../shared/icons';
import type { GameProps, Settings } from '../../shared/types';
import { flyToSeat, trackSeatPositions } from '../hearts/motion';
import type { SpadesRoomGame } from './room-types';
import { partnerOf, teamOf, winnerOf, winningPlay, type Trick } from './rules';
import '../hearts/hearts.css';
import './spades.css';

const places = ['south', 'west', 'north', 'east'] as const;
const portraits = ['', 'wren', 'jules', 'mira'];
const bidText = (value: number | null) => value === null ? '—' : value === 0 ? 'Nil' : String(value);
const signed = (score: number) => score > 0 ? '+' + score : String(score);
const partners = (team: number) => [team, partnerOf(team)];
const teamBid = (game: SpadesRoomGame, team: number) => partners(team).reduce((n, s) => n + (game.bids[s] ?? 0), 0);
const teamTook = (game: SpadesRoomGame, team: number) => partners(team).reduce((n, i) => n + (game.bids[i] === 0 ? 0 : game.taken[i]), 0);

interface Props {
  game: SpadesRoomGame;
  settings: Settings;
  sound: GameProps['sound'];
  onBid: (n: number) => void;
  onPlay: (card: number) => void;
  onNext: () => void;
  onReset?: () => void;
  onPause?: (paused: boolean) => void;
  family?: boolean;
  blocked?: boolean;
  notice?: ComponentChildren;
  roomTools?: ComponentChildren;
}

function ScoreTable({game, details = false}: {game: SpadesRoomGame; details?: boolean}) {
  const team = teamOf(game.seat), latest = game.rounds.at(-1);
  const scored = game.phase === 'over' || game.phase === 'hand';
  return <div class="sp-scorebook">
    <table aria-label={'Hand ' + game.handNumber + ' scores'}>
      <thead><tr><th>Team</th><th>Bid</th><th title="Tricks toward the team contract">Made</th>{scored && <th>Hand</th>}<th>Bags</th><th>Total</th></tr></thead>
      <tbody>{[team, 1 - team].map(t => <tr key={t}>
        <th scope="row">{t === team ? 'Your team' : 'Opponents'}</th>
        <td>{game.bids[t] === null && game.bids[t + 2] === null ? '—' : teamBid(game, t)}</td>
        <td>{teamTook(game, t)}</td>
        {scored && <td>{latest && signed(latest.teams[t].delta)}</td>}
        <td>{game.bags[t]}</td><td><strong>{game.scores[t]}</strong></td>
      </tr>)}</tbody>
    </table>
    {details && <>
      <p class="sp-team-key">Your partner is <strong>{game.names[partnerOf(game.seat)]}</strong>. First to 500 wins.</p>
      {game.rounds.length > 0 && <details class="sp-hand-history" open={scored}>
        <summary>Scored hands ({game.rounds.length})</summary>
        {[...game.rounds].reverse().map(round => <section key={round.handNumber}>
          <h3>Hand {round.handNumber}</h3>
          {[team, 1 - team].map(t => {
            const s = round.teams[t];
            const nil = partners(t).filter(i => round.bids[i] === 0).map(i =>
              (i === game.seat ? 'You' : game.names[i]) + ' nil ' + (round.taken[i] === 0 ? '+100' : '−100'));
            return <p key={t}><strong>{t === team ? 'Your team' : 'Opponents'} · {signed(s.delta)}</strong><br/>
              {s.contractTricks} contract tricks on a bid of {s.contract} ({signed(s.contractPoints)}){s.overtricks > 0 && ' · ' + s.overtricks + (s.overtricks === 1 ? ' bag' : ' bags')}
              {nil.length > 0 && ' · ' + nil.join(', ')}{s.bagPenalty !== 0 && ' · Bag penalty ' + signed(s.bagPenalty)}</p>;
          })}
        </section>)}
      </details>}
    </>}
  </div>;
}

export function SpadesTable({game, settings, sound, onBid, onPlay, onNext, onReset, onPause, family = false,
  blocked = false, notice, roomTools}: Props) {
  const [panel, setPanel] = useState<'rules' | 'scores' | 'settings' | 'review' | null>(null);
  const [reviewIndex, setReviewIndex] = useState(0);
  const [choice, setChoice] = useState('');
  const [gather, setGather] = useState<{trick: Trick; delay: number} | null>(null);
  const surface = useRef<HTMLDivElement>(null), hand = useRef<HTMLDivElement>(null);
  const previous = useRef(game), keyboardPlay = useRef(false);
  const self = game.seat, team = teamOf(self), partner = partnerOf(self);
  const viewName = (seat: number) => seat === self ? 'You' : game.names[seat];
  const place = (seat: number) => places[(seat - self + 4) % 4];
  const takeText = (seat: number) => seat === self ? 'You take the trick' : viewName(seat) + ' takes the trick';
  const end = !gather && (game.phase === 'hand' || game.phase === 'over');
  const bidding = game.phase === 'bidding';
  const myTurn = game.turn === self && !gather && !blocked;
  const last = game.history.at(-1), review = game.history[reviewIndex];
  const trick = gather?.trick.plays ?? game.trick;
  const winner = gather?.trick.winner ?? (game.phase === 'trick' ? game.turn : null);
  const best = trick.length ? winningPlay(trick) : null;
  const first = trick[0];
  const subtitle = bidding
    ? choice === '0' && myTurn ? 'Nil means taking no tricks.' : 'Bid how many tricks you can take.'
    : myTurn && game.phase === 'play'
      ? first ? game.hand.some(c => suitOf(c) === suitOf(first.card)) ? 'Follow ' + suits[suitOf(first.card)].toLowerCase() + '.'
        : 'You’re out of ' + suits[suitOf(first.card)].toLowerCase() + '. Play any card.'
        : game.broken ? 'Choose a card to lead.' : 'Lead a non-spade if you can.'
      : 'Trick ' + Math.min(13, game.history.length + (gather ? 0 : 1)) + ' of 13';
  const heading = winner !== null ? takeText(winner) : end
    ? game.phase === 'over' ? winnerOf(game.scores) === team ? 'Your team wins!' : 'Opponents win the match'
      : 'Hand ' + game.handNumber + ' complete'
    : bidding ? game.turn === self ? 'Your bid' : viewName(game.turn) + ' to bid'
      : game.turn === self ? 'Your turn' : viewName(game.turn) + ' to play';
  const staticHand = bidding || game.phase === 'play' && game.turn !== self;
  const canMove = !blocked && !gather && game.phase === 'play' && game.turn === self;
  const biddingTotal = (t: number) => partners(t).every(i => game.bids[i] === null) ? '—' : String(teamBid(game, t));

  useLayoutEffect(() => trackSeatPositions(surface.current!, places), []);
  useEffect(() => { onPause?.(panel !== null); }, [panel, onPause]);
  useLayoutEffect(() => {
    setChoice('');
    setGather(null);
    setPanel(p => p === 'review' ? null : p);
  }, [game.runId, game.handNumber]);

  useLayoutEffect(() => {
    const old = previous.current;
    previous.current = game;
    if (old === game || document.hidden) return;
    if (old.runId !== game.runId || old.handNumber !== game.handNumber) { sound('draw'); return; }
    const completed = game.history.length === old.history.length + 1 ? game.history.at(-1) : undefined;
    if (game.phase === 'over' && old.phase !== 'over') sound(winnerOf(game.scores) === team ? 'win' : 'good');
    else if (completed) sound('trick');
    else if (!old.broken && game.broken) sound('good');
    else if (game.trick.length > old.trick.length) sound('card');
    else if (game.bids.some((n, i) => n !== old.bids[i])) sound('tap');
    if (completed && settings.speed !== 'instant' && !settings.reducedMotion && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setGather({trick:completed, delay:old.phase === 'trick' ? 0 : settings.speed === 'fast' ? 100 : 260});
    }
  }, [game, settings.speed, settings.reducedMotion, sound, team]);

  useLayoutEffect(() => {
    if (!gather) return;
    if (settings.speed === 'instant' || settings.reducedMotion || matchMedia('(prefers-reduced-motion: reduce)').matches) { setGather(null); return; }
    let active = true, flights: Animation[] = [];
    const timer = window.setTimeout(() => {
      flights = flyToSeat(surface.current, places[(gather.trick.winner - self + 4) % 4], 'collect',
        settings.speed === 'fast' ? 155 : 300, settings.speed === 'fast' ? 8 : 16);
      void Promise.allSettled(flights.map(f => f.finished)).then(() => { if (active) setGather(null); });
    }, gather.delay);
    return () => { active = false; clearTimeout(timer); flights.forEach(f => f.cancel()); };
  }, [gather, self, settings.speed, settings.reducedMotion]);

  useEffect(() => {
    if (!canMove || !keyboardPlay.current || panel) return;
    keyboardPlay.current = false;
    if (document.activeElement === document.body || hand.current?.contains(document.activeElement))
      hand.current?.querySelector<HTMLButtonElement>('button:enabled')?.focus({preventScroll:true});
  }, [canMove, panel]);

  return <section class={'ht-game sp-game' + (family ? ' sp-family' : '')} data-speed={settings.speed} data-still={settings.reducedMotion || undefined}>
    <header class="ht-header"><h1>Spades</h1><div class="ht-actions">
      <FullScreenButton/>
      <button class="ht-utility" aria-label="Rules" title="Rules" aria-haspopup="dialog" onClick={() => setPanel('rules')}><Icon name="info" size={19}/><span>Rules</span></button>
      <button class="ht-score-trigger" aria-label="Scores" title="Scores" aria-haspopup="dialog" onClick={() => setPanel('scores')}><Icon name="stats" size={19}/><span>Scores</span></button>
      <button class="ht-utility" aria-label="Game settings" title="Game settings" aria-haspopup="dialog" onClick={() => setPanel('settings')}><Icon name="sets" size={19}/><span>Game settings</span></button>
      {family ? roomTools : <NewGameButton newItem="match" onClick={onReset}/>}
    </div></header>
    {notice}
    {panel === 'settings' && <GameDialog title="Game settings" onClose={() => setPanel(null)}><CardDisplaySettings table/></GameDialog>}
    {panel === 'scores' && <GameDialog title="Match scores" onClose={() => setPanel(null)}><ScoreTable game={game} details/></GameDialog>}
    {panel === 'rules' && <GameDialog title="Spades rules" onClose={() => setPanel(null)}>
      <p><strong>You and your partner sit opposite each other.</strong> Each player bids how many of the 13 tricks they can take. Your two bids add up to your team’s contract. A nil bid also promises you’ll take zero tricks yourself.</p>
      <p>The player left of the dealer bids and leads first. Follow the suit led whenever you can. If you’re out of that suit, you may play any card. The highest spade wins the trick, or the highest card in the led suit if nobody plays a spade. The winner leads next. You can lead spades once someone has played one, or when your hand contains only spades.</p>
      <p>Make your team’s contract to earn 10 points per bid trick. If you fall short, lose 10 per bid trick. Each extra trick earns 1 point and one bag. Every 10 bags costs 100 points.</p>
      <p>A successful nil earns 100 points. Taking a trick on nil costs 100 points, and those tricks are bags. Only your partner’s tricks can make the contract when you bid nil. The higher-scoring team wins once either reaches 500. A tie goes to another hand.</p>
    </GameDialog>}
    {panel === 'review' && review && <GameDialog title={'Trick ' + (reviewIndex + 1) + ' of ' + game.history.length} onClose={() => setPanel(null)}>
      <strong>{takeText(review.winner)}</strong>
      <div class="ht-review-cards">{review.plays.map(({seat, card}, i) => <div key={seat} class={seat === review.winner ? 'ht-review-winner' : ''}>
        <span role="img" aria-label={cardName(card)}><CardFace card={card}/></span><b>{viewName(seat)}</b><small>{seat === review.winner ? 'Won' : i === 0 ? 'Led' : ''}</small>
      </div>)}</div>
      {game.history.length > 1 && <div class="ht-review-nav"><button disabled={reviewIndex === 0} onClick={() => setReviewIndex(i => i - 1)}>Previous trick</button>
        <button disabled={reviewIndex >= game.history.length - 1} onClick={() => setReviewIndex(i => i + 1)}>Next trick</button></div>}
    </GameDialog>}
    <div class="ht-surface sp-surface" data-phase={gather ? 'trick' : game.phase} data-seat={self} data-turn={game.turn} ref={surface}>
      <div class="ht-court">
        <div class="ht-table-meta">
          <span>Hand {game.handNumber}<span class="ht-stage-name"> <em>·</em> {bidding ? 'Bidding' : end ? 'Scores' : 'Trick ' + Math.min(13, game.history.length + (gather ? 0 : 1)) + '/13'}</span></span>
          {!family && <a href="#/spades/online" class="ht-family-link" aria-label="Play with family"><span class="ht-full-family-name">Play with family</span><span class="ht-short-family-name">Family</span></a>}
          {last && <button class="ht-review-open" aria-label="Review last trick" onClick={() => { setReviewIndex(game.history.length - 1); setPanel('review'); }}>Last trick</button>}
          <span class="ht-hearts-status sp-trump" data-broken={game.broken}><b aria-hidden="true">♠</b> {bidding || end ? 'To 500' : game.broken ? 'Broken' : 'Unbroken'}</span>
        </div>
        <div class="ht-arena">
          {[0, 1, 2, 3].map(offset => {
            const seat = (self + offset) % 4, value = game.bids[seat], human = game.humanSeats.includes(seat);
            const active = !end && !gather && game.phase !== 'trick' && game.turn === seat;
            return <div key={seat} class={'ht-seat ht-' + places[offset] + (active ? ' ht-active' : '')}
              data-player={human ? 'human' : 'computer'} data-team={teamOf(seat) === team ? 'yours' : 'opponents'}>
              {offset !== 0 && (human ? <span class="ht-portrait ht-monogram" data-seat={seat} aria-hidden="true">{Array.from(game.names[seat])[0]}</span>
                : <img class="ht-portrait" alt="" width="46" height="46" src={'./art/hearts-' + portraits[seat] + '.webp'}/>)}
              <span class="sp-seat-copy" title={game.names[seat] + (seat === partner ? ' · Your partner' : '')}>
                <span class="sp-name"><b>{viewName(seat)}</b>{seat === partner && <em>Partner</em>}</span>
                <small aria-label={(value === null ? 'Yet to bid' : 'Bid ' + bidText(value)) + ', ' + game.taken[seat] + ' tricks'}>
                  {bidding ? (value === null ? 'To bid' : 'Bid ' + bidText(value)) : game.taken[seat] + ' / ' + bidText(value)}
                </small>
              </span>
            </div>;
          })}
          {bidding ? <div class="sp-contracts" aria-label="Match points">
            <small>Match score</small>
            {[team, 1 - team].map(t => <div key={t}><span>{t === team ? 'Your team' : 'Opponents'}</span><strong>{game.scores[t]}</strong></div>)}
          </div> : <div role="group" aria-label={end ? 'Cleared table' : 'Current trick'}>
            <div class="ht-trick-well" aria-hidden="true"><span>♠</span></div>
            {trick.map(({seat, card}) => <div key={game.handNumber + '/' + card} role="img" aria-label={viewName(seat) + ' played ' + cardName(card)}
              class={'ht-played ht-played-' + place(seat) + (best?.seat === seat ? ' ht-current-best' : '') + (gather ? ' ht-collect' : '')}><CardFace card={card}/></div>)}
          </div>}
        </div>
        <div class="ht-trick-note sp-track">
          {end && last ? <span>Last trick · <strong>{viewName(last.winner)}</strong></span> : <>
            <span class="sp-track-key">{bidding ? 'Bids' : 'Tricks / bid'}</span>
            {[team, 1 - team].map(t => <span key={t}>{t === team ? 'Your team' : 'Opponents'} <strong>{bidding ? biddingTotal(t) : teamTook(game, t) + ' / ' + teamBid(game, t)}</strong></span>)}
          </>}
        </div>
      </div>
      <div class={'ht-player-bar' + (end ? ' sp-end-bar' : '')}>
        <div class="ht-status" role="status">
          {end ? <h2>{heading}</h2> : <strong>{heading}</strong>}
          {!end ? <small>{subtitle}</small> : game.phase === 'over' && !onReset && <small>Waiting for the host to start another match.</small>}
          {myTurn && game.phase === 'play' && trick.length > 0 && <span class="ht-spoken">{trick.map(p => viewName(p.seat) + ' played ' + cardName(p.card)).join('. ')}</span>}
        </div>
        {bidding && game.turn === self && <form class="sp-bid" onSubmit={e => { e.preventDefault(); if (choice !== '' && !blocked) onBid(Number(choice)); }}>
          <select aria-label="Number of tricks to bid" value={choice} disabled={blocked} onChange={e => setChoice(e.currentTarget.value)}>
            <option value="" disabled>Choose bid</option>{Array.from({length:14}, (_, i) => <option key={i} value={i}>{i === 0 ? 'Nil (0)' : String(i)}</option>)}
          </select><button class="ht-pass-btn" type="submit" disabled={choice === '' || blocked}>Bid</button>
        </form>}
        {end && (game.phase !== 'over' || onReset) && <NewGameButton class="ht-pass-btn sp-next" aria-label={game.phase === 'over' ? 'Play again' : 'Deal next hand'} disabled={blocked} onClick={game.phase === 'over' ? onReset : onNext}>
          {game.phase === 'over' ? 'Play again' : <><span class="sp-deal-wide">Deal next hand</span><span class="sp-deal-compact">Next hand</span></>}
        </NewGameButton>}
      </div>
      {end ? <div class="ht-result sp-results"><ScoreTable game={game}/></div>
        : <div ref={hand} class={'ht-hand' + (staticHand ? ' sp-inspect' : '')} role="group" aria-label="Your hand" style={{'--ht-hand-count':game.hand.length}}
          key={game.runId + '/' + game.handNumber} onKeyDown={e => {
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
            const enabled = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled'));
            const current = enabled.indexOf(e.target as HTMLButtonElement);
            if (current < 0) return;
            e.preventDefault();
            const next = e.key === 'Home' ? 0 : e.key === 'End' ? enabled.length - 1
              : (current + (e.key === 'ArrowRight' ? 1 : -1) + enabled.length) % enabled.length;
            enabled[next].focus();
          }}>
          {game.hand.map((card, i) => {
            const legal = canMove && game.legal.includes(card);
            return <button key={card} class={'ht-card' + (legal ? ' ht-legal' : '')} data-card={card} disabled={!legal}
              aria-label={cardName(card)} style={{'--ht-i':i}} onClick={e => { keyboardPlay.current = e.detail === 0; onPlay(card); }}><CardFace card={card}/></button>;
          })}
        </div>}
    </div>
  </section>;
}
