# Royal Pebble Price Watch (Windows)

An optional Royal Pebble app for Windows, for people who cruise with Royal
Caribbean but don't have the Pebble watch or an Android phone. Pick a ship and
a sailing, then watch a cabin fare or a Cruise Planner item (drink packages,
Wi-Fi, specialty dining, activities, spa, shore excursions). The app checks
the price on a schedule and shows a Windows notification when it drops.

![Watches page](docs/watches.png)

> **Not affiliated with Royal Caribbean.** It reads Royal's website prices
> through unofficial endpoints that can change or stop working at any time.

## Install

1. Get **`Royal-Pebble-Price-Watch-Setup-<version>.exe`** (or the portable exe,
   which runs without installing).
2. Run it. The app isn't code-signed, so Windows may show "Windows protected your
   PC". Click **More info**, then **Run anyway**.
3. The installer adds a Start menu and desktop shortcut. It installs for your
   Windows account only and doesn't need an administrator.

## Use

1. **Find prices:** choose a ship, then a sailing.
   - **Cabin fares:** set adults and children, then **Get cabin fares**. You'll see
     the cheapest fare for each type of cabin (interior, ocean view, balcony,
     suite), total for your party, as Royal shows it at checkout.
   - **Onboard packages:** pick Drinks, Internet, Dining, Activities, Spa or Shore
     excursions (listed by day).
2. Press **Watch** next to anything and choose when it alerts, the same three
   ways as Royal Pebble's Android app:
   - **Any drop** (the default): any price below the starting price, which is
     today's price unless you change it.
   - **% below:** at least that many percent below the starting price.
   - **Below my price:** below a price you pick.
3. **Watches** lists everything you're watching with today's price, the rule, the
   lowest price seen and a small price history. Press **Check all now** any
   time, or the refresh button on one watch. The bell mutes a watch; the
   open-in-new button opens the cabin search or the Cruise Planner page on
   royalcaribbean.com.
4. **Settings:** your Royal account (optional, below), how often to check (off,
   hourly up to once a day, every 6 hours to start), currency, notifications
   (with a test button), keeping the app in the tray when you close the
   window, starting it when you sign in to Windows, app updates and the check
   log (below).

A watch alerts once when the price drops past its rule, again only if it drops
further, and again after it has gone back up and come down. A muted watch
never alerts; unmuting it alerts again at its current price.

| Cabin fares | Onboard packages, signed in |
|---|---|
| ![Cabin fares](docs/cabin-fares.png) | ![Onboard packages](docs/onboard.png) |

Screenshots use made-up prices and a made-up login.

### Cruise data for the watch and phone (replaces the Windows sync tool)

Pick a ship and a sailing, then the **Cruise data** tab: **Download cruise
data** fetches the sailing's itinerary and activity schedule from Royal
Caribbean as one block of text for Royal Pebble's watch app and Android app.
**Copy** it and paste it on your phone (Royal Pebble settings > Cruise >
Backup: paste cruise data > Save), or **Save as file**
(`cruise-watch-HM-20270306.json`). Do it while you still have internet; Royal
publishes the schedule about two weeks before sailing, so run it again once it
appears.

Signed in (Settings), the **Include my booking** switch also adds your
stateroom, deck, muster station, terminal arrival time, purchases (with the
times of booked excursions) and gangway times. The file then holds personal
details: keep it private. The password and sign-in token are never in it. The
text is the same the old `tools/cruise-sync` tool wrote (`docs/DATA_FORMAT.md`),
produced by the same shared code as the phone's Download. The check log gets
one line per request and a count summary ("262 events ..."), never the data.

### Your Royal account (optional)

Without signing in, the app uses Royal's public prices. Signed in, onboard
packages show **your own** Cruise Planner prices for sailings you've booked
(Crown & Anchor offers and booked-guest sales can be lower), and watches you
add then are checked with your login.

![Settings](docs/settings.png)

Your login is kept the way the Android app keeps its "Download with login":

- It goes only to Royal Caribbean, and stays in the app's memory until you quit.
- It's saved on this PC **only if you tick "Remember on this PC"**, and then only
  encrypted with Windows' own data protection (DPAPI, through Electron's
  `safeStorage`). The key belongs to your Windows account, so another Windows
  user, or a copy of the file on another PC, can't read it. It's never saved in
  plain text; if Windows can't encrypt it, it isn't saved.
- One sign-in is reused for up to 15 minutes, in memory only. If Royal refuses
  the login, the app doesn't send it again for 30 minutes, so scheduled checks
  can't lock your account with a wrong password.
- **Sign out** (or untick Remember) deletes the saved copy.

Cabin fares are always public prices.

### Updates

The installed app (the Setup exe) looks for a newer version once a day while it
runs (Settings > App updates > Check now looks at once), downloads it by itself
and installs it when you press **Restart and update**, or the next time it
quits. Turn the switch off to stop looking. The portable exe can't replace
itself: it says when a newer version is out and opens the download. Version
0.1.0 and 0.1.1 had no working updates, so install 0.1.2 by hand once.

Updates come from GitHub's releases, a public page: no sign-in or token is
involved. The app looks at the newest full release (not a pre-release) that has
a `latest.yml` attached, so a watch-only release is skipped. It compares the
version inside `latest.yml` (0.1.x), not the release's own number (1.x).

### When a check fails: the check log

Settings > **Check log** > **Copy log** copies the newest 300 lines; paste them
into a message. **Open** opens the whole file,
`%APPDATA%\Royal Pebble Price Watch\price-watch.log` (past 512 KB the older part
moves to `price-watch.log.1`). Each Royal request is one line (what was asked
for, Royal's answer code, how long it took), then each watch's result and why
it failed. It never holds your password, the sign-in token or Royal's account
and booking ids, but it does name your watches and sailings.

### Good to know

- **Cabin fares** are the cheapest cabin available in each class, not a specific
  cabin. If the class sells out, the watch says so.
- **Onboard packages** usually appear a few months before a sailing. Per-night and
  per-day packages are watched at that price, the way Royal shows them.
- **Checks only run while the app is running** (open, or in the tray). Turn on
  "Start when I sign in to Windows" to keep them going.
- **Gentle on Royal's website:** requests go one at a time with a pause between
  them, and watches on the same sailing share one lookup.
- Your watches are saved only on this PC, in
  `%APPDATA%\Royal Pebble Price Watch\price-watch.json`, for your Windows
  account; a remembered login is `royal-login.bin` beside it.

## For developers

Electron app with Google's [Material Web](https://github.com/material-components/material-web)
components (Material 3) and a color scheme generated with
[material-color-utilities](https://github.com/material-foundation/material-color-utilities)
from Royal Pebble's teal (`#006A6A`, the settings page and the Android app),
light and dark. Fonts and icons are bundled, so nothing loads from a CDN.

Built on Royal Pebble's own code, so the three apps agree:

| Here | Reused from |
|---|---|
| Ships, itinerary, the sign-in and its token, and the cruise data download (`src/main/shared.js`, `src/main/royal.js`) | `src/pkjs/royal.js`, loaded as is (copied into `dist/shared` for the packaged app) |
| The Cruise Planner list: query, categories, page size and cap, the booking lookup for your own prices | The Android app's `RoyalCatalog.kt` and `RoyalClient.fetchCatalog` |
| When a watch alerts: Any drop, % below, Below my price, Mute | The Android app's `PriceWatch.kt` (the same test cases as `PriceWatchTest`) |
| The saved login and the 15-minute sign-in | The Android app's `PasswordVault.kt` and `SignInCache.kt` |
| The app icon | The C3b art from `tools/store/icon_c.js` (the store and Android launcher icon) |
| Made-up signed-in replies in the tests | `test/fixtures/login-HM-sample.json` |

Cabin fares (the room-selection page) and shore excursions by day are this
app's own; that endpoint knowledge comes from
[jdeath/CheckRoyalCaribbeanPrice](https://github.com/jdeath/CheckRoyalCaribbeanPrice)
(MIT License, Copyright (c) 2025 jdeath), mainly its `BrowseRoyalCaribbeanPrice.py`.

- `src/main/royal.js`: Royal Caribbean requests and parsers (no Electron code).
- `src/main/checker.js`: runs checks for a set of watches and decides when to alert.
- `src/main/account.js`: the optional login (memory, or encrypted) and the shared sign-in.
- `src/main/log.js`: the check log. `src/main/updater.js`: app updates (electron-updater, generic feed from the newest release that has a `latest.yml`).
- `src/main/store.js`: the JSON data file.
- `src/main/main.js`: window, tray, schedule, notifications, IPC.
- `src/main/preload.js`: the small API the window gets.
- `src/renderer/`: the window (bundled to `dist/renderer` by `build.mjs` with esbuild).

```
npm ci
npm test                 # unit tests (node:test), no network
npm start                # build the window and run the app
npm run dist:win         # Windows installer + portable exe (on Windows)
npm run icon             # redraw assets/icon.png from tools/store/icon_c.js
```

`PRICE_WATCH_DEMO=1 npm start` runs with made-up Royal data and a throwaway data
folder (never in a packaged build; any login is "encrypted" with a stand-in
there, never with Windows' key store). `scripts/screenshots.js` uses that to
save screenshots of each page. On Linux, run Electron under `xvfb-run` (and with
`--no-sandbox` as root).

Building the installer on Linux needs Wine; without it,
`npx electron-builder --win zip` makes a zip of the app instead. The **Windows
app** workflow (`.github/workflows/windows.yml`) runs the tests and builds the
installer and portable exe on Windows for pull requests that touch this folder,
`src/pkjs/royal.js` or the icon art; download them from the workflow run's
artifacts.

**Releasing a version:** raise `version` in `windows/package.json` (and
`package-lock.json`), merge, and publish the release the Windows files should
ride along with (for example `v1.7.1`, which also carries the watch app and the
APK). Then run Actions > **Windows app** > Run workflow with `release_tag` set to
that tag. The workflow builds on Windows and attaches both exes, `latest.yml`
and the installer's blockmap to that release; its pre-release and Latest flags
are left as they are. Installed copies pick it up on their next check.

### Where the data comes from

| Data | Request |
|---|---|
| Ships, sailings, ports | `aws-prd.api.rccl.com` `/en/royal/web/v2/ships`, `/v3/ships/{code}/voyages`, `/v3/ships/{code}/sailDate/{YYYYMMDD}` (as `src/pkjs/royal.js` and `tools/cruise-sync`) |
| Cabin fares | `www.royalcaribbean.com/room-selection/type-and-subtype` (React server-component text; the `rooms` array) |
| Cruise Planner prices | `aws-prd.api.rccl.com/en/royal/web/graphql`, `WebProductsByCategory`: public (reservation `000000`, 12 a page) or, signed in, for your booking (24 a page) |
| Sign-in and your booking | `www.royalcaribbean.com/auth/oauth2/access_token` (as `src/pkjs/royal.js`), then `/v1/profileBookings/enriched/{account}` |
