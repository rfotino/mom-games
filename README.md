# Mom Games

I made these games for my family. We can share a Word Scramble rack or play Hearts, Spades, and Fly Low together in a browser. All four work solo too. There’s also Solitaire, FreeCell, and Minesweeper.

![A hand of Hearts in progress, with the trick on the table and your cards below](docs/screenshots/hearts.webp)

## Playing together

Choose **Play with family** and send the room link to whoever you want to play with. Everyone plays in their own browser.

- **Word Scramble** gives everyone the same rack. Find a word and it fills in for the whole group. Up to eight people can come and go, and whoever’s around can start the next round.
- **Hearts and Spades** seat four. Two or three people can play with computers in the empty seats. In Spades, the first person to join plays across from the host as their partner.
- **Fly Low** uses the rules of SKYJO and seats two to eight. You each have twelve cards face down. Try to remember what you’ve seen and finish with the fewest points.

| Word Scramble | Solitaire |
| --- | --- |
| ![Words found so far and a new word ready to submit](docs/screenshots/words.webp) | ![A Solitaire deal with the stock, foundations, and seven columns](docs/screenshots/solitaire.webp) |

Solo games save as you play. Once the game room says **Ready offline**, you can close the browser and come back to any solo game without a connection.

## Run it locally

Use Node 24 and run these commands in the project directory.

```sh
npm ci
npm run dev
```

Open the local address Vite prints. For family rooms, leave Vite running and start the room service in a second terminal.

```sh
npm run build:rooms
PARLOR_ROOM_DATA="$PWD/artifacts/local-rooms" npm run rooms
```

## Build and test

```sh
npm test
npm run build
npm run preview
```

The production site is in `dist/`. Use the preview address to try offline play. To run the browser smoke tests, install Chromium with `npx playwright install chromium`, then run `npm run test:smoke`.

[Self-hosting and nginx](docs/deploy.md) · [How the games and saves work](docs/architecture.md) · [Where the word list comes from](data/words/README.md)

The original code is [MIT licensed](LICENSE). The [asset credits and licenses](public/licenses/) cover the fonts, sound, artwork, and word data.
