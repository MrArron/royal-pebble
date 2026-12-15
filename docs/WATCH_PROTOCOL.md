# Phone ↔ watch protocol

How the phone companion (`src/pkjs/`) sends the watch (`src/c/`) today's slice of
the cruise over AppMessage. This is internal to the app; the cruise data bundle
that the phone stores is described in `DATA_FORMAT.md`.

## Time model

- **Cruise minutes:** every time sent to the watch is minutes since 00:00 ship
  time on the sail date (day 1). An event at 23:30 on day 2 is `1440 + 1410`; one
  that ends after midnight just has a larger end. Nothing wraps at midnight.
- **Watch day:** runs from 04:00 to 04:00 ship time. At 00:30 the watch still
  shows the evening before, including events Royal lists after midnight on the
  next date. Day index `d` covers cruise minutes `[d*1440 + 240, (d+1)*1440 + 240)`.
- **Now:** both sides compute it from the sail date and their own clock:
  `(days(today) - days(sailDate)) * 1440 + minutes since midnight`, with the same
  days-from-civil algorithm, so no time zones or text parsing are involved. The
  watch clock is assumed to be ship time (to confirm onboard).
- **After midnight:** Royal lists anything after midnight under the evening's
  date (live data: a 01:00 curfew dated the embark day, a 02:00 time zone change
  dated the evening before). So an event time before 04:00 is after midnight on
  its listed date. A departure before 04:00 or earlier than that day's arrival is
  after midnight too, and so is an all-aboard override before 04:00.
- **All-aboard**, in this order: an exact time (ship time) set per day; else
  Royal's gangway time (`mine.ports[].gangwayUp`, port-local, from login data)
  − ship offset ± the day's 5-minute steps (`docs/DESIGN.md` §12.3);
  else departure (port-local) − ship offset − buffer (default 30 min, 60 at
  tender ports: any day type containing `TENDER`). None on debark or sea days.
  Itinerary edits from Settings > Days (a skipped or added port, changed times)
  are applied to the day before any of this.
- **Rollover:** at 04:00 the watch sees that the current watch day differs from the
  slice's and asks the phone for a new slice (once per day change).

## Messages

All messages carry `msg_type` and, except watch→phone requests, `slice_id`
(increments per slice, 15 bits). Keys are in `package.json` (`messageKeys`).

### Phone → watch

A slice is `BEGIN`, `INFO`, one or more `EVENTS`, zero or more `ALARMS`, then `END`. The watch stages
everything and switches to the new slice only on `END` with the same `slice_id`.

| `msg_type` | Name | Other keys |
|---|---|---|
| 1 | BEGIN | `sail_date` (int `YYYYMMDD`), `day_index`, `day_kind` (0 port, 1 sea, 2 none), `day_status`, `day_location`, `all_aboard` (cruise minutes, −1 none), `local_offset` (minutes, local = ship + offset), `arrive`, `depart` (cruise minutes in ship time, −1 none), `terminal`, `terminal_text` (embark day's terminal arrival, below), `warn_period` (minutes before `all_aboard` of the first all-aboard alert and the bar's red section: 30, 60, 90 or 120; 30 when missing), `ship_name`, `sail_port` (the embark port's short name, empty when unknown), `cruise_starred` (starred events and personal entries in the whole cruise, ≤ 255), `event_count`, `theme` (0 light, 1 dark), `show_featured` (0/1), `is_demo` (0/1), `button_hints` (0/1: Home's button hints at every open), `reminder_lead` (minutes), `alarm_count`, and tomorrow's block (below) |
| 2 | INFO | `info_stateroom`, `info_deck`, `info_stairs`, `info_muster`, `info_dining`, `info_clock`, `info_sync` (display strings) |
| 3 | EVENTS | `event_first` (index of the first event in this chunk), `events` (bytes, below) |
| 5 | ALARMS | `alarm_first`, `alarms` (bytes, below) |
| 4 | END | — |
| 6 | NOTICE | `notice_count`, `notices` (bytes, below). No `slice_id`; sent after a slice. |
| 7 | STAR_ACK | `star_ack`: the phone saved every star change up to this `seq`. No `slice_id`. |
| 8 | DIR_PAGE | A ship directory page: `dir_ref`, `dir_title`, `dir_label`, `dir_rel` (only when known), `dir_lines` (pages with a heading: its card as Page lines), `dir_rows`. No `slice_id`; see Ship directory. |
| 17 | ROUTE_PAGE | A Route screen: `dir_ref` and `route_rest` (echoing the request's bit 0), `route_start` (echoed, event routes only), `route` (the page as Page lines), `dir_label` (Pebble Round 2 only: the header, for the top bar). No `slice_id`; see Route screen. |
| 20 | VOICE_CARD | The answer to a voice turn: `voice_seq` (echoing VOICE), `voice_card` (bytes). No `slice_id`; see Voice. |

`day_kind` 2 (none) means the date is outside the cruise; `day_status` then reads
e.g. `SAILS MAR 6` or `CRUISE ENDED`. Before the cruise, Home shows the
days-to-sail countdown (`docs/DESIGN.md` §4.5): the watch counts the days
from `sail_date` itself, and shows `sail_port`, `ship_name` and
`cruise_starred`. `cruise_starred` counts starred keys that still match the
schedule, whatever the Filters, plus personal entries.

`arrive` and `depart` are the itinerary's port-local times turned into ship time
(minus the day's offset), for the morning summary; a departure after midnight
is a larger number, as for all-aboard. None on sea days, no arrival on the
embark day and no departure on the debark day.

`terminal` is the embark day's terminal arrival appointment from login data
(`mine.arrival`, `docs/DESIGN.md` §4.3) in cruise minutes, ship time
(Royal's port time minus the day's offset), or −1. When Royal's value isn't
an `HH:MM` time, `terminal` is −1 and `terminal_text` has the text (≤ 23
bytes); otherwise `terminal_text` is empty. Both are empty on every other
day and without login data. Home shows the arrival card from 04:00 until
`terminal` (the text form until all-aboard), and the morning summary adds a
`Terminal arrival` line when it's a time.

Home's all-aboard countdown runs until `all_aboard` or `depart`, whichever
comes first. On the arrival card or the countdown, Hold Select says "I'm on
board" (`docs/DESIGN.md` §4.4); from then until the 04:00 boundary Home
shows the NEXT card and the top bar's right label reads `ON BOARD`. The phone
isn't told; see "On board" under Stored on the watch.

**Tomorrow's block** (the evening's tomorrow card, `docs/DESIGN.md` §5;
the watch only has today's events, so the phone works it out):

| Key | Value |
|---|---|
| `tmr_kind` | the next watch day's `day_kind`; 2 when it is outside the cruise, and the rest is then empty or −1 |
| `tmr_status`, `tmr_location` | as `day_status` and `day_location` |
| `tmr_arrive`, `tmr_depart`, `tmr_all_aboard` | as for today, cruise minutes, −1 none |
| `tmr_starred` | starred events and personal entries (≤ 255) |
| `tmr_featured` | featured events (≤ 255) |
| `tmr_first`, `tmr_first_start` | the first timed one of them: title (≤ 39 bytes) and start (−1 none) |
| `tmr_last`, `tmr_last_kind` | a show to catch: title (≤ 39 bytes) and 1 last chance, 2 only show, 0 none |
| `tmr_to_reserve` | starred events that need a reservation and aren't marked reserved (≤ 255) |

Counts follow the Filters like the day's events (hidden categories left out
unless starred). **Last chance** is the last performance of a featured show in
the cruise, matched by title (trimmed, any case) across all days; a featured
show on only once is an **only show** (`slice.finalShows`, `docs/DESIGN.md` §7.5). Of tomorrow's,
the earliest last chance is sent, else the earliest only show. Today's events
carry the same as flags 16 and 32 (Packed events).

String values are cut on the phone between UTF-8 characters to fit the watch's
buffers.

### Watch → phone

| `msg_type` | Name | Other keys |
|---|---|---|
| 10 | REQUEST | — (send a fresh slice) |
| 12 | DEMO_NEXT | — (demo data only: next variant) |
| 13 | STAR_CHANGES | `star_count`, `star_changes` (bytes, below): stars changed on the watch and not yet acked |
| 14 | SAVED | `saved_cutoff` (cruise minutes of the first starred event or alert the watch couldn't save, −1 when everything fit), `saved_bytes`, `saved_max` (the watch's storage limit). Sent after every save while the phone is connected; see Stored on the watch. |
| 15 | DIR_REQUEST | `dir_ref`: the ship directory page to send (0 = the decks). |
| 16 | ROUTE_REQUEST | `dir_ref`: a place page (a venue or an elevator bank), or from a voice card 400 for the route to your stateroom, 401 for the route to the closest restroom from where you are, 500 + D for the closest one on deck D (1.5.9) and 100000 + N for the route to cabin N said by voice; `route_rest`: bit 0 set for the route to its closest restroom; bit 1 set when the watch shows 24-hour time (1.6.3, for the times the phone writes on the page). Or, from Home, `route_start` (the event's start, cruise minutes) `route_venue` (its venue as the watch has it) and `route_title` (its title as the watch has it, 1.6.8) for the route to that event, with `route_rest` carrying only bit 1. |
| 18 | LOG | `log_entries` (bytes, see Usage log), `log_dropped` (entries lost since the last LOG because the watch's queue was full). |
| 19 | VOICE | `voice_seq` (the watch's turn number), `voice_text` (what dictation heard, ≤ 511 bytes since 1.7.9; the watch's buffer was 255, which cut long voice notes) and `voice_state` (bit 0: today's `I'm on board` flag is set; bit 1: the watch shows 24-hour time, so card times match it). Without `voice_text`, Select confirmed that turn's card (`I'm at...`). See Voice. |

(11 was an index-based STAR message, replaced by STAR_CHANGES.)

The phone also sends a slice by itself whenever the app starts (`ready`).

## Android companion app (PebbleKit Android 2)

Phase 0 of the native Android app checks whether an Android app can share the
watch with PebbleKit JS. The test app is `android/linktest/` (see its README).
What follows is read from the Core Pebble app's source (`coredevices/mobileapp`,
`libpebble3`, as of 2026-11-08) and PebbleKit Android 2 1.3.2, and **confirmed on
the Pebble Time 2 with a Pixel on 2026-11-13** (Royal Pebble 1.6.19, Pebble app
`coredevices.coreapp`): the app's NOTICE showed on the watch (watch ACKed), and
the app's log listed REQUEST, SAVED, LOG, DIR_REQUEST, ROUTE_REQUEST and VOICE
while PebbleKit JS answered them as usual.

- **The watch app has to list the Android app.** `package.json` has a
  `pebble.companionApp.android` entry naming the Android app
  (`io.github.mrarron.royalpricecheck`), with `required: false` and the
  latest GitHub release (which carries the APK) as its `url`. The Phase 0
  link test app was listed too until 1.6.28; it was dropped so store users
  aren't asked about it (`STORE_READINESS.md` D6).
  Without it the Pebble app never starts a PebbleKit Android 2 session for
  Royal Pebble, and every send from an Android app fails with
  `FailedDifferentAppOpen`. `required: false` means a phone without the
  Android app gets no "needs a companion app" error and nothing changes for it.
- **Both get every watch → phone message.** When Royal Pebble opens on the
  watch, the Pebble app starts PebbleKit JS and, because the app lists a
  companion, a PebbleKit Android 2 session too (`appMessageToMultipleCompanions`,
  on by default and not a user setting). Each message from the watch goes to
  both. Both answer it, so the watch can get two ACKs for one message; the first
  one settles it. The Android app should always ACK, never NACK.
- **Both can send.** PebbleKit JS sends as today. The Android app can send
  while Royal Pebble is open on the watch (the session ends when it closes) and
  can open it with `startAppOnTheWatch`. Messages from both go through the same
  AppMessage channel, so two senders must not interleave a slice
  (`BEGIN`…`END`); only one side should own slices at a time.
- **The app watches, too (1.6.39).** Because it receives every message, the
  app records what the watch reports even while PebbleKit JS serves (`WatchSeenStore`,
  rules in `royal/.../settings/WatchSeen.kt`): SAVED (bytes, cutoff, max) and the
  alert-fired entries (code 6) in LOG. It still only ACKs. This is a second,
  independent check for Ready to sail's "Watch has this data" and "Alerts tested",
  logged as `watch  [app] saw from the watch: ...` lines.
- **The Android app is optional.** If it isn't installed, the Pebble app tries
  to bind it, fails, stays quiet (`required: false`) and leaves the replies to
  JS. So the watch works with or without it.
- **Permission.** The Pebble app may ask the first time the Android app talks to
  Royal Pebble (Pebble app permissions, 2026-10); allow it.
- **Keys.** AppMessage keys are 10000 + the key's index in `messageKeys`
  (`build/js/message_keys.json`): `msg_type` 10000, `notice_count` 10026,
  `notices` 10027. Reordering `messageKeys` changes them for both phone sides.
- **Installing.** CloudPebble rebuilds the manifest from its own project
  fields and drops `companionApp`, so a build with this entry must come from
  `pebble build` (the `.pbw` in `build/`), installed by opening it in the
  Pebble app.

### App serves the watch (1.6.21)

The Android app (`android/`) can do everything PebbleKit JS does for the
watch: slices (`BEGIN`, `INFO`, `EVENTS`, `ALARMS`, `END`, then notices) and
every reply (`REQUEST`, `DIR_REQUEST` → `DIR_PAGE`, `ROUTE_REQUEST` →
`ROUTE_PAGE`, `VOICE` → `VOICE_CARD`, `STAR_CHANGES` → `STAR_ACK`, `SAVED`,
`LOG`, `DEMO_NEXT`). It doesn't port that code: it runs `src/pkjs/index.js`
itself in an embedded QuickJS (Zipline), so the two can't drift.

- **Two switches, both off by default.** The app's Settings > Watch and logs > **App
  serves the watch**, and on the settings page Me > Help > **Android app
  serves the watch** (`settings.androidServes`), which makes PebbleKit JS send
  and answer nothing (`index.js` `appServes()`). Both answer every message
  otherwise (see above), so turn on both or neither. With only the app's on,
  the two would interleave slices; with only the page's on, nothing answers.
- **Host.** `android/watch/src/main/resources/royalpebble/host.js` gives
  `index.js` what PebbleKit JS gives it: `Pebble` (`addEventListener`,
  `sendAppMessage` with its callbacks, `getActiveWatchInfo` from PebbleKit
  Android 2's connected watch), `localStorage`, `setTimeout`, `console`. It
  sets `__host.android`, so the app's copy ignores `androidServes`, and
  `__host.info` (`{version, commit, serves, wireLog}`, from `WatchHost`) for
  the usage log (1.6.22).
  `JsBundle` packs `src/pkjs` (shipped in the APK as Java resources) into one
  script.
- **Order.** `WatchServer` handles one thing at a time on one thread (the
  watch app opening = `ready`, a message, a due timer, a store change): it
  runs the JS, then sends its messages one at a time, each followed by its
  result (ACK = success), then fires due timers, as PebbleKit JS does.
- **Bytes.** `AppMessageCodec` turns the JS's message objects into
  AppMessages exactly as the Pebble app does for PebbleKit JS (libpebble3
  `PKJSApp`): arrays → bytes, strings → text (the Pebble app adds the NUL),
  whole numbers → int32 (uint32 past int32), other numbers cut to int32, null
  dropped. Messages from the watch reach the JS with key names, numbers and
  byte arrays of 0..255, as PebbleKit JS gets them.
- **Storage.** `localStorage` is the cruise store's folder
  (`files/cruise`, one `<key>.json` per key, `CruiseStore`'s layout), so the
  app's downloads and settings screens and the JS share one copy. Keys the
  app's screens changed are read again before each input; after a save (a
  download or pasted cruise, any settings screen's save, a star, reserved
  mark, pick or personal event, 1.6.23) the app calls
  `WatchHost.storeChanged(why)`, which logs an app `push` line and, while
  serving, fires `storechanged` in `index.js` (only the app does): a fresh
  slice right away, as after the settings page closes. Not serving, the
  watch gets it when Royal Pebble next opens. The JS settings page isn't used by the app, so PebbleKit JS's own
  storage and the app's are separate cruises. With no cruise downloaded in
  the app it sends no demo: an empty cruise sailing today, which the watch
  shows as No cruise today / `NO CRUISE YET` (My info's clock note: No
  cruise downloaded in the app), and Next demo does nothing (1.6.22). Before,
  a new install showed the demo even when PebbleKit JS had a real cruise.
- **Time.** QuickJS reads local time through the C library; the app sets
  `TZ` to the phone's zone and checks the engine's `getTimezoneOffset`
  against Android's (shown on the Watch card when they differ).
- **One sender.** `WatchLink` is the app's only way to the watch: one message
  at a time, and a `NOTICE` from background checks (`sendNotice`) waits for a
  slice under way to reach `END`.
- **The gate.** `android/watch` `WatchServerSessionTest` (`./gradlew
  :watch:test`, in CI) runs whole watch sessions through the app's
  `WatchServer` in QuickJS and through `index.js` in Node
  (`android/watch/src/test/js/session.js`), with the same saved data, clock
  and time zone (America/New_York), and compares every AppMessage key by key
  and byte by byte, and the storage left behind, usage log included. Both
  runs are the app (Node gets the same `__host`), so the gate checks the
  engines; where the app differs from PebbleKit JS on purpose (the `[app]`
  tag, no demo) `test/pkjs/companion.test.js` checks it. Sessions:
  no cruise saved (and a Next demo press) and a saved sailing with stars and a
  made-up cabin; each sends `ready`, `REQUEST`, four directory pages, place,
  restroom and event routes, five voice turns (a route, `I'm at` and its
  confirm, a restroom, an unanswered one), star changes (one matching, one
  not), two `SAVED` reports, a `LOG` and, an hour later, a `REQUEST`; the
  sailing also asks the route to the cabin, then a settings change saved by
  the app's screens, then the next watch day.
- **Wire log.** Settings > Watch and logs can log every message to and from the
  watch (`files/watch-wire.log`, the format of `AppMessageCodec.describe`,
  shared from the app). It holds cruise text: never commit one.
- **Test log (1.6.22; a file from 1.6.23).** Settings > Watch and logs > **Share log
  file** (the share sheet, a `royal-pebble-log-YYYYMMDD-HHMMSS.txt` from the
  app's cache through a FileProvider) or **Save to Downloads** (MediaStore on
  Android 10+) exports one text (`TestLog`), no clipboard and no size limit:
  a header (app version and commit, the bundled Royal
  Pebble JS version, phone, both app switches, the server's status, the
  app's saved cruise as ship and date, the watch last served with platform
  and firmware, the export time), the app's own lines
  (`files/watch-app.log`: switch changes, server start and stop with message
  and error counts, Royal Pebble opened while the switch is off, alerts the
  app sent and whether the watch took them), the usage log `index.js` keeps
  in the app's store (PebbleKit JS's is separate; it holds the watch's own
  entries, which the watch sends as `LOG`; its header gives the entry and
  dropped counts), and the wire log when it's on. Since 1.6.26 the app's
  lines also have `schedule` (the background schedule refresh: done with the
  download summary, skipped with the reason, or FAILED), and after any app
  download `stars` and `booked` (`N timed bookings, M matched schedule events
  (starred, booked), K shown as bookings (D dining reservations at their
  venues)`, plus the titles of shows and
  classes not in the schedule); `index.js useBundle` writes the same
  `booked` line to the usage log after a login download. The app passes
  `logCapChars` (4 M characters, `TestLog.LOG_CAP_CHARS`) in `__host.info`,
  so its usage log keeps five times PebbleKit JS's 768 K. **Test alerts**
  on the same card saves the time in `testAlerts` (as the settings page's Me
  > Test alerts) and pushes a slice: four test alerts 2 to 4 minutes later. The settings page's
  switch lives in PebbleKit JS and shows only in that side's log. Same line style as the usage log. Clear empties the app's lines and the
  wire log, not the usage log.

## Packed events

`EVENTS.events` is a byte array of events back to back, little-endian:

| Bytes | Field |
|---|---|
| 4 | `start`: int32 cruise minutes, −1 for untimed |
| 2 | `minutes`: uint16 duration, 0 if unknown |
| 1 | `flags`: 1 starred, 2 featured, 4 reservation needed, 8 personal entry, 16 last chance, 32 only show, 64 reserved (only with 4; kept when unstarred, shown only while starred), 128 booked (below) |
| 4 | `where`: where the venue is (below) |
| 1 | `age_min`: uint8 years, 0 = no minimum (Phase 4) |
| 1 | `age_max`: uint8 years, 0 = no maximum |
| 1 | `early`: uint8 minutes to arrive (or meet) before the start, 0 = none |
| 1 | `tags`: what-to-bring notes as bits (below) |
| 1 | title length `n` (≤ 63) |
| n | title, UTF-8 |
| 1 | venue length `m` (≤ 31) |
| m | venue, UTF-8 |
| 3 | booked only (flag 128): uint8 minutes from the meeting time to the start (0 none), uint8 guests (0 not known), uint8 kind (1 shore excursion, 0 other booking) |

**Booked** (`docs/DESIGN.md` §7.7): a timed order from login data
(`mine.orders`, `slice.bookedOrders`), sent as starred with flag 128 at the
day's port (the itinerary location, as `day_location` would show it) and
`where` Ashore. The watch shows `Meet 8:45a · ✓ Booked`, labels its details
`Excursion` or `Booking` and locks its star (hold Select does nothing and is
logged as such). It never needs reserving, so it isn't in the to-reserve
counts or alerts, and the phone never gets star changes for it. Hidden
categories don't apply.

`where` is worked out on the phone (`venues.whereFinder`: the built-in venue
table for the ship, the owner's edits from Settings > Cruise > Ship venues, and
the cabin deck read from the Me tab's Deck field). The watch has no ship
knowledge and only formats these numbers (`docs/DESIGN.md` §7.2), so other
ships need no watch change.

| Byte | Field |
|---|---|
| 0 | `deck`: the entrance deck to use, the one nearest the cabin (ties go to the lower deck); 0 = not known |
| 1 | `deck_to`: the venue has several entrances and there is no cabin deck, so show `Decks deck-deck_to`; else 0 |
| 2 | bits 0-1 position (0 none, 1 Fore, 2 Mid, 3 Aft); 4 Ashore (no deck); 8 `rel` is known |
| 3 | `rel`: int8, `deck` − cabin deck (negative = down), when bit 8 is set |

A venue that isn't in the table (and has no owner edit), or an event with no
venue, sends all zeros: the watch leaves the deck lines out.

**Age, arrive-early and tags** (Phase 4, `docs/DESIGN.md` §7.6) come from the
bundle's `infos` row (`docs/DATA_FORMAT.md`); an event without one sends four
zeros. The phone works all of it out, so the watch only formats numbers:

- `age_min` / `age_max` give `Ages 18+`, `Ages 17 & under` or `Ages 13-17`.
  Nothing when both are 0. The age filters are applied on the phone, before
  the slice is built.
- `early`: `start` − `early` is the time to be there. The watch shows `Meet
  7:45a` when `where` says Ashore (a picked shore excursion) and `Arrive by
  7:45p` otherwise. 0 for untimed events and for booked orders, which keep
  their own meeting byte.
- `tags` bits, each a fixed text on the watch, joined with ` · `:

| Bit | Watch text |
|---|---|
| 1 | Bring SeaPass |
| 2 | Weather permitting |
| 4 | Sign up at venue |
| 8 | Waiver needed |
| 16 | Athletic shoes |
| 32 | Swimwear or active wear |
| 64 | Limited spots, come early |
| 128 | Meeting spot on phone |

  The phone sets them from the event's notes (`src/pkjs/slice.js`), by Royal's
  note id first and keywords second (`docs/DESIGN.md` §7.6). Bit 64 is
  left off when `early` is set, since `Arrive by` already says it.

The four bytes make every event 4 bytes longer: about 640 bytes more for a
160-event slice, in the watch's memory and in its saved blob (storage version
9, below).

Chunks are at most 1500 bytes (watch inbox is 2048), about 20 events each. Events
are sorted with untimed entries first, then by start and title; at most 160 per
slice (a busy sea day has about 120). Categories hidden in Settings > Filters are
left out (Shop by default), except starred events, which always go. The watch decodes with bounds checks and
never parses text.

## Alerts

The phone sends an alert plan with every slice: all-aboard warnings at the day's
warning period (30, 60, 90 or 120 minutes; default 30, 60 at tender ports), 30
and 15 minutes before all-aboard (one buzz at 30 when the period is 30), and a reminder `reminder_lead` minutes (5/15/30,
default 15) before each starred event and personal entry. It covers today's and
tomorrow's watch days, so tomorrow's alerts still fire if the phone is away at the
04:00 rollover.

Each of those evenings also gets **to-reserve** alerts (`docs/DESIGN.md`
§8.3): at the Me tab's time (18:00 to 22:00 ship time, default 20:00), one per
starred event of the next watch day that needs a reservation and isn't marked
reserved, at most 5, all in the same minute. The watch shows them on one screen.

Only future alerts are sent, sorted by time, then kind, then `ref`, at most 24.
Settings > Me > **Test alerts** adds a test reminder 2 minutes (to an event 5 minutes after its
arrive-by time, so it shows `ARRIVE IN` and `Arrive by`), a test
all-aboard warning 3 minutes and a test to-reserve alert (two events) 4 minutes
after it is turned on and saved (anchored to that time, kept for an hour), to
check alerts on the watch with any data, before the cruise too. It is a switch:
turning it off and saving sends a slice without them, which cancels the ones
still to come, and it turns itself off after the hour.

`ALARMS.alarms` is packed like events, little-endian:

| Bytes | Field |
|---|---|
| 4 | `at`: int32 cruise minutes, when to buzz |
| 4 | `ref`: int32 cruise minutes, the all-aboard time or event start (−1 for an untimed event to reserve) |
| 2 | `extra`: int16, local offset (all-aboard), duration (reminder) or how many events there are to reserve in all (to reserve) |
| 1 | `kind`: 0 all-aboard, 1 reminder, 2 to reserve |
| 1 | `from`: "From" directions (reminders; 0 otherwise), below; plus 16 when the event is starred, needs a reservation and isn't marked reserved (the alert shows `Not reserved`); plus 32 for a booked order's reminder |
| 4 | `where`: as in events (reminders; zeros for all-aboard), but relative to the previous venue when `from` is a route |
| 1 | `early`: uint8, the event's `early` (reminders to starred events and personal entries; 0 otherwise). Phase 4 |
| 1 + n | title (location or event title), ≤ 31 bytes |
| 1 + m | venue (its short name), ≤ 17 bytes |
| 1 + k | previous venue's short name (route only, else empty), ≤ 17 bytes |
| 3 | only with `from` bit 32: the booked order's three bytes, as in Packed events |

A booked order's reminder fires `reminder_lead` minutes before its meeting
time (the start without one), counts down to that time, and has no "From"
directions; its venue is the port's name.

**Arrive-early reminders** (Phase 4, `docs/DESIGN.md` §8.1) work the same
way: with `early` set, a reminder fires `reminder_lead` minutes before `ref` −
`early` and counts down to that time (`ARRIVE IN 15 MIN`, or `MEET IN 15 MIN`
Ashore). `ref` stays the start, so clash warnings, "From" directions and
`previousStop` keep using the start. A reminder the watch adds itself (starring
on the watch) takes `early` from the event's own byte.

Texts are cut between UTF-8 characters. They are shorter than in events so alerts
take less of the watch's storage (they were first sized for a 4 kB cap). The venue table gives long venue names a short name for
alerts (`Main Dining Room 5` → `Main Dining 5`); other long names are cut.

**"From" directions** (`docs/DESIGN.md` §8.1) are worked out
on the phone (`venues.venueFinder().route`, `slice.previousStop`). A reminder
starts from the previous starred event or personal entry when that one starts
earlier and ends less than 15 minutes before this one starts, or overlaps it (no
length = 30 minutes); several qualify: the one that started last. It looks back
into the previous watch day, so an event just after 04:00 can start from a
late-night one. `from`:

| Bits | Field |
|---|---|
| 0-1 | the previous venue's position (0 none, 1 Fore, 2 Mid, 3 Aft) |
| 2-3 | 0 none: `where` is relative to the cabin (`↓2 decks from cabin`); 1 route: `where` is relative to the previous venue, whose entrance nearest to this venue's is the reference, and the watch shows `From <previous venue>:` / `↓1 deck · Fore → Mid`; 2 same venue (`Same venue`); 3 same area: same neighborhood, deck and position (`Same area · Deck 5`) |

No directions (0) when either venue is Ashore, isn't in the table or is missing.
A reminder the watch adds itself (starring on the watch) has none until the
phone's next plan.

The watch turns the plan into wakeups: at most 8 per app, at least a minute apart.
One is kept for the silent morning sync (cookie −2, about 04:30 ship time;
`docs/DESIGN.md` §8.5), so it schedules the next 7 alert minutes (alerts in the same minute share one) and
every launch, including one caused by a wakeup, schedules the next batch. The
wakeup cookie is the alert's `at`. Starring on the watch adds or removes that
event's reminder immediately. A launch by a wakeup shows only the alert screen
(Back returns to the watch face); the alert keeps its own copy because the fresh
plan the phone sends on launch no longer contains an alert that just fired.
While the on-board flag is set, all-aboard alerts whose `ref` falls on that
watch day get no wakeup, don't show when another alert shares their minute,
and aren't counted as missed; clearing the flag schedules them again.

## Schedule change notices

A re-sync (Download, or paste-in from the sync tool) can move or cancel starred
events. The phone checks each upcoming star against the new schedule
(`slice.reconcileStars`, rules in `DATA_FORMAT.md`), moves stars that follow a
rescheduled event and drops the rest, and queues a notice per change (at most 8).
It sends them in one NOTICE message after the next slice and forgets them once
delivered; undelivered ones wait for the next slice (e.g. the next app start).
Since 1.7.8 the Android app also sends moved and cancelled notices (kinds 0 and 1, with real `from`
and `to` cruise minutes) on its own after a download, for starred or booked events
(`ScheduleChangeNotify`); the watch shows them like the ones above.

`NOTICE.notices` is packed little-endian:

| Bytes | Field |
|---|---|
| 1 | `kind`: 0 moved (the star moved with it), 1 cancelled (star dropped), 2 check (several new times; star dropped); 4-8 booking notices (below). 3 is the watch's own `PHONE NEEDED` and never sent. The watch skips kinds above 8 (above 7 before 1.6.30) |
| 4 | `from`: int32 cruise minutes, the old start (−1 untimed) |
| 4 | `to`: int32 cruise minutes, the new start if moved, else `from` |
| 1 + n | title, ≤ 39 bytes |
| 1 + m | venue (the new one if moved), ≤ 23 bytes |
| 1 + k | old venue, only when a moved event changed venue, ≤ 23 bytes |

The watch buzzes (three short pulses) and shows them one at a time on a screen
like the alert screen: `SCHEDULE CHANGE / MOVED` with `Now 9:30p · Studio B` and
`Was 8:00p`. Times are formatted on the watch (12/24h), with the weekday when
not today. Up/Down step through them; Select or Back closes. Notices are not
stored. The same screen shows the watch's own `PHONE NEEDED` notice when some
starred events or alerts didn't fit in its storage (see Stored on the watch);
notices that arrive while one is on screen are added to it. While an alert is on screen they wait, and appear when it closes, so
they never cover an all-aboard warning.

### Booking notices

Since 1.6.20 the same NOTICE message carries price and check-in alerts, sent by
the optional Android companion app from its background checks (PebbleKit JS
sends none). The layout above is unchanged; `from` and `to` are −1, the title
is the add-on or the sailing (≤ 39 bytes), and `venue` and `old venue` are two
lines of text made on the phone (≤ 23 bytes each; first bold, second muted).
Prices and dates are formatted on the phone, so these lines don't follow the
watch's 12/24h setting. `pack.js` has the reference encoders
(`priceDropNotice`, `checkinOpenNotice`, `checkinDoneNotice`, `paymentNotice`,
tests in `test/pkjs/booking-notices.test.js`):

| `kind` | Head | Title | First line | Second line |
|---|---|---|---|---|
| 4 | `PRICE DROP` | the item | `Save $20.00` | `Was $109 now $89` |
| 5 | `CHECK-IN OPEN` | the sailing | `2 of 3 guests to go` or `Not checked in yet` | `Closes Dec 9` or `Check in on Royal app` |
| 6 | `CHECKED IN` | the sailing | `All guests checked in` | `Boarding 11:30a-12:00p`, or empty |
| 7 | `PAYMENT DUE` | the sailing | `$1,235 due Dec 20` | `In 5 days`, `Due tomorrow`, `Due today`, `Overdue` |
| 8 | `SCHEDULE UP` | the sailing | `412 events, 380 free` | `45 to reserve` or `Book in the Royal app` |

Kind 8 (1.6.30) is sent only by the Android app's background schedule refresh
(`ScheduleAlert.watchNotice`; `pack.js` has no encoder, PebbleKit JS never
sends it). A watch app before 1.6.30 skips it (kinds above its last).

Price watches (1.6.29, items not bought yet) use kind 4 too: the item, `Now
$25.00 (-17%)`, and `Was $30.00 when set` (or `Below your $70.00` for a watch
on the user's own price), so the watch needs no change.

Amounts show cents below $100 and whole dollars from $100 (both prices in
whole dollars when either is), so two prices fit one line. The top bar reads `Booking` on these and `Schedule` on the others.
A watch app before 1.6.20 would show kinds 4-7 as `CANCELLED`, so install
1.6.20 or later on the watch before the Android app sends them. An Android-app NOTICE needs no slice and doesn't touch stars, so
it can't disturb a JS sync, but it shouldn't be sent between `BEGIN` and `END`.

## Star changes

Holding Select on the watch stars or unstars an event right away (flag and
reminder) and queues the change (`src/c/stars.c`) until the phone confirms it
saved it, so a star made with the phone away, on a slice loaded from storage or
while a send fails, isn't lost. Events are identified by content, not by index
in a slice:

- The queue keeps one entry per event (start, title and venue, cut to 39 and 23
  bytes like notices, plus the watch day for untimed entries and the sail date);
  a later change to the same event replaces it.
- **Reserved** (`docs/DESIGN.md` §7.3) goes the same way: a short Select on
  the details of a starred event that needs a reservation toggles flag 64 and
  queues a change with bit 1 of `on` set. Star and Reserved changes of one event
  are separate entries. The phone keeps the mark with the stars under
  `R|` + the star key, so it has its own change time and the latest change wins
  as for stars. At most 8; a ninth event drops
  the oldest. Saved in persistent keys 30-33.
- The watch sends the whole queue after every star change, after every slice it
  receives, and when the phone connects again. A failed send is retried 3 times,
  5 seconds apart.
- Each slice that arrives while changes are queued gets them re-applied before
  it is shown, so the phone's first slice after a reconnect (which doesn't know
  about them yet) doesn't undo them.
- The phone matches each change against the schedule and personal entries the
  way `buildEvents` placed them: same start in cruise minutes (a listed time
  before 04:00 is after midnight on its listed date), or for untimed entries the
  same watch day, and the same title and venue as far as the watch kept them.
  It saves the result in its stars and replies STAR_ACK with the highest `seq`;
  the watch then drops those entries.
- **The latest change wins.** The phone keeps when each star last changed
  (`starTimes`, ms): the watch's changes carry their time (`time(NULL)`, UTC),
  and the settings page reports when each of its changes was made. A change
  older than the one already saved for that star is skipped. When the phone
  skips or can't match a change, it sends a fresh slice after the ack so the
  watch shows the phone's state. The watch's clock is set by the phone, so the
  two agree.
- A star that follows a rescheduled event keeps its change time under the new
  key. On each new bundle the phone drops change times of events no longer
  listed, unless they are personal entries or still starred.

`STAR_CHANGES.star_changes` is packed little-endian:

| Bytes | Field |
|---|---|
| 4 | `seq`: int32, increases with every change on the watch |
| 4 | `at`: int32 seconds since 1970 UTC, when it was made |
| 4 | `sail`: int32 days since 1970 of the sail date the change belongs to |
| 4 | `start`: int32 cruise minutes, −1 for untimed |
| 2 | `day`: int16 watch day of the slice it was made on (matches untimed entries) |
| 1 | `on`: bit 0 the new state (starred, or reserved); bit 1 set when the change is to Reserved rather than the star |
| 1 + n | title, ≤ 39 bytes (may end mid-character) |
| 1 + m | venue, ≤ 23 bytes |

At most 83 bytes each; the watch's outbox is 768 bytes.

## Stored on the watch

The watch saves what it needs without the phone after every slice and star change
(`src/c/store.c`), and loads it at launch. It is one blob in the packed layouts
above, spread over 256-byte values (keys 40 on):

1. Header (59 bytes: sail date, settings bits (1 dark theme, 2 featured, 4
   demo, 8 always show button hints, 16-32 the warning period as 30 minutes
   times one more than their value, so older blobs read 30), reminder lead, slice id, day
   index and kind, all-aboard, local offset, cutoff, alert and event counts,
   the cruise's starred count, then arrive and depart, and tomorrow's kind, arrive, depart, all-aboard,
   first start, starred and featured counts, last kind and to-reserve count,
   then the terminal arrival), then the day's status and location, My info's
   seven texts (the dining room after the muster station), the ship name, and
   tomorrow's status, location, first and last, then the sail port and the
   terminal arrival text. (Storage version 10 since 1.4.8, which added My
   info's dining room; version 9 from 1.4.2 added the Phase 4 bytes. A blob
   saved by an older version is ignored until the phone sends a slice.)
2. Alerts, then events, each as packed above, in time order.

The blob's budget follows `persist_get_max_size()`: the limit minus 1.5 kB kept
free (for the star queue and later needs), at most 10 kB. With the old 4 kB cap
that is 2.5 kB. The Pebble Time 2 (the owner's watch and the emulator) reports
1 MB, so a whole day fits: a real sync saved 2.6 kB. The cutoff warning below is
a safety net for watches with less.
Normally it saves **the whole day**: every alert still to come and every event
that hasn't finished. Only when that is over the budget does it fall back to
priorities, taking until the budget is full, in this order:

1. alerts in the next 12 hours;
2. starred events and personal entries in the next 12 hours (untimed ones too);
3. later alerts;
4. featured events in the next 12 hours, soonest first;
5. other events in the next 12 hours, soonest first.

Finished events aren't saved. With priorities, the first starred event (step 2)
or alert that doesn't fit is the **cutoff**: without the phone the watch is missing things
from then on. The watch shows a one-time `PHONE NEEDED` notice ("Open Royal
Pebble near your phone before 3:40p"), again only if the cutoff moves earlier or
the one shown has passed (the last one shown is kept in key 5). It also sends
SAVED, and the phone's settings page shows the cutoff while it is ahead, plus
how much storage the saved schedule uses.

The storage has a version (4 since the blob, 5 with the summary fields); a
different version is ignored and the watch waits for the phone. With the phone
away the app still shows the countdown and next events, and alerts keep firing.
After the 04:00 rollover without a new slice, Home says to connect the phone
instead of showing yesterday. Stars made on a stored slice are queued like any
other (see Star changes) and reach the phone once it is back.

Home's button hints (`docs/DESIGN.md` §4.6) keep their own count in
persistent key 7, outside the blob: a hints version and the user opens that
showed them. They show on the first 3 opens by the user (not an alert wakeup or
an install) once Home is on top with its data, and on every such open while
`button_hints` is 1. A version other than the watch's `HINTS_VERSION` restarts
the count, so raising it after an update adds a button shows them again.
Version 2 added `Hold: on board` beside Select on the arrival card and the
countdown.

**On board** (`src/c/onboard.c`, `docs/DESIGN.md` §4.4) is watch-only,
in persistent key 9 outside the blob: int32 sail date (days since 1970), int32
watch day and int32 cruise minute it was set. It counts only while the sail
date matches and the watch day is the current one, so it ends by itself at
04:00. Undo (My info's `ON BOARD` row) deletes the key.

## Morning summary

The summary card (`src/c/summary_window.c`, `docs/DESIGN.md` §5) is
drawn from the stored slice, so it works without the phone. It replaces Home on
the first user open (`APP_LAUNCH_USER` or quick launch, not an alert wakeup or
an install) of each watch day once the slice is today's; from 20:00 that first
open shows tomorrow's card instead (none on the last evening). A launch with
yesterday's slice shows it when today's arrives, if Home is still on top.
Persistent key 6 holds the last card shown by itself: the sail date's days and
`watch day * 2`, plus 1 for tomorrow's card. My info's top row reopens it any
time (`Tomorrow's summary` from 20:00).

Today's counts come from the day's events on the watch, so stars made on the
watch count. On a slice loaded from storage, finished events aren't there, so
the count covers the rest of the day.

## Ship directory

The directory at the bottom of My info (`docs/DESIGN.md` §10.1) is built on
the phone (`src/pkjs/directory.js`) from the venue table, the owner's venue
edits and the cabin deck, one page at a time: the watch sends DIR_REQUEST when
a directory screen opens and the phone answers with DIR_PAGE. Pages are
reference data the phone always has, so the watch keeps only the pages of the
screens that are open and stores nothing. With the phone away (not connected,
the request fails, or no answer within 8 seconds) the screen says `Connect your
phone`, and Select asks again.

Right after the app opens, the phone script takes a while to start (10-16 s on
the owner's phone), and a request sent then fails with `NOT_CONNECTED` (or
`APP_NOT_RUNNING`). The directory and Route screens then keep loading, wait up
to 25 seconds for any message from the phone (its `ready` slice) and send the
request again; only after that do they say `Connect your phone`. Each request
waits once.

`dir_ref` is the phone's name for a page; the watch only echoes it back and
ignores a DIR_PAGE whose ref isn't the one it is waiting for. Currently: 0 the
decks, 1 the areas, 100 + deck, 200 + area (the seven neighborhoods in Harmony
order, then `Other places`, then Ashore), 300 the elevator banks, 301 + bank
(0 fore, 1 aft; ships with a map only), 1000 + place (its index in the
directory's list, sorted by name; a ref that no longer matches gets a `Not
found` page), 30000 + a place page's ref for its last row, `Flag a map
problem` (Map check; place and bank pages on a ship with a map, with a saved
cruise). Asking for a flag ref makes the phone save a map note (what the place
page showed and where the route starts) and answer with a `Map check` page
saying `Flagged`. The watch needs nothing new for it: the row is an ordinary
item whose ref opens a page, and a second request for the same flag within a
minute (a retry) saves nothing more.

- `dir_title`: the top bar's left side (`Ship`, `Deck 5`, `Area`, `Place`).
- `dir_label`: the top bar's right side (`by deck`, `by area`), replacing the
  day's status. `dir_rel` (int, decks from the cabin, deck pages only) replaces
  it with a drawn `↓1 deck` or `your deck`.
- `dir_lines` (1.6.3; pages whose first row is a heading: place pages, area
  pages, the Map check page): the heading's card as Page lines (below),
  built on the phone (`src/pkjs/pagelines.js`, `placeLines`) for the watch
  it talks to. On a place page (`docs/DESIGN.md` §10.2) it is the name; for
  an elevator bank its line (`Aft · Decks 3-17`), `STOPS AT` and the deck
  chips (the cabin's deck filled); where the place is (`Deck 4 · Mid`, in
  the port accent when `Ashore`) and, without a FROM block, how far from the
  cabin (`↓1 deck from cabin`, `On your cabin deck`); its area; `Closest
  restroom · 30 m aft` (two lines with a deck change) and `Hold Select for its
  route`; then the Ship GPS block: a divider, the FROM header (`FROM YOUR
  CABIN`, `FROM STUDIO B`), the line (`↓1 deck · 160 m fore`), `Spot
  approximate` when the spot is, `Select for route ›` and a divider. With no
  stateroom on the Me tab the block is the hint `Add your stateroom on the
  phone for walking directions`; with no route from the start (a stateroom the
  map doesn't know) it is left out but the restroom line stays. The phone
  works all of it out (`directory.js` with `shipmap.js`, `gpstext.js` and
  `routestart.js`); there is no GPS block ashore, for venues with no deck and
  on ships with no map. Units (feet, metres or steps) are the phone's
  setting. On the Pebble Round 2 the card is centered, the restroom line reads
  `Restroom · 30 m aft`, its hint is left out when Select has one, and the
  dividers are short (`docs/mockups/round/Place`). Until 1.6.2 the phone sent
  `dir_where`, `dir_gps` and `dir_bank` and the watch laid the card out
  itself.

`dir_rows` is rows back to back, little-endian, in one message (at most 40 rows
and 1500 bytes; when a page has more, the phone ends it with `N more`):

| Bytes | Field |
|---|---|
| 1 | `kind`: 0 header (small caps; the cursor skips it), 1 item, 2 event, 3 heading |
| 2 | `ref`: uint16, the page Select opens (items; 0 = none, drawn muted) |
| 4 | `start`: int32 cruise minutes (events), −1 otherwise |
| 2 | `minutes`: uint16 duration (events) |
| 1 | `flags`: events, as in Packed events (the watch draws the star); items, 1 = drawn muted though Select opens it (elevator banks) |
| 1 + n | line 1, ≤ 39 bytes: the name, title or header text |
| 1 + m | line 2, ≤ 31 bytes: an item's sub-line, or a place heading's area |

The heading row's `flags` (1.6.3): 1 a place page, whose heading takes the
cursor first, drawn without the highlight, so the page opens at its top (long
pages show scroll arrows); 2 Select opens the route to the place; 4 Hold
Select opens the route to its closest restroom. Its line 2 is the Route
screen's header until that page comes (`FROM YOUR CABIN`); the area is on
the card. `dir_rows` and `dir_lines` together are at most 1900 bytes (rows get
1500 at most, less when the card is long).

The watch formats event times (`2:00p - 3:00p`, `Now · until 3:00p`, `All
day`) so they follow its 12/24h setting. A place page lists what's on there for
the rest of the watch day as the watch's lists show it: events and personal
entries at the venue (its aliases included) that haven't finished, with hidden
categories left out unless starred.

## Route screen

On a place page (`docs/DESIGN.md` §10.3), Select asks for the walking route
to the place and Hold Select for the route from it to its closest restroom: the
watch sends ROUTE_REQUEST with the page's `dir_ref` and `route_rest`, and the
phone answers with ROUTE_PAGE (`directory.routePage`). The watch offers Select
and Hold Select as the heading row's flags say (2 and 4). `dir_ref` 400 (`REF_CABIN`, only from a voice
card) is the route to your stateroom from where routes start now (§10.4),
401 (`REF_REST_HERE`) the route from there to the closest restroom, 500 + D
(`REF_REST_DECK`, 1.5.9) the closest restroom on deck D (`closest restroom on
deck 5`), and 100000 + N (`REF_TO_CABIN`, 1.5.8) the route to cabin N said by
voice (the number lives only in the ref; `route_rest` 0); none has a place
page. Refs travel as int32 everywhere they go (`voice_card`, ROUTE_REQUEST and
ROUTE_PAGE `dir_ref`, the Route screen, the watch log's screen detail); only
directory rows carry a uint16 ref, and those are place pages and their flag
rows (30000 + ref, under 65536), never these. As with directory pages, nothing is
stored; the watch ignores a page that doesn't match its request, and with the
phone away (not connected, the request fails, or no answer within 8 seconds) it
says `Connect your phone`, and Select asks again. A request sent before the
phone script is up waits for it, as on directory pages.

- The route to a place starts where the place page's FROM block does (§10.4) and
  goes to the entrance that route reaches (an elevator bank: its lobby on the
  best deck).
- The restroom route starts at that entrance (the one the place page's
  `Closest restroom` line is measured from), so it works with no stateroom too.

From Home (§4.1), Select asks for the route to the NEXT card's event: the
request carries `route_start`, `route_venue` and `route_title` instead of
`dir_ref` and `route_rest`, and the phone answers with `dir_ref` 0, `route_rest` 0 and the
same `route_start` (`directory.eventRoutePage`). The venue may be cut short on
the watch, so the phone matches it against the day's events starting then. The
route starts where you'll be before the event (§10.4, with the event as the
target), and under the steps the page has the event's time and title instead
of the summary (`12:00p Name That Tune Trivia`, the time in the watch's 12/24h
setting from `route_rest` bit 1; on the Round 2 on two lines). The title is the
matched event's, or, when the phone finds no match (no bundle, or its events
differ from the watch's slice), the watch's own `route_title` (1.6.8), so it
always shows.

`route` is the whole screen as Page lines (1.6.3, `pagelines.routeLines`):
the destination (`Royal Theater`, `Restroom`), the header (`FROM YOUR CABIN`,
`CLOSEST TO ROYAL THEATER`; on the Round 2 it goes in the top bar as
`dir_label`, `CLOSEST TO` shortened to `NEAR`), a divider, the lead line
(`Same area · your deck`, or a message such as `No route found` with no
steps), each step with its glyph (walk, cross the ship, elevator, stairs,
arrive; at most 8, a longer route keeps the arrival last; its whole text,
wrapping to two lines, three on the Round 2, since 1.6.4), then, when any is
there, a divider and the lines under the steps: a restroom's `Deck 5 · Fore`,
the summary (`↓2 decks · 100 m in all`, `Same deck as Royal Theater`; `in all`
is dropped when the planner isn't sure) and an event route's time and title.
Units are the phone's setting, as on place pages. Until the page comes, and
with the phone away, the watch draws the same layout itself: the title and
header it was given, a divider and `Finding route…` or `Connect your phone` /
`Select tries again`. Until 1.6.2 `route` held the texts and steps packed
for the watch's own layout.

## Page lines

A page the phone lays out and the watch draws line by line (1.6.3,
`src/c/lines.c`, `src/pkjs/pagelines.js`): a directory heading's card
(`dir_lines`) and the Route screen (`route`). The watch has no wording or
layout of its own for them, so a new phone-built screen costs the watch
almost nothing. Lines follow each other:

| Bytes | Field |
|---|---|
| 1 | `style`: bits 0-1 the font (0 Gothic 14 bold, 1 Gothic 18 bold, 2 Gothic 24 bold), bit 2 centered, bits 3-5 the color token (the watch theme's field: 1 text, 2 muted, 3 divider, 4 port accent, 5 sea accent; the watch reads only these 3 bits since 1.6.8, so a token can't point past the theme), bits 6-7 unused |
| 1 | `glyph`: 0 none, 1 an up arrow before the text, 2 a down arrow, 3 a `›` after the text, 4 a divider (no text), 5 deck chips, 8 + n a route step's glyph n (0 walk, 1 cross the ship, 2 elevator, 3 stairs, 4 arrive) with the text after it, left-aligned |
| 1 | `space`: int8, pixels down from where the last line ended to this line's top |
| 1 | `max_h`: the text's wrap limit in pixels (one line: 14, 18 or 24 for the three fonts); a divider's inset from each side |
| 1 + n | the text (≤ 63 bytes); deck chips: the cabin's deck (255 none), then the decks |

The watch draws each text in a box at most `max_h` tall, with an ellipsis,
and moves down by its measured height (by nothing for an empty text or a
divider; by 23 px per row of 7 chips). The phone lays pages out with one
line's height per font (14, 18 and 24 px; `lines.h` `LINE_H14` to
`LINE_H24`), so a text that wraps pushes the rest down on its own. On the
Pebble Time 2 the pages are pixel for pixel the 1.6.2 screens; on the Pebble
Round 2 (`Pebble.getActiveWatchInfo().platform` is `gabbro`) they are
centered, with short dividers (`docs/mockups/round/Place`, `Route`).

## Text budgets

The phone words what the watch draws, so the wording stays out of the C code
(1.6.7, `src/pkjs/textfit.js`). It picks a watch from
`Pebble.getActiveWatchInfo().platform`; a missing or unknown watch is the
Pebble Time 2 (`emery`), whose text is exactly what it was before. For the
Pebble Round 2 (`gabbro`, 168 px text column inside the circle) it works in
characters per line, estimated from Gothic Bold's average glyph and checked on
the emulator: 28 at Gothic 14, 23 at Gothic 18 and 20 at Gothic 24. The Time 2
columns, used by the tests only, are 32, 26 and 22.

- **Page lines** (`pagelines.js`): on the Round 2 each text is fitted to the
  lines its box holds (`max_h` over the font's line height; a route step has
  two characters less for its glyph). A text that doesn't fit is first
  shortened (`Same deck as X` becomes `Same deck: X`), then cut at a word with
  an ellipsis.
- **Voice card** (`voicecard.js`, `answer(..., platform)`): the hint has a short
  Round 2 form (`Select: route to X` becomes `Select: route`; `Select: all-aboard
  alerts off for today` becomes `Select: alerts off today`), never more than two
  lines, and a two-part hint (`a · b`) has each part on its own line (the watch
  splits at the `·`). Row values are cut at three lines of Gothic 18.
- The packed card and its byte limits (47 for the hint, 63 for a value) are the
  same for both watches. `test/pkjs/textfit.test.js` checks that no hint, row,
  place-page line or route line goes over its budget on either platform, and
  that the Time 2's text is unchanged.

## Voice

Ask (`docs/DESIGN.md` §11, `src/c/ask_window.c`, `src/pkjs/voicecard.js`).
Hold Select on Home or on a Route screen
opens the Ask screen and starts the Pebble app's dictation (its own confirm
step off). With the phone away the screen says `Voice is heard on the phone`
and nothing is dictated. What was heard goes to the phone in VOICE with a new
`voice_seq`; the screen shows `HEARD` and waits up to 10 s. The phone answers
with a VOICE_CARD for that `voice_seq` (cards for older turns are ignored),
and the watch draws it as sent: it has no place names or wording of its own.
A cancelled dictation, or one the system already explained (no speech, no
connection), closes an Ask screen that has nothing on it yet.

**Voice notes** (1.6.38, no watch change): a phrase that starts with `note` or
`bug report` is not a place question. The phone answers with an ask-again card
(`SAVED  Note in the log`) and writes the words after it to the usage log as a
`note` entry, `NOTE: ...` or `BUG REPORT: ...` plus the voice turn number, with
the log's usual time stamp (day and minute). Notes are cut at 330 characters.
With nothing after the word, the card says `Say note, then the words` and
nothing is logged. The note shows in the exported log and the settings page log.
Since 1.7.8 the word may also come in the first few words (`make a note that`,
`please note`, `new note`, `note to self`) or last (`... cutting me off, note.`),
unless the rest is a place question the matcher can route.

`voice_card`, little-endian:

| Bytes | Field |
|---|---|
| 1 | `action`: what Select does. 0 ask again, 1 open the Route screen for `ref`, 2 confirm (VOICE without text, then the screen closes), 3 set or clear `I'm on board` on the watch (`docs/DESIGN.md` §4.4; logged as entry 14), then close |
| 1 | `flags`: 1 the route is to the closest restroom from `ref`; 2 (action 3) on board, else back ashore |
| 4 | `ref`: int32, a place page's `dir_ref` (action 1), else 0 |
| 1 | how many rows (at most 4) |
| 1 + n, 1 + n | each row: label (`HEARD`, `FROM`, `TO`, `YOU'RE AT`, `TRY`; ≤ 15 bytes, empty for none) and value (≤ 63 bytes; wraps to 3 lines) |
| 1 + n | the hint line (`Select: route · Hold: ask again`), ≤ 47 bytes |
| 1 + n, 1 + n | action 1 only: the Route screen's title and header until its page comes (≤ 31 bytes each) |

Byte limits, as built (1.5.2 to 1.5.12). Each limit is the watch's buffer
in `src/c/ask_window.c` less its NUL; the phone cuts to the same numbers
(`LABEL_MAX`, `VALUE_MAX`, `HINT_MAX`, `TITLE_MAX` in `src/pkjs/voicecard.js`,
at a whole UTF-8 character with `pack.utf8`):

| Text | Max bytes | Watch buffer | Note |
|---|---|---|---|
| `voice_text`, the transcript (VOICE) | 255 | `heard`, 256 | Copied with `snprintf`, which can cut a multi-byte character at byte 255; the settings page's test box takes at most 255 characters |
| row label | 15 | `LABEL_LEN` 16 | |
| row value | 63 | `VALUE_LEN` 64 | |
| hint line | 47 | `HINT_LEN` 48 | Also holds the watch's own hints (`Matching on the phone...`) |
| route title, header | 31 each | `VALUE_LEN / 2`, 32 | |
| rows | 4 | `ROWS_MAX` | Extra rows are dropped on both sides |

A full card is at most 7 + 4 × (16 + 64) + 48 + 2 × 32 = 439 bytes, well
inside the watch's 2048-byte inbox; VOICE fits the 768-byte outbox.
The usable text is one byte less than each buffer (255 for the transcript, 47
for the hint).

Select on a route card opens the Route screen in the Ask screen's place (and
closes a Route screen already open), which asks for its page with
ROUTE_REQUEST as usual. Hold Select asks again; Back closes. The phone answers
the fixed commands first (on board, departure, tomorrow, muster, my cabin,
nearest restroom), then the voice matcher (`src/pkjs/voice.js`, 1.5.8): its
route cards use place page refs (the nearest member of a group or elevator
bank, chosen by the planner from where routes start now), 401 or a place's
restroom route (`flags` 1), 400, 500 + a deck, or 100000 + a spoken cabin
number. Demo data is answered like real data.

Where routes start (1.5.9, `docs/DESIGN.md` §10.4 and §11): `I'm at X` is
an action 2 card (`YOU'RE AT X`); the phone saves X as the spoken start as
soon as the card is sent (1.5.10), and its confirm (VOICE without text for that
`voice_seq`) or a new turn keeps it. Back isn't sent to the phone, so the card
says to undo with `Forget where I am`, which clears it on its confirm. `from X to Y` is an action 1 card from X: when the
watch then asks for that ref's Route screen, the phone plans it from X (for as
long as the watch keeps asking for that route); with `I'm at X, how do I get to
Y` X is saved when the card is sent. The watch knows none of this: it sends the
same messages as for any card.

## Usage log

The watch's part of the usage log (`docs/PROJECT_BRIEF.md`, "Usage log";
`src/c/usage.c`). The watch records what happens on it as small fixed
records, keeps them in a queue and sends them to the phone in LOG messages; the
phone turns each into a line of text (`src/pkjs/log.js`, `watchEntry`) and adds
it to its log at the watch's time, in time order. The watch never formats log
text.

- **Queue:** at most 800 entries (about 12.8 KB of heap), in persistent keys 89
  (head, count, entries dropped, capacity) and 90-139 (16 entries each). A queue
  saved by the earlier 200-entry version (keys 90-102, no capacity) is carried
  over on the first open. When it's full the oldest entry is
  dropped and counted; the next LOG reports the count and the phone logs it.
- **Sending:** while the phone is connected, 1.5 s after the latest entry (so a
  burst goes in one message), at most 40 entries per LOG. The watch drops them
  once the message is delivered (the AppMessage ack), then sends the rest. A
  failed send is tried again in 5 s, 3 times at most; the next entry, a
  reconnect or the next open tries again. Requests the user is waiting for
  (directory pages, routes) retry when the outbox is busy, so a LOG never blocks
  them.
- **Saved:** entries are written to storage as they're added while the phone is
  away, and the whole queue when the app closes. With the phone connected they
  usually reach it within seconds.

`LOG.log_entries` is entries back to back, 16 bytes each, little-endian:

| Bytes | Field |
|---|---|
| 4 | `at`: int32 seconds since 1970 UTC (`time(NULL)`), when it happened |
| 1 | `code` (below) |
| 1 | `x`: uint8 |
| 2 | `a`: int16 |
| 4 | `b`: int32 |
| 4 | `c`: int32 |

**Battery** values are the percent, plus 256 while charging and 512 while
plugged in. **Screens:** 1 Home, 2 summary card, 3 Today, 4 event details,
5 My info, 6 ship directory page, 7 route to a place, 8 route to a restroom,
9 route to Home's next event, 10 alert, 11 notice (schedule change or `PHONE
NEEDED`), 12 `On board?`, 13 `Remove star?`, 14 Ask. A screen's **detail**: Home, what its main card shows (below); the
summary card, 1 for tomorrow's; event details, the event's start; a directory
page or a route to a place or restroom, its `dir_ref`; a route to an event, its
start; an alert, its `at`; `On board?`, 1 once confirmed; `Remove star?`, the
event's start (the phone's `unstarred on the watch` entry right after the view
means Hold Down removed the star; none means Back kept it); Ask, the voice turn. **Home's card:** 0 loading or no phone, 1 days to
sail, 2 connect your phone (a new day with no slice), 3 no cruise today, 4
all-aboard countdown, 5 NEXT (starred), 6 FEATURED, 7 NOW (in progress), 8
nothing starred today, 9 terminal arrival (embark day).

| `code` | Entry | `x` | `a` | `b` | `c` |
|---|---|---|---|---|---|
| 1 | app opened | launch reason (`AppLaunchReason`: 1 you, 3 alert, 5 quick launch...; 100 the morning sync) | battery | free memory (bytes) | bit 0 phone connected, bit 1 schedule loaded from the watch's storage |
| 2 | app closed | — | battery | seconds open | lowest free memory while open (bytes) |
| 3 | screen view ended | screen | scrolls (Up/Down that moved something) | seconds on screen | detail |
| 4 | button | screen | button: 0 Back, 1 Up, 2 Select, 3 Down; +16 long press; +32 did nothing | row or cursor (−1 none) | detail |
| 5 | alerts scheduled (when the plan's wakeups change) | wakeups scheduled | alerts in the plan | first wakeup's `at` (−1 none) | last wakeup's `at` |
| 6 | alert fired | its kind (as in ALARMS; 255 not in the plan) | seconds late | `at` | 1 it opened the app, 0 the app was open |
| 7 | alert closed | 0 Back, 1 Select | seconds shown | `at` | — |
| 8 | alerts missed (their time passed with the app closed and no wakeup came) | how many alert minutes | — | first `at` | last `at` |
| 9 | wakeup not scheduled | — | the error (`E_RANGE` −8, `E_OUT_OF_RESOURCES` −7...) | `at` | — |
| 10 | battery (hourly while the app is open) | — | battery | — | — |
| 11 | phone connection | 1 connected, 0 lost | — | — | — |
| 12 | message error | 0 not delivered, 1 phone's message dropped, 2 outbox busy | `AppMessageResult` | `msg_type` (0 unknown) | — |
| 13 | storage error | 0 schedule, 1 star queue, 2 usage log, 3 other | the status (negative), or the bytes written when short; −5 (`E_OUT_OF_MEMORY`) when the schedule's save or load buffer couldn't be allocated | persistent key (0 for −5) | bytes asked for (−5), else — |
| 14 | on board (§4.4); the phone writes `onboard set` or `onboard undo` | 1 set, 0 undo | — | ship time (cruise minutes) | — |
| 15 | morning sync (§8.5) | 0 set (when it changes), 1 synced, 2 phone unreachable, 3 timed out (phone connected, no slice), 4 fired with the app open | 0 set: the error when none is set; 1-3: seconds until the slice came, or waited | 0 set: when (−1 none) | 1-3: 0 it closed itself, 1 the app stayed open (a notice, or the user left Home), 2 closed with Back before it finished |
| 16 | voice (Ask, 1.5.2) | `DictationSessionStatus` (0 heard, 1 cancelled, 2 cancelled after an error, 3 stopped by the system, 4 no speech, 5 no connection, 6 turned off, 7 internal error, 8 recognizer error); 255 dictation started | transcript bytes (heard) | free memory (bytes) | the voice turn it is for (`voice_seq`, as in the phone's `voice` line) |

Button presses are logged while the phone is connected; a Select that did
nothing always is. Screen views are always logged, so with the phone away the
log still shows where time went. Back is seen as the screen's view ending.
**Missed alerts:** the watch keeps the cruise minute it was last closed (key
8); at each open, alert times in the stored plan between then and now that
didn't open the app are missed.

## Demo data

Until real cruise data is saved in settings, PebbleKit JS builds a demo bundle
around the current time (`src/pkjs/demo.js`) and sends it like real data. Hold Up
on the watch's Home for the next demo variant (port/sea × light/dark, then an
embark day with a terminal arrival under an hour out). Port days arrive 3
hours before the demo starts, so the time-ashore bar has a past stretch. The dark
port day is an alert test: a starred event 17 minutes out and all-aboard 18
minutes out (inside the warning period, so Home shows the warning sign), so a reminder buzzes about 2 minutes after switching and an
all-aboard warning a minute later. A starred show at Royal Theater ends 7
minutes before that event, so the reminder shows "From" directions. The demo's variant and start time are kept for
12 hours so alert launches don't move it. The Android app has no demo (App
serves the watch, above).
