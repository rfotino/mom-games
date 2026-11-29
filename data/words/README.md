# Word Scramble vocabulary

The offline dictionary contains 60,057 accepted English words of three to eight letters. Of these, 26,579 are round words and 33,478 are bonus words. A rack has a slot for every round word its letters can spell, using each tile at most once. Every main rack has at least one full-length round word. A bonus discovery has its own count.

## How words qualify

The pinned English Speller Database (ESDB) supplies spellings, inflections, dictionary size levels and regional usage. The accepted pool includes US, British, Canadian, Australian and shared spellings through size 70, variant level 3. The generator checks letter case before accepting words, drops abbreviations, specialized dictionary categories, vulgar/offensive entries and entries on the editorial exclusion list. A common-noun reading such as *mercury* can still qualify when a capitalized entry is excluded.

The round tier starts with the original 4,105 familiar candidates and the database’s primary US or shared spellings through size 40. At size 50 it includes primary spellings in families with an already familiar base or a base seen in at least three separate Tatoeba CC0 sentences. The reviewed `roundLemmas` list adds familiar families underrepresented in those sources, including *improv*, *emoji*, *mopey*, *nosh* and *tine*. Each family adds only inflections actually present in the accepted dictionary. The maintained editorial lists keep unusual entries such as *quern*, *viced* and *rimed* in the bonus tier. Regional alternatives such as *colour* and *theatre* are playable bonuses. Familiarity is an editorial judgment and the published vocabulary is finite.

## Reproduction and compatibility

From the repository root, run `python3 tools/words/build.py` with Python, SQLite and tarfile data-filter support. A first run builds the upstream database under ignored `artifacts/words`. The script verifies both archived inputs, reads `editorial.json` and `src/games/words/lexiconVersion.json`, and writes `src/games/words/lexicon.json`. A normal app build uses that checked-in output.

| Input | Pinned version | SHA-256 |
| --- | --- | --- |
| [English Speller Database](https://github.com/en-wl/wordlist/tree/1e5b7d3a72f47a71da5d28686c1dd4b397178485) | `esdb-source.tar.gz`, commit `1e5b7d3a72f47a71da5d28686c1dd4b397178485` | `aaecc7a54af576057e30b22a19b78bad011f2181f7e368ff3b736fbecbdfd4d0` |
| [Tatoeba English CC0 export](https://downloads.tatoeba.org/exports/per_language/eng/eng_sentences_CC0.tsv.bz2) | `eng_sentences_CC0.tsv.bz2`, 21 November 2026, 41,515 sentences | `c2e2edd063a31cbbc8e416a4858225e934bbb0afff485031821e59f230ccf1ca` |

The vocabulary version is `esdb-1e5b7d3-tatoeba-20261121-editorial2`. The generated JSON has SHA-256 `2970698389cd10a0433234f40f5a953903d6040e495eac71be7c40032f179f2e`.

The separate deal version remains `esdb-1e5b7d3-tatoeba-20261121-editorial1`. The original bank algorithm uses US entries through size 60 with at least 12 supporting sentences or an explicit promotion. It checks a familiar full-length word and enough distinct families at several lengths for each difficulty. The original tiered bank and seed namespace still reproduce dated puzzles and bonus draws for older saves. The same 1,122 unique rack signatures remain available.

| Original bank tier | 5 tiles | 6 tiles | 7 tiles | 8 tiles |
| --- | ---: | ---: | ---: | ---: |
| Easy | 308 | 361 | 277 | 176 |
| Standard | 117 | 238 | 241 | 166 |
| Hard | 24 | 110 | 180 | 143 |

## Casual rack filters

Casual deals draw from all 1,122 distinct letter sets across the original tiers. Each rack counts every distinct word in the round and bonus dictionaries that its tiles can spell. The maximum is inclusive. The selected limits apply when choosing a rack, and all of its answers remain playable.

The default of 6–8 letters and at most 60 possible words admits 551 racks. For the current bank, the cap runs from 10 to 280 by tens. The largest rack has 275 possible words. The live count in Game settings includes all eligible racks, before recent play is taken into account.

| Maximum possible words | 6 letters | 7 letters | 8 letters |
| ---: | ---: | ---: | ---: |
| 10 | 2 | 0 | 0 |
| 20 | 66 | 13 | 3 |
| 30 | 172 | 44 | 8 |
| 60 | 339 | 165 | 47 |

## Rack checks

| Rack | Round words | Bonus words | Sample round words | Sample bonus words |
| --- | ---: | ---: | --- | --- |
| SHOWN | 15 | 4 | how, nosh, show, shown | hows, soh |
| TOKEN | 15 | 2 | keno, keto, knot, note, token | ket, oke |
| CONTINUE | 55 | 20 | coin, cone, ennui, intone, tine, tune, unit, unto | noetic, tonne |
| EVIDENCE | 31 | 10 | deceive, device, evince, niece, vend | cedi, nevi |
| IMPROVED | 94 | 36 | dive, improv, improve, moved, prime, primed, proved, viper | pom, rive, rived |

Across the unique bank, the median rack has 21 round words. The smallest has five and the largest has 170. Input frequency, editorial membership, and accepted spellings are reproducible from the pinned inputs.

Full notices ship with the game. [ESDB notice](../../public/licenses/esdb.txt) · [Tatoeba CC0 legal code](../../public/licenses/tatoeba-cc0.txt) · [Offline attribution](../../public/licenses/word-data.txt)
