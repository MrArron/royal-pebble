# Royal Pebble for Android (price and booking checker, and the watch)

An optional add-on: it runs jdeath's
[`CheckRoyalCaribbeanPrice.py`](https://github.com/jdeath/CheckRoyalCaribbeanPrice) unchanged
(through Chaquopy) and shows, for your own Royal Caribbean or Celebrity account:

- bookings: check-in label, per-guest check-in status and boarding window, final payment date,
  balance due;
- price drops: paid vs current, saving, and a "rebook" flag.

It also holds Royal Pebble's cruise settings natively and, behind a switch, can serve the watch
in place of the Pebble app's PebbleKit JS (below). The app wears the settings page's palette
(`ui/RoyalTheme.kt`).

## Layout

One bottom bar whose tabs follow the trip (`AppShell.kt`, `TripPhase`):

- **Planning**: Trip (countdown, price glance, download, Ready to sail, backup paste), Prices
  (Summary and Full report, both selectable with Copy and Share), Plan (Events, Days, Filters, Share),
  Settings.
- **On board**: Today (all aboard, next starred events, to reserve, watch status), Events (the same
  Events, Days, Filters, Share), Cabin (stateroom, muster, dining, theme, reminders), Settings.
- **Auto** (default) is On board from the downloaded sailing's first itinerary day through its last,
  Planning otherwise (and always Planning with the demo cruise). Chips on Trip and Today pick Auto,
  Planning or On board. Every change of the phase shown writes a `phase` line to the test log.
- **Settings** is a list of pages: Royal account (plus `config.yaml`), Me and my stateroom, Watch and
  logs, About; on board also Prices.
- **Prices** holds every price feature: Summary (the refresh status, the Royal data card, results),
  Watches (price watches and mutes), Checks (background checks, alert hours, watch alerts, script) and Report.
- **One refresh: pull down** on Trip, Today or Prices (`MainViewModel.refresh`, Material 3 `PullToRefreshBox`
  in `AppShell.kt`). It replaces Run now and Refresh from Royal: the shown sailing's schedule and booking
  details (plus the Cruise Planner list when it isn't loaded or is 6 hours old), then the price check, on
  **one sign-in**. Limits (`royal/.../settings/PullRules.kt`): at most one refresh every 10 minutes (2 minutes
  after one where nothing worked; the gap is kept in `royal_refresh` so it holds across restarts); a sailing
  downloaded with as much in the last 10 minutes is not pulled again, Trip's Download included
  (`DownloadOutcome.Fresh`); a price check from the last 10 minutes is kept. Log lines `refresh  pull down:
  sync ok|fresh|failed, check ok|fresh|failed|skipped, N s` and `refresh  pull down skipped: last refresh N min ago`.
- **One sign-in** (`royal/.../royal/SignInCache.kt`, `RoyalSync.signIn`): the app signs in to Royal once and
  reuses that sign-in for up to 15 minutes (never within 5 minutes of the token's own expiry), in memory only.
  The sync uses it (`RoyalClient.downloadWithAuth`), and so does the price check: jdeath's script is still run
  unchanged, but `rcp_runner._shared_sign_in` answers the script's own sign-in request for the app's account
  with that token instead of sending a second one (only the HTTP library's request method is wrapped, for
  the run). An owner-written `config.yaml` or another account signs in as before. A login Royal rejected is
  remembered for 30 minutes (same email and password), so the sync and the check of one refresh, or the next
  background run, don't send it again; a new password is tried at once. Log lines `prices  check started, ..., reused the app's
  sign-in|app signed in once for the check` and `prices  check used the app's sign-in (no second sign-in)`.
  Background runs do the schedule refresh first (when due) and then the check, on the same sign-in.
- **One Royal sync** (`RoyalSync.kt`): the refresh, Trip's Download and the background schedule refresh share
  one path for the schedule, booking details and the Cruise Planner list, kept in one place (`CruiseStore` and
  the planner list in `Prefs`, one per sailing), with fetch times in `royal_sync` shown on Trip and Prices. Log line
  `sync  <who>: ..., one sign-in|reused sign-in, N ms` or `sync  <who>: skipped, ... downloaded N min ago`.
  With a login the bookings list is read once per download and serves the booking details, the planner list and
  **added from your bookings** (`DownloadService.addBooked`, `CruiseStore.missingBooked`/`saveAdded`): the
  account's other booked sailings not on the phone, not ended and not removed are kept (two at most a time,
  Trip download and pull down only, never shown on their own). `sailings/marks.txt` beside the kept sailings
  remembers removed, added and past ones; `CruiseStore.archiveEnded` (`cruise/SailingUpkeep.kt`, at app start,
  each background check and after a removal) moves ended sailings to Past sailings and shows the soonest one
  still to come when the shown one ended. A planner category that fails is asked once more
  (`RoyalClient.RETRY_PAUSE_MS`), then keeps the sailing's last good copy (`RoyalCatalog.keepGood`, shown as
  *partial*).
- **Watch pushes** go through `PushCoalescer` (in `:royal`): saves in quick succession become one push 1.5 s
  after the last (5 s after the first at most).
- **Shared log, personal details hidden** (`watch/.../LogRedact.kt`, secrets from `LogSecrets.kt`; Settings >
  Watch and logs > Hide personal details, on by default): emails, guest names and loyalty, booking and
  stateroom numbers in the exported file become `[email]`, `[name]`, `[number]`.
- **Share planner** (Plan > Share; `cruise/ShareTab.kt`, `cruise/PlannerShare.kt`, `royal/.../PlannerFile.kt`): sends the
  sailing's public data (itinerary and schedule, never the `mine` booking details) and the plan message (stars, personal
  entries, day settings, no cabin details) as one `royal-pebble-planner-<ship>-<date>.txt` through Android's share sheet
  (Quick Share, Bluetooth, messages). A phone with no Royal login opens the received file (or Import a planner file), adds
  the sailing if it doesn't show it (the one it shows is kept), then reviews the stars like a pasted plan; nothing of
  theirs is removed. A bare plan message shared to the app opens the same review. Log lines (kind `planner`): `share: wrote
  <file> (N KB, N stars)`, `import: sailing saved from a planner file`, `import: applied Imported: ...`, `import: refused (...)`.
- **Phone alerts** (Settings > Phone alerts; `PhoneAlertsPage.kt`, `PhoneReminderScheduler.kt`, `royal/.../PhoneReminders.kt`),
  off by default, for someone without a watch: the watch's event reminders (lead from Cabin > Me), all-aboard warnings and
  the evening to-reserve alert as notifications on the phone, planned 48 hours ahead with AlarmManager (inexact on Android
  12+: no exact-alarm permission), re-planned on every star or settings change, app start and restart. They ignore the
  alert hours (an event can't wait) and don't touch the watch's own alerts. Price alerts, watches, check-in changes and
  Schedule is up already post to the phone, with alert hours and Mute. Log lines (kind `reminders`): `planned (why): N in
  the next 48 h (...)`, `fired: reminder for 9:45 AM, 2 s late`, `test reminder set for ...`, `off: 0 planned`.
- **Closest restroom** kind (Settings > Me and my stateroom > Walking distances; `SettingsRules.restroomFor`,
  `CruiseSession.saveRestroomFor`): Either, Men's or Women's, used by the watch's restroom lines and routes.
- **Map check** (Settings > Map check; `MapCheckPage.kt`, `royal/.../settings/MapCheck.kt`, test `MapCheckTest`): the open
  map questions for the shown sailing's ship, read from the bundled `src/pkjs/data/conflicts-<SHIP>.js` (the row is hidden on a
  ship without one). Answer, where and note per question save on the phone as you type (`Prefs.mapNotes`); Copy notes puts
  the `royal-pebble-map-notes` text on the clipboard.
- **Ship Wi-Fi test** (Settings > Ship Wi-Fi test; `ShipWifiPage.kt`, requests in `royal/.../ShipWifiTest.kt`):
  a diagnostic to find out on board whether the Royal app's calendar address (`api.rccl.com`, GraphQL
  `MobileAppCalendarScheduledActivities`, cut down to count entries) answers on ship Wi-Fi without an internet
  package. One request per address per tap: sign-in on `www.royalcaribbean.com`, bookings on
  `aws-prd.api.rccl.com`, then the calendar with the public web AppKey and app-style headers.
  The token and booking ids are kept (Keystore-encrypted, `PasswordVault`) so a run where sign-in is blocked
  can still ask the calendar. The test itself is not part of any sync; nothing writes to the Royal account.
  The calendar request goes to `api.rccl.com` first and, if that is refused (401 or 403), to
  `aws-prd.api.rccl.com` (`CalendarHosts`); the one that answered is remembered (`CalendarHostMemory`) and asked
  first next time, with the other retried every 6 hours. Scheduled pulls and two-way writes do the same.
- **Calendar probe** (1.7.8; `CalendarProbeApp.kt`, `ProbeNet.kt`, `CalendarFix.kt`, `royal/.../CalendarProbe.kt`,
  `CalendarVariants.kt`): see docs/DESIGN.md. `CalendarSync.fetch` applies a locked-in variation and falls back.
- **Moved and cancelled alerts** (1.7.8; `ScheduleChangeNotify.kt`, `royal/.../alerts/ScheduleChanges.kt`,
  hooked in `RoyalSync.run`): compares the sailing's bookings before and after each download and takes the
  star reconciler's change list; one phone notification and one watch notice per new change, remembered per
  sailing. `AtSeaRefresh.kt` (hourly, Ship Wi-Fi mode on, on board) makes the downloads happen at sea.
- **Ship Wi-Fi mode** (the switch on that page, off; `CalendarSync.kt`, `royal/.../RoyalCalendar.kt`, matching
  in `settings/CalendarStars.kt`): `RoyalSync.run` also reads the calendar for the shown sailing, whether the
  download worked, failed or was skipped as fresh. One calendar request, plus one bookings request when the
  saved ids don't fit. Stars the matching events; removes only its own untouched stars.
  `settings/CalendarMarks.kt` keeps which events (and unmatched entries) the last read found, plus hand marks,
  apart from the stars; the Events cards show them (`EventsTab.kt`).
- **Two-way stars** (a second switch under Ship Wi-Fi mode, off; `TwoWayStars.kt`, `settings/StarSync*.kt`,
  `settings/RoyalReminderWriter.kt`, `royal/.../RoyalReminders.kt`): stars go to Royal's calendar as reminders
  (the Royal app's own add and delete reminder requests; a reminder is a calendar note, never a booking) and
  Royal's calendar and reminders come back as stars. Turning it on is three steps: the switch runs a **check**
  (reads Royal, shows what would change, sends nothing); the button then runs a **self-test** (adds one
  throwaway reminder, reads the calendar back and requires the right day and time, deletes it), a first full
  sync, and a read back that must find the plan settled; only then is it on. Rules: Royal's own entries are
  never deleted, only reminders recorded in the `royalPushed` ledger, and only once their star is off; nothing
  is added twice (same match as the read, titles cut to Royal's 35 characters); a ledger reminder deleted on
  Royal unstars its event; a hollow read plans nothing; more than 40 writes at once is shown, not sent; the
  first failed write stops the run. Excursions and events after midnight are not sent. Log lines (`twoway`):
  `check: ...; plan ...`, `self-test: passed|failed: ...` (a failure carries the outline of Royal's answers: counts and masked dates, no text; the read-back is tried 3 times, and a delete that Royal answers with the old list is checked against a fresh read), `first sync: plan ...; done: ...`, `verify: plan ..., settled=true`,
  `on`, `<who>: plan ...; done: ...` per refresh, `off`. Off stops sending and deletes nothing.
  **Pull every 15/30/60 min** (same page; `CalendarSync.PullWorker`, rules in `settings/CalendarPullRules.kt`):
  a WorkManager periodic job (Android's floor is 15 minutes; Doze may delay it) that reads only the calendar,
  keeps its own sign-in in memory for up to 45 minutes so a pull doesn't sign in each time, and drops it when a
  read fails. Off by default; stops when the switch goes off. Log lines `calendar  pull interval set: ...` and
  `calendar  scheduled pull (every N min, M min since the last pull): synced from Royal: ...`.
- **At-sea log and safety fixes** (1.7.11, from the Dec 12-19 log review). Log: the app log cap is 1.5 MB
  (`WatchHost.APP_LOG_CAP_BYTES`); scheduled calendar pulls log one full line each (with the sign-in kind `new login`
  / `reused` / `saved`, Royal's ship/shore label and the host), and `settings/PullLogSummary.kt` keeps a counted hourly
  summary of the successful ones but writes failures in full, and keeps full
  detail for 24 hours after a failure or a network change. Guards: an empty calendar reply never replaces a
  non-empty one (`CalendarEmptyGuard`: ignored once, believed on the second empty in a row), and an empty or failed
  booking download never replaces the saved bookings (`store/OrdersGuard.kt`; log says "kept the last booking list").
  While a cruise is in progress the followed sailing can't be switched (`store/SailingGuard.kt`; other sailings can
  still be downloaded and viewed in Prices). The phone's clock zone is re-checked on every watch wake, on
  `TIMEZONE_CHANGED`/`TIME_SET` (`ClockReceiver`), and at each at-sea refresh; a move while the app is on board opens
  Royal Pebble on the watch so its wakeups are rescheduled. The check-in label compare ignores a change that is
  only the zone shift. Scheduled pulls only run from the day before the followed sailing starts to the day after it ends (`SailingGuard.pullWindowOpen`; log `scheduled pulls paused: outside ...` once a day). Calendar host: the usual host is asked again once a day (was 6 h) and at once after a network
  change. A download that took over 100 s makes the next at-sea refresh wait 3 h (`RefreshPacing`); the sync line
  logs KB and requests. Price watches that never got a price log `prices  not priced: <name>: <reason>`. Watch
  voice: "remind me ..." with no matching event saves a note ("Reminder as a note").
- **Install latest watch app** (Settings > About > Watch app; `WatchAppInstall.kt`): asks `releases/latest`
  for the `.pbw`, downloads it into `cache/logs/pbw` (the log FileProvider's folder) and opens it with
  ACTION_VIEW so the Pebble app can install it on the watch. If the download fails or no app takes the file,
  the release's `.pbw` link opens in the browser instead. No install permission. Log lines (`watchapp  ...`):
  `latest release`, `download`, `handed to the Pebble app`, `no app opens .pbw files`, `fallback`.
- **App updates** (Settings > About, 1.6.31; `AppUpdate.kt`, rules in `royal/.../update/UpdateCheck.kt`): Check
  for updates asks GitHub's `releases/latest` for MrArron/royal-pebble (one anonymous request, no account or
  cruise data) and compares the release tag with the Royal Pebble version bundled in the app (the APK's own
  versionName is `0.1.0-<commit>`, so an Android-only change with no version bump isn't offered). If this build is newer than the
  latest stable release (a test build), Settings says "You have a newer build than the latest release
  (installed A, latest B)" and offers nothing; a pre-release is never offered. A newer release
  shows its notes and a Download button that opens the release's APK link in the browser (no in-app
  install and no install permission, because Play Protect flagged the 1.6.31 build that had one; the owner
  taps the downloaded file, and updates keep the app's data because CI APKs share one signing key). A switch
  (on) also checks once a day when the app opens; a failed daily check is silent.
  Test log lines (`update  ...`): `check (manual|daily): up to date|newer build than the latest release|update available|failed ...`,
  `download: opening <apk> in the browser`, `automatic check: on|off`.
- **Launcher icon** (1.6.31): the C3b art (ship bow-on over the waves, sun in the Pebble coral) as an adaptive
  icon: `drawable/ic_launcher_background.xml` and `ic_launcher_foreground.xml` (generated by
  `tools/store/gen_launcher_icon.py`), `mipmap-anydpi-v26/ic_launcher*.xml`.
- Background price checks pause while On board (log line `prices  background check skipped: on board`)
  unless Prices > Checks > **Keep checking while on board** is on.
- With no current or future sailing booked, background checks don't run (`CheckGate`, log line `prices
  background check skipped: no current or future sailing booked and no sailing watch`); with a sailing fare
  watch they price only those watches, anonymously (`PythonBridge.run(watchesOnly = true)`: the runtime config
  keeps `cruises` and drops `accountInfo` and `watchList`). Pull down always runs the full check.
- **Also refresh the schedule** (Prices > Checks, on; 1.6.26, `cruise/ScheduleRefresh.kt`, rules in
  `royal/.../settings/RefreshRules.kt`): after each background price check, Download with login for the saved
  sailing with the remembered Royal Caribbean login, then star reconciling and a push to the watch (when the app
  serves it). From 21 days before sailing to the last day, at most every 6 hours, paused on board with the price
  checks. Log lines `schedule  background refresh done in N ms: ...` or `... skipped: <reason>`, then `stars` and
  `booked`. When the refresh finds the schedule newly posted (at least 20 events) or 25% bigger, a **Schedule is
  up** phone notification and a `SCHEDULE UP` watch notice give the event, free and to-reserve counts
  (`ScheduleNotify.kt`, rules in `royal/.../alerts/ScheduleAlert.kt`; alert hours and Mute apply; log line
  `schedule  alert first|grew|none: ...`). **Run a background check now** runs the worker once (WorkManager), for testing.

## One Royal login

The Royal account page's login is also the Trip screen's "Download with my Royal login" (`RoyalAccount.kt`).
A login typed on the Trip screen becomes the Royal account once Royal accepts it. Saving writes the
simple `config.yaml` (password as a placeholder) unless you wrote your own `config.yaml`, which is
left alone. "Remember on this phone" saves it encrypted with the Android Keystore; after a restart the
remembered login also fills the price check's password, so it isn't asked for again.

Version: `0.1.0-<commit>` from CI (the **Android app** workflow; run it by hand on `main` after a
merge to get an APK, `docs/BUILD_AND_TEST.md`).

## Your password

- `config.yaml` never holds your password. Saving swaps it for a placeholder (`'@password-0'`).
- It stays in memory until the app process ends, so a refresh works after you typed it once. The sign-in
  token made with it is kept in memory for 15 minutes at most and handed to the price script in memory only.
- **Only while background checks are on**, it is also saved encrypted with the Android Keystore
  (AES-256-GCM, key held by the Keystore, not readable by the app). Turning checks off deletes the
  saved copy and the key.
- A check writes a temporary config with the password and deletes it right afterwards.
- The Pebble watch app's settings page still never saves a password; this applies to the Android
  app only.

## Background checks

WorkManager, with a network constraint. A notification appears only for things that are new since
the previous check (a new rebook alert or price watch hit, each its own notification with a Mute
button; a changed check-in label; a failed check).

## Price watches, Mute and alert hours (1.6.29)

`AlertDelivery.kt` runs after every check; the rules are plain Kotlin in `royal/.../alerts/`
(`PriceWatch.kt`, `QuietHours.kt`, tested in `PriceWatchTest`).

- **Price watches** (Prices > Watches, or Share a Cruise Planner link to Royal Pebble): an
  item not bought yet, picked from the downloaded schedule's shore excursions (`WatchCandidates`:
  product id from the schedule's `pid`, type id `pt_shoreX`), picked from the Cruise Planner list
  (drinks, internet, dining, activities, spa: loaded by the pull-down refresh, one sign-in with the
  saved Royal login, and `RoyalClient.fetchCatalog` reads Royal's own `WebProductsByCategory` GraphQL list, 24 items a page,
  keeping each item's type id and product id exactly as listed; kept on the phone until refreshed), or named by its Cruise Planner link (`.../category/<prefix>/product/<product>
  ?bookingId=...`). The app adds each watch to the runtime config's `watchList` (your `config.yaml`
  is not changed) and `rcp_runner.summarize` returns their rows as `watched`, not as drops. The app
  decides when one alerts: **Any drop** below the price when the watch was set (default), **% below**
  that price, or **Below my price**. The price when set is the one you type, or the next check's.
  A **sailing fare watch** (Watch a sailing's fare, or Share a royalcaribbean.com booking link) is a
  `PriceWatch` with `kind = sailing` and the link (`CruiseLink`): it goes to the runtime config's `cruises`
  (`PriceWatches.cruiseJson`, priced by the script without a login) and comes back as `cruiseWatched`
  rows (`cabin_fare`, no reservation, matched on ship, sail date and `<packageCode>/<category>`).
  A further drop alerts again; a price back above the trigger is forgotten.
- **Mute**: the notification's Mute button, Prices > Summary's Mute on a drop, or Mute on a watch's
  card. Muted alerts go to neither the phone nor the watch; Prices > Watches lists them with
  Unmute (the item then alerts again at its current price).
- **Alert hours** (Prices > Checks; From 7-10 AM, Until 8-10 PM, default 8 AM to 9 PM):
  alerts from a background check outside them are held (phone notifications saved, watch alerts
  left waiting) and a one-time `ReleaseWorker` sends them when the hours open. A pull-down refresh always
  shows its results at once.
- Test log lines: `watches  check: ...`, `watches  hit: ...`, `watches  added/removed ...`,
  `alerts  sent: ...`, `alerts  quiet hours (...): held N phone ...; out at 8:00 AM`,
  `alerts  released at 8:00 AM: ...`, `alerts  muted: ...` / `unmuted: ...`, `alerts  alert hours set to ...`.

## Ready to sail, the watch check and the reinstall kit (1.6.36)

- **Ready to sail** on Trip now has up to 11 rows (`Readiness.checks` with `ReadyExtras`; the settings page uses the same
  titles): every day downloaded, stateroom, fits on the watch, **Dining room set**, **Ship clock confirmed** (the Cabin
  screen's new *Ship clock note*; turns into **Phone clock changed** when the phone's UTC offset moved in the last 24 h,
  `ClockWatch`), **Watch has this data**, **Alerts tested**, **Usage log on**, **Backup saved**, and the Android-only
  **Notifications allowed** and **Runs in the background** (battery use not restricted; the button opens the battery settings
  list, not the request dialog, so no extra permission is needed).
- **The app's own watch check** (`watch/WatchSeenStore.kt`, parser `settings/WatchSeen.kt`): the listener service already gets every
  watch message even when PebbleKit JS answers, so the app records the watch's SAVED message (bytes saved, cutoff) and the
  alert-fired entries of its LOG messages. It only listens; the service still ACKs every message. Log lines:
  `watch  [app] saw from the watch: saved N of M bytes, nothing dropped (this is the app's own check; PebbleKit JS answered)`
  (only when it changed or every 10 minutes), `watch  [app] saw from the watch: an alert fired N s late, it opened the app|the app was open (K seen so far)[, after Test alerts was pressed]`,
  `clock  [app] phone clock is UTC-05:00 (zone ...)` at start and `clock  [app] phone clock moved from UTC-05:00 to UTC-04:00 (zone ...)`.
- **Reinstall kit** (Settings > Watch and logs > Save reinstall kit, `watch/BackupKitSaver.kt`, text in `settings/BackupKit.kt`): writes
  `Downloads/Royal Pebble reinstall kit/` with `royal-pebble-cruise-data.json` (paste it into Trip > Backup), `royal-pebble-my-plan.txt`
  (Share my plan, with cabin details), `royal-pebble-app.apk` (a copy of the installed app), `royal-pebble-watch-app.pbw` (only after
  **Add the watch app file (.pbw)** picked one) and `READ-ME-FIRST.txt`. It holds the stateroom number and goes nowhere by itself. Log lines:
  `backup  [app] saved reinstall kit: N files, X MB to Downloads/Royal Pebble reinstall kit`, `backup  FAILED saving the reinstall kit: ...`.

## Watch alerts

Prices > Checks, "Watch alerts" (on by default since 1.6.29): after a check (background or a pull-down refresh) the app sends what
is new to the Pebble as one NOTICE message (`docs/WATCH_PROTOCOL.md`, Booking notices):

- a price drop flagged rebook or consider-booking (again only if the price falls further);
- check-in open, then checked in (with the boarding window when the label has one);
- a price watch below its trigger (again only if the price falls further);
- final payment due, at 7, 3, 1 and 0 days and once when overdue (only while a balance is due). The
  price script reports whether a balance is due, not the amount, so the notice reads
  "Balance due Dec 20".

An alert counts as sent only once the watch acknowledges it; otherwise it waits for the next check.
At most 8 go in one message, the rest follow on the next check. Switching alerts on sends the
alerts that are current right now, once. Code: `royal/.../alerts/` (detection, encoders, `WatchSender`
interface; plain Kotlin, tested with a fake sender and against pack.js bytes) and
`WatchAlertBridge.kt` (app side; sends through `WatchLink.sendNotice`, which waits for a slice in progress and opens Royal Pebble on the watch when another app is open).

## Script updates

"Update script now" downloads the copy Royal Pebble has verified from the `price-script-latest`
release (see `docs/PRICE_SCRIPT_UPDATES.md`). It checks the sha256 in `VERIFIED.json`, compiles
the file, and keeps the old copy on any failure. The Settings switch "follow jdeath's main branch"
downloads jdeath's file directly instead (not verified by us).

## Tests

- Bridge: `python -m pytest tests` (needs `requests PyYAML apprise pytest`).
- Kotlin unit tests: `./gradlew :royal:test :watch:test testDebugUnitTest`. The app's tests need a
  Java 21 runtime (PebbleKit Android 2 ships Java 21 class files; Android Studio's bundled JDK is 21).

## Royal client and cruise store (`royal/`)

Plain Kotlin, no Android, so `./gradlew :royal:test` runs offline on any JVM.

- `RoyalParse` / `RoyalClient`: the parsing and every request of `src/pkjs/royal.js` (ships,
  sail dates, itinerary, schedule pages, sign-in, booking, voyage, order history, catalog
  times). `tools/dev/cruise_sync.py` is the reference for headers and retries: browser
  user agent on every call, up to 3 tries with 2 s and 4 s pauses for network trouble and 5xx
  on GETs, never for 4xx or the sign-in. Error texts are the JS's fixed wording.
- `CruiseStore`: the sailing (bundle, with the booking's `mine`), stars and reserved marks,
  reservations and settings, one file per key under `src/pkjs/index.js`'s localStorage names,
  so the reused JS packer can read it as it is. On a re-download, stars follow events Royal
  moved or cancelled: the app passes `watch/`'s `JsStarReconciler`, which runs `slice.reconcileStars`,
  `pruneStarTimes` and `buildNotices` in QuickJS (issue 129). The test log gets a `stars` line with counts.
  Several sailings: the key files are always the **active** sailing (what the screens and the watch's JS read);
  every other downloaded sailing is put away, with its stars and notices, in `cruise/sailings/<SHIP>_<YYYYMMDD>.json`
  where the JS doesn't look. `activate` swaps one in, `remove` deletes one, `saveDownload(makeActive = false)` (the
  background refresh) updates a sailing where it is kept.
- Tests read the shared fixtures in `test/fixtures/` (the same expected schedule and booking as
  `test/pkjs/royal.test.js` and `test_cruise_sync.py`) and compare output as JSON text, so the
  Kotlin bundle matches `JSON.stringify` byte for byte. Slices for the watch are built from this
  store by the JS in `watch/` (below), not by Kotlin.

## Serving the watch (`watch/` and `app/.../watch/`)

Optional and off by default: Settings > Watch and logs > **App serves the watch** (and, on Royal
Pebble's settings page, Me > Help > **Android app serves the watch**, so PebbleKit JS stays
quiet). The app then sends the watch its slices and answers every request by running
`src/pkjs/index.js` itself in QuickJS (Zipline), with its localStorage in the cruise store's
folder. Details: `docs/WATCH_PROTOCOL.md`, App serves the watch.

- `watch/` (plain Kotlin, `./gradlew :watch:test`): the JS host (`host.js`), the bundler, the
  server loop and the AppMessage conversion. Its test runs whole watch sessions in QuickJS and
  in Node (needs `node`) and checks every message is the same, byte for byte.
- `app/.../watch/`: the PebbleKit Android 2 listener service, `WatchLink` (the only sender, also
  `sendNotice` for background checks), `WatchHost` (`storeChanged()` after the app saves) and the
  Settings > Watch and logs page.
