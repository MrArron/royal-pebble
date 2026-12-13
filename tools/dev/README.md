# Developer tools (not for end users)

Scripts for working on Royal Pebble. Nobody who just uses the apps needs them;
the user-facing download is the Windows app's **Cruise data** tab
([windows/README.md](../../windows/README.md)). Install their two add-ons once
with `py -3 -m pip install -r requirements.txt` (`curl_cffi` makes requests look
like a browser). Output holds personal data: keep it out of the repo.

- `cruise_sync.py`: the Python reference for every Royal request and the bundle
  producer (`docs/DATA_FORMAT.md`); the Windows app's download and the old
  `tools/cruise-sync` batch files run it. `--dump-products` saves Royal's raw
  products listing and a report on it. Tests: `python3 tools/dev/test_cruise_sync.py`.
- `explore_account.py` (`explore-account.bat`): dumps what a login can see, as below.
- `royal_creds.py`: the blind credential file loader
  ([docs/PROBE_CREDENTIALS.md](../../docs/PROBE_CREDENTIALS.md)). Tests: `py tools/dev/test_royal_creds.py`.

## Explore what a login can see (test tool)

Double-click **`explore-account.bat`** (or run `py tools\dev\explore_account.py --ship HM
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


## Raw products listing

`py cruise_sync.py --ship HM --date YYYY-MM-DD --dump-products` also saves Royal's
raw products listing and a `.txt` report on it as
`royal-pebble-products-<ship>-<date>-pulled-<time>`: product types, every venue
code with its titles, the product id of each schedule title, and which fields
Royal sent. If `--out-dir` already holds a dump of the same sailing, the report
compares product ids by title with the newest one. The listing is public, but
keep the files out of the repository.
