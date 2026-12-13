'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {createAccount, createSignInCache, MAX_AGE_MS, EXPIRY_MARGIN_MS, REJECTED_HOLD_MS} = require('../src/main/account');

// A stand-in for Electron's safeStorage: reversible, but clearly not plain text.
function fakeSafe(available = true) {
  return {
    isEncryptionAvailable: () => available,
    encryptString: (t) => Buffer.from(t, 'utf8').map((b) => b ^ 0x5a),
    decryptString: (b) => Buffer.from(b).map((x) => x ^ 0x5a).toString('utf8')
  };
}

function tmp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'pw-acct-'));
}

test('the login is kept in memory unless Remember is ticked, then saved encrypted, never as plain text', () => {
  const dir = tmp();
  const a = createAccount({dir, safe: fakeSafe()});
  assert.equal(a.status().signedIn, false);

  a.keep('guest@example.com', 'secret-pass', false);
  assert.deepEqual(a.login(), {email: 'guest@example.com', password: 'secret-pass'});
  assert.equal(fs.existsSync(a.file), false, 'not remembered: nothing on disk');
  assert.equal(a.status().remembered, false);

  a.keep('guest@example.com', 'secret-pass', true);
  const raw = fs.readFileSync(a.file);
  assert.ok(!raw.toString('utf8').includes('secret-pass'), 'no plain-text password');
  assert.ok(!raw.toString('utf8').includes('guest@example.com'), 'no plain-text email');
  // A restart: a new account object reads the saved copy.
  const after = createAccount({dir, safe: fakeSafe()});
  assert.deepEqual(after.login(), {email: 'guest@example.com', password: 'secret-pass'});
  assert.deepEqual(after.status(), {signedIn: true, email: 'guest@example.com', remembered: true, canRemember: true});
  assert.equal(JSON.stringify(after.status()).includes('secret-pass'), false, 'the window never gets the password');

  after.keep('guest@example.com', 'secret-pass', false);
  assert.equal(fs.existsSync(after.file), false, 'unticking Remember deletes the saved copy');

  after.keep('guest@example.com', 'secret-pass', true);
  after.forget();
  assert.equal(after.login(), null);
  assert.equal(fs.existsSync(after.file), false);
  fs.rmSync(dir, {recursive: true, force: true});
});

test('without Windows encryption nothing is saved', () => {
  const dir = tmp();
  const a = createAccount({dir, safe: fakeSafe(false)});
  assert.throws(() => a.keep('guest@example.com', 'p', true), /can't encrypt/);
  assert.equal(fs.existsSync(a.file), false);
  assert.equal(a.status().canRemember, false);
  fs.rmSync(dir, {recursive: true, force: true});
});

test('a saved copy another Windows account can\'t decrypt is treated as not saved', () => {
  const dir = tmp();
  createAccount({dir, safe: fakeSafe()}).keep('guest@example.com', 'p', true);
  const other = createAccount({dir, safe: {...fakeSafe(), decryptString: () => { throw new Error('wrong key'); }}});
  assert.equal(other.login(), null);
  fs.rmSync(dir, {recursive: true, force: true});
});

// SignInCache.kt's rules.
test('one sign-in is reused for 15 minutes, never near its expiry', async () => {
  let t = 1_000_000;
  const cache = createSignInCache(() => t);
  let logins = 0;
  const login = async () => { logins++; return {headers: {}, accountId: 'A', expiresAtMs: t + 60 * 60000}; };
  assert.equal((await cache.get('Guest@Example.com', 'p', login)).reused, false);
  t += MAX_AGE_MS - 1;
  assert.equal((await cache.get('guest@example.com', 'p', login)).reused, true);
  t += 2;
  assert.equal((await cache.get('guest@example.com', 'p', login)).reused, false);
  assert.equal(logins, 2);

  const soon = createSignInCache(() => t);
  const expiring = async () => ({headers: {}, accountId: 'A', expiresAtMs: t + EXPIRY_MARGIN_MS});
  await soon.get('g', 'p', expiring);
  assert.equal((await soon.get('g', 'p', expiring)).reused, false, 'a token about to run out is not reused');
});

test('a rejected login is not sent again for 30 minutes; a new password is tried at once', async () => {
  let t = 5_000_000;
  const cache = createSignInCache(() => t);
  let tries = 0;
  const refuse = async () => { tries++; const e = new Error('Royal Caribbean didn\'t accept that email and password.'); e.rejected = true; throw e; };
  await assert.rejects(cache.get('g', 'wrong', refuse), /didn't accept/);
  await assert.rejects(cache.get('g', 'wrong', refuse), /didn't accept/);
  assert.equal(tries, 1, 'held, not sent again');
  const ok = async () => ({headers: {}, accountId: 'A', expiresAtMs: null});
  assert.equal((await cache.get('g', 'right', ok)).reused, false, 'a new password goes straight through');
  t += REJECTED_HOLD_MS;
  await assert.rejects(cache.get('g', 'wrong', refuse));
  assert.equal(tries, 2, 'tried again after 30 minutes');
});

test('callers asking together share one sign-in', async () => {
  const cache = createSignInCache();
  let logins = 0;
  const login = () => new Promise((r) => setTimeout(() => { logins++; r({headers: {}, accountId: 'A'}); }, 10));
  await Promise.all([cache.get('g', 'p', login), cache.get('g', 'p', login), cache.get('g', 'p', login)]);
  assert.equal(logins, 1);
});
