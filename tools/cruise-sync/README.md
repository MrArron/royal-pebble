# Royal Pebble sync tool (Windows)

> **Being retired.** The Royal Pebble Price Watch Windows app now does this job
> (pick the sailing, **Cruise data** tab: download, include your booking,
> copy or save), with no Python to install. See [windows/README.md](../../windows/README.md).
> This tool stays until the Windows app's download is confirmed on a real
> sailing, then it goes. Developer scripts (`--dump-products`,
> `explore_account.py`) are not part of the Windows app.

A small backup tool for the Royal Pebble watch app. It downloads your sailing's
itinerary and activity schedule from Royal Caribbean and saves them as one block of
text you paste into the app's phone settings. Use it when the settings page's
**Download** doesn't work on your phone. (The settings page's **Advanced
download with your Royal login** fetches your booking too; this tool's login is
the backup for that.)

## Install (one time)

1. **Install Python.** Download it from [python.org/downloads](https://www.python.org/downloads/)
   and run the installer, keeping the default options. Or open Terminal and run
   `winget install Python.Python.3.12`.
2. **Get this folder.** On the project's GitHub page, click **Code > Download ZIP**,
   then unzip it and open the `tools/cruise-sync` folder.
3. **Double-click `install.bat`.** It installs the two small add-ons the tool
   needs. You only do this once.

## Use

1. Double-click **`sync.bat`**.
2. Type your ship's name (for example `Harmony`), then pick your sailing from the list.
3. The tool saves a file named like `cruise-watch-HM-20270306.json` in the same
   folder and copies its contents to your clipboard.
4. Get that text to your phone however you normally move text: email it to
   yourself, or paste it into a notes app that syncs to your phone.
5. On your phone, open **Royal Pebble settings > Cruise > Backup: paste cruise data**,
   paste, and tap **Save**.

**Timing:** run the tool before you sail, while you still have internet. Royal
usually publishes the activity schedule about two weeks before sailing; before then
you'll get the itinerary only, so run the tool again once the schedule appears.
Once the full data (itinerary and schedule) is pasted in, Royal Pebble works at sea
with no internet.

**What's in the file:** the itinerary, and every activity, show, paid class and
shore excursion session Royal lists, with each one's venue, age limits (such as
18+ or teens 13-17), how early to arrive, and Royal's notes (bring your SeaPass,
weather permitting, waiver needed and so on). The window prints a summary such as
`262 events (53 shore excursion sessions): 26 with age limits, 73 arrive early,
127 with notes`. It's the same data the phone's own Download gets. After pasting
it on the phone, pick the shore excursions you booked on the settings page
(Events, under the port day); only picked ones go to the watch.

### Include your booking (optional)

Double-click **`sync-with-login.bat`** instead. After picking your sailing, it asks
for your Royal Caribbean email and password. The password is typed at a hidden
prompt, is used only for this run, and is never saved. The result then also
includes:

- your stateroom, deck and muster station (once Royal has assigned them), and
  your terminal arrival time after online check-in;
- your purchased add-ons (packages, excursions, dining), with the date, time,
  meeting time and end time of timed bookings such as shore excursions;
- gangway times and approximate locations for port days.

The watch app uses all of it: your cabin details fill the Me tab, booked
excursions show on Today with reminders, the terminal arrival time shows on
embark day, and a port's gangway time becomes that day's all-aboard.

Treat that file as private. Run it again after booking or changing anything. What
each part is based on is in [docs/ROYAL_LOGIN_DATA.md](../../docs/ROYAL_LOGIN_DATA.md).

On the command line, `--login` asks for the email unless you pass `--email` or
set `RCCL_EMAIL`. To skip the password prompt you can set `RCCL_PASSWORD`, but
don't store your password in any file you share.

For repeat runs (and for probes run by Claude) keep the login in one private file outside the repo and pass `--creds FILE`, or just create `%USERPROFILE%\.royal-pebble\creds.json`. The tools read it without printing it, mask it in output and stop with an error if it ever shows up. Setup: [docs/PROBE_CREDENTIALS.md](../../docs/PROBE_CREDENTIALS.md).

### Explore what a login can see (test tool)

Double-click **`explore-account.bat`** (or run `py explore_account.py --ship HM
--date YYYY-MM-DD`). Copy this folder somewhere outside the git repository first,
since the output holds personal data. It logs in the same way, then calls each
known Royal Caribbean account endpoint once (profile, loyalty, bookings, sailing
details, onboard credit, promotions, order history and each order's details, and
the product page of each thing you bought) and saves a
`royal-pebble-explore-<time>` folder:

- `report.txt` lists each endpoint's status and the *shape* of its reply: field
  names, types, list sizes and date/time formats with digits shown as `9`, plus a
  summary of every date/time field found. It holds no names, numbers or IDs, so
  it's safe to share when working on the app.
- `raw\` holds the full replies. They include your name, booking, loyalty number
  and more: keep them private and never commit them.

It only reads (no bookings or changes), one request at a time with a short pause.
`py explore_account.py --report-only <folder>` rebuilds `report.txt` from `raw\`.

### Command line

```
py cruise_sync.py --ship harmony --date YYYY-MM-DD
py cruise_sync.py --ship HM --date YYYY-MM-DD --login [--email you@example.com]
py cruise_sync.py --ship HM --date YYYY-MM-DD --out-dir <folder> --no-clipboard
py cruise_sync.py --ship HM --date YYYY-MM-DD --dump-products
py cruise_sync.py --help
py test_cruise_sync.py          (offline tests, no login needed)
```

`--dump-products` (a test option for working on the app) also saves Royal's raw
products listing and a `.txt` report on it as `royal-pebble-products-<ship>-<date>-pulled-<time>`:
product types, every venue code with its titles, the product id of each schedule
title, and which fields Royal sent. If `--out-dir` already holds a dump of the same
sailing, the report compares product ids by title with the newest one. The
listing is public (no login), but keep the files out of the repository.

## Troubleshooting

- **"Python is not installed"** — do Install step 1, then close and reopen the folder.
- **"403 Access Denied"** — run `install.bat` again; the `curl_cffi` add-on makes
  the tool look like a normal browser, which Royal's servers require for some networks.
- **"Login failed"** — check your email and password on royalcaribbean.com first.
- **Anything else stops working** — Royal may have changed their website. These
  are Royal's own unofficial, undocumented website endpoints, so they can change
  without notice.

## Data format

The output format is documented in [docs/DATA_FORMAT.md](../../docs/DATA_FORMAT.md).

## Credit

Endpoint knowledge, the web app key and the login client come from
[jdeath/CheckRoyalCaribbeanPrice](https://github.com/jdeath/CheckRoyalCaribbeanPrice)
(MIT License, Copyright (c) 2025 jdeath).
