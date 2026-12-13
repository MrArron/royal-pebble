# Royal Pebble privacy policy

Royal Pebble is a free, open-source hobby project. It has no servers, no
accounts, no analytics and no ads. This page says what data the app handles,
where it goes and how to remove it. It covers the watch app and its settings
page, the optional Android app, the optional Windows price watch app, and the
Windows sync tool.

Last updated: 2026-12-07.

## The short version

- Nothing is ever sent to the developer. There is no Royal Pebble server.
- The only service the watch app's phone side talks to is Royal Caribbean's
  own website, and only when you tap Download.
- Your Royal Caribbean password is used for that one sign-in and is not
  saved by the watch app.
- Your cruise details stay on your phone and your watch until you delete
  them.

## What the app downloads, and from where

| When | From | What |
|---|---|---|
| You tap **Download** in the settings page | royalcaribbean.com and Royal Caribbean's API (`aws-prd.api.rccl.com`) | Public data for the sailing you pick: itinerary, daily schedule, shore excursions |
| You use **Download with your Royal login** | the same Royal Caribbean sites | Also your booking: stateroom, deck, muster station, terminal arrival time, booked excursions and add-ons. To pick your own booking when the account lists several, the phone compares your profile's Crown & Anchor number, name and birth date with the booking's guests; those are used on the phone and not kept in the saved cruise |
| The Android app runs a **price check** (optional, only if you turn it on) | Royal Caribbean's sites, signed in with your account | Your bookings' prices, check-in status and payment dates |
| You tap **Run test** in the Android app's Settings > Ship Wi-Fi test | royalcaribbean.com and Royal Caribbean's API (`aws-prd.api.rccl.com`, and `api.rccl.com`, which the Royal app uses), signed in with your saved account | Your booking list, and your calendar for one sailing, of which only the number of entries is kept |
| The Android app refreshes your sailing while **Ship Wi-Fi mode** is on (off unless you turn it on) | Royal Caribbean's API (`api.rccl.com`, and `aws-prd.api.rccl.com` for your booking list), signed in with your account | Your Royal calendar for the shown sailing; the matching events are starred on your phone and watch. Nothing is written to your account unless you also turn on **Two-way stars** (next row) |
| You turn on **Two-way stars** (Settings > Ship Wi-Fi test; off unless you turn it on, after a check that sends nothing) | The same Royal Caribbean API (`api.rccl.com`), signed in with your account | The events you star are added to your Royal calendar as reminders (title, time, day and the venue), and a reminder you starred and later unstar here is deleted. Only reminders this app added are ever deleted; bookings and reminders you made in the Royal app are never changed. One throwaway test reminder is added and deleted when you turn it on |
| The Android app looks for a newer **app release** (Settings > About; **Check for updates**, and once a day while the app is open unless you turn that off) | api.github.com (this project's releases) | One anonymous request for the newest release's name and APK link; nothing about you is sent. If you press Download, your browser fetches the APK from github.com. |
| The **Windows price watch** app looks up prices (when you open a sailing, press Check, or on its schedule while it runs) | royalcaribbean.com and Royal Caribbean's API | Ships, sailings, cabin fares and Cruise Planner prices for the sailings you pick. If you sign in, also your account's booking list (to find the booking for that sailing) and that booking's Cruise Planner prices |
| The **Windows price watch** app looks for a newer version (once a day while it runs, unless you turn that off, and when you press Check now) | github.com (this project's releases) | One anonymous request for the list of releases and one for `latest.yml`, then, when there is a newer version, the installer; nothing about you is sent |
| The Android app updates its **price script** | github.com (this project's releases, or optionally jdeath's repository) | The `CheckRoyalCaribbeanPrice.py` script only; nothing about you is sent |

Royal Caribbean's handling of your sign-in is covered by Royal Caribbean's
own privacy policy. Royal Pebble uses unofficial endpoints of their website;
they may log the request like any visit to their site.

## Your password

- **Watch app settings page:** your email and password go straight to Royal
  Caribbean for the one download, then are dropped. They are never saved,
  logged or shown again.
- **Android app:** the same, unless you turn on "Remember on this phone" or
  background price checks. Then the password is saved encrypted with the
  Android Keystore (AES-256-GCM; the key never leaves the Keystore). Turning
  background checks off deletes the saved copy and its key. `config.yaml`
  never holds your password. One refresh signs in to Royal once: the sign-in
  token is kept in the app's memory for 15 minutes at most and shared with the
  bundled price check script in memory, never saved or logged. The only
  exceptions are the **Ship Wi-Fi test** and **Ship Wi-Fi mode**, and only
  when you use them: they keep the sign-in token, your email address and your
  booking's ID numbers on the phone, encrypted the same way, so a later run
  can try them where signing in is blocked. **Delete the saved sign-in** on
  that page removes them, and so does forgetting the saved Royal login.
- **Windows price watch app:** signing in is optional. Your email and password
  go only to Royal Caribbean, and are kept in the app's memory until you quit.
  Only if you tick "Remember on this PC" are they saved, encrypted with
  Windows' own data protection (DPAPI, through Electron's `safeStorage`): the
  key belongs to your Windows account, so another Windows user or another PC
  can't read the file. Nothing is saved when Windows can't encrypt it. Signing
  out, or unticking Remember, deletes the saved copy. One sign-in is reused
  for 15 minutes at most, in memory only, and a login Royal refused is not
  sent again for 30 minutes.
- **Windows sync tool:** asks for the password each run and doesn't save it.

## What stays on your devices

- The downloaded cruise (schedule, your stars, reservations, personal
  entries, cabin details you type in) is kept in the Pebble app's storage on
  your phone, in the Android app's storage if you use it, and on the watch.
- The **usage log** and **map notes** record how the app is used (screens
  opened, alerts fired, event titles, cabin details for the map check). They
  stay on your phone and leave it only if you copy or share them yourself.
  The usage log can be turned off on the Me tab. Treat a shared copy as
  private: it can hold your cabin number. The Android app's log file hides
  emails, guest names and loyalty, booking and stateroom numbers unless you
  turn off **Hide personal details** (Settings > Watch and logs); it still
  names your ship, dates and events.
- **Price watches** in the Android app (the item links and sailing booking links you add, their prices,
  and which alerts you muted) stay in the app's storage on your phone. So does
  the Cruise Planner list the picker loads (item names, ids and listed prices;
  no personal details), which the app asks Royal Caribbean for with your saved
  login only when you tap Load. They
  are checked with the same signed-in price check as your bookings. A watch on
  a sailing's fare is priced from its royalcaribbean.com link without your
  login, and with nothing booked that is all a background check asks for.
- **Share my plan** creates a text you send yourself (it can include your
  stars and personal entries). Nothing is uploaded.
- The sync tool writes a `cruise-watch-*.json` file on your PC, which can
  hold your stateroom.
- The **Windows price watch** app keeps your watches, their price history and
  its settings in `%APPDATA%\Royal Pebble Price Watch\price-watch.json`, and
  a remembered login (encrypted, see above) in `royal-login.bin` beside it,
  for your Windows account only. Its **check log** (`price-watch.log`, at most
  about 1 MB with the older part) records each Royal request and check result,
  naming your watches and sailings; it never holds your password, the sign-in
  token or Royal's account and booking ids, and leaves your PC only if you copy
  or send it yourself.

## What the app never does

- No analytics, crash reporting, advertising or tracking SDKs.
- No location tracking. "Ship GPS" works out distances from your cabin on a
  ship map built into the app; it doesn't use the phone's GPS.
- No selling or sharing of data: the developer never receives any.

## Voice

Hold Select on the watch to ask a question. Speech is turned into text by the
Pebble app's own dictation on your phone; Royal Pebble receives only the text
and answers it on the phone. The text can appear in the usage log.

## Removing your data

- Uninstall Royal Pebble from the watch and the Pebble app, or use the
  settings page to replace the downloaded cruise.
- In the Android app, clear its storage in Android settings, or uninstall it.
- On Windows, sign out in the price watch app's Settings (this deletes a
  remembered login), then uninstall it, or delete its
  `%APPDATA%\Royal Pebble Price Watch` folder.
- Delete any `cruise-watch-*.json` files and shared logs you made.

## Children

Royal Pebble isn't aimed at children and collects nothing from anyone.

## Contact

Questions or problems: open an issue at
https://github.com/MrArron/royal-pebble/issues (don't post cabin numbers,
booking numbers or other personal details there; the repository is public).

## Changes

Changes to this policy are made in this file, so its history on GitHub shows
every version.
