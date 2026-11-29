# Architecture

The Preact shell reads the hash route, opens a game-specific save channel and lazy-loads the view registered for that game. The registry and catalog are under `src/shared/`. Each game defines its setup controls alongside its view and keeps transitions and setup validation in pure TypeScript. The shell hosts navigation, settings, statistics, achievements and the offline indicator. Shared card controls provide a named suit and rank for every interactive card and draw original mirrored indices, pips and court artwork.

## Reproducibility

The shared string-seeded integer PRNG produces the Fisher–Yates permutation. New casual games obtain their seed from browser cryptography. Each game persists the actual position. Word Scramble filters the rack pool by the chosen letter range and word cap, saves the answers and shuffles displayed tiles on a separate stream. Hearts deals and bot decisions use independent seeds. The bot worker receives the acting seat’s hand, public history, scores, known passes and its decision seed. Solo Fly Low saves all four grids, its held card, the stock and discard, the closer and the scored rounds. Its opponents choose from a seat-specific view of the table. Klondike and FreeCell keep the initial board, legal move history and undo cursor. Minesweeper stores generated cells after the selected opening.

## Saving and results

IndexedDB holds versioned save envelopes, unique result records and preferences. Each accepted transition has an expected revision. A transaction compares that revision to the durable slot, writes the new state and conditionally inserts one terminal result per game/run ID. The transaction’s store locks order competing writers. Reloaded results, undo/redo at a win and repeated completion notifications retain a single result. Solving a Word Scramble bonus amends the original win in the same transaction as the saved rack. The original timestamp, mode and score at the goal are preserved, and the extra points can be credited once.

The tab journals pending transitions in session storage before starting the IndexedDB write. A fresh page replays them in revision order. The writer identity recognizes a transaction already committed before navigation, and the revision comparison preserves concurrent changes. The v1 envelope migrates its original `data` field to the v2 `state` field. If persistent storage is denied, ongoing state and results use memory. Statistics and first-win achievements derive from terminal records.

## Family rooms

Word Scramble deals its first untimed rack when someone creates a named room. Anyone with its invitation can enter their name and join during play. A room has up to eight active players. The service keeps a stable identity for each contributor so a word retains its original finder after someone leaves. Every active player can advance the rack, enter the bonus challenge or change the settings for the next rack. Joining or returning after a place was released publishes a new arrival. A connected player stays online while thinking. Each player’s round points come from their discovered slots, extra words and full-length bonus. The server validates submissions using the solo dictionary and rack rules. It publishes each slot’s length, revealed hint letters and discovered words. It credits each word once, even if two seats submit it against the same room revision. Clients keep their own rack order and unfinished entry. Each submission names its round and stage so a delayed request cannot play against a new rack.

Online Fly Low runs the same rules on the room server for two to eight human players. The server chooses the deal and validates each move against the acting seat and the current room revision. Duplicate delivery of a player's last accepted move returns the current view. The server sends only exposed grid values, pile counts, the top discard, score history and public events. The player who draws from the stock also receives the value in their hand.

Hearts uses the same room service and lobby. Two to four humans join before the host starts. The server adds computer players to make four seats, and makes their decisions from the same seat observations used by the solo game. On each player's screen the table rotates around their own hand. The service keeps other hands and the deal seed private, releases incoming cards after all passes are committed, and publishes trick history, scores and the current turn. After all penalty points are accounted for, a player can let the server play their own remaining cards.

Spades uses the same four-seat service, with a separate game namespace and a partnership rules engine shared with solo play. Seats opposite each other form a team. The lobby saves each member’s chosen seat. Hearts and Spades fill unused seats with computers. Fly Low skips empty seats and deals to the occupied seats in clockwise order. Each player sees their own cards, all bids, played tricks and team scores. Computer players bid and play from the same private observation.

The invitation identifies the game and room. Each browser separately generates and retains a random seat credential. The server stores a digest alongside that seat. Moves use authenticated same-origin requests. Each visible room screen opens an authenticated HTTP event stream and receives its own current view on connection and after shared changes. Invitations without a seat receive the public lobby view. Moves still use JSON POSTs. A stalled or unsupported stream falls back to polling every two seconds and retries streaming after thirty seconds. Returning to the tab reconnects with a fresh snapshot. A disconnected player keeps their turn. The server atomically saves each accepted change outside the web root and expires rooms seven days after the last move or join. Multiplayer scores stay with the room. Solo saves and Statistics remain in IndexedDB.

## Static release

Vite emits relative entry, lazy route and worker assets. The postbuild inventories every public release file including the dictionary-bearing Word Scramble chunk, font files, notices and credits. It embeds each path and SHA-256 digest in a service worker, whose cache identity combines the deployment scope and release hash. The install promise succeeds after the full inventory matches. A failed candidate discards its staging cache. The normal service worker lifecycle lets previous clients close before activating and pruning the prior cache.

Once installed, the worker answers the scoped entry point and inventory requests directly from its release cache. Requests to the family API go to the network and use no-store responses. The separate Node service runs behind the same public origin. Hosting the same build under different paths gives each worker a separate scope and cache. Browser-local game progress uses the origin’s IndexedDB.

## Dependencies

Versions below are locked in `package-lock.json`. The project uses maintained upstream package lines with separate runtime, build and verification roles. Recheck the rules tests, clean build, compressed sizes and browser matrix when upgrading a package.

| Direct package | Locked version | License | Purpose and shipped cost |
| --- | --- | --- | --- |
| Preact | 10.29.8 | MIT | Only runtime package. Its renderer, hooks and lazy-loading support share the measured lobby entry with the shell. |
| Vite | 8.3.8 | MIT | Development server, transforms, bundling and worker emission. The release contains generated output and bundler runtime helpers. |
| Rolldown | 1.2.19 | MIT | Builds the standalone room service for Node 18 or later. The server bundle stays outside the public release. |
| TypeScript | 5.9.3 | Apache-2.0 | Strict type checking at build time. |
| Vitest | 4.1.12 | MIT | Runs pure engine, generation, persistence and simulation checks. |
| fast-check | 4.11.0 | MIT | Seeded property testing and shrinking. |
| @playwright/test | 1.65.1 | Apache-2.0 | Production browser playthroughs, visual evidence and offline lifecycle tests. |

The standalone Klondike solver is pinned and used during data generation. Certificate traces and the solver stay in the development workflow. The client gets the verified seed lists. Dictionary extraction uses Python and the checked-in upstream snapshots. Runtime uses the generated compact lexicon.
