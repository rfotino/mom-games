import { render } from 'preact';
import { lazy, Suspense } from 'preact/compat';
import { useEffect, useLayoutEffect, useMemo, useState } from 'preact/hooks';
import { library } from './shared/storage';
import { catalog, columnsName } from './shared/catalog';
import { gameFor } from './shared/registry';
import { CardDisplaySettings } from './shared/CardDisplaySettings';
import { Icon } from './shared/icons';
import { FullScreenButton, FullScreenContext, useGameFullScreen } from './shared/FullScreen';
import { listenForSound, playSound, setSoundLevel } from './shared/audio';
import { useOffline } from './shared/offline';
import { Preview } from './Preview';
import type { Cue, GameId, Settings } from './shared/types';
import './parlor.css';

const OnlineWords = lazy(() => import('./games/words/online'));
const OnlineColumns = lazy(() => import('./games/columns/online'));
const OnlineHearts = lazy(() => import('./games/hearts/online'));
const OnlineSpades = lazy(() => import('./games/spades/online'));
const familyViews = { words: OnlineWords, hearts: OnlineHearts, spades: OnlineSpades, columns: OnlineColumns };
const familyRoute = /^(words|hearts|spades|columns)\/(?:online|room\/([A-Za-z0-9_-]{1,64}))$/;

const goHome = () => {
  location.hash = '/';
};
function readRoute() {
  const [path, query] = location.hash.slice(1).replace(/^\/?/, '').split('?');
  const from = new URLSearchParams(query).get('from') ?? '';
  return { path, from: gameFor(from) || familyRoute.test(from) ? from : '' };
}
function Game({ id }: { id: GameId }) {
  const game = gameFor(id)!;
  const channel = useMemo(
    () => library.channel(id, id),
    [id]
  );
  const View = game.View;
  return (
    <Suspense fallback={<p role="status">Setting the table…</p>}>
      <View
        save={channel.initial}
        onSave={channel.save}
        onFinish={channel.finish}
        onExit={goHome}
        settings={library.settings}
        sound={(cue: Cue) => playSound(cue, library.settings)}
      />
    </Suspense>
  );
}
function GameRoom() {
  const [filter, setFilter] = useState('All games');
  return (
    <>
      <header class="page-title collection-head">
        <h1>Game room</h1>
        <div class="filters" aria-label="Filter games">
          {['All games', 'Word', 'Cards', 'Logic'].map((kind) => (
            <button
              key={kind}
              aria-pressed={filter === kind}
              onClick={() => setFilter(kind)}
            >
              {kind}
            </button>
          ))}
        </div>
      </header>
      <div class="collection">
        {catalog
          .filter((game) => filter === 'All games' || game.kind === filter)
          .map((game) => {
            const save = library.saves.get(game.id);
            return (
              <a
                key={game.id}
                class="game-card"
                data-resume={!!save && !save.completed}
                href={'#/' + game.id}
              >
                <Preview game={game.id} />
                <div class="game-caption">
                  <div>
                    <h3>{game.name}</h3>
                    <p>
                      {save && (
                        <strong>{save.completed ? 'Open' : 'Resume'} · </strong>
                      )}
                      {save?.summary || game.description}
                    </p>
                  </div>
                  <span class="game-arrow" aria-hidden="true">
                    <Icon name="back" size={16} />
                  </span>
                </div>
              </a>
            );
          })}
      </div>
    </>
  );
}
function Statistics() {
  const [showEarlier, setShowEarlier] = useState(false);
  const rows = Array.from(library.results.values()).sort((a, b) => b.at - a.at);
  const wins = rows.filter((row) => row.won);
  const firstWins = catalog.filter((game) =>
    wins.some((row) => row.game === game.id)
  );
  const tried = new Set(
    [...rows, ...library.saves.values()].map((row) => row.game)
  );
  const records = catalog.flatMap((game) => {
    const modes = new Map<string, (typeof rows)[number]>();
    for (const row of wins) {
      if (row.game !== game.id || row.value === undefined) continue;
      const mode = row.mode ?? 'Standard';
      const current = modes.get(mode);
      if (
        !current ||
        ((game.id === 'words' || game.id === 'spades')
          ? row.value > current.value!
          : row.value < current.value!)
      )
        modes.set(mode, row);
    }
    return Array.from(modes, ([mode, best]) => ({ game, mode, best }));
  });
  return (
    <section class="history-page">
      <header class="page-title">
        <h1>Statistics</h1>
      </header>
      <div class="stat-cards">
        {[
          ['Finished', rows.length],
          ['Wins', wins.length],
          ['Games tried', tried.size + ' / ' + catalog.length],
        ].map(([label, value]) => (
          <div key={label}>
            <b>{value}</b>
            <span>{label}</span>
          </div>
        ))}
      </div>
      <h2>Recent games</h2>
      {rows.length ? (
        <ul class="results">
          {rows.slice(0, showEarlier ? 30 : 5).map((row) => (
            <li key={row.id}>
              <div>
                <strong>{gameFor(row.game)?.name}</strong>
                <span>{row.label}</span>
              </div>
              <time dateTime={new Date(row.at).toISOString()}>
                {new Date(row.at).toLocaleDateString()}
              </time>
            </li>
          ))}
        </ul>
      ) : (
        <p>Finish a game to record your first result on this device.</p>
      )}
      {rows.length > 5 && (
        <button
          class="earlier-results"
          aria-expanded={showEarlier}
          onClick={() => setShowEarlier(!showEarlier)}
        >
          {showEarlier ? 'Show recent five' : 'Show earlier results'}
        </button>
      )}
      {records.length > 0 && (
        <>
          <h2>Personal bests</h2>
          <ul class="record-list">
            {records.map(({ game, mode, best }) => (
              <li key={game.id + '/' + mode}>
                <strong>{game.name}</strong>
                <span>
                  {mode} · {best.label}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      <details class="first-wins">
        <summary>
          <Icon name="trophy" size={18} /> First wins{' '}
          <b>
            {firstWins.length} / {catalog.length}
          </b>
        </summary>
        <ul>
          {catalog.map((game) => (
            <li key={game.id}>
              <span>{game.name}</span>
              <span>{firstWins.includes(game) ? 'Earned' : 'No win yet'}</span>
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}
function Preferences() {
  const s = library.settings;
  const set = <K extends keyof Settings>(key: K, value: Settings[K]) =>
    void library.updateSettings({ ...s, [key]: value });
  return (
    <>
      <header class="page-title">
        <h1>Settings</h1>
      </header>
      <div class="preferences">
        <label class="setting">
          <strong>Theme</strong>
          <select
            value={s.theme}
            onChange={(e) =>
              set('theme', e.currentTarget.value as Settings['theme'])
            }
          >
            <option value="system">Use device setting</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </label>
        <CardDisplaySettings/>
        <label class="setting">
          <strong>Animation speed</strong>
          <select
            value={s.speed}
            onChange={(e) =>
              set('speed', e.currentTarget.value as Settings['speed'])
            }
          >
            {['normal', 'fast', 'instant'].map((v) => (
              <option value={v}>{v[0].toUpperCase() + v.slice(1)}</option>
            ))}
          </select>
        </label>
        <label class="setting">
          <strong>Reduce motion</strong>
          <input
            type="checkbox"
            checked={s.reducedMotion}
            onChange={(e) => set('reducedMotion', e.currentTarget.checked)}
          />
        </label>
        <label class="setting">
          <strong>Mute sound</strong>
          <input
            type="checkbox"
            checked={s.muted}
            onChange={(e) => set('muted', e.currentTarget.checked)}
          />
        </label>
        <div class="setting setting-volume">
          <label class="volume-level">
            <strong>Volume · {Math.round(s.volume * 100)}%</strong>
            <input
              type="range"
              min="0"
              max="100"
              value={Math.round(s.volume * 100)}
              onInput={(e) => set('volume', Number(e.currentTarget.value) / 100)}
            />
          </label>
          <button class="sound-preview" type="button" disabled={s.muted || !s.volume} onClick={() => playSound('good', library.settings)}>
            <Icon name="sound" size={16} /><span>Preview sound</span>
          </button>
        </div>
      </div>
    </>
  );
}
function Credits() {
  return (
    <>
      <header class="page-title">
        <h1>Credits</h1>
      </header>
      <div class="credits">
        <p>Created by Robert Fotino</p>
        <h2>Mom Games</h2>
        <p>
          The game code, playing pieces and musical cues are original.
          The card swishes come from a recording by snuq, released under CC0.
          The card-table portraits were generated for this collection.
        </p>
        <a href="./licenses/original.txt">MIT license</a>
        <h2>{columnsName}</h2>
        <p>{columnsName} uses the rules of SKYJO, published by Magilano. The table and card illustrations were made for Mom Games.</p>
        <h2>Type and software</h2>
        <p>Bricolage Grotesque, Source Sans 3 and Preact.</p>
        <a href="./credits.html">Full attributions and bundled license texts</a>
        <h2>Offline play</h2>
        <p>
          Visit once and wait for “Ready offline” to play solo without a connection.
          You can install Mom Games through your browser’s app menu. Solo progress and
          offline files live in this browser profile. Family rooms need an internet
          connection. Return in the same browser to reclaim your seat.
        </p>
      </div>
    </>
  );
}
function App() {
  const [{ path: route, from }, setRoute] = useState(readRoute);
  const [, refresh] = useState(0);
  const { status, retry, updateReady, applyUpdate } = useOffline();
  useLayoutEffect(() => {
    const nav = () => {
      setRoute(readRoute());
      window.scrollTo(0, 0);
    };
    const changed = () => refresh((r) => r + 1);
    addEventListener('hashchange', nav);
    addEventListener('parlor-change', changed);
    return () => {
      removeEventListener('hashchange', nav);
      removeEventListener('parlor-change', changed);
    };
  }, []);
  const s = library.settings;
  useLayoutEffect(() => listenForSound(() => library.settings), []);
  useLayoutEffect(() => setSoundLevel(s), [s.muted, s.volume]);
  const game = gameFor(route);
  const family = familyRoute.exec(route);
  const FamilyTable = family && familyViews[family[1] as keyof typeof familyViews];
  const room =
    !game && !family && !['stats', 'settings', 'credits'].includes(route);
  const offlineLabel = family && status === 'Ready offline' ? 'Solo games ready offline' : status;
  const atTable = !!(game || family);
  const screen = useGameFullScreen(atTable);
  const tablePath = atTable ? route : from;
  const contextQuery = tablePath
    ? '?from=' + encodeURIComponent(tablePath)
    : '';
  const returnName = familyRoute.test(from) ? 'Family table' : gameFor(from)?.name;
  const title =
    game?.name || (family && gameFor(family[1])?.name + ' with family') ||
    { stats: 'Statistics', settings: 'Settings', credits: 'Credits' }[route] || 'Game room';
  useEffect(() => {
    document.title = title + ' · Mom Games';
    document.getElementById('main')?.focus({ preventScroll: true });
  }, [route]);
  document.documentElement.dataset.theme = s.theme;
  document.documentElement.dataset.speed = s.speed;
  document.documentElement.dataset.cardSize = s.cardSize;
  document.documentElement.dataset.cardPrint = s.largePrint ? 'large' : 'standard';
  document.documentElement.dataset.motion = s.reducedMotion
    ? 'reduced'
    : 'system';
  return (
    <FullScreenContext.Provider value={screen}>
    <div class={'layout' + (atTable ? ' at-table' : '') + (screen.expanded && atTable ? ' game-fullscreen' : '')}>
      <a
        class="skip"
        href="#main"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById('main')?.focus();
        }}
      >
        Skip to table
      </a>
      <aside class="rail">
        <a class="brand" href="#/" aria-label="Mom Games game room">
          <span class="brand-symbol" aria-hidden="true">
            ✥
          </span>
          Mom Games
        </a>
        <nav aria-label="Main navigation">
          {[
            ['', 'grid', 'Game room'],
            ['stats', 'stats', 'Statistics'],
            ['settings', 'sets', 'Settings'],
          ].map(([to, icon, label]) => (
            <a
              key={to}
              href={'#/' + to + (to ? contextQuery : '')}
              title={label}
              aria-current={
                (to === '' ? room : route === to) ? 'page' : undefined
              }
            >
              <Icon name={atTable && !to ? 'back' : icon} />
              <span>{label}</span>
            </a>
          ))}
          {updateReady && (
            <button class="update-available" type="button" onClick={applyUpdate}
              title="A new version is ready. Resume here after updating.">
              Update now
            </button>
          )}
          {atTable && <FullScreenButton navigation/>}
          {atTable && (
            <button
              class="table-sound"
              type="button"
              aria-label={s.muted ? 'Unmute sound' : 'Mute sound'}
              title={s.muted ? 'Unmute sound' : 'Mute sound'}
              onClick={() => library.updateSettings({ ...s, muted: !s.muted })}
            >
              <Icon name={s.muted ? 'mute' : 'sound'} size={18} />
            </button>
          )}
        </nav>
        <div class="rail-foot">
          <span
            class="offline"
            role="status"
            data-ready={status === 'Ready offline'}
          >
            <i />
            {offlineLabel}
          </span>
          {status === 'Offline download paused' && (
            <button onClick={retry}>Retry download</button>
          )}
          <a href={'#/credits' + contextQuery}>
            <Icon name="info" size={16} />
            Credits
          </a>
          <button
            aria-label={s.muted ? 'Unmute sound' : 'Mute sound'}
            onClick={() => library.updateSettings({ ...s, muted: !s.muted })}
          >
            <Icon name={s.muted ? 'mute' : 'sound'} size={16} />
            {s.muted ? 'Sound off' : 'Sound on'}
          </button>
        </div>
      </aside>
      <main id="main" tabIndex={-1} class={room ? 'room' : 'interior'}>
        {!room && !atTable && returnName && (
          <a class="resume-table" href={'#/' + from}>
            <Icon name="back" size={16} /> Back to {returnName}
          </a>
        )}
        {library.warning && (
          <div class="notice" role="alert">
            {library.warning}
          </div>
        )}
        {family && FamilyTable ? (
          <Suspense fallback={<p role="status">Opening the family table…</p>}>
            <FamilyTable key={route} roomId={family[2]} settings={s} sound={cue => playSound(cue, library.settings)} />
          </Suspense>
        ) : game ? (
          <Game key={route} id={game.id} />
        ) : route === 'settings' ? (
          <Preferences />
        ) : route === 'stats' ? (
          <Statistics />
        ) : route === 'credits' ? (
          <Credits />
        ) : (
          <GameRoom />
        )}
      </main>
      <footer class="phone-foot">
        <a href={'#/credits' + contextQuery}>Credits</a>
        <span role="status">{offlineLabel}</span>
        {status === 'Offline download paused' && (
          <button onClick={retry}>Retry</button>
        )}
      </footer>
    </div>
    </FullScreenContext.Provider>
  );
}
void library
  .open()
  .then(() => render(<App />, document.getElementById('app')!));
