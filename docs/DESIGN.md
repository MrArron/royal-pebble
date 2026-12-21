# Royal Pebble — Design

How the watch app, the phone settings page and the Android app's Cruise
screens look and behave, as built in 1.6.24. One section per screen or feature. Designs that are approved but not
built are only in §13. The data behind the screens is in `DATA_FORMAT.md`
(the bundle) and `WATCH_PROTOCOL.md` (phone ↔ watch bytes); scope and
decisions are in `PROJECT_BRIEF.md`.

When this file and a mockup differ, this file wins. When this file and the
code differ, the code is right and this file needs a fix.

## Contents

1. Basics
2. Colors
3. Top bar
4. Home
5. Morning summary and tomorrow card
6. Today list
7. Event details
8. Alerts
9. My info
10. Ship directory and Ship GPS
11. Voice (Ask)
12. Settings page
13. Not built yet
14. Mockups
15. Pebble Round 2 (gabbro)

---

## 1. Basics

- **Watch:** Pebble Time 2, 200×228, 64-color palette (every color here is in
  it). System fonts only: Gothic 14/18/24/28 bold for text, Bitham 42 bold for
  the big countdowns. There are no bitmaps or custom fonts.
- **Mockups** are drawn at 2× (400×456 watch, 390×844 phone) with Roboto
  Condensed standing in for Gothic: 48 px ≈ Gothic 24 bold, 34 px ≈ Gothic 18
  bold, 26-30 px ≈ Gothic 14 bold. Check wide lines in the emulator, not the
  mockup.
- **Muted** text is `#555555` (light) / `#AAAAAA` (dark).
- **Drawn glyphs.** The system fonts can't be trusted with ↑ ↓ → ★ ✓ `!`, so
  the watch draws them: ↑/↓ at the digit cap height of the font beside them
  (about 10 px next to Gothic 14, 12 px next to Gothic 18), 1 px before the
  number; → centered on the lowercase letters with 2 px each side.
- **The phone does the thinking.** Venue lookups, distances, routes, clashes
  for the settings page, last-chance tags and every voice answer are worked
  out on the phone; the watch formats numbers and draws strings it's sent. The
  watch has no ship knowledge, so other ships need no watch change.
- **Wording rules.** Never show "unknown": leave a line out when its value is
  missing. Distances carry no `~`; the Help screen says once that every
  distance is approximate (owner, 2026-09-26). Times follow the watch's
  12/24-hour setting (`1:00p` in 12-hour style).
- **Lists scroll** with Up/Down. A page that doesn't fit (details, reminders,
  place pages, routes, Ask) shows a thin scroll bar on the right edge, beside
  Up and Down: track `divider` 1 px at x 195 from 6 px under the top bar to
  6 px above the bottom, thumb `muted` 3 px with rounded ends, its length the
  share of the page in view (at least 12 px). It replaced the content
  triangles in 1.6.6 (G6a; mockup `round/PT2Event`); the Round 2 shows an arc
  instead (§15).
- **The cursor** on lists (Today, the directory, My info's rows) is a rounded
  pill in `cursor_bg`, 8 px radius, inset 4 px from each side, with the row's
  text where it was (since 1.6.6, G6a; mockups `round/PT2Today`,
  `PT2Directory`, `PT2MyInfo`). It replaced the full-width bar. The pill
  jumps to the new row while the list scrolls smoothly: rows draw it by the
  selected index, not the firmware's highlight, whose selection animation
  overshoots 10 px into the next row (1.6.9, #97).

## 2. Colors

### Watch theme tokens

| Token | Light | Dark |
|---|---|---|
| background | `#FFFFFF` | `#000000` |
| text | `#000000` | `#FFFFFF` |
| muted text | `#555555` | `#AAAAAA` |
| divider | `#AAAAAA` | `#555555` |
| port accent (countdown label, warnings to act on) | `#AA5500` | `#FFAA00` |
| sea accent (NEXT, star, ✓, hints, route glyphs) | `#0055AA` | `#00AAFF` |
| list cursor background / text | `#0055AA` / `#FFFFFF` | `#00AAFF` / `#000000` |
| NOW label | `#005555` | `#55FFAA` |
| sea pale (time-ashore bar: excursion still ahead) | `#55AAFF` | `#0055AA` |
| warning red (bar: warning window passed) | `#AA0000` | `#FF5555` |
| warning red pale (bar: warning window still ahead) | `#FF5555` | `#AA0000` |
| warning sign (beside the countdown) | `#FF0000` | `#FF0000` |

### Top bar bands (same in both themes)

| Context | Band | Right label |
|---|---|---|
| Port day | `#005555` | `#AAFFFF` |
| Sea day, Today list | `#000055` | `#AAFFFF` |
| My info, directory, Ask, schedule change | `#555555` | `#FFFFFF` |

### Settings page palette

Material 3 Expressive look, hand-built CSS (no component library, works
offline), Roboto Flex with a system-font fallback. Light scheme only. Teal to
match the port band:

| Role | Color |
|---|---|
| primary / on-primary | `#006A6A` / `#FFFFFF` |
| primary container / on (done, confirmed: `✓ Reserved`) | `#9CF1F0` / `#002020` |
| secondary container / on | `#CCE8E7` / `#051F1F` |
| tertiary container / on (personal entries) | `#D3E4FF` / `#001C38` |
| warning container / on (edited, pending, needs action) | `#FFDDB5` / `#2A1700` |
| surface / container low / container / container high | `#F4FBFA` / `#EFF5F4` / `#E9EFEE` / `#E3E9E9` |
| on-surface / on-surface variant / outline (needs checking) | `#161D1D` / `#3F4948` / `#6F7979` |

Shapes: cards 28 px radius, pill buttons, 12 px text fields, connected
segmented buttons, 36 px filter chips.

## 3. Top bar

One line, 22 px, on every screen (alerts and schedule changes included):

- **Left:** the screen's name. Home shows the port or `At Sea`; alerts say
  `Reminder`, `All aboard` or `To reserve`; others say `Today`, `My Info`,
  `Event`, `Place`, `Route`, `Ask`, `Schedule`.
- **Center:** the current ship time, Gothic 14 bold, white, updated each
  minute. It's in the same place on every screen.
- **Right:** a small-caps context label (`DOCKED`, `AT SEA`, `on board`,
  `↓3 decks`). Dropped when it doesn't fit or repeats the name; the time
  always wins.

## 4. Home

The app opens on Home (or the morning summary, §5). Up = My info, Down =
Today, Select = route to the next event, Hold Select = Ask by voice (§11),
Hold Down = `On board?` while it's offered (§4.4), Hold Up = next demo
variant (demo data only), Back = exit.

### 4.1 NEXT card (sea days, and port days once on board or after all-aboard)

```
★ NEXT · IN 20 MIN             sea accent
Name That Tune Trivia          Gothic 24 bold, wraps
12:00p · On Air                Gothic 18 bold, muted
Deck 4 Aft · ↓2      Route ›   Gothic 14 bold, muted; Route › in sea accent
1 clash                        Gothic 14 bold, port accent (only if any)
Last chance                    Gothic 14 bold, port accent (when tagged)
──────────
1:00p Adults Only Trivia       next two items, Gothic 18 bold
Studio B · 4 Mid               Gothic 14 bold, muted
```

- The card is the next starred event or personal entry. With nothing starred
  ahead: Royal's featured events (`FEATURED`, when the featured switch is
  on), else `Nothing starred today`.
- The next items are upcoming starred items first, topped up with the next
  events, in time order. Items read `Last chance · Venue · 4 Mid` when
  tagged and `Only show · Studio B · 4 Mid · ✓ Reserved` when reserved (the
  venue gives way with an ellipsis).
- A starred event that needs a reservation and isn't reserved gets a
  `Not reserved` line (port accent) under the deck line.
- Short forms: `Deck 6 Aft · your deck` on the cabin deck; `Venue · Ashore`
  for ashore venues.
- **Select** opens the Route screen to the card's event (or the featured one,
  or one on now), starting where you'll be before it (§10.4) and ending with
  the event's time and title instead of the summary. `Route ›` shows only
  when the venue is on board (a deck, not Ashore).

### 4.2 Port day: all-aboard countdown

Shown on embark and port days until all-aboard (or the day's `depart`, if
that comes first), unless the user said they're on board (§4.4).

```
[CocoCay       10:05a       DOCKED]
ALL ABOARD IN                  Gothic 18 bold, port accent
6:25  ⚠                        Bitham 42 bold; warning sign in the window
4:30p ship · 4:30p local       Gothic 18, muted
[====|=======--------------##] time-ashore bar, 184 × 8 px
7:00a                  4:30p   Gothic 14 bold, muted
Excursion back 11:30a          Gothic 14 bold, sea accent
1 clash                        (only if any)
Hold Down: I'm on board        Gothic 14 bold, sea accent
```

- **Time-ashore bar** from the day's arrival (or 04:00 without one) to
  all-aboard, rounded ends, a 2 × 12 px now tick in the text color. Colors
  change at now (the owner's idea: on a small screen the color change shows
  now better than the tick alone):

| Part | Passed (left of now) | Still ahead |
|---|---|---|
| Plain time | port accent | divider |
| Booked excursion (`time`-`end`) | sea accent | sea pale |
| Warning window (last *warning period* minutes) | warning red | warning red pale |

  The warning window is drawn over the excursion where they overlap.
- `Excursion back 11:30a` shows while the day's first booked excursion's end
  is ahead.
- **Warning sign:** inside the warning window, a red triangle with a black
  `!`, about 31 × 28 px, 8 px right of the digits.
- The bar replaced the next-items list on this layout (owner, 2026-09-26);
  Today is one press away. Tender days look the same as other port days; the
  difference is the longer warning period (§12.3).
- Without an all-aboard time there's no countdown: Home shows the NEXT card.

### 4.3 Embark day: terminal arrival

From 04:00 until the arrival time, when the booking has one (`mine.arrival`):

```
TERMINAL ARRIVAL               Gothic 18 bold, port accent
11:30a                         Bitham 42 bold
in 2 h 18 min                  Gothic 18, muted
Hold Down: I'm on board
──────────
All aboard 3:30p               Gothic 18 bold
Sails 4:00p                    Gothic 14 bold, muted (left out without depart)
```

At the arrival time Home switches to the all-aboard countdown. When Royal's
arrival is text rather than a time, the card shows the text (Gothic 24 bold,
cut with an ellipsis) without `in …` until on board or all-aboard.

### 4.4 I'm on board

On embark and port days with an all-aboard time, the user can end the day's
countdown:

- **By button** (1.6.12; Hold Select was this before it became voice): Hold
  Down on Home opens the `On board?` screen, phone or not:
  `On board?` (Gothic 24 bold), `Ends today's countdown`, `All-aboard alerts
  off.` / `Undo in My info.`, with edge labels `Hold: yes` beside Down (sea
  accent pill) and `Not yet` beside Back. Hold Down confirms (a fresh press:
  the hold that opened it doesn't count); Back cancels; no timeout.
- **By voice** (1.5.4): Hold Select opens Ask; say `I'm on board` (or `I'm
  ashore` to undo). With the phone away Ask shows its no-phone card.
- **Then:** a short buzz and a 2 s `✓ On board` screen; Home shows the NEXT
  card with the port band and the right label `on board`; the day's
  all-aboard alerts are cancelled. Reminders, Today, directory and routes
  don't change.
- **Undo:** My info's first row reads `ON BOARD` / `Since 2:40p` / `Select:
  back ashore`. Select clears it and re-arms alerts still ahead.
- Kept on the watch with the day, cleared at 04:00. The usage log records set
  and undo times. Not offered on sea or debark days.

### 4.5 Days to sail (before the cruise)

```
SAILS IN                       small caps, muted
78                             Bitham 42 bold
days                           Gothic 18 bold
Sat Mar 6 · Port Canaveral     Gothic 18 bold, muted
Harmony of the Seas            Gothic 14 bold, muted
──────────
★ 3 starred so far             Gothic 14 bold (or `Nothing starred yet`)
```

The watch counts the days from the sail date, so it stays right without the
phone. In the last 3 days it adds `Sync before you leave` / `Works offline
after a full sync` with the last sync date; the day before it reads
`Tomorrow`, and from midnight to 04:00 on sail day `Today`. After the cruise:
`CRUISE ENDED`. With no cruise downloaded in the Android app while it serves the
watch (1.6.22): `No cruise today` over `NO CRUISE YET`, and My info's clock
note reads `No cruise downloaded in the app` (PebbleKit JS shows the demo
instead).

### 4.6 Button hints

On the first 3 user opens (not alerts or installs), and again after an update
adds a button, Home fades to gray under white-outlined labels pointing at each
button: `My info` (Up), `Today` (Down; `Today · Hold: on board` while on
board is offered), `Route to next` (Select, only when there's an event to
route to), `Exit` (Back). Hints version 3 (1.6.12) shows them again for the
move of on board to Hold Down. They show once Home has its data
(after the morning summary). Up, Select and Down only dismiss them; Back
exits. The open count and a hints version are kept on the watch. Help's
**Always show button hints** switch shows them on every open.

## 5. Morning summary and tomorrow card

Replaces Home on the first user open of the watch day (after 04:00). Opens by
an alert or the silent sync don't count. Any button goes on to Home; Up and
Down go on to My info and Today. My info's first row (`Today's summary` /
`Tomorrow's summary`) reopens it. Everything on it is stored with the day.

```
[St. Thomas     9:12a     DOCKED]
DAY 4 · PORT DAY               small caps, muted
St. Thomas                     Gothic 24 bold
Docked 7:30a - 5:30p           Gothic 18 bold (ship time)
Port time +1 h                 muted, only when the offset isn't 0
All aboard 5:00p               Gothic 18 bold, port accent
──────────
★ 4 starred today              Gothic 18 bold
First 10:00a Zumba             Gothic 14 bold, muted
1 clash                        Gothic 14 bold, port accent (only if any)
```

- **Sea day:** `DAY 2 · SEA DAY`, `At sea`, no docked or all-aboard lines;
  room for the first two starred items.
- **Embark:** `DAY 1 · EMBARK`, the port, `Terminal arrival 11:30a` (when the
  booking has a time), `Sails 4:00p`, `All aboard 3:30p`.
- **Debark:** `LAST DAY · DEBARK`, the port, `Arrive 6:00a`.
- **Nothing starred:** `Nothing starred yet`, plus `6 featured today` when
  the featured switch is on.
- **Tomorrow card:** on the first open after 20:00 (and from the My info row
  until 04:00), the same card for the next day, labelled `TOMORROW · DAY 5 ·
  PORT DAY` with top bar `Tomorrow`. It adds `Last chance: Hairspray` when
  tomorrow has a final performance and `2 to reserve` (port accent) under
  the `First` line.

## 6. Today list

```
[Today        12:40p        AT SEA]
12:00p  Name That Tune Trivia   ★ !
        On Air · 4 Aft
        Adults Only Trivia
        Studio B · 4 Mid
NOW     Pool Games
        ends 12:45
```

- Rows are a time column plus title and venue line. Events with the same
  start are grouped: the time on the group's first row and on the selected
  row (in the cursor text color on the pill), dividers only between groups,
  so a block of more than five events keeps its time in view (1.6.11, the
  Round 2 way). In-progress events show `NOW` and `ends 11:45`.
- Finished events drop off at their end, or 30 minutes after the start when
  there's no length.
- ★ on starred rows; a drawn port-accent `!` after the star on clashing rows
  (§7.4). The cursor is independent of starring.
- Tags lead the venue line: `Last chance · Royal Theater`. Booked orders read
  `Meet 8:45a · ✓ Booked`.
- **Select** opens event details. **Hold Select** on an unstarred event stars
  it at once (short buzz; a double buzz and a 3 s toast `Clashes with` /
  `1:00p Trivia` when it clashes). On a starred event it opens **Remove
  star?**: the title and `9:00p · On Air`, edge labels `Hold: remove` beside
  Down (port accent pill) and `Keep` beside Back. Hold Down removes; Back
  keeps. Booked orders' stars are locked (§7.7).

## 7. Event details

### 7.1 Layout

Top bar `Event` (or `Excursion` / `Booking`) in the day's band color. The page
scrolls.

```
Late Night Comedy              Gothic 24 bold, wraps
Comedy Live                    Gothic 18 bold, muted (venue)
Deck 4 · Fore                  Gothic 18 bold
↓5 decks from cabin            Gothic 14 bold, muted
10:00p - 11:00p · 1 h          Gothic 18 bold (`Any time today` if untimed)
Arrive by 9:45p                Gothic 18 bold
Ages 18+                       Gothic 18 bold, port accent
Bring SeaPass · Sign up at venue   Gothic 14 bold, muted, wraps
Clashes with 10:00p Trivia     Gothic 14 bold, port accent (+1 more)
Not reserved yet               Gothic 18 bold, port accent
Last chance                    port accent
──────────
★ Starred                      sea accent (or `Hold Select to star`, muted)
Select: mark reserved          Gothic 14 bold, muted
```

Every line after the time is left out when its value is missing.

### 7.2 Where a venue is

The phone looks the venue up in its venue table (by Royal's location code,
then name and aliases) and sends deck, deck range, position, Ashore and decks
from the cabin as numbers.

- `Deck 4 · Mid`; no position for full-length venues (Royal Promenade).
- `↓2 decks from cabin` / `On your cabin deck`; left out without a cabin deck
  (the digits of the Me tab's Deck).
- **Ashore:** the deck line reads `Ashore` (port accent), no relative line.
- **Not in the table:** no deck lines at all.
- **Several entrance decks** (Royal Theater 3-5, AquaTheater 5-6, Dazzles
  8-9): the entrance nearest the reference deck (cabin, or the previous venue
  for "From"; ties go lower). With no reference: `Decks 3-5 · Fore`. The Main
  Dining Room is the exception: each floor is its own venue, never redirected.
- Short forms: Home `Deck 4 Aft · ↓2`, list items `Studio B · 4 Mid`.
- Alerts use the table's short names (`Main Dining 5`, `Playmakers`) and cut
  the rest at 17 bytes; everything else uses full names.

### 7.3 Reserved

For starred events that need a reservation:

- Not reserved: `Not reserved yet` (port accent) and the hint `Select: mark
  reserved`. Reserved: a drawn ✓ `Reserved` (sea accent) and `Select: not
  reserved`. Short Select toggles it with a short buzz.
- Unstarred events keep `Reservation needed` (port accent). Unstarring keeps
  the mark, so starring again restores it.
- The mark travels with the stars (`R|` + star key) through the watch's star
  queue; the latest change wins and a rescheduled star takes it along.
- Royal flags no free activity as reservation-required; reservable shows come
  as `ENTERTAINMENT` products and stay in the lists like any event.

### 7.4 Clashes

Two starred events or personal entries whose times overlap (no length = 30
minutes; back-to-back isn't a clash; finished items don't count). The watch
works them out itself from today's events, since stars change with the phone
away; not across the 04:00 boundary. The watch's `1 clash` counts pairs; the
settings page's `Clashes · N` counts items. It's a warning, never a block.

### 7.5 Last chance and Only show

The final performance of a featured show in the cruise (matched by title
across all days) is tagged `Last chance`; a featured show with one performance
`Only show`. The phone sets the flags (bits 16 and 32); personal entries,
unfeatured events, paid classes and announcements (Royal's `Announcements`
subcategory, such as Junior Cruisers Curfew; since 1.6.14) never get them.
Announcements stay featured otherwise (tomorrow card, Home's FEATURED pick).
Shown on Today rows, details, Home, the tomorrow card and, on the settings
page, as a filled tag that is the first item of the event's details line
(§12.5, since 1.6.15).

### 7.6 Ages, arrive-early and what-to-bring tags

From Royal's products listing (`DATA_FORMAT.md`, Event details), sent as four
bytes per event (`WATCH_PROTOCOL.md`, Packed events):

- **Ages:** `Ages 18+` (minimum only), `Ages 17 & under` (maximum only),
  `Ages 13-17` (both). Port accent: it's a condition on joining.
- **Arrive by:** start minus `early`. Ashore (a picked excursion) it reads
  `Meet 9:00a`.
- **Tags:** one line, joined with ` · `, in bit order. The texts are fixed on
  the watch; the phone matches them from Royal's note ids first, keywords
  second (Royal's ids are inconsistent):

| Bit | Watch text | Matches |
|---|---|---|
| 1 | Bring SeaPass | `kbyg/general/seapass`, `kbyg/seapass` |
| 2 | Weather permitting | `kbyg/general/WEATHER` |
| 4 | Sign up at venue | sign-up / signups ids |
| 8 | Waiver needed | `legal/waiver`, `kbyg/signedwaiver`, `WARNDISCLAIM`, `isWaiverRequired` |
| 16 | Athletic shoes | sneakers, athletic, closed-toe, no Crocs |
| 32 | Swimwear or active wear | `attire/bathing`, `Activeattire`, dry clothes |
| 64 | Limited spots, come early | limited spots or seating, first-come, early arrival with no number (left out when `Arrive by` shows) |
| 128 | Meeting spot on phone | a short description with "(Meet …)" |

Lists and Home don't show ages or tags; details is one press away.

### 7.7 Booked orders and picked excursions

- **Booked orders** (timed orders from a login download: shore excursions
  `Excursion`, others `Booking`): starred, reserved and **booked**, placed at
  the day's port as Ashore (no deck lines, routes or "From"). Details add
  `Meet 8:45a · 2 guests` and `✓ Booked` (sea accent). The star is locked:
  Hold Select and Select do nothing and the hint reads `From your booking`.
  They count as starred in summaries and clashes, but never in "to reserve",
  and get no tags.
- **Picked excursions** (chosen on the settings page, §12.5): an ordinary
  starred, reserved event at the day's port, Ashore, with `Meet 9:00a`; the
  user can unstar it. Sea-day "excursions" (ship tours, venue "Cruising")
  aren't Ashore and read `Arrive by`. All-day rentals show at their listed
  time with no end.
- A picked excursion that's also in the login data shows once, as booked.
- **Booked shows and classes** (a non-excursion order whose title, date and
  time match a schedule event; since 1.6.26 titles match ignoring case,
  punctuation, spacing and ® ™ ©, `slice.js titleKey`, e.g. a theater reservation): that event, at its
  venue with deck lines, routes and "From", starred and booked (locked star,
  `✓ Booked`, never "to reserve"), never filtered out. The order isn't sent
  separately. On the settings page it's under FROM YOUR BOOKING with its venue
  instead of `Ashore`. Orders the schedule doesn't list stay booked orders,
  Ashore.
- **Dining reservations** (a `pt_dining` order with a date and time: a specialty
  dining package's reservations or a booking; 1.7.0): at the ship, not Ashore.
  The title is the meal by start time (`Breakfast` before 10:30, `Lunch` before
  16:00, else `Dinner`), the venue is Royal's name for it (`Samba Grill`), and
  the deck lines, routes and "From" come from the ship map (an alias finds
  `Samba Grill` at the Solarium Bistro). Starred and booked like a booked show,
  with an alert and directions before it. The same reservation listed twice is
  one. On the settings page: `Dinner at Samba Grill`.

## 8. Alerts

Alerts open the app by themselves and work with the phone away. The phone
plans up to 24 alarms; the watch keeps 7 of its 8 wakeup slots for the next
alert minutes (alerts in the same minute share one, shown with `+ N more`)
and the 8th for the morning sync (§8.5). Select goes Home, Back closes.

### 8.1 Reminder

`reminder_lead` (5/15/30 min, Me tab) before a starred event or personal
entry, or before its arrive-by or meeting time when it has one (`ARRIVE IN 15
MIN`, `MEET IN 15 MIN`; otherwise `IN 10 MIN`, sea accent). Under the
countdown it draws the event's details body (§7.1) without the star line or
Select hints, and scrolls:

```
IN 10 MIN                      sea accent
Title
Studio B                       muted
Deck 4 · Mid
──────────
From Royal Theater:            Gothic 14 bold, muted
↓1 deck · Fore → Mid           Gothic 18 bold
──────────
1:00p - 2:00p · 1 h
Not reserved yet / ✓ Reserved
```

- **"From" directions** replace the `↓2 decks from cabin` line when the
  previous starred event or personal entry ends less than 15 minutes before
  this one starts, or overlaps it (§10.4). The one that started last wins.
  Wording: `↑10 decks · Fore → Mid`, `Same deck · Fore → Mid`, one position
  when both match or one is unknown, `Same venue`, or `Same area · Deck 5`
  (neighborhood, deck and position all match). The pair of entrances nearest
  each other is used. No "From" when either venue is Ashore or not in the
  table.
- Booked orders: no "From" block. When the event isn't in the watch's day
  data (tomorrow's), the card falls back to the alarm's own fields (title 31
  bytes, venue 17, `Arrive by` from its `early` byte).

### 8.2 All-aboard

Alerts at the day's **warning period** (30/60/90/120 min, Days tab; 30 by
default, 60 at tender ports), then 30 and 15 minutes before all-aboard,
without duplicates. Top bar `All aboard`. Cancelled by I'm on board (§4.4).

Since 1.6.6 (G6a; mockup `round/PT2AlertAllAboard`) an alert for today's
all-aboard time, while it's still ahead, shows Home's countdown (§4.2):
`ALL ABOARD IN`, the count with the warning sign in the warning window, the
ship and local times, then the time-ashore bar with its end times and
`Excursion back 4:30p` while one is out. No on-board hint or clash line
(Select opens Home). Any other all-aboard alert keeps the text layout:
`ALL ABOARD IN 15 MIN` large (Gothic 28, port accent), the port, the time.

### 8.3 To reserve (evening)

At the Me tab's time (6-10 pm on the hour, default 8 pm, ship time) when
tomorrow (the next watch day) has starred events that need a reservation and
aren't reserved: top bar `To reserve`, `TOMORROW` (sea accent), then each as
`7:00p Hairspray` over its venue, untimed first, as many as fit (3-4), then
`+ 3 more` (port accent). It buzzes like a reminder. No alert when nothing is left; booked sessions never
appear. A reminder in the same minute takes the screen instead.

### 8.4 Schedule change

After a re-sync moved or cancelled starred events (a star follows its Royal
product id, else its title): gray band, top bar `Schedule`, `MOVED` /
`CANCELLED` / `CHECK TIMES`, the title, `Now 9:30p · Studio B` (bold), `Was
8:00p` (muted), and `1 of 3 · Down for next`. The settings page shows the same
in **Changed since your last sync** (§12.2).

**Booking notices, since 1.6.20** (sent by the optional Android companion app's
price and check-in checks, `docs/WATCH_PROTOCOL.md` Booking notices): the same
screen and buzz, top bar `Booking`, then `PRICE DROP` / `CHECK-IN OPEN` /
`CHECKED IN` / `PAYMENT DUE`, the title (the add-on or the sailing) and two
lines the phone wrote: bold `Save $20.00` over muted `Was $109 now $89`;
`2 of 3 guests to go` / `Check in on Royal app`; `All guests checked in` /
`Boarding 11:30a-12:00p`; `$1,235 due Dec 20` / `In 5 days`. Since 1.6.30,
`SCHEDULE UP` (kind 8): the sailing, `412 events, 380 free` / `45 to reserve`
(the "schedule is up" alert, §12). They mix with
schedule notices in one `1 of N` run, the top bar following each one.

### 8.5 Silent morning sync

A wakeup at about 04:30 ship time (moved 5 minutes at a time, up to 04:55,
around alerts and other apps) opens the app with no buzz. The phone sends the
new day's slice as on any open; the app closes 5 s after it arrives, or after
60 s without one (`timed out` / `phone unreachable` in the usage log). It
stays open when a notice arrived or the user left Home. It's set for embark
day (from the evening before) through debark day, re-set by every schedule
change, and stops after 7 days without the phone. It doesn't use up the
morning summary.

### 8.6 Test alerts

Me tab switch: a test reminder, a test all-aboard alert and a test to-reserve
alert with two events arrive a couple of minutes later. It turns itself off
after an hour.

## 9. My info

Top bar `My Info` in the gray band. Rows, top to bottom:

1. `ON BOARD` undo row, while on board (§4.4).
2. `Today's summary` / `Tomorrow's summary` (§5).
3. The stateroom card: a `port_accent` rounded card (inset 4 px, 8 px
   radius; Windsor Tan in light, Chrome Yellow in dark) with `STATEROOM`, the
   number in Gothic 28 bold and `Deck 9 · Aft stairs` in white (light) or
   black (dark), as on the `On board?` labels (since 1.6.6, G6a; mockup
   `round/PT2MyInfo`). It was the cursor's blue until 1.6.13, which made it
   look selected next to the summary pill (owner, 2026-10-04).
4. `MUSTER STATION`, `DINING ROOM` (`Not set` when empty), `SHIP CLOCK`
   note, `LAST SYNC` (`4:31a today`).
5. `Ship directory` (§10.1).

Up/Down pick a row (the undo row, the summary, Ship directory); Select opens
it. The page opens at the top (stateroom card). With nothing else selectable,
Down scrolls to the Ship directory button and Up scrolls back (1.6.36; before,
the page opened already scrolled and Up did nothing). The summary and Ship directory rows are plain Gothic 18 bold text, on the
cursor's pill when selected.

## 10. Ship directory and Ship GPS

The directory works on any ship with a venue table. The Ship GPS (distances,
restrooms, routes) needs a ship map, measured from Royal's deck plans
(`tools/shipmap/`); Harmony and Explorer are the mapped ships. The phone builds every
page and sends one at a time, so this needs the phone nearby; without it:
`Connect your phone` / `Select tries again`.

### 10.1 Directory

- Level 1: `Browse by area`, then one row per deck: `Deck 5` over the two
  areas with the most places and the count (`Promenade · Boardwalk · 28`), or
  `1 place`. The cabin deck reads `your deck`. Ashore last.
- A deck page groups by `FORE` / `MID` / `AFT`, then `FULL LENGTH`. The top
  bar's right label is `↓3 decks` (or `your deck`). Elevator banks are muted
  rows in their group.
- An area page groups by deck and position (`DECK 8 · MID`); a multi-deck
  venue shows once, under the entrance nearest the cabin. Top bar `Area`, the
  name as a Gothic 24 bold heading. Areas end with `Elevators` before Ashore.
- Restrooms are not directory places (26 would clutter every deck).

### 10.2 Place page

```
Royal Theater                  Gothic 24 bold, wraps
Deck 5 · Fore                  Gothic 18 bold
Entertainment Place            Gothic 14 bold, muted (area)
Closest restroom · 30 m aft    Gothic 14 bold, muted
Hold Select for its route      Gothic 14 bold, sea accent
──────────
FROM YOUR CABIN                small caps, muted (the route start, §10.4)
↓1 deck · 160 m fore           Gothic 18 bold (`Your deck · 180 m fore`)
Select for route ›             Gothic 14 bold, sea accent
──────────
LATER TODAY                    small caps, muted
Evening Show · 7:00p ★         (or `Nothing more today`)
──────────
Flag a map problem             mapped ships only
```

- The closest restroom is measured from the entrance the FROM route reaches;
  on another deck, or when too wide, the direction goes on its own line
  (`↑1 deck · 20 m aft`). It shows without a stateroom too.
- `Spot approximate` (muted) for venues with no spot on the plans.
- No cabin set: no FROM block, but `Add your stateroom on the phone for
  walking directions`.
- Ashore or not in the table: no GPS lines.
- **Elevator bank pages:** the name, `Aft · Decks 3-17` (or `all decks`;
  counted over the ship's decks so the missing deck 13 doesn't split the
  run), `STOPS AT` with deck chips (7 per row, the cabin deck filled sea
  accent), the FROM block to the bank's lobby. No restroom line.
- **Flag a map problem:** Select saves the time, the place, what the page
  showed and the route start for Me > Map check, and shows `Flagged`.
- Distances use the Me tab's unit (metres, feet or steps), rounded.
- **Built on the phone (1.6.3):** the card above `LATER TODAY` is a page of
  styled lines the phone lays out and the watch draws as sent
  (`WATCH_PROTOCOL.md`, Page lines; `src/pkjs/pagelines.js`,
  `src/c/lines.c`). The Time 2's card is pixel for pixel the 1.6.2 one; the
  Round 2's is centered (§15). The list rows below it stay the watch's own.

### 10.3 Route screen

Top bar `Route`. Opened by Select on a place page (to the entrance its FROM
line reaches; an elevator bank's lobby), Hold Select on a place page (from that
entrance to its closest restroom; works without a stateroom), Select on Home
(§4.1) and Select on an Ask card that names a place (§11).

```
Royal Theater                  Gothic 24 bold (destination)
FROM YOUR CABIN                small caps, muted
──────────
•  60 m fore                   Gothic 18 bold, one line per step
⟋  Fore stairs to Deck 5
•  40 m fore
◎  Royal Theater
──────────
↓1 deck · 100 m in all         Gothic 14 bold, muted
```

- Drawn step glyphs (about 13 px, sea accent): dot walk, double arrow cross
  the ship, box with ▲▼ elevator, stair line, ring arrive. At most 8 steps.
- Stairs are named by place: `Fore` / `Aft stairs` beside the elevator banks,
  `Mid stairs` between.
- **Crossing:** its own step whenever the route changes side: `Cross the
  ship` until the sides are checked on board, then `Cross to port` / `Cross
  to stbd`, and the arrive step may add `· port side`. No side word appears
  before that.
- `Same area · your deck` (cabin start) or `Same area` (venue start), one walk
  step, arrive.
- **Shown less** when the planner isn't sure (an uncertain link, an
  unplaceable spot): `To Deck 16`, the overall `300 m aft`, arrive; the
  summary drops `in all`.
- Restroom route: header `Restroom` / `CLOSEST TO ROYAL THEATER`, ending with
  its `Deck 5 · Fore` and `Same deck as Royal Theater` (or `1 deck above` /
  `2 decks below Royal Theater`).
- From Home it ends with `12:00p Name That Tune Trivia` (muted) instead of the
  summary.
- `Finding route…` while loading; `No route found`, `No restroom found`.
  Up/Down scroll; Hold Select asks by voice.
- **Built on the phone (1.6.3):** the whole screen is a page of styled lines
  from the phone, as the place card (§10.2); the time on Home's route follows
  the watch's 12/24h setting, which the request carries. Until the page comes
  (and with the phone away) the watch draws the title, header and
  `Finding route…` / `Connect your phone` itself in the same layout.
- **Route safety** (planner rules): every step walkable as written (no
  fore/aft run through cabin corridors that don't connect); change sides only
  where the plans show a link (lobby, promenade, open deck); no crew doors or
  doors that may close at night; when unsure, show less.

### 10.4 Where routes start

One rule for routes, place pages, Home's Select and the "From" lines on
reminders (`src/pkjs/routestart.js`, owner 2026-09-26):

- **The cabin**, by default.
- **A starred event or personal entry** that ends less than 15 minutes before
  the target starts, or overlaps it (no length = 30 minutes). For "from where
  you are now" (place pages), one that's on now or ended less than 15 minutes
  ago. Booked and reserved events count.
- **A spoken location** (`I'm at the Solarium`, §11) for 90 minutes, until a
  starred event or entry starts after it, and never past 04:00. `I'm at my
  cabin` makes the cabin the start. A start said in the question (`from X to
  Y`) is for that route only.
- Headers always name the start: `FROM YOUR CABIN`, `FROM SOLARIUM`, `FROM
  ROYAL THEATER`. The phone keeps the start and its timer.

### 10.5 Checks on board (Harmony)

- Confirm port/starboard against one known cabin; use Help > Port and
  starboard if it's wrong on some or all decks.
- Walk routes from the cabin to far venues on both sides; tune the elevator
  wait and stairs-per-deck costs.
- Main Dining Room: the nearest spot never sends you to another floor.
- Check a few `Spot approximate` venues and the open conflicts (Me > Map
  check), and walk a known distance to check the step length (about 0.75 m).

## 11. Voice (Ask)

Built in 1.5.2-1.5.13 on the current setup: the Pebble app's dictation with
on-phone speech recognition, which works in airplane mode (tested 12/12 on the
owner's Android phone, 2026-09-28). The phone must be within Bluetooth range.

**Watch** (`src/c/ask_window.c`): Hold Select on Home or a Route screen opens
the `Ask` screen (gray band) and starts dictation with the system confirm step
off. The transcript goes to the phone; the screen draws the card the phone
sends back: up to four rows of a small label and a bold value (`HEARD`,
`FROM`, `TO`, `YOU'RE AT`, `TRY`, ...) and a sea-accent hint (`Select: route ·
Hold: ask again`). Select does what the hint says (open the route, confirm,
set on board, or ask again), Hold Select asks again, Up/Down scroll, Back
closes. A Route screen opened from Ask replaces an open one. The watch has no
place names or wording of its own except: `Voice is heard on the phone` /
`Bring the phone nearby, then hold Select to ask` (phone away), `Matching on
the phone...`, `No answer from the phone` (10 s), `Phone busy. Select to try
again`, `Voice isn't available`. Byte limits: `WATCH_PROTOCOL.md`, Voice.

**Phone:** fixed commands first (`src/pkjs/voicecard.js`), then the matcher
(`src/pkjs/voice.js`): command and category words live only in its `GRAMMAR`;
venue names, aliases and mishearings only in the generated lexicon
`src/pkjs/data/voice-<SHIP>.js` (`tools/voice/`). Every card starts with `HEARD`,
so the user sees what was heard and matched before anything happens. Matcher
decisions D1-D22 are in the Phase 5 voice plan (kept outside the repo);
the behavior they produce is below.

| Say | Answer |
|---|---|
| `How do I get to <place>` / `Take me to` / `Where is` | `FROM` (where routes start now) and `TO`; Select opens the route |
| `From <A> to <B>` / `<A> to <B>` | the route from A, for that route only |
| `Take me to my cabin` / `back to my room` / `Take me back` | route to the stateroom from a starred event on now or a spoken start; `No starred event on now to start from` otherwise |
| `Take me to the dining room` | your main dining room from the Me tab (`(yours)`) |
| a group or elevator bank | the nearest member, `(nearest)` |
| `Closest restroom` / `Nearest bathroom` / `I need a toilet` | restroom route from where routes start now; `near the theater` or `on deck 5` narrow it (`No restroom on Deck 12 on the map`) |
| `Closest bar` / `Closest coffee` | the nearest flagged place; a snack is Cafe Promenade (`Open 24 hours`) |
| `I'm at <place>` / `I'm in cabin <number>` / `I'm at my cabin` | `YOU'RE AT X` / `Routes start here for 90 min`; saved as soon as the card shows; hint `Saved · Undo: say "Forget where I am"` |
| `I'm at X, how do I get to Y` | sets X and routes to Y |
| `Forget where I am` | `YOU'RE AT X`, `THEN FROM`; Select forgets it (`Nothing to forget` otherwise) |
| `I'm on board` / `We're back on the ship`; `I'm ashore` / `Going ashore` / `I'm sure.` | sets or clears on board (§4.4) on port and embark days; `At sea today`, `Already on board`, `Already ashore` otherwise |
| `When do we leave?` / `What time do we sail?` | `TODAY` port, `DEPARTS`, `ALL ABOARD` (port local time too when it differs) |
| `What's tomorrow?` / `Where are we tomorrow?` | `TOMORROW` port, `ARRIVES`, `ALL ABOARD` or `DEPARTS` |
| `Where's my muster station?` (also `mustard`) | `MUSTER STATION`; Select routes there when it's on the map |
| `Where is dinner?` / `When's lunch?` / `What time is my dinner reservation?` / `When is my Samba Grill reservation?` | the next dining reservation (login data, §7.7): `DINNER` venue, `TODAY` / `TOMORROW` / weekday and time, `THEN` the one after; Select routes to it. `No dinner reservation found` when none is left. A named venue with a reservation answers this way too (`Where is Samba Grill`); without one it's a place question |
| `What is the next event in the Royal Theater?` / `What's next at the Schooner Bar?` / `What's on in Studio B?` (1.7.9) | `NEXT AT <venue>` (`NOW AT` while one runs) with the next time and title, then `THEN` and `AND`; `Nothing more today` after the last; Select routes to the venue; from the phone's schedule, so it works offline |

- **A location must be one spot:** a place, a big one-spot venue (Royal
  Promenade, Boardwalk, Central Park, Pool Deck) or a cabin. Restrooms, bars,
  coffee places, elevators, stairs, decks, the Running Track and groups are
  refused (`There are many restrooms`, `Elevators stop on many decks`, `Which
  one?`) with a `TRY` row and `Say a place or cabin number near you`; they're
  fine as destinations.
- **Answers with nothing to do:** `CocoCay is ashore`, `Not on the map yet`,
  `You're already there`, `Stairs are in many spots`, `A deck is not one spot`
  (`Say a place on Deck N`), `Which place?`, `No place matched`, `No place
  "word"` (the side that matched nothing), `Not something I know`, and `NOT
  YET` for schedule and opening-time questions, each with a `TRY` example.
- **Misheard places (1.7.8):** a name with the right consonants and the wrong
  vowels (`Vanda Jammer`, `Windjimmer`) matches the place outright. A span that
  matches nothing but is close to one place (a quarter of the letters, or the
  consonants one off) gets `No place "word"` plus `DID YOU MEAN  <place>?`
  instead of the `TRY` row; it never routes there unasked. Nothing close, no guess.
- A spoken cabin is checked against the plans (`No cabin N on Harmony`, `Say
  all 4 or 5 digits`) and kept only as the route start.
- **Usage log:** a `voice` line per turn on the phone (heard, matched, the
  card, what Select did) and a watch entry per dictation with its status and
  free heap.
- **My places** (Help, above Try a voice phrase): your own names for a cabin
  number or a venue, up to 20 (for example `Aunt Jo's cabin` = a cabin on a
  linked cruise). Voice swaps the name for the cabin or venue before it parses,
  so `How do I get to aunt jo's cabin`, `Windjammer to aunt jo's cabin` and
  `I'm at aunt jo's cabin` all work; the possessive is optional and the longest
  name wins. Phone side only (`voice.js` `opts.places`, kept in
  `settings.places`); nothing is added to the watch.
- **Try a voice phrase** (Help): type a phrase and tap `Save and test`; the
  phone answers it as for the watch (nothing set or opened) and the card shows
  next time the page opens.

## 12. Settings page

Built by the phone (`src/pkjs/config.js`) as a local `data:` URL, so it works
with no internet. Bottom navigation with five tabs: Cruise, Days, Filters,
Events, Me; **Save** is a pill at the top right of every screen. The page
can't talk to the phone script while open; everything returns on close
(`pebblejs://close#`).

**Android app.** The native screens (`android/`) wear the same look: the
palette above as a fixed Material 3 scheme (`ui/RoyalTheme.kt`, no dynamic
colour), and a dark scheme in the same teal for a phone set to dark (the
settings page itself is light only). Since 1.6.25 there is one bottom bar whose
tabs follow the trip phase (`AppShell.kt`, `TripPhase`; layout picked from the
options on the "Royal Pebble Android layouts" design canvas, 2026-11-15):

- Planning: **Trip** (Auto/Planning/On board chips, countdown, price glance,
  download, Ready to sail, backup paste), **Prices** (Summary and Full report,
  selectable, Copy and Share), **Plan** (segmented Events, Days, Filters, Share),
  **Settings**.
- On board: **Today** (the same chips, all-aboard countdown, next starred
  events, to reserve, watch status), **Events** (the same four segments),
  **Cabin** (the old Me screen), **Settings**.
- Auto = On board from the downloaded sailing's first itinerary day through
  its last, else Planning; the demo cruise is always Planning.
- Settings is a list of pages with a back arrow: Royal account (one login for
  price checks and downloads), Me and my stateroom (Planning only), Watch and
  logs, About, and Prices when On board.
- **Prices** (tab while Planning, Settings row On board) holds everything
  price-related in four segments: **Summary** (the refresh status line,
  the **Royal data** card, drops, bookings), **Watches** (the price watches page
  below), **Checks** (the old Settings > Price checks page, with **Alert
  hours**) and **Report** (the full output). The Summary and the top of Report show **Notes on this check**
  (`PriceCheckNotes`): plain-language readings of lines that look like errors but aren't
  (a guarantee booking with no cabin yet, an item Royal doesn't sell on that ship, Royal's
  repeated 500 for it); the raw output below is untouched, and Copy includes the notes. Trip's `Open Prices` and `Price
  watches` buttons and a shared Cruise Planner link open the matching segment.
- **Pull down to refresh** (replaces Run now and Refresh from Royal): the usual
  drag-down gesture on **Trip**, **Today** and **Prices** (every segment, tab or
  Settings page) runs the one refresh: the shown sailing's schedule and booking
  details, the Cruise Planner list when it isn't loaded or is 6 hours old, then
  the price check for every booking and watch, all on **one sign-in** to Royal
  (the price script is handed the app's sign-in). A status line under the Trip
  countdown, under the Today mode chips and at the top of Prices > Summary reads
  `Pull down to refresh the schedule, bookings and prices.`, then
  `Refreshing from Royal: Schedule and bookings…` / `Checking prices…` while it
  runs, then what it did (`Schedule: N events .... Prices: checked N items.`).
  To go easy on Royal: at most one refresh every 10 minutes (`Up to date:
  refreshed from Royal at Nov 27, 8:07p. To go easy on Royal's servers, pull
  again in N min.`), 2 minutes after one where nothing worked; a sailing
  downloaded in the last 10 minutes isn't pulled again (Trip's Download says
  `Already up to date: this sailing was downloaded N min ago, so that copy is
  kept.`); a price check from the last 10 minutes is kept.
- **One Royal sync** (`RoyalSync.kt`): the refresh, Trip's Download and the
  background schedule refresh all fetch through one path on one shared sign-in
  (`SignInCache`, memory only, 15 minutes at most): schedule, booking details
  and (a refresh when the list is missing or 6 hours old; a Trip download when a
  planner list is already loaded; the background refresh when the list is a day
  old) the Cruise Planner list. The **Royal data** card, on Trip under the price
  glance and on Prices > Summary, shows when the schedule and bookings, the
  planner list and the price check were last fetched. Background runs refresh
  the schedule first (when due), then check prices on the same sign-in. Log lines
  `sync  <who>: schedule ok, bookings ok|failed (...), planner list N items|..., one sign-in|reused sign-in, N ms`,
  `refresh  pull down: ...` and `prices  check used the app's sign-in (no second sign-in)`.
- **Ship Wi-Fi test** (a diagnostic, for a sailing with no internet package): one `Run test` button. It signs
  in, reads the bookings, then asks `api.rccl.com` once for the Royal app's calendar (read only; nothing is
  retried, saved to the cruise or sent to the watch). The result is `PASS`/`FAIL` plus a line each for the
  sign-in, bookings and calendar addresses, the reply's ship label and ship code, which sign-in was used (new,
  or saved with its age and expiry) and whether airplane mode is on; counts and statuses only. A successful
  sign-in is kept encrypted for a later run where signing in is blocked, with `Delete the saved sign-in`.
  Log line `shipwifi-test  signin: ..., calendar: HTTP <code>, marker=..., ship=..., items=N, ...`.
  Under it, the switch **Ship Wi-Fi mode: star my Royal calendar** (off): while on, every refresh of the
  shown sailing also reads the Royal calendar and stars the matching events, apart from the rest of the
  refresh, so it can work where only `api.rccl.com` answers (with a saved sign-in, about an hour). A button
  `Bring in my calendar now` and a result line. Log lines `calendar  <who>: synced from Royal: N planned
  items, M matched, ...` or `calendar  <who>: skipped: <reason>`. A 401 on a sign-in kept from an earlier
  request is answered once with a new sign-in (`calendar  <who>: sign-in: 401 on a kept sign-in, signed in
  again: ok`); a 401 line now adds the refusal's challenge, server and error code, never its text.
  While Ship Wi-Fi mode is on and the app is on board, an hourly **at-sea refresh** downloads the shown
  sailing's schedule and bookings (no planner list, no prices; `at-sea  refreshed ...`), because the
  price check's refresh pauses on board.
- **Calendar probe** (1.7.8; Settings > Ship Wi-Fi, read only): asks the calendar in different ways one at a time and
  logs one `probe` line per request (status, time, header NAMES, bot-protection hints, ship marker, body size and
  shape; never a body, token or name): `1 A/B` over each network (default, Wi-Fi, cellular), `2 reads` a harmless
  GraphQL read and two REST bookmark reads, `4 shape` ten request changes, `5 sign-in` a brand-new sign-in with the
  calendar on both Royal hosts, `6 net` DNS, TCP and TLS facts. With Repeat on, step 7 asks again every 5 minutes for
  an hour. Anything that works where the normal request is refused is flagged (notification, banner, `calendar-fix  FLAG`
  line, `probe  FOUND <key>`) with **Lock in these settings**; locked in, the pulls ask that way, and if it later fails
  while the default works the app goes back to the default and flags that. **Reset to default** clears it. A 401 in a
  scheduled pull logs `net=`, token minutes left and `lock=`.
- **Calendar address fallback** (Android app): the calendar read, the Ship Wi-Fi test and the two-way star writes
  ask `api.rccl.com` and, when it answers 401 or 403 (as it did on ship Wi-Fi, where it resolves to a private
  address), `aws-prd.api.rccl.com` with the same sign-in. The address that answered is remembered (settings
  `calendar_host`), goes first from then on, and `api.rccl.com` is asked first again every 6 hours; the writes go to
  the address that answered the read. The log says which one was used (`calendar address: ...` after a switch,
  `calendar-host  calendar address is now ...`). A locked-in `host:*` way still asks only its own address.
- **Moved and cancelled alerts** (1.7.8): after any download of the sailing, a starred or booked event Royal
  moved or dropped gives one phone notification (Mute, alert hours) and the watch's own MOVED or CANCELLED
  notice (no watch change; Watch alerts must be on). Royal hides a booked slot from the schedule listing, so
  bookings are compared on their own: a booking gone from the list is cancelled, one back at another day or
  time is moved. A download with an empty or failed booking list alerts nothing. Log lines `changes  after
  <who>: 1 moved, 0 cancelled, 0 to check (0 starred, 1 booked); 1 new, 0 already alerted` or `nothing moved
  or cancelled`; the same change is never alerted twice.
  Under it (Ship Wi-Fi mode on), the switch **Two-way stars: also put my stars on my Royal calendar** (off). Switching
  on shows what would change and sends nothing (`Would change: N to star here, ... to add to Royal, ...`); the
  button `Run the test and bring both sides together` adds and deletes one throwaway reminder, syncs both ways and
  checks they agree before it is on. Log lines `twoway  check: ...`, `self-test: ...`, `first sync: ...`, `verify: ...`, `on`, `off`.
  Below it, **Read my calendar on its own**: `Off` / `15 min` / `30 min` / `60 min` buttons (default Off). A
  scheduled pull reads only the calendar, so an event just added in the Royal app is starred within the
  interval. Android can't go faster than 15 minutes and may delay it to save battery. Log line `calendar  scheduled
  pull (every 15 min, N min since the last pull): synced from Royal: ...`.
- **Royal calendar marker on event cards** (Plan > Events, 1.7.3): a line under the event: `✓ On my Royal calendar`
  (found by the last read; not editable), `✓ On my Royal calendar · Not on it` (marked by hand), or the button `Mark on my
  Royal calendar`. The chip `On my Royal calendar · N` lists them; each day also gets an `ON YOUR ROYAL CALENDAR` card
  for entries that match no schedule event. Separate from stars: a star removed by hand does not hide the marker.
- **About > Watch app**: `Install latest watch app` downloads the newest release's .pbw and hands it to the Pebble app
  (browser download as the fallback). Android app only; no watch change.
- **About > App updates** (1.6.31): status line, release notes, `Download 1.6.x` (opens the
  APK link in the browser; no in-app install), `Check for updates`, and a switch
  `Check once a day when the app opens`. The Settings list's About row adds
  `update 1.6.x available` when one is found.
- **Price watches** (1.6.29, `PriceWatchesPage.kt`): first **Pick an item
  to watch**: a line saying the Cruise Planner list (drinks, internet, dining, activities,
  spa) comes with the pull-down refresh (needs a downloaded sailing and the saved Royal login; `N planner
  items, loaded <time>. Pull down to refresh.`; after a refresh, what it loaded and which categories failed), then a search box over the schedule's shore excursions plus the loaded
  Cruise Planner items (a card per product: for an excursion place, dates, sessions and Royal's
  listed adult "from" price; for a planner item its group and listed price such as "$96.99 per day";
  tap one for the rule chips and **Watch this**; no link needed; the starting price
  still comes from the next check, not the listed price), then an add form (Cruise
  Planner link, optional name, optional price now, `Any drop` / `% below` /
  `Below my price` chips, adult or child price), then a card per watch (rule,
  price now, `below your trigger` in the primary colour, last check, Mute or
  Unmute, Remove), then **Muted booked-item alerts** with Unmute.
  **Watch a sailing's fare** (top of the page): for a sailing not booked yet, the price checker's original job.
  Paste the royalcaribbean.com booking page's link (after choosing the sailing and cabin type; it carries
  `shipCode`, `sailDate`, `packageCode` and the category `r0f`), optional price now and the same rule chips,
  then **Watch this fare**. Sharing such a link to the app fills this form (a Cruise Planner link still fills
  the item form). Its card reads `Sailing fare · <ship> <date> <cabin> <category> fare`; statuses include
  *not for sale* and *no price data*. A hit is the usual notification and watch NOTICE, worded `Sailing
  fare: ...` with `Book it on royalcaribbean.com`. The app hands these to the price script as its own
  `cruises` entries (priced without signing in), never touching `config.yaml`.
  **Background check gate** (`CheckGate`): with no current or future sailing booked (the last check's
  bookings plus kept sailings with booking details), a background check asks Royal nothing (`prices
  background check skipped: no current or future sailing booked and no sailing watch`), unless a sailing fare
  is watched, when it prices only those, without signing in (`background check: sailing watches only (no
  sign-in), ...`). The first check ever runs in full, and pull down always does, which is how a new booking
  is found. Sharing a
  Cruise Planner link to the app opens this page with the link filled in. The
  Trip screen's price glance counts watches and those below their trigger.
  A watch belongs to the sailing it was set from (the downloaded cruise: ship and
  sail date; older watches take the sailing downloaded at their next check). It is
  checked only on that sailing's bookings (the script's `reservations` list, found
  from earlier runs' history), and rows from other sailings are ignored, so a
  December watch is not priced on a March booking. A linked guest's booking on the
  same sailing counts. A link's `bookingId` also means the sailing when that booking is on the downloaded one; otherwise the watch stays on that booking.
  **Sailing picker** (top of Prices): *All sailings* or one sailing, listed from the last check's bookings
  (a ship and sail date, linked bookings together) plus every sailing kept on the phone (marked *added* when no
  booking covers it). A picked sailing limits Summary (bookings, drops) and Watches to it, and new watches go to
  it. Picking a sailing that is kept on the phone also makes it the one the whole app and the watch follow (below);
  a booked sailing that was never downloaded only limits Prices. Background checks, schedule refresh and alerts
  always cover every booking, every kept sailing and every watch. The Report tab shows the whole check.
  **Several sailings** (Trip > Your sailings): each sailing downloaded in Trip (or pasted from the sync tool)
  is kept on its own, by ship and sail date, with its own stars, reserved marks and watch notices. Downloading
  another sailing adds it and shows it; the others stay until **Remove** (asks twice; price watches stay).
  **Show this sailing** switches the one that Trip, Days, Events, Filters, Today, the schedule and the watch
  follow (the watch gets the new sailing's slice the next time it is served). The sailing picked is the only one
  the watch sees, so the watch code is unchanged. The background schedule refresh runs for every kept sailing
  that is due (within 21 days of sailing), each where it is kept, and never switches the one being shown; the
  "Schedule is up" alert is per sailing. A linked booking (family cabins) belongs to its sailing, not to a
  separate entry.
  **Added from your bookings**: a Download with login in Trip, or a pull-down refresh, also reads which sailings
  the account is booked on (the bookings list it already asks for) and keeps each one that isn't on the phone,
  hasn't ended and wasn't removed (at most two a time, on the same sign-in), noted *Added from your bookings*
  under it. It never switches the sailing being shown. **Remove** is remembered, so the bookings don't bring a
  removed sailing back; downloading it in Trip on purpose does. Log lines `sailing  added HM 2027-03-06 from your
  bookings (...)` and, in the `sync` line, `added from your bookings: ...` / `could not add: ...`.
  **Past sailings**: when a kept sailing's last day has passed it moves to a collapsed **Past sailings (N)**
  section, once. If it was the one shown (or none is shown), the soonest sailing still to come is shown instead
  (`sailing  ... ended: moved to Past sailings`, `sailing  app now follows ... the soonest sailing still to
  come`); showing a past sailing again on purpose keeps it shown. Checked when the app opens, with each
  background check and after a removal.
  **Planner list per sailing**: each kept sailing has its own Cruise Planner list (ships and cruise lengths list
  different products), so the Watches picker and the Royal data card show the shown sailing's list, and a
  background refresh of another sailing never replaces it. A category that fails is asked once more after a
  pause; if it fails again, that category keeps the sailing's last good copy instead of the list shrinking, and
  the Royal data card and the picker say `partial: Spa didn't load, kept from the last good copy` (in the error
  colour). The `sync` line gives the counts by group (`planner list 189 items (Drinks 30, ...)`), `retried Spa`
  and `PARTIAL: ...`.
- Price notifications come one per item with a **Mute this alert** (or **Mute
  this watch**) button; Prices > Summary has **Mute alerts for this item** on
  each drop worth rebooking. **Alert hours** (Prices > Checks): From
  7, 8 (default), 9 or 10 AM, Until 8, 9 (default) or 10 PM, and how many
  alerts wait for the opening.
- The top bar shows the screen's name; Cabin (and Me) hold edits until the
  **Save** button in the top bar, the other screens save as you go.
  `From booking` and `Edited` chips and the watch-colours preview card under
  Theme are unchanged. Every save pushes a fresh slice to the watch
  while the app serves it (1.6.23). Saves in quick succession (switching sailings five times in twelve
  seconds) become one push 1.5 s after the last, or 5 s after the first (`PushCoalescer`; log line
  `push  sailing switched x5 (5 changes in 4 s, one push): ...`).
- Settings > Watch and logs holds **App serves the watch** (with the
  server's status), **Log every message to and from the watch**, **Share log
  file**, **Save to Downloads**, **Hide personal details** (on by default: the file's emails, guest names
  and loyalty, booking and stateroom numbers become `[email]`, `[name]`, `[number]`, with a first line saying
  so; `LogRedact`), **Test alerts** (as the settings page's Me > Test alerts, §8.6)
  and **Clear** (the app's lines and the message log, not the usage log); the
  export is described in `WATCH_PROTOCOL.md`, Test log. The price checker's
  pages are in `android/README.md`.
- Prices > Checks (was Settings > Price checks; 1.6.26) adds **Also refresh the schedule** (on)
  under Keep checking while on board, and **Run a background check now**
  (the background check once, for testing). With the switch on, each
  background check also runs Download with login for the saved sailing
  with the remembered Royal Caribbean login (`ScheduleRefresh`), so moved or
  cancelled events, their stars and new bookings reach the watch. It pauses
  on board with the price checks, runs from 21 days before sailing (1.6.30;
  14 before) to the last cruise day, at most once every 6 hours
  (`RefreshRules`), and writes a `schedule` log line for every run or skip,
  then the `stars` and `booked` lines a Cruise download writes.
- **Schedule is up** alert (1.6.30, `ScheduleNotify`, rules in
  `royal/.../alerts/ScheduleAlert.kt`): after a background refresh, when the
  schedule becomes published with at least 20 events, one phone notification
  (channel "Schedule posted", with Mute) reads `Schedule is up: Harmony of the
  Seas Jun 13` / `412 events posted, 380 free, 45 free shows and activities to
  reserve. Reserve them in the Royal app before they fill up.`, and the watch
  gets a `SCHEDULE UP` notice (Watch alerts on). Free means no price and no
  `Fee applies`; to reserve counts free events that take a reservation; shore
  excursions are left out. A later refresh alerts again (`More of the schedule
  is up`, `Now N events (was M)`) when the count grows by 25% and at least 20
  events. A schedule already downloaded before the first background refresh
  only sets the baseline. It follows the alert hours and Mute (Unmute in
  Prices > Watches); log line `schedule  alert first|grew|none: ...`
  and `alerts  schedule: 1 phone sent, Schedule watch alert: ...`.

### 12.1 Shared patterns

- Values filled from somewhere carry a chip (`From booking`, `From cabin
  table`, `From ship map`, `From Royal`). A hand edit shows the `Edited`
  warning chip, `Your change is kept. Ship map says …` and a `Use ship map` /
  `Use booking` button; an edited field is never refilled by itself. A filled
  value always follows the latest booking, also when that booking no longer
  has one (a guarantee cabin): the field empties rather than keeping an earlier
  download's value. A typed stateroom when the booking has no cabin yet shows
  `Edited` and `Your change is kept. Booking says no cabin assigned yet` with
  `Use booking`, and the empty field reads `Not assigned yet`. When the account lists several bookings on the sailing (a
  linked family booking), the Advanced download uses the one you sail on
  (`docs/ROYAL_LOGIN_DATA.md`, Linked bookings).
- Past days and finished events and entries are hidden.

### 12.2 Cruise

- **Download your sailing:** ship and sailing pickers, **Download**, sync
  status (with `Schedule not published yet` before Royal publishes, about two
  weeks out), and **Last download failed** with the reason.
- **Advanced download with your Royal login** (tonal button inside the same
  card, so it uses the sailing picked there): expands email and password
  fields (autocomplete off, cleared as the page closes, never stored) and
  **Download with login**, off until a sailing is picked and both fields are
  filled. The text under it:

  > Your email and password go from this page to Royal Pebble's phone script
  > inside the Pebble app, and from there only to Royal Caribbean, to sign in
  > for this one download. Royal Pebble doesn't save them, doesn't put them in
  > the usage log, and never sends them anywhere else. Royal sends back your
  > booking details (stateroom, deck, muster station, terminal time, booked
  > excursions and purchases); those are saved on this phone and your watch
  > like the rest of your cruise data. You'll type your login again next time
  > you sync if you wish to keep your data synced with Royal's. This uses
  > Royal's website sign-in, which Royal could change without notice; if it
  > stops working, use the Windows sync tool.

  The phone signs in first and drops the password, then downloads the sailing,
  then the booking (`royal.fetchMine`). A refused sign-in downloads nothing
  (`Royal Caribbean didn't accept that email and password.`). If only the
  booking part fails, the sailing is saved, the old booking kept, and a
  **Booking details not downloaded** card gives the reason. A plain phone
  download keeps the old bundle's booking for the same sailing.
- **Ready to sail:** nine checks (1.6.39), each a ✓ row or a warning row
  with a fix button. In order: every day downloaded and the schedule
  published (`8 of 8 days`; debark always counts); stateroom set and found on
  the ship map; **dining room set** (`Dining room not set`, fix opens Me and
  focuses it); **ship clock confirmed** (the Ship clock note is filled in, the
  same field the watch's My info reads as `Ship time not confirmed`; the row
  also shows the phone's UTC offset, and a phone clock jump within the last 24
  hours turns it into `Phone clock changed: from UTC-05:00 to UTC-04:00 at ...`,
  because the watch follows the phone's clock); busiest day within the watch's
  160 events (`Busiest day 142 of 160 events`, counted per the Filters tab; fix
  `Hide categories`); **watch has this data** (the watch's own storage report,
  `Saved 5120 of 60000 bytes at Dec 3 3:12 PM, nothing dropped`; only counts
  when it is for this sailing and newer than the download; a full watch reads
  `Watch ran out of room ... FULL from cruise minute N`); **alerts tested**
  (a watch alert fired and the watch reported it, `Last alert fired ..., 2 s
  late, opened the app`; fix opens Test alerts); **usage log on**; **backup
  saved** (Share my plan > Copy was used; the Android app's reinstall kit is the
  fuller backup). Title `N things left before you go offline`, then `You're
  ready to go offline`. Shown from the first download until embark day ends.
  The evidence is kept by the phone script (`index.js`: `watchSaved` with its
  time, `alertFired`, `phoneClock`, `backupAt`) and embedded in the page state;
  the rules are `config.js readyMore`, tested in Node. The usage log gets a
  `clock` line at every start (`phone clock UTC-05:00 at start; ship clock note
  set|not set`) and when the phone's offset changes (`phone clock moved from
  UTC-05:00 to UTC-04:00 ...`), and a `backup` line when a copy is recorded.
  The Android app's Trip screen has the same rows, plus notifications allowed
  and background use (`android/README.md`).
- **Free time (Starred, 1.6.39):** under Events > Starred, a muted row
  `Fri 6 · Free 2:00p to 3:30p` sits in time order wherever there are 30
  minutes or more between timed starred events, your own entries and booked
  orders on one day (an event with no length counts as 30 minutes). Nothing
  before a day's first item or after its last (`config.js findGaps`).
- **Changed since your last sync:** starred events a re-sync moved or
  cancelled (also under Events > Starred).
- **Ship venues:** a card (`N venues`, `N to check`, `N edited by you`;
  `Review N`, `All venues`) opening the venue list: search, chips `All` /
  `To check · N` / `Edited · N`, group by `Area | Deck`, a `Needs details`
  group first for schedule venues not in the table, a `✓ Review N` button.
  Each venue's edit screen has a Deck stepper per entrance (`Add entrance`),
  `Fore | Mid | Aft`, neighborhood chips (seven areas plus Ashore), and under
  each field `Built-in value`, a `Check` chip with **Looks right**, or an
  `Edited · built-in 6` chip with **Reset**. A dark preview card shows the
  watch lines. `Show events at this venue` links to Events. Owner fixes are
  kept per ship code (`settings.venues.HM`), only for fields that differ;
  flags and confirmations are per field; aliases (`Casino Royale Non-Smoking`
  → `Casino Royale`; Harmony has 36) show `Same as …` and edit the target.
- **Share my plan:** counts of what goes in, `Include cabin details (we
  share a cabin)`, **Share plan** (copies a readable first line plus a code;
  the Pebble app's WebView has no share sheet) and **Import plan** (a paste
  box). Import refuses a different sailing, then offers **Accept all** (adds
  their stars and uses their settings where they differ, never unstars or
  deletes anything), **Review each** (rows under STARS, PERSONAL ENTRIES, DAY
  SETTINGS, VENUE FIXES, CABIN DETAILS with two-way choices, then Apply) or
  **Reject import**. Format: `DATA_FORMAT.md`, Shared plan.
- **Backup: paste cruise data** (collapsed): the bundle from the Windows sync
  tool.

### 12.3 Days

One card per cruise day. Expanded: local-vs-ship offset stepper; all-aboard
from Royal's gangway time (`mine.ports[].gangwayUp`, converted to ship time)
shifted in 5-minute steps (`Royal's time`, `−15 min`), else departure minus a
buffer (30/45/60, 60 at tender ports), or an exact time typed in (wins over
both); **Warning period** 30/60/90/120 (helper: when the first alert buzzes);
the resulting times in both clocks; **Change itinerary** for skipped or added
ports and changed times. Tender days get a `Tender` chip and a notice:
`Tender port. Boats back to the ship can have long lines, so the warning
period is 60 minutes today. Make it longer if you like.`

### 12.4 Filters

- **Featured events** switch (Home's fallback card).
- **AGES**, three switches, all off: **Hide Adult only events** (`18+ and
  21+`), **Hide Teen and Kid only events** (`17 and under`), **Hide Family
  events** (title starts with "Family" or contains "All Ages", or the venue is
  Adventure Ocean Theater). Note: `Events you star always show. Events with
  no age listed never hide. Casino games are in the Casino category below.`
  Ages also come from titles (`(17 & Under)`), so Hide Teen and Kid only
  events hides Junior Cruisers Curfew everywhere on the watch. Limit: a kids
  announcement without an age in its title isn't caught (none in the
  2026-10-01 data).
- **CATEGORIES:** a switch per category expanding to subcategory chips, each
  with its count. Shop is hidden by default. **Casino** is its own category:
  events at Casino Royale (and `Expanded Casino`), Royal's `Casino`
  subcategory, or titles about casino games (slots, blackjack, poker,
  roulette, craps, hold'em, baccarat), never bingo or raffles. Hiding it
  leaves Casino Royale in the directory and routes.
- **COST** (1.6.26), one switch, off: **Hide events with a fee** (`Royal
  lists them with Fee applies`): free-type activities whose Royal advisement
  says "Fee applies" or "This activity has a fee" (the bundle's `fee` note,
  `DATA_FORMAT.md`), e.g. Pure-Form Pilates. Paid classes and shore
  excursions aren't affected: they already show only once picked. Stored in
  `ageFilters` as `fee` (bit 8 beside the age bits). Event rows on the
  Android app add `Fee applies` to the details line; the settings page shows
  it among the notes.
- Hidden events still appear in search, marked `Hidden on watch`. Starred and
  booked events always reach the watch. A day's list leaves hidden events out
  and ends with a count (`N more hidden by your Filters. Search finds them,
  marked Hidden on watch.` on the Android app). "Adventure Ocean Theater"
  includes the names that ship's venues.js table maps to it (on Harmony
  `Adventure Ocean`, codes `ADVE`, `KIDSTHTER`; Explorer lists Adventure Ocean
  as a venue of its own, so it doesn't count); the Android app keeps the same
  per-ship list and a test checks it.

### 12.5 Events

- **Days read as the sailing's own day numbers** (Android app): the day chips,
  the day headers in search and star lists, Today, and Settings > Days say
  `Day 3 · Tue 15 Dec`. On `By day` a card at the top gives the day label,
  the port (`At sea` when blank) and `Dress code: ...`. The dress code is read
  only from words in Royal's schedule data for that date ("Dress code: Smart
  casual", "Formal Night" in an event's notes or title; shore-excursion gear
  advice is skipped) and is never guessed; with no such words the line says
  `not in Royal's schedule data`. Royal's product data has no dress-code
  field, so expect that line unless the schedule spells it out.
- Search across every day (results grouped under day headers with a count
  line, first 150; finds personal entries and booked orders too), day chips,
  and view chips `★ Starred`, `To reserve · N`, `Clashes · N` (each hidden at
  0).
- **Event row:** the time and a 48 px star sit at the top of the row, level
  with the title's first line. Under the title, in order: the details line,
  the `Notes · 2 ▾` toggle with the full notes, the reservation line, then
  other chips (`Hidden on watch`, `Clashes with Trivia 1:00p`). The details
  line is a row of items (`[Last chance] · Comedy Live · Ages 18+ · Arrive 15
  min early · 50 min`; in results also the day). Each item carries its own
  separator dot and never breaks inside, so the line wraps only between
  items and never leaves a dot at a line start or end (the first item's dot
  sits in a margin that is clipped). `Last chance` / `Only show` is a small
  filled tag (warning container colours) and the first item. The reservation
  line is `Reservation needed` + `✓ Mark reserved`, or `✓ Reserved` + `Not
  reserved`; unstarred events that need one say `Reservation needed · star
  it to track`.
- **My entries:** personal entries (title, place, time) with Add. They
  get reminders like starred events. The place field suggests ship places as
  you type (tap one to fill it): the built-in venue table plus the schedule's
  venue names, matched by start of name, start of a word, or inside it;
  punctuation and case ignored. Same on the settings page and in the Android
  app (`PlaceSuggest.kt` mirrors `suggest` in `venues.js`).
- **FROM YOUR BOOKING:** read-only card of booked orders at the top of their
  day (`Meet 8:45a · ends 11:30a · 2 guests`, `✓ Booked · ★ on the watch`;
  `From your booking. Change it in the Royal app.`).
- **Booked activities and excursions:** paid classes and shore excursions,
  one card per day and kind (`DAY 4 · NASSAU · SHORE EXCURSIONS`, `DAY 3 · SEA
  DAY · TOURS`). Each session has **Pick** (`✓ Picked`), which stars it and
  marks it reserved; only picked sessions reach the watch. Excursion
  sub-line (the same item row): `Meet 9:00a · 2 h 30 · Ages 6+`; all-day
  rentals `All day from 9:00a`. Booked products first; the rest fold behind `Show all N`.

### 12.6 Me

- **Stateroom:** digits only, prefilled from the booking. A number in the
  ship's cabin table fills **Deck** (drop-down) and **Nearest stairs**
  (drop-down of the deck's stairwells, e.g. `Forward stairs, port`; a ship
  without a map gets a generic list). Sources are kept in `me.src`.
- **Muster station** (from the booking), **Main dining room** (drop-down of
  the ship's main dining rooms; typed in until Royal's data is checked for
  it), walking-distance units (metres, feet, steps), theme, reminder lead
  time, **Evening reminder to reserve** time, ship clock note, device label,
  **Test alerts** (§8.6).
- **Closest restroom** (Me, next to Walking distances): Either, Men's or Women's (`restroomFor`, default Either). The place
  page's restroom line, the restroom route and the voice "closest restroom" look for that kind first (the nearest by
  walking cost, shared restrooms count for both) and fall back to any when the ship has none of that kind there. It
  doesn't touch Port and starboard (Help), which only says which way round the map is drawn.
- **Map check** (mapped ships): one row per open conflict
  (`tools/shipmap/conflicts-<SHIP>.json`) with what each source says (website
  plans, then the Royal app, other web pages and the schedule where an entry
  has them), answered
  `website right` / `app right` / `neither` / `not checked`, an optional
  where and a note; `Flagged on watch – add details` rows; `Found by the app`
  rows; **Add a problem**; **Copy notes**; Clear notes. Brief: "Map check".
  An entry with a `how` (Explorer) shows **How to check** first, and, with no
  Royal app plan to compare, asks "Is the map right?" with Map right / Map wrong
  / Not checked (saved as `website right` / `neither` / `not checked`); an entry
  about the whole ship shows "Whole ship" under its question. The Android app has the same
  checklist as **Settings > Map check** (answers, where, note, Add a problem, Copy notes, Clear notes), shown on any ship
  whose `conflicts-<SHIP>.js` is bundled; answers save on the phone as you type.
- **Usage log:** entry count and size, **Copy part 1 of N**, Clear log, on/off.
  Brief: "Usage log".
- **Help** card opens the Help screen (§12.7).

### 12.7 Help

A screen under Me (Back arrow). Cards:

- **Always show button hints** switch.
- **Android app serves the watch** switch (1.6.21): only with the Royal
  Pebble Android app's **App serves the watch** switch on. This side then
  sends nothing and answers nothing (no slices on start or after a save, no
  replies to the watch); the app does both from its own cruise data
  (`docs/WATCH_PROTOCOL.md`, App serves the watch). Off by default.
- **Watch buttons:** every press and hold per screen (`HELP_KEYS` in
  `config.js`; keep in step with the watch's click handlers).
- **Good to know:** sync before sailing, the 04:00 day change, where routes
  start and the 90-minute spoken start, distances approximate, `Spot
  approximate`, no side until checked, keep the phone nearby for place pages
  and routes.
- **Voice commands** (1.5.13): what to say under Going places, Closest, Where
  you are and Your cruise, and what isn't answered yet (`HELP_VOICE` in
  `config.js`; keep in step with `voicecard.js` and `voice.js`).
- **Try a voice phrase** (§11).
- **Ships with Ship GPS** (from `shipmap.js`, the same list as the README).
- **Port and starboard** (only on a mapped ship): `Sides checked on board`
  (turns on side words), `Flip the whole ship`, and a chip per deck for
  `Flip single decks`, kept per ship (`settings.shipSides`). Test cruise only:
  once the map is confirmed, fix the data and remove it.

## 13. Not built yet

Approved or wanted, but not in the app. Scheduled work is in `PLAN.md`.

- **Phase 6** (`PLAN.md`): a `Bring · N` view on the Events tab, a tomorrow
  alert that also lists what to bring, and a `Last dinner seating` line.
- **Route from a venue ending time:** `Evening Show ends 9:00p` under a route
  that starts at a venue (`WatchRouteFromVenue`).
- **Schedule questions by voice** (future goal): `What's next`, `When is
  <event>`, `Where is <event>`, answered from the day's slice. Harder than
  places: titles change daily and must be matched from speech. Builds on the
  matcher once it has been tried at sea. Today these answer `NOT YET`.
- **Main dining room from Royal's data:** if the booking holds it, the
  Advanced download fills Me's Main dining room (`From booking`).

Mocked and not chosen (kept in `docs/mockups/` for the record): the first
watch concepts (Deck Log, Horizon, Timeline), the inline route on the place
page (`WatchPlaceInline*`), restrooms as directory places
(`WatchRestroomPlace`), the embark line under the countdown
(`WatchEmbarkHomeBLight`), the Casino card (`Phone27Casino`). The GPS mockups
still show `~` on distances and `all decks but 1` on elevator pages; this file
supersedes them.

## 14. Mockups

Claude Design component files (`*.dc.html`): plain HTML with inline styles, so
sizes, colors and copy can be read from them, but they need the canvas runtime
to render (`preview.png` / `preview.html` show them). All data in them is
placeholder; no real stateroom. Each folder's `NOTES.md` lists its files.

| Folder | Covers |
|---|---|
| `docs/mockups/v1.1/` | Ship venues editor (`Cruise`, `Venues`, `VenueEdit`, `VenueStates`), venue lines (`WatchEvent*`, `WatchHome*`, `WatchReminder`), directory (`WatchDirectory`, `WatchDeck`), Reserved (`EventsReserve`, `WatchRes*`) |
| `docs/mockups/phase2/` | Morning summary, days to sail, clashes, last chance (§4.5, §5, §6, §7.4-7.5) |
| `docs/mockups/gps/` | Place page, route, restrooms and elevators, Home Select and hints, voice (§4.6, §10, §11) |
| `docs/mockups/phase3/` | Booked orders, embark arrival, on board, port card and bar, Me tab, Ready to sail, search, Remove star?, Share my plan (§4.2-4.4, §6, §7.7, §12) |
| `docs/mockups/phase4/` | Ages, arrive-early, tags, excursions, Filters (§7.6-7.7, §12.4-12.5); generated by `tools/mockups/gen_phase4.py` |
| `docs/mockups/round/` | Pebble Round 2 (gabbro) layouts for every screen, Home timeline arc, Time 2 matching style (G6a); `NOTES.md` holds the round rules (PLAN.md §3a) |

## 15. Pebble Round 2 (gabbro)

The same app and .pbw run on the Pebble Round 2 (260x260 round, 64 colors)
beside the Pebble Time 2. Built in 1.6.0 (Round 2 phase G2, `PLAN.md` §3a):
every screen fits inside the circle; the round designs in
`docs/mockups/round/` arrive screen by screen in G3-G6. Everything in §1-§12
holds on the Round 2 unless this section says otherwise.

**How it's built:** per-platform numbers live in `src/c/layout.h` behind
`PBL_ROUND`; the Time 2 keeps its numbers exactly, so its binary is unchanged
(byte-for-byte the same code in 1.6.0). Round-only drawing sits under
`#ifdef PBL_ROUND`.

**Geometry (round):**

- **Top bar (§3), 48 px:** a 30 px band in the screen's band color with the
  ship time centered (Gothic 14 bold, white), then one centered small-caps
  line on the background in `muted`: the screen's name and the day's status,
  `ST. THOMAS · DOCKED`, `TODAY · AT SEA`, `MY INFO · DOCKED`. The status is
  left out when it repeats the name; a directory page's decks from the cabin
  read `PLACE · ↓1 DECK` / `YOUR DECK`. The line is at most 170 px wide,
  trailing ellipsis.
- **Body:** a 184 px wide column (inset 38 px each side) from y 48 to 220,
  whose corners stay inside the circle. Every screen draws its §4-§11 layout
  in it, left-aligned as on the Time 2, except small-caps labels (`STATEROOM`,
  `MUSTER STATION`) and My info's values, which are centered. Content that
  ran into the bottom on the Time 2 scrolls or is cut by the body's edge, the
  same as there.
- **Lists** (Today, directory): the firmware keeps the selected row in the
  middle of the column. A place page (§10.2), a single tall row, keeps its top
  in view instead.
- **Home (§4), round layout since 1.6.1 (G3; mockups `Main`,
  `HomeNextDark`, `HomePortArc`, `HomePortArcDark`, `DaysToSail`):** the
  body is a wider 210 px column (inset 25 px) from y 48 to 220, its first
  line right under the label line, and every line is centered.
  - NEXT card: the star and `NEXT · IN 20 MIN` centered together, the
    title, `12:00p · On Air`, `Deck 4 Aft · ↓2`, tags and the clash count,
    then a divider and **one** next item (`1:00p ★ Title` and its venue
    line, each centered as one line; left out when it doesn't fit above the
    body's bottom). `Route ›` is a centered bottom hint at y 221, outside
    the body, while Select routes.
  - All-aboard countdown: `ALL ABOARD IN`, the count (centered together
    with the warning sign in the warning window), `4:30p ship · 4:30p
    local`, `Excursion back 11:30a` and the clash count. The time-ashore bar
    becomes an **arc along the bottom edge**: radius 121, 8 px wide, from
    140° on the left to 40° on the right (screen angles), rounded ends,
    the §4.2 colors one degree at a time, and the now tick as a 2 px radial
    line (radius 114-128) in `text`. The start and all-aboard times sit
    just above the arc's ends (Gothic 14 bold, `muted`, y 177), and `Hold
    Select: on board` is centered at y 202 between them.
  - Days to sail: the label line reads `SAILS IN` (`SAILS` on the last
    day), then the count (LECO 42) with `days` under it, the sail line and
    ship, a divider and `★ 3 starred so far`. In the last 3 days the ship
    line is left out to make room for the sync reminder.
  - Arrival card, messages: the same lines, centered; `Hold Down: on
    board` (shorter than the Time 2's `I'm on board`), also on the arc edge.
  - The arc, its times and the bottom hints are drawn on a full-screen layer
    over the body, so they fade with the rest behind the button hints.
  Button hints (§4.6) sit at Up 70, Select 130, Down 190 on the right and
  Exit at 130 on the left (window y), inside a 200 px column.
- **Morning summary (§5), since 1.6.1 (mockup `MorningSummary`):** today's
  card puts `DAY 4 · PORT DAY` on the label line (no status after it) and
  starts with the place; every line is centered, the star with its count.
  Tomorrow's card keeps `TOMORROW` on the label line and the day label in
  the body.
- **Arrow lines** (`↓2 decks from cabin`, `Deck 4 Aft · ↓2`, route and
  place lines) are centered in their box on the Round 2 since 1.6.1.
- **On board? and Remove star? (§4.4, §6), since 1.6.5 (G6; mockup
  `OnBoard`):** the title and the lines under it are centered in a 170 px
  column (`Ends today's countdown` / `All-aboard alerts off.` / `Undo in My
  info.` as one muted block; for Remove star? the event title and `9:00p ·
  On Air`), with no divider. The edge labels sit by the buttons the G0 check
  recorded (Back at the left middle, Down at the lower right, window y 130
  and 190): `Not yet` / `Keep` is plain muted text with a `‹`, `Hold: yes` /
  `Hold: remove` a pill 22 px in from the bezel with a `›`. The "On board"
  confirmation was already centered. The real button positions still need
  checking on the watch.
- **Alerts and notices, since 1.6.2 (G4; mockups `AlertReminder`,
  `AlertAllAboard`, `AlertToReserve`, `NoticeSchedule`, `ClashToast`):** every
  line is centered, including the event details body a reminder shows (the
  route line `↑2 decks · Fore → Mid`, `✓ Booked`, `✓ Reserved`, the star with
  `Starred` are centered as one run). The all-aboard alert for the day's
  all-aboard time shows Home's countdown (`ALL ABOARD IN`, the count with the
  warning sign in the warning window, ship and local times) over the same
  time-ashore arc and its end times, with `Select: Home` at the bottom;
  other all-aboard alerts (the test alert) keep the `IN 15 MIN` layout. On
  `PHONE NEEDED` the text is smaller so it clears the footer. The clash toast
  is a bordered rounded card over the middle of Today (200 x 70, two lines)
  instead of the bar at the bottom. Long alerts show the scroll arc (below)
  since 1.6.4.
- **Place card and Route screen, since 1.6.3 (GP; mockups `Place`,
  `Route`):** both are phone-built pages (§10.2, §10.3), laid out for the
  Round 2 on the phone. The place card is centered with short dividers
  (150 px), `Restroom · 30 m aft` in place of `Closest restroom · …`, and
  only `Select for route ›` as its hint (`Hold Select: restroom route`
  when there's no route). The Route screen puts its header in the top
  bar's label line (`ROUTE · FROM YOUR CABIN`, `CLOSEST TO` shortened to
  `NEAR`), centers the title and the lines under the steps between short
  dividers (110 px), keeps the steps left-aligned with their glyphs, and
  puts Home's event time and title on two lines. A step wraps to three lines
  there (two on the Time 2), so the longest Harmony arrival, `Playmakers
  Sports Bar & Arcade · stbd side`, shows whole (1.6.4).
- **Lists, since 1.6.4 (G5; mockups `Today`, `Directory`):** Today and the
  directory's lists keep the selected row in the middle on a rounded pill
  (14 px radius, 12 px in from the screen's edge, so the list is 236 px wide)
  with every line centered. The selected row is larger (a directory name in
  Gothic 24, an event title in Gothic 18, its second line in 14 bold); the
  rows above and below are smaller (14 bold, second line in 14) and muted,
  and short dividers (110 px) separate them, none beside the pill. Today's
  time sits on its own line above the title (`12:00p`, `NOW · ends 12:45` in
  the now color) on a group's first row and on the selected row, with the
  star and the clash `!` after it (in the cursor text color on the pill); a
  booked order adds `Meet 8:45a` to it and shows `✓ Booked` under the title,
  and a final show adds `Last chance` / `Only show` to it in the port accent.
  The venue is the line under the title. A directory event row has its time
  above its title the same way. Headers (`FORE`, `DECK 8 · MID`) and the
  `Connect your phone` message are centered. Under a place or area card the
  selection isn't centered: rows keep their height and the selected one gets
  a smaller pill, and the list narrows to the body column the card was laid
  out for.
- **Scroll arc, since 1.6.4 (mockup `Event`):** long pages (event details,
  route, place and area pages, alerts, the Ask card) show their scroll
  position as a short arc on the right edge beside Up and Down instead of the
  triangles: from -35° to 35°, radius 123, track `divider` 2 px, thumb
  `muted` 4 px sized to the share of the page on screen. Nothing shows when
  the page fits.
- **My info, since 1.6.5 (G6; mockup `MyInfo`):** the rows are centered on a
  236 px column (the lists' width) that runs down to y 232. The stateroom is an
  orange card (`port_accent`, as on the Time 2, since 1.6.13; blue before):
  `STATEROOM`, the number in Gothic 28 bold and `Deck 9 · Aft stairs`. The summary and directory rows are plain
  muted text and become a pill around their text, in Gothic 18 bold, when
  under the cursor; the `ON BOARD` undo row is a centered pill. Muster
  station, dining room, ship clock and last sync are labeled values with
  110 px dividers. On `Ship directory` the page scrolls by whole rows, so no
  label is cut under the top bar.
- **Ask, since 1.6.5 (G6; mockups `VoiceCard`, `PhoneAway`,
  `DictationFailed`):** the card is a 200 px column down to y 232 with
  centered rows: the label in 14 bold caps, the value in Gothic 18 bold
  (wraps, up to 66 px), no dividers. The hint is blue and centered; the
  watch breaks `Select: route · Hold: ask again` at its `·` onto two lines.
  A card with four rows drops the first row's label (`HEARD`) and narrows the
  gaps so it fits with a two-line hint; a longer one scrolls with the arc.
  The watch's own messages show as one Gothic 24 bold line in the middle
  with a muted detail under it (`Voice is heard on the phone`, `Bring the
  phone nearby, then hold Select to ask`) or, for `No answer from the
  phone`, `Hold: ask again` in blue near the bottom edge. From 1.6.7 the phone
  words the card for the Round 2 (`src/pkjs/textfit.js`): short hints
  (`Select: route`, `Select: alerts off today`, `Nothing to change · Hold: ask
  again`, `Undo: “Forget where I am”`), at most two lines, and row values cut
  at three lines. The Time 2's card is unchanged.

**Tools:** `tools/watch_size.py` checks both binaries against the 62 KB
budget; `tools/screens.sh <dir>` installs on each emulator in turn and saves a
screenshot walk of the main screens.
