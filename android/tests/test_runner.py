"""Tests for the Python bridge. Run from the repo root: python -m pytest tests"""
import json
import logging
import os
import sys
import textwrap

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
PY_SRC = os.path.join(HERE, "..", "app", "src", "main", "python")
sys.path.insert(0, PY_SRC)

import rcp_runner  # noqa: E402

FAKE_SCRIPT = textwrap.dedent('''
    import argparse, logging, sqlite3, sys, yaml, locale
    p = argparse.ArgumentParser(); p.add_argument("-c"); a = p.parse_args()
    cfg = yaml.safe_load(open(a.c))
    locale.setlocale(locale.LC_TIME, "xx_NOT_A_LOCALE")   # must not crash on Android
    logging.getLogger().addHandler(logging.StreamHandler(sys.stdout))
    print("\\033[1;31;40mCheck In Available! Fetching boarding documentation data...\\033[0m")
    print("\\tPassenger Check-In Status: COMPLETED")
    print("\\tAssigned Boarding Window: Not Selected")
    print("user=" + cfg["accountInfo"][0]["username"])
    print("history=" + cfg["historyDb"])
    print("pw=" + cfg["accountInfo"][0]["password"])
    db = sqlite3.connect(cfg["historyDb"])
    db.executescript("""
      CREATE TABLE runs (run_id INTEGER PRIMARY KEY, started_at TEXT, finished_at TEXT, status TEXT, error_summary TEXT);
      CREATE TABLE bookings (run_id INT, reservation_id TEXT, ship_code TEXT, ship_name TEXT, sail_date TEXT,
        nights INT, stateroom_type TEXT, stateroom_number TEXT, checkin_label TEXT, final_payment_date TEXT,
        past_final_payment INT, balance_due INT, friendly_name TEXT, guests_json TEXT);
      CREATE TABLE price_points (run_id INT, reservation_id TEXT, ship_code TEXT, sail_date TEXT, item_kind TEXT,
        item_name TEXT, guest_name TEXT, paid_price REAL, current_price REAL, currency TEXT, per_night INT,
        rebook_decision TEXT, discount_applied TEXT, order_date TEXT, status TEXT);
      INSERT INTO runs VALUES (1, 'a', 'b', 'ok', NULL);
      INSERT INTO bookings VALUES (1, '123', 'UT', 'Utopia', '20270101', 4, 'BALCONY', '1234', 'Open now', '20261001', 1, 0, NULL, '[]');
      INSERT INTO price_points VALUES (1, '123', 'UT', '20270101', 'addon', 'Deluxe Beverage', 'Alex', 99.0, 80.0, 'USD', 1, 'rebook', NULL, NULL, 'priced');
      INSERT INTO price_points VALUES (1, '123', 'UT', '20270101', 'addon', 'Wifi', 'Alex', 20.0, 25.0, 'USD', 1, 'best_price', NULL, NULL, 'priced');
    """)
    db.commit()
    sys.exit(2)
''')


@pytest.fixture
def fake_upstream(tmp_path, monkeypatch):
    bundled = tmp_path / "bundled"
    bundled.mkdir()
    (bundled / rcp_runner.SCRIPT_NAME).write_text(FAKE_SCRIPT)
    (bundled / "UPSTREAM_VERSION").write_text("abc123 2026-10-30")
    monkeypatch.setattr(rcp_runner, "BUNDLED_DIR", str(bundled))
    work = tmp_path / "work"
    work.mkdir()
    cfg = work / "config.yaml"
    cfg.write_text('accountInfo:\n  - username: "me@example.com"\n    password: "p\'w"\n    cruiseLine: royal\n')
    return work, cfg


class Collector:
    def __init__(self):
        self.lines = []

    def onLine(self, line):  # noqa: N802 - matches the Kotlin interface
        self.lines.append(line)


def test_run_streams_output_and_summarizes(fake_upstream):
    work, cfg = fake_upstream
    out = Collector()
    real_stdout = sys.stdout
    handlers_before = list(logging.getLogger().handlers)

    result = json.loads(rcp_runner.run(str(cfg), str(work), out, True))

    assert sys.stdout is real_stdout
    assert logging.getLogger().handlers == handlers_before
    assert result["exitCode"] == 2
    assert result["error"] is None
    assert "bundled (abc123" in result["script"]
    assert any("user=me@example.com" in line for line in out.lines)
    assert result["guestCheckin"] == [{"status": "COMPLETED", "window": "Not Selected"}]
    assert result["bookings"][0]["checkin_label"] == "Open now"
    assert len(result["drops"]) == 1
    drop = result["drops"][0]
    assert drop["item_name"] == "Deluxe Beverage" and drop["alert"] is True


def test_runtime_config_points_history_at_app_storage_and_is_removed(fake_upstream):
    work, cfg = fake_upstream
    out = Collector()
    rcp_runner.run(str(cfg), str(work), out, True)
    assert f"history={work / 'history.db'}" in out.lines
    assert "pw=p'w" in out.lines
    # the runtime copy holds the password, so it must not stay on disk
    assert not (work / "runtime-config.yaml").exists()


def test_crash_is_reported_not_raised(fake_upstream, tmp_path, monkeypatch):
    work, cfg = fake_upstream
    (tmp_path / "bundled" / rcp_runner.SCRIPT_NAME).write_text("raise RuntimeError('boom')\n")
    out = Collector()
    result = json.loads(rcp_runner.run(str(cfg), str(work), out, True))
    assert result["exitCode"] == 1
    assert "boom" in result["error"]
    assert result["bookings"] == []


def test_prefers_downloaded_script_when_present(fake_upstream):
    work, cfg = fake_upstream
    script, version = rcp_runner._downloaded_paths(str(work))
    os.makedirs(os.path.dirname(script))
    with open(script, "w") as f:
        f.write("print('downloaded copy ran')\n")
    with open(version, "w") as f:
        f.write("def456 2026-11-12")
    out = Collector()
    result = json.loads(rcp_runner.run(str(cfg), str(work), out, True))
    assert "downloaded (def456" in result["script"]
    assert "downloaded copy ran" in out.lines
    # ...but the bundled copy is used when the toggle is off
    result = json.loads(rcp_runner.run(str(cfg), str(work), Collector(), False))
    assert result["script"].startswith("bundled")


def test_bundled_upstream_script_compiles():
    import py_compile
    py_compile.compile(os.path.join(PY_SRC, "upstream", rcp_runner.SCRIPT_NAME), doraise=True)


BIG_SCRIPT = ("# padding\n" * 2000 + "def main():\n    pass\n").encode()


def _fake_fetch(monkeypatch, files):
    def fetch(url, timeout=60):
        for name, body in files.items():
            if url.endswith(name):
                return body
        raise OSError("404 " + url)
    monkeypatch.setattr(rcp_runner, "_fetch", fetch)


def test_update_downloads_verified_copy_and_checks_sha(tmp_path, monkeypatch):
    import hashlib
    manifest = {"sha256": hashlib.sha256(BIG_SCRIPT).hexdigest(), "upstreamCommit": "abcdef1234567",
                "upstreamDate": "2026-11-01", "verifiedOn": "2026-11-05"}
    _fake_fetch(monkeypatch, {"VERIFIED.json": json.dumps(manifest).encode(),
                              rcp_runner.SCRIPT_NAME: BIG_SCRIPT})
    result = json.loads(rcp_runner.update_script(str(tmp_path)))
    assert result["ok"] is True
    assert "abcdef1" in result["version"] and "verified by Royal Pebble 2026-11-05" in result["version"]
    assert "verified by Royal Pebble" in rcp_runner.downloaded_version(str(tmp_path))


def test_update_refuses_checksum_mismatch_and_keeps_old_copy(tmp_path, monkeypatch):
    script, version = rcp_runner._downloaded_paths(str(tmp_path))
    os.makedirs(os.path.dirname(script))
    open(script, "w").write("print('old')\n")
    open(version, "w").write("old")
    _fake_fetch(monkeypatch, {"VERIFIED.json": json.dumps({"sha256": "0" * 64}).encode(),
                              rcp_runner.SCRIPT_NAME: BIG_SCRIPT})
    result = json.loads(rcp_runner.update_script(str(tmp_path)))
    assert result["ok"] is False and "checksum" in result["error"]
    assert open(script).read() == "print('old')\n"
    assert not os.path.exists(script + ".download")


def test_update_follow_upstream_uses_jdeath_url(tmp_path, monkeypatch):
    seen = []

    def fetch(url, timeout=60):
        seen.append(url)
        if "api.github.com" in url:
            return b"[]"
        return BIG_SCRIPT
    monkeypatch.setattr(rcp_runner, "_fetch", fetch)
    result = json.loads(rcp_runner.update_script(str(tmp_path), True))
    assert result["ok"] is True and "not verified" in result["version"]
    assert rcp_runner.UPSTREAM_RAW_URL in seen
    assert not any("royal-pebble" in u for u in seen)


def test_update_rejects_script_that_does_not_compile(tmp_path, monkeypatch):
    import hashlib
    bad = BIG_SCRIPT + b"def (\n"
    _fake_fetch(monkeypatch, {"VERIFIED.json": json.dumps({"sha256": hashlib.sha256(bad).hexdigest()}).encode(),
                              rcp_runner.SCRIPT_NAME: bad})
    result = json.loads(rcp_runner.update_script(str(tmp_path)))
    assert result["ok"] is False


WATCH_SCRIPT = textwrap.dedent('''
    import argparse, json, sqlite3, sys, yaml
    p = argparse.ArgumentParser(); p.add_argument("-c"); a = p.parse_args()
    cfg = yaml.safe_load(open(a.c))
    print("watchList=" + json.dumps(cfg.get("watchList")))
    db = sqlite3.connect(cfg["historyDb"])
    db.executescript("""
      CREATE TABLE runs (run_id INTEGER PRIMARY KEY, started_at TEXT, finished_at TEXT, status TEXT, error_summary TEXT);
      CREATE TABLE bookings (run_id INT, reservation_id TEXT, ship_code TEXT, ship_name TEXT, sail_date TEXT,
        nights INT, stateroom_type TEXT, stateroom_number TEXT, checkin_label TEXT, final_payment_date TEXT,
        past_final_payment INT, balance_due INT, friendly_name TEXT, guests_json TEXT);
      CREATE TABLE price_points (run_id INT, reservation_id TEXT, ship_code TEXT, sail_date TEXT, item_kind TEXT,
        item_code TEXT, item_name TEXT, guest_name TEXT, paid_price REAL, current_price REAL, currency TEXT,
        per_night INT, rebook_decision TEXT, discount_applied TEXT, order_date TEXT, status TEXT);
      INSERT INTO runs VALUES (1, 'a', 'b', 'ok', NULL);
      INSERT INTO price_points VALUES (1, '123', 'UT', '20270101', 'addon', 'pt_beverage/1', 'Deluxe Beverage', 'Alex', 99.0, 80.0, 'USD', 1, 'rebook', NULL, NULL, 'priced');
      INSERT INTO price_points VALUES (1, '123', 'UT', '20270101', 'watchlist', 'pt_internet/7', 'Surf', 'Alex', 30.0, 25.0, 'USD', 1, 'consider_booking', NULL, NULL, 'priced');
      INSERT INTO price_points VALUES (1, '123', 'UT', '20270101', 'watchlist', 'pt_shorex/9', 'Snorkel', 'Alex', 0.01, NULL, 'USD', 0, NULL, NULL, NULL, 'not_available_for_passenger');
      INSERT INTO price_points VALUES (1, '123', 'UT', '20270101', 'watchlist', 'pt_dining/5', 'Own watch', 'Alex', 50.0, 40.0, 'USD', 0, 'consider_booking', NULL, NULL, 'priced');
    """)
    db.commit()
''')


def test_app_watches_join_watch_list_and_come_back_as_watched(fake_upstream):
    work, cfg = fake_upstream
    with open(os.path.join(rcp_runner.BUNDLED_DIR, rcp_runner.SCRIPT_NAME), "w") as f:
        f.write(WATCH_SCRIPT)
    cfg.write_text(cfg.read_text() + "watchList:\n  - name: Own\n    prefix: pt_dining\n    product: '5'\n    price: 50\n")
    watches = json.dumps([
        {"prefix": "pt_internet", "product": "7", "price": 30, "name": "Surf", "reservation": "123"},
        {"prefix": "pt_shorex", "product": "9", "price": 0.01, "name": "Snorkel"},
        {"prefix": "", "product": "x", "price": 5},  # incomplete: skipped
    ])
    out = Collector()
    result = json.loads(rcp_runner.run(str(cfg), str(work), out, True, watches))
    wl = json.loads(next(l for l in out.lines if l.startswith("watchList="))[len("watchList="):])
    assert [w["name"] for w in wl] == ["Own", "Surf", "Snorkel"]
    assert wl[1]["reservations"] == ["123"] and wl[1]["guestAgeString"] == "adult"
    # The user's own watchList entry still alerts as before; the app's watches don't.
    assert sorted(d["item_name"] for d in result["drops"]) == ["Deluxe Beverage", "Own watch"]
    watched = {w["item_code"]: w for w in result["watched"]}
    assert set(watched) == {"pt_internet/7", "pt_shorex/9"}
    assert watched["pt_internet/7"]["current_price"] == 25.0
    assert watched["pt_shorex/9"]["status"] == "not_available_for_passenger"


def test_bad_app_watch_json_is_ignored(fake_upstream):
    work, cfg = fake_upstream
    result = json.loads(rcp_runner.run(str(cfg), str(work), Collector(), True, "{not json"))
    assert result["watched"] == []
    assert len(result["drops"]) == 1


def test_watch_with_a_sailing_is_scoped_to_that_sailings_bookings(tmp_path):
    import sqlite3
    db = tmp_path / "history.db"
    conn = sqlite3.connect(db)
    conn.execute("CREATE TABLE bookings (run_id INT, reservation_id TEXT, ship_code TEXT, sail_date TEXT)")
    conn.executemany("INSERT INTO bookings VALUES (1, ?, ?, ?)", [
        ("1001", "HM", "20261212"), ("1002", "HM", "20261212"), ("2001", "EX", "20270319")])
    conn.commit()
    conn.close()
    watches = json.dumps([
        {"prefix": "pt_a", "product": "1", "price": 5, "ship": "HM", "sailDate": "2026-12-12"},
        {"prefix": "pt_a", "product": "2", "price": 5, "ship": "HM", "sailDate": "20261212", "reservation": "1001"},
        {"prefix": "pt_a", "product": "3", "price": 5},
        {"prefix": "pt_a", "product": "4", "price": 5, "ship": "ZZ", "sailDate": "20300101"},
    ])
    out = rcp_runner._scope_to_sailings(rcp_runner._app_watch_entries(watches), str(db))
    assert sorted(out[0]["reservations"]) == ["1001", "1002"]   # the sailing's bookings, not 2001
    assert out[1]["reservations"] == ["1001"]                   # an explicit booking wins
    assert "reservations" not in out[2]                         # no sailing: unchanged
    assert "reservations" not in out[3]                         # sailing not in the history yet
    assert not any(k.startswith("_") for e in out for k in e)   # helper keys never reach the script
    # No history yet (first run): left unscoped, the app filters the rows afterwards.
    first = rcp_runner._scope_to_sailings(rcp_runner._app_watch_entries(watches), str(tmp_path / "none.db"))
    assert "reservations" not in first[0]


# ------------------------------------------------------------------ one sign-in per refresh
def _token(sub="ACC1"):
    import base64
    payload = base64.urlsafe_b64encode(json.dumps({"sub": sub, "exp": 4102444800}).encode()).decode().rstrip("=")
    return "h." + payload + ".s"


SIGNIN_SCRIPT = textwrap.dedent('''
    import argparse, sys, yaml, requests
    p = argparse.ArgumentParser(); p.add_argument("-c"); a = p.parse_args()
    cfg = yaml.safe_load(open(a.c))
    for acct in cfg["accountInfo"]:
        r = requests.Session().post("https://www.royalcaribbean.com/auth/oauth2/access_token",
            headers={"Content-Type": "application/x-www-form-urlencoded"},
            data="grant_type=password&username=" + acct["username"] + "&password=x&scope=openid", timeout=5)
        print("login", acct["username"], r.status_code, r.json().get("access_token", "")[:2])
''')


def _signin_upstream(tmp_path, monkeypatch, accounts):
    bundled = tmp_path / "bundled"
    bundled.mkdir()
    (bundled / rcp_runner.SCRIPT_NAME).write_text(SIGNIN_SCRIPT)
    monkeypatch.setattr(rcp_runner, "BUNDLED_DIR", str(bundled))
    work = tmp_path / "work"
    work.mkdir()
    cfg = work / "config.yaml"
    cfg.write_text("accountInfo:\n" + "".join(f'  - username: "{u}"\n    password: "x"\n' for u in accounts))
    return work, cfg


def test_script_sign_in_is_answered_with_the_apps_and_nothing_goes_out(tmp_path, monkeypatch):
    import requests
    sent = []
    monkeypatch.setattr(requests.sessions.Session, "request", lambda self, m, url, *a, **k: sent.append(url))
    work, cfg = _signin_upstream(tmp_path, monkeypatch, ["Me@Example.com"])
    c = Collector()
    out = json.loads(rcp_runner.run(str(cfg), str(work), c, prefer_downloaded=False,
                                    shared_login_json=json.dumps({"username": "me@example.com", "token": _token()})))
    assert out["sharedSignIn"] is True
    assert sent == []   # no request reached the network
    assert any(l.startswith("login Me@Example.com 200 h.") for l in c.lines)
    assert any("using the app's sign-in" in l for l in c.lines)
    assert not any(_token() in l for l in c.lines)   # the token is never printed
    # Unwrapped afterwards: the real (here stubbed) request method is back.


def test_other_accounts_and_no_shared_sign_in_go_to_royal_as_before(tmp_path, monkeypatch):
    import requests
    sent = []

    class Reply:
        status_code = 200

        def json(self):
            return {"access_token": "zz.real"}

    def fake(self, method, url, *a, **k):
        sent.append(rcp_runner._login_username(k.get("data")))
        return Reply()

    monkeypatch.setattr(requests.sessions.Session, "request", fake)
    work, cfg = _signin_upstream(tmp_path, monkeypatch, ["me@example.com", "other@example.com"])
    out = json.loads(rcp_runner.run(str(cfg), str(work), Collector(), prefer_downloaded=False,
                                    shared_login_json=json.dumps({"username": "me@example.com", "token": _token()})))
    assert out["sharedSignIn"] is True
    assert sent == ["other@example.com"]
    assert requests.sessions.Session.request is fake   # restored
    sent.clear()
    out = json.loads(rcp_runner.run(str(cfg), str(work), Collector(), prefer_downloaded=False))
    assert out["sharedSignIn"] is False
    assert sent == ["me@example.com", "other@example.com"]


def test_login_username_keeps_a_plus_in_the_email():
    assert rcp_runner._login_username("grant_type=password&username=me+trip@example.com&password=a&b") == "me+trip@example.com"
    assert rcp_runner._login_username("username=me%40example.com") == "me@example.com"
    assert rcp_runner._login_username({"username": "x@y.z"}) == "x@y.z"
    assert rcp_runner._login_username(None) == ""


def test_bad_shared_sign_in_is_ignored():
    assert rcp_runner._shared_login("") is None
    assert rcp_runner._shared_login("not json") is None
    assert rcp_runner._shared_login(json.dumps({"username": "a@b.c", "token": "nodots"})) is None
    assert rcp_runner._shared_login(json.dumps({"username": " a@b.c ", "token": "a.b.c"})) == ("a@b.c", "a.b.c")


def test_real_upstream_login_accepts_the_shared_sign_in(monkeypatch):
    """jdeath's own login() takes the answered sign-in and reads the account id from it (no network)."""
    import requests
    monkeypatch.setattr(requests.sessions.Session, "request",
                        lambda *a, **k: (_ for _ in ()).throw(AssertionError("network used")))
    g = __import__("runpy").run_path(os.path.join(rcp_runner.BUNDLED_DIR, rcp_runner.SCRIPT_NAME), run_name="upstream_under_test")
    g["login"].__globals__["IMPERSONATE_ARGS"] = {}
    g["login"].__globals__["requests"] = requests
    info = g["AccountInfo"](username="me@example.com", password="secret")
    lines = []
    with rcp_runner._shared_sign_in(("me@example.com", _token("ACC9")), lines.append, []):
        access = g["login"](info)
    assert access.id == "ACC9" and access.token == _token("ACC9")
    assert lines and "app's sign-in" in lines[0]


CRUISE_SCRIPT = textwrap.dedent('''
    import argparse, json, sqlite3, sys, yaml
    p = argparse.ArgumentParser(); p.add_argument("-c"); a = p.parse_args()
    cfg = yaml.safe_load(open(a.c))
    print("cruises=" + json.dumps(cfg.get("cruises")))
    print("accounts=" + json.dumps([x.get("username") for x in cfg.get("accountInfo") or []]))
    print("watchList=" + json.dumps(cfg.get("watchList")))
    db = sqlite3.connect(cfg["historyDb"])
    db.executescript("""
      CREATE TABLE runs (run_id INTEGER PRIMARY KEY, started_at TEXT, finished_at TEXT, status TEXT, error_summary TEXT);
      CREATE TABLE bookings (run_id INT, reservation_id TEXT, ship_code TEXT, ship_name TEXT, sail_date TEXT,
        nights INT, stateroom_type TEXT, stateroom_number TEXT, checkin_label TEXT, final_payment_date TEXT,
        past_final_payment INT, balance_due INT, friendly_name TEXT, guests_json TEXT);
      CREATE TABLE price_points (run_id INT, reservation_id TEXT, ship_code TEXT, sail_date TEXT, item_kind TEXT,
        item_code TEXT, item_name TEXT, guest_name TEXT, paid_price REAL, current_price REAL, currency TEXT,
        per_night INT, rebook_decision TEXT, discount_applied TEXT, order_date TEXT, status TEXT);
      INSERT INTO runs VALUES (1, 'a', 'b', 'ok', NULL);
      -- the app's sailing watch, priced below its paidPrice (the script says Consider Booking)
      INSERT INTO price_points VALUES (1, NULL, 'HM', '2027-03-06', 'cabin_fare', 'HM07PCN-123/4D', NULL, NULL, 3000.0, 2500.0, 'USD', 0, 'consider_booking', NULL, NULL, 'priced');
      -- an owner-written cruises entry in config.yaml: still a drop as before
      INSERT INTO price_points VALUES (1, NULL, 'WN', '2028-01-01', 'cabin_fare', 'WN07MIA-9/2B', NULL, NULL, 4000.0, 3900.0, 'USD', 0, 'consider_booking', NULL, NULL, 'priced');
      -- a booked cabin fare: not a watch
      INSERT INTO price_points VALUES (1, '123', 'HM', '20270306', 'cabin_fare', 'HM07PCN-123/4D', NULL, NULL, 3100.0, 2500.0, 'USD', 0, 'rebook', NULL, NULL, 'priced');
    """)
    db.commit()
''')

CRUISE_URL = ("https://www.royalcaribbean.com/room-selection/room-location?packageCode=HM07PCN-123&sailDate=2027-03-06"
              "&shipCode=HM&r0a=2&r0c=0&r0d=BALCONY&r0f=4D&selectedCurrencyCode=USD")


def test_app_sailing_watches_join_cruises_and_come_back_as_cruise_watched(fake_upstream):
    work, cfg = fake_upstream
    with open(os.path.join(rcp_runner.BUNDLED_DIR, rcp_runner.SCRIPT_NAME), "w") as f:
        f.write(CRUISE_SCRIPT)
    cruises = json.dumps([
        {"url": CRUISE_URL, "price": 3000, "ship": "HM", "sailDate": "2027-03-06", "code": "HM07PCN-123/4D"},
        {"url": "http://not-https.example/", "price": 10, "ship": "X", "sailDate": "2027-01-01", "code": "a/b"},
        {"url": CRUISE_URL, "price": 0},
    ])
    out = Collector()
    result = json.loads(rcp_runner.run(str(cfg), str(work), out, True, "", "", cruises))
    sent = json.loads(next(l for l in out.lines if l.startswith("cruises="))[len("cruises="):])
    assert sent == [{"cruiseURL": CRUISE_URL, "paidPrice": 3000.0}]
    assert json.loads(next(l for l in out.lines if l.startswith("accounts="))[len("accounts="):]) == ["me@example.com"]
    assert [(r["ship_code"], r["current_price"], r["status"]) for r in result["cruiseWatched"]] == [("HM", 2500.0, "priced")]
    # The app's watch is not a drop; the booked fare and the owner's own cruises entry still are.
    assert sorted((d["reservation_id"] or "", d["ship_code"]) for d in result["drops"]) == [("", "WN"), ("123", "HM")]
    assert result["watchesOnly"] is False


def test_watches_only_runs_without_accounts(fake_upstream):
    work, cfg = fake_upstream
    with open(os.path.join(rcp_runner.BUNDLED_DIR, rcp_runner.SCRIPT_NAME), "w") as f:
        f.write(CRUISE_SCRIPT)
    cfg.write_text(cfg.read_text() + "watchList:\n  - name: Own\n    prefix: pt_dining\n    product: '5'\n    price: 50\n")
    cruises = json.dumps([{"url": CRUISE_URL, "price": 0.01, "ship": "HM", "sailDate": "2027-03-06", "code": "HM07PCN-123/4D"}])
    out = Collector()
    result = json.loads(rcp_runner.run(str(cfg), str(work), out, True, "", "", cruises, True))
    assert json.loads(next(l for l in out.lines if l.startswith("accounts="))[len("accounts="):]) == []
    assert json.loads(next(l for l in out.lines if l.startswith("watchList="))[len("watchList="):]) == []
    assert result["watchesOnly"] is True
    assert result["cruiseWatched"][0]["item_code"] == "HM07PCN-123/4D"
