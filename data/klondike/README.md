# Certified Klondike deals

Each draw mode has 1,024 certified deals. Draw one and draw three use separate collections with 2,048 distinct opening layouts between them. The original 32 entries in each collection retain their numbers and winning lines. The browser receives only the lists of certified seed numbers. The game uses the same seeded shuffle and tableau layout for ordinary and certified deals. The certificates record individual stock draws, redeals, tableau transfers, waste plays and foundation plays in the upstream solver's notation. The rules tests independently replay every certificate using the game's move validator and require 52 cards in the foundations.

[Sigoden's MIT-licensed Klondike solver](https://github.com/sigoden/klondike/tree/e89af2bec163dcdf52805ef530aa5f5d0664691c) is pinned to commit `e89af2bec163dcdf52805ef530aa5f5d0664691c`. Its license is in `public/licenses/klondike-solver.txt`. The solver runs only during collection generation. An unsuccessful search, timeout or state limit leaves that deal unclassified.

Generation scans ascending integer seeds. It takes the first 32 successes starting at 1000 (draw one) or 3000 (draw three), then the next 992 successes starting at 1000000 or 3000000 respectively. Each search has a 100,000-state limit and ten seconds of wall time. The generator runs up to six searches at once, replays every accepted result and checks the published entry order before writing.

From the repository root, rebuild the collection with Node 24, Cargo and Rust 2024 edition support.

```sh
mkdir -p artifacts/klondike/upstream
curl -fL https://codeload.github.com/sigoden/klondike/tar.gz/e89af2bec163dcdf52805ef530aa5f5d0664691c -o artifacts/klondike/upstream.tar.gz
tar -xzf artifacts/klondike/upstream.tar.gz -C artifacts/klondike/upstream --strip-components=1
CARGO_TARGET_DIR="$PWD/artifacts/klondike/target" cargo build --release --locked --manifest-path artifacts/klondike/upstream/Cargo.toml --bin klondike-solver
node tools/klondike/generate.mjs
npm test -- tests/solitaire.test.ts
```

