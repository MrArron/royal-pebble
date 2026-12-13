"""Blind credential loader for the Royal Pebble probe and sync tools.

The Royal login lives in a small JSON file OUTSIDE the repo, created by the
owner. Tools call `load_login()` to get the email and password; nothing in
this module prints, logs or returns them anywhere except to the caller, and
`guard()` makes sure they cannot show up in a terminal, a log or an agent's
view of the output:

  * stdout and stderr are wrapped so any occurrence of the email or password
    (plain, URL-encoded, JSON-escaped, base64) is replaced with `[hidden]`;
  * if that ever happens the run is marked as leaked and ends with a loud
    error and a non-zero exit code;
  * `scan_paths()` checks files or folders a tool wrote (reports, raw
    replies) and fails loudly when a credential string is inside.

File format (see docs/PROBE_CREDENTIALS.md):

    {"email": "you@example.com", "password": "..."}

Where it looks, first match wins:
  1. an explicit path (a tool's --creds option)
  2. the ROYAL_PEBBLE_CREDS environment variable
  3. %USERPROFILE%\\.royal-pebble\\creds.json  (~/.royal-pebble/creds.json)

A file inside a git work tree is refused: it could be committed by accident.
Run `python royal_creds.py --check` to see whether the file is usable; it
reports only found/missing, never a value.
"""

from __future__ import annotations

import atexit
import base64
import json
import os
import re
import subprocess
import sys
from pathlib import Path
from typing import Iterable, List, Optional, Sequence, Tuple
from urllib.parse import quote, quote_plus

ENV_VAR = "ROYAL_PEBBLE_CREDS"
MASK = "[hidden]"
MIN_SECRET_LEN = 4  # shorter values would mask ordinary text and prove nothing


class CredsError(Exception):
    """Problem with the credential file. Messages never contain a value."""


class CredentialLeak(Exception):
    """A credential value was found in output. Messages never contain a value."""


def default_path() -> Path:
    return Path.home() / ".royal-pebble" / "creds.json"


def resolve_path(explicit: Optional[str] = None) -> Path:
    if explicit:
        return Path(explicit).expanduser()
    env = os.environ.get(ENV_VAR)
    if env:
        return Path(env).expanduser()
    return default_path()


def _inside_git_worktree(path: Path) -> bool:
    folder = path.resolve().parent
    if not folder.is_dir():
        return False
    for parent in [folder, *folder.parents]:
        if (parent / ".git").exists():
            return True
    return False


class Login:
    """Email and password. repr/str never show the values."""

    __slots__ = ("email", "password")

    def __init__(self, email: str, password: str):
        self.email = email
        self.password = password

    def __repr__(self) -> str:
        return "Login(email=<hidden>, password=<hidden>)"

    __str__ = __repr__


def _variants(value: str) -> List[str]:
    """Every spelling of a secret that could plausibly reach output."""
    raw = value.encode("utf-8")
    out = {
        value,
        quote(value, safe=""),
        quote_plus(value),
        json.dumps(value)[1:-1],
        json.dumps(value, ensure_ascii=False)[1:-1],
        base64.b64encode(raw).decode("ascii"),
        base64.b64encode(raw).decode("ascii").rstrip("="),
        base64.urlsafe_b64encode(raw).decode("ascii"),
    }
    return sorted((v for v in out if len(v) >= MIN_SECRET_LEN), key=len, reverse=True)


class _Registry:
    def __init__(self):
        self.secrets: List[str] = []
        self.needles: List[str] = []
        self.leaks = 0
        self.installed = False

    def add(self, *values: str):
        for v in values:
            if v and v not in self.secrets:
                self.secrets.append(v)
        needles = set()
        for s in self.secrets:
            needles.update(_variants(s))
        self.needles = sorted(needles, key=len, reverse=True)

    def mask(self, text: str) -> Tuple[str, bool]:
        hit = False
        for n in self.needles:
            if n in text:
                text = text.replace(n, MASK)
                hit = True
        return text, hit

    def contains(self, text: str) -> bool:
        return any(n in text for n in self.needles)


_reg = _Registry()


class _MaskingStream:
    """Wraps a text stream; masks secrets, tolerating splits across writes."""

    def __init__(self, inner, registry: _Registry):
        self._inner = inner
        self._reg = registry
        self._tail = ""

    def _partial(self, data: str) -> int:
        """Length of the longest suffix of data that begins some secret."""
        best = 0
        for n in self._reg.needles:
            for k in range(min(len(n) - 1, len(data)), best, -1):
                if data.endswith(n[:k]):
                    best = k
                    break
        return best

    def write(self, text):
        if not isinstance(text, str):
            text = text.decode("utf-8", "replace")
        data, hit = self._reg.mask(self._tail + text)
        if hit:
            self._reg.leaks += 1
        k = self._partial(data)
        emit, self._tail = (data[:-k], data[-k:]) if k else (data, "")
        return self._inner.write(emit)

    def flush(self):
        if self._tail:
            data, hit = self._reg.mask(self._tail)
            self._tail = ""
            if hit:
                self._reg.leaks += 1
            self._inner.write(data)
        self._inner.flush()

    def __getattr__(self, name):
        return getattr(self._inner, name)


def load_login(path: Optional[str] = None, *, register: bool = True) -> Login:
    """Read the credential file. Raises CredsError (no values in the text)."""
    p = resolve_path(path)
    if not p.is_file():
        raise CredsError(
            f"No credential file at {p}. Create it from docs/PROBE_CREDENTIALS.md "
            f"(or point {ENV_VAR} / --creds at it).")
    if _inside_git_worktree(p):
        raise CredsError(
            f"{p} is inside a git work tree and could be committed. "
            "Move it outside the repo (default: ~/.royal-pebble/creds.json).")
    try:
        data = json.loads(p.read_text(encoding="utf-8-sig"))
    except (OSError, ValueError):
        raise CredsError(f"{p} is not readable JSON. Expected {{\"email\": ..., \"password\": ...}}.") from None
    email, password = data.get("email"), data.get("password")
    for name, v in (("email", email), ("password", password)):
        if not isinstance(v, str) or not v.strip():
            raise CredsError(f"{p}: \"{name}\" is missing or empty.")
    if email.strip().lower().startswith("your-") or password.startswith("PUT-"):
        raise CredsError(f"{p} still has the template placeholder values. Put in the real login.")
    if len(password) < MIN_SECRET_LEN or len(email) < MIN_SECRET_LEN:
        raise CredsError(f"{p}: values are too short to be a real login.")
    if register:
        _reg.add(email, password)
    return Login(email, password)


def guard(*extra_secrets: str) -> None:
    """Wrap stdout/stderr so registered secrets are masked and counted.

    Call once after load_login(). A leak (a secret reached output) is masked,
    then reported loudly at exit with a non-zero exit code.
    """
    if extra_secrets:
        _reg.add(*extra_secrets)
    if _reg.installed:
        return
    _reg.installed = True
    sys.stdout = _MaskingStream(sys.stdout, _reg)
    sys.stderr = _MaskingStream(sys.stderr, _reg)
    atexit.register(_at_exit)


def _at_exit():
    try:
        sys.stdout.flush()
        sys.stderr.flush()
    except Exception:
        pass
    if _reg.leaks:
        sys.__stderr__.write(
            f"\n*** CREDENTIAL LEAK: a login value reached output {_reg.leaks} time(s). "
            "It was masked on screen, but check any file this run wrote, and change the "
            "password if output left this PC. ***\n")
        sys.__stderr__.flush()
        os._exit(3)


def leak_count() -> int:
    return _reg.leaks


def check_text(text: str) -> None:
    """Raise CredentialLeak if text holds a registered secret."""
    if _reg.contains(text):
        raise CredentialLeak("A credential value is present in the text.")


def mask_text(text: str) -> str:
    """Return text with any registered secret replaced (for reports)."""
    return _reg.mask(text)[0]


def scan_paths(paths: Iterable[os.PathLike]) -> List[str]:
    """Scan files and folders written by a run. Returns offending paths
    (never the values). Use `require_clean` to fail loudly."""
    bad: List[str] = []
    for root in paths:
        root = Path(root)
        files = [root] if root.is_file() else [f for f in root.rglob("*") if f.is_file()] if root.is_dir() else []
        for f in files:
            try:
                data = f.read_bytes().decode("utf-8", "replace")
            except OSError:
                continue
            if _reg.contains(data):
                bad.append(str(f))
    return bad


def require_clean(paths: Iterable[os.PathLike]) -> None:
    bad = scan_paths(paths)
    if bad:
        _reg.leaks += 1
        raise CredentialLeak(
            "A credential value was found in: " + ", ".join(bad) +
            ". Delete those files and do not share them.")


def apply_to_args(args, ask_fallback=None) -> Tuple[str, str]:
    """Shared by the tools: returns (email, password).

    With a credential file (--creds, ROYAL_PEBBLE_CREDS or the default
    location) the values are read blind and guard() is switched on.
    Otherwise the tool's old behaviour (--email, RCCL_EMAIL, RCCL_PASSWORD,
    prompts) applies, supplied as `ask_fallback()`.
    """
    explicit = getattr(args, "creds", None)
    p = resolve_path(explicit)
    if explicit or os.environ.get(ENV_VAR) or p.is_file():
        login = load_login(explicit)
        guard()
        return login.email, login.password
    if ask_fallback is None:
        raise CredsError(f"No credential file at {p}.")
    return ask_fallback()


def add_creds_argument(ap) -> None:
    ap.add_argument("--creds", metavar="FILE",
                    help=f"Royal login file outside the repo (default: {default_path()}, "
                         f"or set {ENV_VAR}); read without ever printing it")


# ---------------------------------------------------------------- CLI

def _restricted_hint(p: Path) -> str:
    if os.name != "nt":
        mode = p.stat().st_mode & 0o077
        return "" if not mode else "  Tip: chmod 600 the file."
    try:
        out = subprocess.run(["icacls", str(p)], capture_output=True, text=True, timeout=10).stdout
    except Exception:
        return ""
    if re.search(r"(Everyone|BUILTIN\\Users|Authenticated Users)", out):
        return "  Tip: other accounts can read it; lock it with icacls (docs/PROBE_CREDENTIALS.md)."
    return ""


def main(argv: Optional[Sequence[str]] = None) -> int:
    import argparse
    ap = argparse.ArgumentParser(description="Check the Royal login file, or scan outputs for leaks. Never prints values.")
    ap.add_argument("--creds", metavar="FILE")
    ap.add_argument("--check", action="store_true", help="say whether the credential file is usable")
    ap.add_argument("--scan", nargs="+", metavar="PATH", help="fail if the login appears in these files or folders")
    args = ap.parse_args(argv)
    p = resolve_path(args.creds)
    try:
        load_login(args.creds)
    except CredsError as e:
        print(f"NOT READY: {e}")
        return 1
    if args.scan:
        bad = scan_paths(args.scan)
        if bad:
            print("LEAK FOUND in:\n  " + "\n  ".join(bad))
            return 3
        print("Clean: the login does not appear in the scanned files.")
        return 0
    print(f"READY: credential file at {p} has an email and a password.{_restricted_hint(p)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
