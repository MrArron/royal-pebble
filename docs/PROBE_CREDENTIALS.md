# Probe credentials (blind to Claude)

Probe and sync tools that need a Royal Caribbean login (`cruise_sync.py --login`,
`explore_account.py`, and any probe script that imports `royal_creds`) can read
the login from one file **outside the repo**. Claude runs the tool; the loader
reads the file, uses the values, and keeps them out of the terminal, logs and
reports. Claude never opens the file and never needs to see the values.

## Create the file (you do this, not Claude)

1. In PowerShell:

   ```powershell
   New-Item -ItemType Directory -Force "$env:USERPROFILE\.royal-pebble" | Out-Null
   notepad "$env:USERPROFILE\.royal-pebble\creds.json"
   ```

2. Paste this template and replace the two placeholder values:

   ```json
   {
     "email": "your-email@example.com",
     "password": "PUT-YOUR-PASSWORD-HERE"
   }
   ```

   Keep it plain JSON. A `"` or `\` in the password must be written `\"` or
   `\\`. Save, and close Notepad.

3. Restrict it to your Windows account (removes inherited access, grants only you):

   ```powershell
   $f = "$env:USERPROFILE\.royal-pebble\creds.json"
   icacls $f /inheritance:r /grant:r "${env:USERNAME}:(R,W)"
   icacls $f
   ```

   The last line should list only your account. Do the same for the folder
   if you like: `icacls "$env:USERPROFILE\.royal-pebble" /inheritance:r /grant:r "${env:USERNAME}:(OI)(CI)F"`.

4. Check it, without showing anything secret:

   ```powershell
   py tools\cruise-sync\royal_creds.py --check
   ```

   It prints `READY` or says what is wrong. It never prints the values.

## Where tools look

1. `--creds FILE` on the tool
2. the `ROYAL_PEBBLE_CREDS` environment variable
3. `%USERPROFILE%\.royal-pebble\creds.json`

If none exists, the tools behave as before (`--email`/`RCCL_EMAIL`,
`RCCL_PASSWORD`, or the hidden prompt). A file inside any git work tree is
refused.

## What it does and does not do

- Masks the email and password (plain, URL-encoded, JSON-escaped and base64
  forms) in anything the tool prints, replacing them with `[hidden]`.
- If a value ever reaches output, the run ends with a loud
  `CREDENTIAL LEAK` message and exit code 3, even though the screen was masked.
- `royal_creds.py --scan FOLDER...` checks files a run wrote (reports, raw
  replies) and exits 3 if the login is inside. `explore_account.py` and
  `cruise_sync.py --login` run this on their output automatically.
- Does not stop Claude from running arbitrary code of its own that reads the
  file. It is a guard rail for the tools in this repo, not a sandbox: for
  anything else, ask for the tool to be wired to `royal_creds` first.

## In a new probe script

```python
sys.path.insert(0, r"<repo>\tools\cruise-sync")
import royal_creds as rc
login = rc.load_login()   # raises CredsError with no values in the message
rc.guard()                # mask stdout/stderr, fail loudly on a leak
# use login.email / login.password only inside the request
rc.require_clean([out_dir])   # before finishing
```

If the password is ever exposed (shared output, a commit), change it on
royalcaribbean.com and update the file.

Tests: `py tools/cruise-sync/test_royal_creds.py` (made-up values only).
