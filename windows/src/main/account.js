'use strict';
// The optional Royal Caribbean login, kept the way Royal Pebble's Android app
// keeps its "Download with login" (PasswordVault.kt, SignInCache.kt):
//
// - In memory until the app quits, after you sign in once.
// - Saved on this PC only when you tick "Remember on this PC", and then only
//   encrypted with Electron's safeStorage, which on Windows uses DPAPI: the
//   key belongs to your Windows account, so another Windows user (or a copy
//   of the file on another PC) can't read it. It is never written in plain
//   text, and nothing is saved when encryption isn't available.
// - One sign-in is reused for up to 15 minutes (never within 5 minutes of the
//   token's own expiry), in memory only. A login Royal rejected is not sent
//   again for 30 minutes (same email and password), so scheduled checks never
//   try a wrong password over and over; a new password is tried at once.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const MAX_AGE_MS = 15 * 60000;
const EXPIRY_MARGIN_MS = 5 * 60000;
const REJECTED_HOLD_MS = 30 * 60000;
const ERR_LOGIN_REJECTED = 'Royal Caribbean didn\'t accept that email and password.';

function sha256(s) {
  return crypto.createHash('sha256').update(String(s)).digest('hex');
}

// SignInCache.kt in JavaScript. `login()` returns a promise of
// {headers, accountId, expiresAtMs} or rejects (err.rejected for a refused login).
function createSignInCache(clock = Date.now) {
  let held = null;
  let rejected = null;
  let pending = null;

  async function fresh(email, password, login) {
    const key = String(email).trim().toLowerCase();
    const hash = sha256(password);
    const now = clock();
    if (held) {
      const young = now - held.at >= 0 && now - held.at < MAX_AGE_MS;
      const notExpiring = held.auth.expiresAtMs ? held.auth.expiresAtMs - now > EXPIRY_MARGIN_MS : true;
      if (held.email === key && held.hash === hash && young && notExpiring) {
        return {auth: held.auth, reused: true};
      }
    }
    held = null;
    if (rejected && rejected.email === key && rejected.hash === hash && now - rejected.at >= 0 &&
        now - rejected.at < REJECTED_HOLD_MS) {
      const e = new Error(ERR_LOGIN_REJECTED);
      e.rejected = true;
      throw e;
    }
    let auth;
    try {
      auth = await login();
    } catch (e) {
      if (e && e.rejected) {
        rejected = {email: key, hash, at: now};
      }
      throw e;
    }
    rejected = null;
    held = {email: key, hash, auth, at: now};
    return {auth, reused: false};
  }

  return {
    // One sign-in at a time: callers that ask together share it.
    get(email, password, login) {
      if (!pending) {
        pending = fresh(email, password, login).finally(() => { pending = null; });
      }
      return pending;
    },
    forget() {
      held = null;
    }
  };
}

// The login itself. `safe` is Electron's safeStorage (or a stand-in in tests).
function createAccount({dir, safe}) {
  const file = path.join(dir, 'royal-login.bin');
  let session = null;  // {email, password}

  function canRemember() {
    try {
      return !!safe.isEncryptionAvailable();
    } catch (e) {
      return false;
    }
  }

  function loadSaved() {
    try {
      const blob = fs.readFileSync(file);
      const o = JSON.parse(safe.decryptString(blob));
      return o && o.email && o.password ? {email: String(o.email), password: String(o.password)} : null;
    } catch (e) {
      return null;  // missing, or the key is gone (another Windows account or PC)
    }
  }

  function remembered() {
    return fs.existsSync(file);
  }

  return {
    file,
    canRemember,

    // The login to use: this session's, else the saved copy.
    login() {
      return session || loadSaved();
    },

    // For the window: never the password.
    status() {
      const l = session || loadSaved();
      return {signedIn: !!l, email: l ? l.email : '', remembered: remembered(), canRemember: canRemember()};
    },

    // Keeps the login for this session; with `persist`, also encrypted on this PC.
    // Without it, any saved copy is deleted.
    keep(email, password, persist) {
      session = {email: String(email).trim(), password: String(password)};
      if (persist) {
        if (!canRemember()) {
          throw new Error('Windows can\'t encrypt the login on this PC, so it wasn\'t saved. ' +
            'It stays signed in until you quit the app.');
        }
        fs.mkdirSync(dir, {recursive: true});
        const tmp = file + '.tmp';
        fs.writeFileSync(tmp, safe.encryptString(JSON.stringify(session)));
        fs.renameSync(tmp, file);
      } else {
        fs.rmSync(file, {force: true});
      }
    },

    // Forgets the login everywhere.
    forget() {
      session = null;
      fs.rmSync(file, {force: true});
    }
  };
}

module.exports = {createSignInCache, createAccount, ERR_LOGIN_REJECTED, MAX_AGE_MS, EXPIRY_MARGIN_MS, REJECTED_HOLD_MS};
