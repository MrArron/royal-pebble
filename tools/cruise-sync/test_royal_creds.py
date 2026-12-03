"""Offline tests for royal_creds.py. Every value here is made up."""

import io
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from urllib.parse import quote

sys.path.insert(0, str(Path(__file__).resolve().parent))
import royal_creds as rc  # noqa: E402

EMAIL = "fake.guest@example.invalid"
PASSWORD = "Fake&Pass word#123"


def write_creds(folder, **over):
    data = {"email": EMAIL, "password": PASSWORD}
    data.update(over)
    p = Path(folder) / "creds.json"
    p.write_text(json.dumps(data), encoding="utf-8")
    return p


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        rc._reg.__init__()
        self.addCleanup(lambda: __import__("atexit").unregister(rc._at_exit))
        self._env = os.environ.pop(rc.ENV_VAR, None)
        self.addCleanup(lambda: os.environ.__setitem__(rc.ENV_VAR, self._env) if self._env else None)


class LoadTests(Base):
    def test_loads_values(self):
        login = rc.load_login(str(write_creds(self.tmp.name)))
        self.assertEqual((login.email, login.password), (EMAIL, PASSWORD))

    def test_repr_hides_values(self):
        login = rc.load_login(str(write_creds(self.tmp.name)))
        for text in (repr(login), str(login), f"{login}"):
            self.assertNotIn(EMAIL, text)
            self.assertNotIn(PASSWORD, text)

    def test_env_var_path(self):
        p = write_creds(self.tmp.name)
        os.environ[rc.ENV_VAR] = str(p)
        try:
            self.assertEqual(rc.resolve_path(), p)
        finally:
            del os.environ[rc.ENV_VAR]

    def test_missing_file_message_has_no_values(self):
        with self.assertRaises(rc.CredsError) as cm:
            rc.load_login(str(Path(self.tmp.name) / "nope.json"))
        self.assertIn("docs/PROBE_CREDENTIALS.md", str(cm.exception))

    def test_bad_json_does_not_echo_content(self):
        p = Path(self.tmp.name) / "creds.json"
        p.write_text("{" + PASSWORD, encoding="utf-8")
        with self.assertRaises(rc.CredsError) as cm:
            rc.load_login(str(p))
        self.assertNotIn(PASSWORD, str(cm.exception))

    def test_missing_and_placeholder_fields(self):
        for over in ({"password": ""}, {"email": None}, {"password": "PUT-YOUR-PASSWORD-HERE"},
                     {"email": "your-email@example.com"}, {"password": "abc"}):
            with self.assertRaises(rc.CredsError, msg=over):
                rc.load_login(str(write_creds(self.tmp.name, **over)))

    def test_refuses_file_inside_git_worktree(self):
        repo = Path(self.tmp.name) / "repo"
        (repo / ".git").mkdir(parents=True)
        p = write_creds(repo)
        with self.assertRaises(rc.CredsError) as cm:
            rc.load_login(str(p))
        self.assertIn("git work tree", str(cm.exception))
        self.assertNotIn(PASSWORD, str(cm.exception))


class MaskTests(Base):
    def setUp(self):
        super().setUp()
        rc.load_login(str(write_creds(self.tmp.name)))

    def test_mask_plain_and_encoded(self):
        for spelling in (PASSWORD, quote(PASSWORD, safe=""), json.dumps(PASSWORD)[1:-1], EMAIL):
            out = rc.mask_text(f"before {spelling} after")
            self.assertEqual(out, f"before {rc.MASK} after")

    def test_check_text_raises_without_value(self):
        with self.assertRaises(rc.CredentialLeak) as cm:
            rc.check_text("x " + PASSWORD)
        self.assertNotIn(PASSWORD, str(cm.exception))
        rc.check_text("nothing secret here")

    def test_stream_masks_and_counts(self):
        buf = io.StringIO()
        s = rc._MaskingStream(buf, rc._reg)
        s.write(f"user {EMAIL} ok\n")
        s.flush()
        self.assertNotIn(EMAIL, buf.getvalue())
        self.assertIn(rc.MASK, buf.getvalue())
        self.assertEqual(rc.leak_count(), 1)

    def test_stream_masks_value_split_across_writes(self):
        buf = io.StringIO()
        s = rc._MaskingStream(buf, rc._reg)
        for chunk in (PASSWORD[:5], PASSWORD[5:11], PASSWORD[11:], "\n"):
            s.write(chunk)
        s.flush()
        self.assertNotIn(PASSWORD, buf.getvalue())
        self.assertEqual(buf.getvalue(), rc.MASK + "\n")

    def test_clean_output_passes_unchanged_and_unheld(self):
        buf = io.StringIO()
        s = rc._MaskingStream(buf, rc._reg)
        s.write("Fetching Harmony...\n")
        self.assertEqual(buf.getvalue(), "Fetching Harmony...\n")
        self.assertEqual(rc.leak_count(), 0)


class ScanTests(Base):
    def setUp(self):
        super().setUp()
        rc.load_login(str(write_creds(self.tmp.name)))
        self.out = Path(self.tmp.name) / "out"
        self.out.mkdir()

    def test_clean_folder(self):
        (self.out / "report.txt").write_text("all good", encoding="utf-8")
        rc.require_clean([self.out])

    def test_finds_leak_in_nested_file_without_echoing(self):
        (self.out / "raw").mkdir()
        (self.out / "raw" / "01.json").write_text(json.dumps({"p": PASSWORD}), encoding="utf-8")
        self.assertEqual(len(rc.scan_paths([self.out])), 1)
        with self.assertRaises(rc.CredentialLeak) as cm:
            rc.require_clean([self.out])
        self.assertIn("01.json", str(cm.exception))
        self.assertNotIn(PASSWORD, str(cm.exception))
        self.assertGreaterEqual(rc.leak_count(), 1)


class ArgsTests(Base):
    class A:
        creds = None

    def test_uses_file_when_given(self):
        a = self.A()
        a.creds = str(write_creds(self.tmp.name))
        self.assertEqual(rc.apply_to_args(a, lambda: ("x", "y")), (EMAIL, PASSWORD))
        self.assertTrue(rc._reg.installed)
        self.addCleanup(self._unwrap)

    def _unwrap(self):
        sys.stdout, sys.stderr = sys.__stdout__, sys.__stderr__
        rc._reg.installed = False
        rc._reg.leaks = 0

    def test_falls_back_when_no_file(self):
        a = self.A()
        a.creds = None
        saved = rc.default_path
        rc.default_path = lambda: Path(self.tmp.name) / "none.json"
        self.addCleanup(lambda: setattr(rc, "default_path", saved))
        self.assertEqual(rc.apply_to_args(a, lambda: ("e@x", "pw")), ("e@x", "pw"))


class EndToEndTests(Base):
    """A child process that prints the password must be masked and exit 3."""

    def run_child(self, body):
        p = write_creds(self.tmp.name)
        code = (
            "import sys; sys.path.insert(0, %r)\n"
            "import royal_creds as rc\n"
            "l = rc.load_login(%r); rc.guard()\n%s\n"
        ) % (str(Path(__file__).resolve().parent), str(p), body)
        return subprocess.run([sys.executable, "-c", code], capture_output=True, text=True)

    def test_leak_is_masked_and_fails_loudly(self):
        r = self.run_child("print('pw is', l.password)")
        self.assertNotIn(PASSWORD, r.stdout + r.stderr)
        self.assertIn("[hidden]", r.stdout)
        self.assertEqual(r.returncode, 3)
        self.assertIn("CREDENTIAL LEAK", r.stderr)

    def test_clean_run_exits_zero(self):
        r = self.run_child("print('fine')")
        self.assertEqual((r.returncode, r.stdout.strip()), (0, "fine"))

    def test_check_cli_prints_no_values(self):
        p = write_creds(self.tmp.name)
        r = subprocess.run([sys.executable, str(Path(rc.__file__)), "--creds", str(p), "--check"],
                           capture_output=True, text=True)
        self.assertEqual(r.returncode, 0)
        self.assertIn("READY", r.stdout)
        self.assertNotIn(PASSWORD, r.stdout + r.stderr)
        self.assertNotIn(EMAIL, r.stdout + r.stderr)

    def test_scan_cli_flags_leaky_file(self):
        p = write_creds(self.tmp.name)
        bad = Path(self.tmp.name) / "report.txt"
        bad.write_text(PASSWORD, encoding="utf-8")
        r = subprocess.run([sys.executable, str(Path(rc.__file__)), "--creds", str(p), "--scan", str(bad)],
                           capture_output=True, text=True)
        self.assertEqual(r.returncode, 3)
        self.assertNotIn(PASSWORD, r.stdout + r.stderr)


if __name__ == "__main__":
    unittest.main()
