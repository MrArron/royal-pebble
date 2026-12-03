"""
Bridge between the Android app and jdeath's CheckRoyalCaribbeanPrice.py.

The upstream script is run UNCHANGED, exactly as `python CheckRoyalCaribbeanPrice.py -c config.yaml`
would run it on a computer. This module only:
  * picks which copy of the script to run (a newer one downloaded from GitHub, or the one bundled
    in the APK),
  * writes a runtime copy of the user's config with `historyDb` pointed at app storage,
  * streams every output line back to Kotlin,
  * answers the script's own sign-in with the app's, when the app hands one over (see
    _shared_sign_in), so one refresh signs in to Royal once, and
  * reads the script's own SQLite history database afterwards to build a JSON summary
    (bookings, check-in labels, price drops) for the app's UI and notifications.
"""
from __future__ import annotations

import contextlib
import hashlib
import io
import json
import locale
import logging
import os
import py_compile
import re
import runpy
import sqlite3
import sys
import threading
import traceback
import urllib.parse
import urllib.request

import yaml

# Default source: the copy Royal Pebble has verified (see docs/PRICE_SCRIPT_UPDATES.md).
VERIFIED_BASE_URL = (
    "https://github.com/MrArron/royal-pebble/releases/download/price-script-latest/"
)
# Advanced setting "follow jdeath's main branch directly": untested upstream changes.
UPSTREAM_RAW_URL = (
    "https://raw.githubusercontent.com/jdeath/CheckRoyalCaribbeanPrice/refs/heads/main/"
    "CheckRoyalCaribbeanPrice.py"
)
UPSTREAM_COMMITS_URL = (
    "https://api.github.com/repos/jdeath/CheckRoyalCaribbeanPrice/commits"
    "?path=CheckRoyalCaribbeanPrice.py&per_page=1"
)
SCRIPT_NAME = "CheckRoyalCaribbeanPrice.py"
BUNDLED_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "upstream")

_ANSI = re.compile(r"\x1b\[[0-9;]*m")
_CHECKIN_STATUS = re.compile(r"Passenger Check-In Status:\s*(\S+)")
_BOARDING_WINDOW = re.compile(r"Assigned Boarding Window:\s*(.+)")
_run_lock = threading.Lock()


# --------------------------------------------------------------------------------------------
# Script selection / updating
# --------------------------------------------------------------------------------------------
def bundled_version() -> str:
    try:
        with open(os.path.join(BUNDLED_DIR, "UPSTREAM_VERSION"), encoding="utf-8") as f:
            return f.read().strip()
    except OSError:
        return "unknown"


def _downloaded_paths(work_dir: str):
    d = os.path.join(work_dir, "upstream")
    return os.path.join(d, SCRIPT_NAME), os.path.join(d, "UPSTREAM_VERSION")


def downloaded_version(work_dir: str) -> str:
    script, version = _downloaded_paths(work_dir)
    if not os.path.exists(script):
        return ""
    try:
        with open(version, encoding="utf-8") as f:
            return f.read().strip()
    except OSError:
        return "unknown"


def _fetch(url: str, timeout: int = 60) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": "RoyalPriceCheck-Android"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def _looks_like_script(body: bytes) -> bool:
    return len(body) >= 10_000 and b"def main" in body


def update_script(work_dir: str, follow_upstream: bool = False) -> str:
    """
    Download a newer price script. Returns a JSON status string; never raises.

    Default: the copy Royal Pebble has verified. VERIFIED.json names its sha256; the download must
    match it. With follow_upstream, take jdeath's main branch directly (not verified by us).
    Either way the file must compile, and the previous copy is kept on any failure.
    """
    script, version_file = _downloaded_paths(work_dir)
    os.makedirs(os.path.dirname(script), exist_ok=True)
    tmp = script + ".download"
    try:
        if follow_upstream:
            sha = ""
            try:
                commits = json.loads(_fetch(UPSTREAM_COMMITS_URL, 20).decode("utf-8"))
                if commits:
                    sha = f"{commits[0]['sha']} {commits[0]['commit']['committer']['date'][:10]} (jdeath main, not verified)"
            except Exception:  # noqa: BLE001
                pass  # the label is cosmetic; the download is what matters
            body = _fetch(UPSTREAM_RAW_URL)
            label = sha or "jdeath main, not verified"
        else:
            manifest = json.loads(_fetch(VERIFIED_BASE_URL + "VERIFIED.json", 20).decode("utf-8"))
            body = _fetch(VERIFIED_BASE_URL + SCRIPT_NAME)
            if hashlib.sha256(body).hexdigest() != str(manifest.get("sha256", "")).lower():
                raise ValueError("download does not match the verified checksum")
            label = (
                f"{str(manifest.get('upstreamCommit', ''))[:7]} {manifest.get('upstreamDate', '')}, "
                f"verified by Royal Pebble {manifest.get('verifiedOn', '')}"
            ).strip()
        if not _looks_like_script(body):
            raise ValueError("downloaded file does not look like the price check script")
        with open(tmp, "wb") as f:
            f.write(body)
        # Refuse a file that does not even compile; keep the previous copy instead.
        py_compile.compile(tmp, doraise=True)
        os.replace(tmp, script)
        with open(version_file, "w", encoding="utf-8") as f:
            f.write(label)
        return json.dumps({"ok": True, "version": label})
    except Exception as e:  # noqa: BLE001
        with contextlib.suppress(OSError):
            os.remove(tmp)
        return json.dumps({"ok": False, "error": f"{type(e).__name__}: {e}"})


def delete_downloaded(work_dir: str) -> None:
    for p in _downloaded_paths(work_dir):
        with contextlib.suppress(OSError):
            os.remove(p)


def _choose_script(work_dir: str, prefer_downloaded: bool):
    script, _ = _downloaded_paths(work_dir)
    if prefer_downloaded and os.path.exists(script):
        return script, f"downloaded ({downloaded_version(work_dir)})"
    return os.path.join(BUNDLED_DIR, SCRIPT_NAME), f"bundled ({bundled_version()})"


# --------------------------------------------------------------------------------------------
# Running
# --------------------------------------------------------------------------------------------
class _LineStream(io.TextIOBase):
    """File-like object that hands complete lines to a callback."""

    def __init__(self, on_line):
        super().__init__()
        self._on_line = on_line
        self._buf = ""
        self._lock = threading.Lock()

    def writable(self):
        return True

    def write(self, s):
        if not isinstance(s, str):
            s = str(s)
        with self._lock:
            self._buf += s
            while "\n" in self._buf:
                line, self._buf = self._buf.split("\n", 1)
                self._emit(line)
        return len(s)

    def flush(self):
        with self._lock:
            if self._buf:
                self._emit(self._buf)
                self._buf = ""

    def isatty(self):
        return False

    def _emit(self, line):
        try:
            self._on_line(line.rstrip("\r"))
        except Exception:  # noqa: BLE001 - a UI callback failure must not kill the run
            pass


@contextlib.contextmanager
def _android_compat():
    """Small, reversible shims for things the desktop script assumes but Android lacks."""
    real_setlocale = locale.setlocale

    def safe_setlocale(category, loc=None):
        try:
            return real_setlocale(category, loc)
        except locale.Error:
            return real_setlocale(category, "C")

    locale.setlocale = safe_setlocale
    try:
        yield
    finally:
        locale.setlocale = real_setlocale


LOGIN_PATH = "/auth/oauth2/access_token"


def _shared_login(shared_login_json: str):
    """The app's sign-in as (username, token), or None. Bad input is ignored (the script signs in itself)."""
    if not shared_login_json:
        return None
    try:
        d = json.loads(shared_login_json)
        user, token = str(d.get("username") or "").strip(), str(d.get("token") or "")
    except (ValueError, TypeError, AttributeError):
        return None
    if not user or token.count(".") < 2:
        return None
    return user, token


def _login_username(data) -> str:
    """The username in the script's sign-in body (form-encoded string or dict)."""
    if isinstance(data, (bytes, bytearray)):
        data = data.decode("utf-8", "replace")
    if isinstance(data, dict):
        return str(data.get("username") or "")
    if isinstance(data, str):
        # The script puts the email in as it is (not form-encoded), so a "+" in it stays a "+".
        m = re.search(r"(?:^|&)username=([^&]*)", data)
        return urllib.parse.unquote(m.group(1)) if m else ""
    return ""


@contextlib.contextmanager
def _shared_sign_in(shared, emit, used: list):
    """
    While the script runs, its sign-in request for the app's own account is answered with the token the
    app signed in with a few minutes earlier, instead of a second sign-in to Royal. Everything else goes
    out as usual, and the script is not changed: only the HTTP library's request method is wrapped, and
    unwrapped afterwards. Another account in an owner-written config.yaml, a different sign-in address
    in a newer script, or no shared sign-in all fall through to the real request.
    """
    if not shared:
        yield
        return
    import requests  # the library the script uses on Android (no curl_cffi there)

    user, token = shared
    real = requests.sessions.Session.request

    def request(self, method, url, *args, **kwargs):
        if (str(method).upper() == "POST" and str(url).split("?")[0].endswith(LOGIN_PATH)
                and _login_username(kwargs.get("data")).strip().lower() == user.lower()):
            resp = requests.models.Response()
            resp.status_code = 200
            resp._content = json.dumps({"access_token": token, "token_type": "Bearer"}).encode("utf-8")
            resp.headers["Content-Type"] = "application/json"
            resp.encoding = "utf-8"
            resp.url = url
            used.append(True)
            emit("[app] Sign-in: using the app's sign-in from this refresh (no second sign-in to Royal)")
            return resp
        return real(self, method, url, *args, **kwargs)

    requests.sessions.Session.request = request
    try:
        yield
    finally:
        requests.sessions.Session.request = real


def _app_watch_entries(app_watches_json: str) -> list:
    """The app's price watches (Settings > Price watches) as upstream `watchList` entries."""
    if not app_watches_json:
        return []
    out = []
    for w in json.loads(app_watches_json) or []:
        prefix, product = str(w.get("prefix") or ""), str(w.get("product") or "")
        price = float(w.get("price") or 0)
        if not prefix or not product or price <= 0:
            continue
        entry = {
            "name": str(w.get("name") or f"{prefix}/{product}"),
            "prefix": prefix,
            "product": product,
            "price": round(price, 2),
            "guestAgeString": str(w.get("guestAgeString") or "adult"),
        }
        if w.get("reservation"):
            entry["reservations"] = [str(w["reservation"])]
        elif w.get("ship") and w.get("sailDate"):
            # Kept only to find the sailing's bookings (see _scope_to_sailings); the script ignores it.
            entry["_ship"], entry["_sailDate"] = str(w["ship"]), str(w["sailDate"]).replace("-", "")
        out.append(entry)
    return out


def _app_cruise_entries(app_cruises_json: str) -> list:
    """The app's sailing (cruise fare) watches as upstream `cruises` entries: {cruiseURL, paidPrice}.

    jdeath's script prices each one anonymously (no sign-in) as a prospective cruise, and records it in its
    history as a `cabin_fare` row with no reservation, the URL's ship and sail date, and item_code
    `<packageCode>/<category>`. The app decides when it alerts, as for its item watches.
    """
    if not app_cruises_json:
        return []
    out = []
    for w in json.loads(app_cruises_json) or []:
        url = str(w.get("url") or "").strip()
        price = float(w.get("price") or 0)
        if not url.startswith("https://") or price <= 0:
            continue
        out.append({"cruiseURL": url, "paidPrice": round(price, 2)})
    return out


def _cruise_keys(app_cruises_json: str) -> set:
    """(SHIP, YYYYMMDD, item_code) of each app sailing watch, to find their rows in the history."""
    keys = set()
    try:
        for w in json.loads(app_cruises_json or "[]") or []:
            ship, sail, code = str(w.get("ship") or ""), str(w.get("sailDate") or ""), str(w.get("code") or "")
            if ship and sail and code:
                keys.add((ship.upper(), sail.replace("-", ""), code))
    except (ValueError, TypeError, AttributeError):
        return set()
    return keys


def _scope_to_sailings(entries: list, db_path: str) -> list:
    """Limit a watch set from one sailing to that sailing's bookings.

    The script checks a watch on every booking unless the entry lists `reservations`. A watch with a
    ship and sail date gets the booking ids of that sailing from the history of earlier runs (the
    account's other cruises, and a linked guest's booking on the same sailing, are all in the list the
    script sees). With no earlier run it stays unscoped; the app drops other sailings' rows after the check.
    """
    known: dict = {}
    for e in entries:
        ship, sail = e.pop("_ship", None), e.pop("_sailDate", None)
        if not ship or not sail:
            continue
        if (ship, sail) not in known:
            known[(ship, sail)] = _sailing_reservations(db_path, ship, sail)
        if known[(ship, sail)]:
            e["reservations"] = list(known[(ship, sail)])
    return entries


def _sailing_reservations(db_path: str, ship: str, sail_date: str) -> list:
    if not db_path or not os.path.exists(db_path):
        return []
    try:
        conn = sqlite3.connect(db_path)
        try:
            rows = conn.execute(
                "SELECT DISTINCT reservation_id FROM bookings WHERE UPPER(ship_code) = UPPER(?) AND sail_date = ?",
                (ship, sail_date)).fetchall()
        finally:
            conn.close()
    except sqlite3.Error:
        return []
    return [str(r[0]) for r in rows if r[0]]


def _write_runtime_config(config_path: str, work_dir: str, app_watches_json: str = "",
                          app_cruises_json: str = "", watches_only: bool = False) -> tuple[str, str]:
    with open(config_path, encoding="utf-8") as f:
        data = yaml.safe_load(f) or {}
    if not isinstance(data, dict):
        raise ValueError("config.yaml must be a YAML mapping (key: value pairs)")
    db_path = os.path.join(work_dir, "history.db")
    data["historyDb"] = db_path  # the app reads results from here
    extra = _scope_to_sailings(_app_watch_entries(app_watches_json), db_path)
    if extra:
        # Added after the user's own watchList entries; config.yaml itself is not changed.
        data["watchList"] = list(data.get("watchList") or []) + extra
    cruises = _app_cruise_entries(app_cruises_json)
    if cruises:
        data["cruises"] = list(data.get("cruises") or []) + cruises
    if watches_only:
        # Nothing booked to check (the app's background check found no current or future sailing): only the
        # sailing watches run, anonymously, so the script doesn't sign in or read any booking.
        data["accountInfo"] = []
        data["watchList"] = []
    log_file = data.get("logFile")
    if log_file and not os.path.isabs(str(log_file)):
        data["logFile"] = os.path.join(work_dir, str(log_file))
    runtime = os.path.join(work_dir, "runtime-config.yaml")
    with open(runtime, "w", encoding="utf-8") as f:
        yaml.safe_dump(data, f, sort_keys=False, allow_unicode=True)
    return runtime, db_path


def run(config_path: str, work_dir: str, callback, prefer_downloaded: bool = True,
        app_watches_json: str = "", shared_login_json: str = "", app_cruises_json: str = "",
        watches_only: bool = False) -> str:
    """
    Run the price check. `callback` is any object with an `onLine(str)` method (a Kotlin
    object from the app). `app_watches_json` is the app's price watches (a JSON array of
    {prefix, product, price, name, guestAgeString, reservation}); they are added to the
    runtime config's `watchList`, and their rows come back under "watched" instead of "drops".
    `shared_login_json` is {"username", "token"}: the app's sign-in, used in place of the script's own
    for that account (memory only; it is never written to disk or printed). `app_cruises_json` is the app's
    sailing watches ({url, price, ship, sailDate, code}): added to the runtime config's `cruises`, their rows come
    back under "cruiseWatched". `watches_only` leaves the accounts out, so only the sailing watches run.
    Returns a JSON summary string.
    """
    shared = _shared_login(shared_login_json)
    shared_used: list = []
    app_codes = set()
    try:
        app_codes = {f"{e['prefix']}/{e['product']}" for e in _app_watch_entries(app_watches_json)}
    except (ValueError, TypeError, AttributeError):
        app_watches_json = ""
    def emit(line):
        callback.onLine(line)

    with _run_lock:
        os.makedirs(work_dir, exist_ok=True)
        stream = _LineStream(emit)
        script, script_label = _choose_script(work_dir, prefer_downloaded)
        exit_code = 0
        error = None
        checkin_lines = []

        def tap(line):
            plain = _ANSI.sub("", line)
            m = _CHECKIN_STATUS.search(plain)
            if m:
                checkin_lines.append({"status": m.group(1)})
            m = _BOARDING_WINDOW.search(plain)
            if m and checkin_lines and "window" not in checkin_lines[-1]:
                checkin_lines[-1]["window"] = m.group(1).strip()
            emit(line)

        stream._on_line = tap
        emit(f"[app] Running {script_label}")

        old_argv, old_cwd = sys.argv, os.getcwd()
        old_stdout, old_stderr = sys.stdout, sys.stderr
        root = logging.getLogger()
        old_handlers = list(root.handlers)
        db_path = None
        try:
            runtime_config, db_path = _write_runtime_config(config_path, work_dir, app_watches_json,
                                                            app_cruises_json, bool(watches_only))
            os.chdir(work_dir)
            sys.argv = [script, "-c", runtime_config]
            sys.stdout = stream
            sys.stderr = stream
            with _android_compat(), _shared_sign_in(shared, emit, shared_used):
                runpy.run_path(script, run_name="__main__")
        except SystemExit as e:
            exit_code = e.code if isinstance(e.code, int) else (0 if e.code is None else 1)
        except BaseException as e:  # noqa: BLE001
            exit_code = 1
            error = f"{type(e).__name__}: {e}"
            traceback.print_exc(file=stream)
        finally:
            stream.flush()
            # The script replaces sys.stdout and installs logging handlers; undo all of it.
            sys.stdout, sys.stderr = old_stdout, old_stderr
            for h in list(root.handlers):
                if h not in old_handlers:
                    root.removeHandler(h)
                    with contextlib.suppress(Exception):
                        h.close()
            sys.argv = old_argv
            with contextlib.suppress(OSError):
                os.chdir(old_cwd)

        # runtime-config.yaml holds the password; don't leave it on disk.
        with contextlib.suppress(OSError):
            os.remove(os.path.join(work_dir, "runtime-config.yaml"))

        summary = summarize(db_path, app_codes, _cruise_keys(app_cruises_json)) if db_path else {}
        summary.update({
            "exitCode": exit_code,
            "error": error,
            "script": script_label,
            "guestCheckin": checkin_lines,
            "sharedSignIn": bool(shared_used),
            "watchesOnly": bool(watches_only),
        })
        return json.dumps(summary)


# --------------------------------------------------------------------------------------------
# Reading the script's own history database
# --------------------------------------------------------------------------------------------
ALERT_DECISIONS = ("rebook", "consider_booking")


def _columns(conn, table: str) -> set:
    return {r[1] for r in conn.execute(f"PRAGMA table_info({table})")}


def summarize(db_path: str, app_codes=None, cruise_keys=None) -> dict:
    """The last run's bookings and price drops; rows of the app's own watches (`app_codes`,
    "prefix/product") are left out of "drops" and listed under "watched", priced or not. Rows of the app's
    sailing watches (`cruise_keys`: (SHIP, YYYYMMDD, item_code)) go under "cruiseWatched" the same way."""
    app_codes = set(app_codes or ())
    cruise_keys = set(cruise_keys or ())

    def cruise_row(d) -> bool:
        return (d.get("item_kind") == "cabin_fare" and not d.get("reservation_id") and
                (str(d.get("ship_code") or "").upper(), str(d.get("sail_date") or "").replace("-", ""),
                 str(d.get("item_code") or "")) in cruise_keys)
    if not db_path or not os.path.exists(db_path):
        return {"bookings": [], "drops": [], "watched": [], "cruiseWatched": [], "run": None}
    conn = sqlite3.connect(db_path)
    conn.row_factory = sqlite3.Row
    try:
        run_row = conn.execute("SELECT * FROM runs ORDER BY run_id DESC LIMIT 1").fetchone()
        if run_row is None:
            return {"bookings": [], "drops": [], "watched": [], "cruiseWatched": [], "run": None}
        run_id = run_row["run_id"]
        has_code = "item_code" in _columns(conn, "price_points")
        bookings = [dict(r) for r in conn.execute(
            "SELECT reservation_id, ship_code, ship_name, sail_date, nights, stateroom_type, "
            "stateroom_number, checkin_label, final_payment_date, past_final_payment, balance_due, "
            "friendly_name, guests_json FROM bookings WHERE run_id = ? ORDER BY sail_date", (run_id,))]
        code_col = "item_code" if has_code else "NULL AS item_code"
        drops = [dict(r) for r in conn.execute(
            "SELECT reservation_id, ship_code, sail_date, item_kind, " + code_col + ", item_name, guest_name, "
            "paid_price, current_price, currency, per_night, rebook_decision, discount_applied, order_date "
            "FROM price_points WHERE run_id = ? AND current_price IS NOT NULL AND paid_price IS NOT NULL "
            "AND current_price < paid_price ORDER BY (paid_price - current_price) DESC", (run_id,))]
        drops = [d for d in drops if not (d["item_kind"] == "watchlist" and d["item_code"] in app_codes)
                 and not cruise_row(d)]
        cruise_watched = []
        if has_code and cruise_keys:
            cruise_watched = [dict(r) for r in conn.execute(
                "SELECT reservation_id, ship_code, sail_date, item_kind, item_code, current_price, currency, status "
                "FROM price_points WHERE run_id = ? AND item_kind = 'cabin_fare'", (run_id,))]
            cruise_watched = [d for d in cruise_watched if cruise_row(d)]
            for d in cruise_watched:
                d.pop("item_kind", None)
        watched = []
        if has_code and app_codes:
            watched = [dict(r) for r in conn.execute(
                "SELECT reservation_id, ship_code, sail_date, item_code, item_name, guest_name, current_price, currency, "
                "per_night, status FROM price_points WHERE run_id = ? AND item_kind = 'watchlist'", (run_id,))
                if r["item_code"] in app_codes]
        priced = conn.execute(
            "SELECT COUNT(*) FROM price_points WHERE run_id = ? AND status = 'priced'", (run_id,)).fetchone()[0]
        for d in drops:
            d["alert"] = d.get("rebook_decision") in ALERT_DECISIONS
        return {
            "run": {k: run_row[k] for k in run_row.keys()},
            "bookings": bookings,
            "drops": drops,
            "watched": watched,
            "cruiseWatched": cruise_watched,
            "itemsChecked": priced,
        }
    except sqlite3.Error as e:
        return {"bookings": [], "drops": [], "watched": [], "cruiseWatched": [], "run": None, "dbError": str(e)}
    finally:
        conn.close()
