# Ship map tools (Ship GPS)

These build the phone's ship map data for the Ship GPS (brief items 19-21) from
Royal's own deck-plan SVGs. The watch gets no map data; the phone companion
turns it into short strings.

| Generated file (per ship) | What | Built by |
|---|---|---|
| `src/pkjs/data/cabins-<SHIP>.js` | every cabin, stored as runs | `extract_cabins.py` |
| `src/pkjs/data/places-<SHIP>.js` | venue spots, elevator banks, stairwells, restroom symbols | `extract_places.py` + `build_places.js` |
| `src/pkjs/data/walkways-<SHIP>.js` | walkable corridors per deck, lobby and stair nodes, restrooms | `build_walkways.py` |
| `src/pkjs/data/conflicts-<SHIP>.js` | open source conflicts, for the settings page's Map check card | `build_conflicts.js` |

Don't edit the generated files by hand: change the inputs and rebuild. The inputs
per ship are `frame-<SHIP>.json` (how Royal drew the plans),
`places-<SHIP>.overrides.json`, `walkways-<SHIP>.paths.json`,
`conflicts-<SHIP>.json` and, where there is no OCR, `labels-<SHIP>.json`.

## Mapped ships

| Code | Ship | Deck plans profile | Status |
|---|---|---|---|
| `HM` | Harmony of the Seas (length overall 362.1 m) | 2396 (sailings from May 21, 2026) | In the app; port/starboard and the open conflicts to confirm on board |
| `EX` | Explorer of the Seas (length overall 311.1 m) | 2372 (sailings Apr 23, 2026 - Apr 16, 2027) | In the app; nothing checked on board yet |

When a ship is added here, add it to every other list of GPS ships too: the
root README (Ships with Ship GPS), the settings page's Help section (`NAMES`
in `src/pkjs/shipmap.js`), and the store listing once there is one.

**Contributions welcome.** To map another Royal Caribbean ship, follow
Rebuilding below with its ship name and profile, read "Other ships" under
Things to know, and open a pull request with the generated files, its paths
and overrides files, and the tests passing. Keep downloads to one fetch per
deck: these are Royal's servers.

## Coordinates

Every spot is `{deck, a, x}` in metres:
- `a` is the distance aft of the bow;
- `x` is the distance from the centreline, negative = port.

Each SVG is drawn in its own frame. The decks are lined up on two elevator
banks, the forward and the aft one, which stack straight up the ship (Harmony:
a = 115.8 and 239.3; Explorer: 99.6 and 193.7). The banks are also the Fore /
Mid / Aft split used by the venue table. `shipframe.py` reads how from
`frame-<SHIP>.json`:

- **`single`** (Harmony): one scale on every plan, the longest plan is the
  ship's length. `bankGap` is the distance between the banks in SVG units;
  `gapDeck` is the deck whose measured gap places decks that show one bank (it
  used to depend on the order the files were listed in).
- **`per-deck`** (Explorer): Royal scales every plan to fill the drawing, so each
  deck has its own scale. The banks are found from the boxes behind the `ELEV.`
  labels; the length spans from the foremost plan end (deck 5's bow) to the
  aftmost (deck 6's stern), which sets the bank gap in metres. `oneBank` names
  the bank on plans that show only one (decks 10, 13, 14) and `matched` places a
  plan with none (deck 15) against another deck's stairs. A check: cabins and
  stairs that stack on the ship come out within about a metre of each other.

## Rebuilding

Run from the repo root. The downloads and working files (`tools/shipmap/decks/`,
`tools/shipmap/out/`) are git-ignored. The scripts that render plans use
Playwright's Chromium; set `SHIPMAP_BROWSER=msedge` (or `chrome`) to use an
installed browser instead. The commands below are Harmony's.

1. `python tools/shipmap/fetch_deck_svgs.py harmony-of-the-seas 2396 tools/shipmap/decks/HM`
   downloads every deck once. Be gentle with Royal's servers: no repeated fetches.
2. `python tools/shipmap/extract_cabins.py tools/shipmap/decks/HM HM 362.1 src/pkjs/data/cabins-HM.js`
   builds the cabins. It checks every cabin is within about 1.2 m of the plan and
   writes a `.check.json` beside the output; don't commit that file.
   Then `node tools/shipmap/apply_cabin_overrides.js` applies the hand-checked
   position fixes in `cabins-HM.overrides.json` (cabins the plan misplaces or
   leaves out, each tied to a `conflicts-HM.json` entry). Skip it and the
   fixes are lost; `shipmap-data.test.js` fails if the file isn't current.
3. `python tools/shipmap/extract_places.py tools/shipmap/decks/HM HM 362.1 tools/shipmap/out`
   reads the venue labels. They are drawn as letter shapes, so the script renders
   them in Chromium and reads them with Tesseract OCR. It writes
   `out/labels.json` and `out/review/deck-N.png` for checking by eye.
   It needs `playwright`, `opencv-python`, `pytesseract` and the `tesseract`
   binary. Without Tesseract, read the labels by eye into
   `labels-<SHIP>.json` (`{"decks": {"5": [[a, x, "TEXT"], ...]}}`) and pass it
   as a fifth argument; positions are still measured from the plan.
4. `node tools/shipmap/build_places.js tools/shipmap/out/labels.json tools/shipmap/places-HM.overrides.json src/pkjs/data/places-HM.js`
   matches the labels to the venue table (names and aliases). It prints any
   label it couldn't match and any venue with no spot; for Harmony the overrides'
   `add` list places those from Royal's app plan (see below), leaving 2 (shown as
   `Spot approximate`). `places-HM.overrides.json` holds the hand-checked fixes:
   `rename` (a plan label to a venue), `split`, `add`, and `drop` (pre-refit labels
   of rooms that are gone, each with its reason).
5. `sh tools/shipmap/build.sh HM 362.1` builds the walkway graph from
   `walkways-HM.paths.json` (hand-drawn walkable paths, read from the plans).
   `PYTHON` picks the interpreter. It keeps the restroom symbols in
   `out/symbols-<SHIP>.json`: delete that after new plans or a frame change.
   - It attaches every elevator lobby door and stairwell to the graph.
   - It finds the restroom symbols (men's and women's symbols a few metres apart
     count as one restroom: 28 symbols, 23 restrooms). The one in the deck 14
     kids' area is tagged `kids`.
   - It prints a report and writes review images (`out/review-HM/deck-N.png`: blue
     corridors, magenta where the sides meet, dashed orange uncertain links).

Then run `node tools/shipmap/build_conflicts.js` and the tests
(`node test/pkjs/shipmap-data.test.js`, `cabins`, `shipmap`, `venues`, `voice`,
`textfit`).

Explorer:

```
python tools/shipmap/fetch_deck_svgs.py explorer-of-the-seas 2372 tools/shipmap/decks/EX
python tools/shipmap/extract_cabins.py tools/shipmap/decks/EX EX 311.1 src/pkjs/data/cabins-EX.js
python tools/shipmap/extract_places.py tools/shipmap/decks/EX EX 311.1 tools/shipmap/out/EX tools/shipmap/labels-EX.json
node tools/shipmap/build_places.js tools/shipmap/out/EX/labels.json tools/shipmap/places-EX.overrides.json src/pkjs/data/places-EX.js
sh tools/shipmap/build.sh EX 311.1
node tools/shipmap/build_conflicts.js
```

## Things to know (Explorer)

- **Nothing is checked on board yet**: port and starboard, and every open entry
  in `conflicts-EX.json`.
- **Two elevator banks.** The plans draw a forward and an aft lobby only. Deck 10
  shows just the aft one; decks 13 and 14 show one lobby, taken to be the aft one.
- **Labels** were read by eye (`labels-EX.json`), with positions measured by the
  tool.
- **Corridors** aren't drawn. Cabin corridors are placed in the gaps between the
  cabin rows, with a third one in the end blocks of decks 6-8.
- **Uncertain links**: 34 walkway edges, mostly doors the plans don't draw. Studio
  B and the teen disco are routed to from the nearest certain path; the bow
  observation deck is only reachable through an assumed door, so its routes say
  they're unsure.
- **Cabin numbers**: deck 10 is numbered 12xx-16xx and the deck 12 suites 18xx.
- **Venue names** follow the plans. Likely schedule names are aliases in
  `venues.js`, and Royal's schedule venue codes for Explorer aren't known: after
  the first real schedule, add them and any missed names.
- **A new profile** (2484, from Apr 21, 2027) covers later sailings: compare it
  before using it for them.

## Things to know (Harmony)

- **Port and starboard** are read from the plans as top views and have not been
  checked on board. Until they are, routes say "Cross the ship" and never name a
  side. On the first sailing with a map, the settings page's Help > Port and
  starboard card can flip the whole ship or single decks and mark the sides
  checked. Afterwards, fix the map itself: flip the sign in `X()` in the
  extractors and rebuild.
- **Uncertain links.** 58 walkway edges are marked `'?'`: doors and walkways the
  plans don't show clearly. Each has a reason in `walkways-HM.paths.json`. Routes
  should use them only when nothing certain connects, and say so.
- **Where the sides connect.** On decks 7, 9-12 and 14 the middle is open between
  the elevator banks (Central Park) and aft of the aft bank (above the
  Boardwalk), so port and starboard only meet at the lobbies and in the forward
  cabin block. Deck 8 (the park floor) and deck 6 (the Boardwalk) can be
  crossed.
- **Venue spots** are label centres, the middle of each room, not its door. For
  big rooms the door can be 10-15 m away. That's fine for distances that are
  approximate anyway.
- **Restrooms.** Use the ones in `walkways-HM.js`. The `restrooms` list in
  `places-HM.js` is the raw symbol read: it misses two (deck 5 aft port, deck 16
  aft) and counts pairs twice.
- **Single-deck stairs** (theatre and pod stairs) are listed as the plans draw
  them; they don't connect decks.
- **Royal app plan (2026-09-26).** Screenshots of the deck plans in Royal's
  Android app (decks 2, 5, 6, 8, 14, 15; bow at the top) name rooms the SVGs
  leave blank. They are schematic, so their spots were scaled onto the SVG frame
  by the venues both show: about 5 m out, up to ~15 m on decks 6 and 14. They
  agree with the data's orientation: bow at a = 0, port (1xx-3xx cabins) at
  negative x, as a top view. Still to check on board.
  - Medical Center (deck 2, about a = 216.5, x = -10.5, port side just forward
    of the aft elevators) stays approximate: deck 2 has no walkways yet.
  - Where the app differs from the SVGs, and the guesses made to place
    rooms, are listed in `conflicts-HM.json` (see Conflicts below).
- **Refits** change the plans: rebuild from the new profile.

## Conflicts

`conflicts-<SHIP>.json` lists every place where the sources disagree (the SVG
scrape, the Royal app screenshots, other web pages, any later scrape), plus
guesses made to fill gaps. Each entry says what each source shows, which value the data uses now, and
the question to answer on board.

- **Every new scrape** (a new SVG profile, more app screenshots, another ship
  source) is compared with the data. Each difference becomes an entry here;
  the data isn't changed to match the new source until it's confirmed.
- **Settled only in person.** The owner checks the open entries during the
  sailing on the settings page's Me > Map check card (brief, "Map check"),
  and copies the notes afterwards. When an entry is confirmed, set `status` to
  `confirmed` with `truth`, fix the overrides or the venue table, and rebuild.
- **`likely`** is the one exception: when the schedule, post-refit reports and
  Royal's app all agree against a stale plan label (the 2026 refit left several
  on profile 2396), the data follows them, the entry records what changed in
  `now`, and it leaves the Map check card. Anything seen on board still wins:
  reopen or confirm it. App-only disagreements stay `open`, even when `using`
  is `app`.
- **`how` and `whole`** (a ship with no Royal app plan to compare, like EX):
  `how` is what to do on board, in a sentence or two, ending with what *Map
  right* means; the card shows it first as "How to check". The test requires it
  for every open entry of such a ship. `whole: true` marks an entry about the
  whole ship, not one deck or venue. The card asks "Is the map right?" with
  Map right / Map wrong / Not checked; the saved answers stay `website right` /
  `neither` / `not checked`, so Map right = `website right`, Map wrong =
  `neither` in a notes export.
- **The Android app shows the same open entries** as Settings > Map check for any ship with a bundled
  `conflicts-<SHIP>.js`; a new ship gets its checklist there by getting a conflicts file and running the build below.
- **After any change here**, run `node tools/shipmap/build_conflicts.js`: it
  bundles the open entries into `src/pkjs/data/conflicts-<SHIP>.js` for the card
  (the data test fails until it's up to date).
- `node test/pkjs/shipmap-data.test.js` checks the file: ids, statuses, and
  that every venue named is in the venue table.
- **Other ships:** fetch that ship's SVGs, write its `frame-<SHIP>.json` (see
  Coordinates: check whether every plan has the same scale), add overrides, draw
  a new paths file, and add the ship to `SHIPS` in `venues.js` and
  `build_conflicts.js`, the data maps in `cabins.js` and `shipmap.js`, the voice
  tools and the tests.

### Cloud rebuild of places without the SVGs
`node tools/shipmap/places_to_labels.js src/pkjs/data/places-<SHIP>.js out/labels.json` seeds the label file `build_places.js`
reads from an existing places file (byte-identical output when the overrides are unchanged), so Royal app fixes in
`places-<SHIP>.overrides.json` (`add`, `drop`, `rename`, `lobbies` for an elevator bank the plan doesn't draw) can be applied
where the SVGs aren't (a cloud session). Seed from the committed places file *before* the overrides change, then run
`build_places.js` and `build_walkways.py` (with a symbols file rebuilt from the walkways file's restroom rows, or the PC's). A rebuild from the SVGs gives the same result.
