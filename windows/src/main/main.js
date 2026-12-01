'use strict';
// Royal Pebble Price Watch: the Electron main process. It owns all network
// access, storage, the schedule, the tray icon and Windows notifications; the
// window only shows things and asks for them over a small, fixed IPC surface.

const path = require('path');
const {app, BrowserWindow, ipcMain, Menu, Notification, Tray, nativeImage, net, safeStorage, session, shell} = require('electron');
const royal = require('./royal');
const {lookUp, applyResult} = require('./checker');
const {createStore} = require('./store');
const {createAccount, createSignInCache} = require('./account');

const APP_NAME = 'Royal Pebble Price Watch';
const APP_ID = 'com.royalpebble.pricewatch';
const ICON = path.join(__dirname, '..', '..', 'assets', 'icon.png');
const ALLOWED_LINK_HOSTS = new Set(['www.royalcaribbean.com']);
// Development only: made-up Royal replies and a throwaway data folder, for
// trying the window without touching Royal's servers. Never in a packaged build.
const DEMO = !app.isPackaged && process.env.PRICE_WATCH_DEMO === '1';

app.setName(APP_NAME);
if (DEMO) {
  app.setPath('userData', process.env.PRICE_WATCH_DEMO_DIR || path.join(app.getPath('temp'), 'royal-pebble-price-watch-demo'));
}
if (process.platform === 'win32') {
  app.setAppUserModelId(APP_ID);  // needed for Windows toast notifications
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
}

let win = null;
let tray = null;
let store = null;
let client = null;
let quitting = false;
let checking = false;
let toldAboutTray = false;
let shipsCache = null;
let account = null;
const signIns = createSignInCache();
// Bookings found for a sign-in, by account, ship and date, until the app quits.
const bookings = new Map();

// ------------------------------------------------------------ helpers

function formatter(currency) {
  const f = new Intl.NumberFormat('en-US', {style: 'currency', currency: currency || 'USD'});
  return (n) => f.format(n);
}

function todayDate8() {
  const d = new Date();
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
}

// Electron's network stack is Chromium's, so requests look like a normal
// browser to Royal's servers (the Python tool needs curl_cffi for that).
async function http(url, opts) {
  const res = await net.fetch(url, {method: opts.method, headers: opts.headers, body: opts.body});
  return {status: res.status, text: await res.text()};
}

function state() {
  const data = store.get();
  return {
    settings: data.settings,
    watches: data.watches,
    lastRun: data.lastRun,
    checking,
    account: account.status(),
    dataFile: store.file,
    version: app.getVersion()
  };
}

function broadcast() {
  if (win && !win.isDestroyed()) {
    win.webContents.send('state', state());
  }
}

function notify(title, body) {
  if (!store.get().settings.notifications || !Notification.isSupported()) {
    return;
  }
  const n = new Notification({title, body, icon: ICON});
  n.on('click', showWindow);
  n.show();
}

// ------------------------------------------------------------ Royal account

// A sign-in for the saved or typed login, shared for 15 minutes (account.js).
async function signedIn() {
  const login = account.login();
  if (!login) {
    throw new Error('Sign in to your Royal account (Settings) to check your own price.');
  }
  const {auth} = await signIns.get(login.email, login.password, () => client.signIn(login.email, login.password));
  return auth;
}

// The signed-in guest for one sailing: {auth, passengerId, reservationId}, or
// null when the account has no booking there.
async function guestForSailing(shipCode, sailDate) {
  const auth = await signedIn();
  const key = [auth.accountId, shipCode, sailDate].join('|');
  if (!bookings.has(key)) {
    bookings.set(key, await client.booking(auth, shipCode, sailDate));
  }
  const b = bookings.get(key);
  return b ? {auth, ...b} : null;
}

async function guestFor(w) {
  try {
    const guest = await guestForSailing(w.shipCode, w.sailDate);
    if (!guest) {
      throw new Error(royal.ERR_NO_BOOKING);
    }
    return guest;
  } catch (e) {
    if (e && e.signInExpired) {
      signIns.forget();
    }
    throw e;
  }
}

// ------------------------------------------------------------ checks

async function runCheck(ids) {
  if (checking) {
    return {started: false};
  }
  const all = store.get().watches;
  const targets = ids && ids.length ? all.filter((w) => ids.includes(w.id)) : all;
  if (!targets.length) {
    return {started: false};
  }
  checking = true;
  broadcast();
  const {currency} = store.get().settings;
  let results;
  try {
    results = await lookUp(client, targets, {
      currency,
      guestFor,
      onProgress: (done, total) => win && !win.isDestroyed() && win.webContents.send('progress', {done, total})
    });
  } finally {
    checking = false;
  }

  // Apply to the watches as they are now, in case one was edited mid-check.
  const now = new Date().toISOString();
  const alerts = [];
  const updated = store.get().watches.map((w) => {
    const r = results.get(w.id);
    if (!r) {
      return w;
    }
    const out = applyResult(w, r, now, formatter(w.currency || currency));
    if (out.alert) {
      alerts.push(out.alert);
    }
    return out.watch;
  });
  const failed = [...results.values()].filter((r) => r.status === 'error').length;
  store.replaceWatches(updated, {at: now, checked: results.size, failed});

  if (alerts.length === 1) {
    notify(alerts[0].title, alerts[0].body);
  } else if (alerts.length > 1) {
    notify(`${alerts.length} prices dropped`, alerts.map((a) => a.title.replace(/^Price drop: /, '')).join(', '));
  }
  broadcast();
  return {started: true, checked: results.size, failed, alerts: alerts.length};
}

// Every minute, start a check if the chosen interval has passed.
function scheduleTick() {
  const {settings, lastRun, watches} = store.get();
  if (!settings.intervalHours || !watches.length || checking) {
    return;
  }
  const last = lastRun && lastRun.at ? Date.parse(lastRun.at) : 0;
  if (Date.now() - last >= settings.intervalHours * 3600 * 1000) {
    runCheck().catch(() => {});
  }
}

// ------------------------------------------------------------ window and tray

function showWindow() {
  if (!win || win.isDestroyed()) {
    createWindow();
    return;
  }
  if (win.isMinimized()) {
    win.restore();
  }
  win.show();
  win.focus();
}

function createWindow() {
  win = new BrowserWindow({
    width: 1120,
    height: 780,
    minWidth: 760,
    minHeight: 560,
    title: APP_NAME,
    icon: ICON,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#f4fbfa',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false
    }
  });
  win.removeMenu();
  win.loadFile(path.join(__dirname, '..', '..', 'dist', 'renderer', 'index.html'));
  win.once('ready-to-show', () => {
    if (!process.argv.includes('--hidden')) {
      win.show();
    }
  });

  // The page never navigates or opens windows; links go through openLink.
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({action: 'deny'}));

  win.on('close', (e) => {
    if (!quitting && store.get().settings.runInBackground) {
      e.preventDefault();
      win.hide();
      if (!toldAboutTray) {
        toldAboutTray = true;
        notify(APP_NAME, 'Still checking prices in the background. Right-click the tray icon to quit.');
      }
    }
  });
}

function createTray() {
  const image = nativeImage.createFromPath(ICON).resize({width: 16, height: 16});
  tray = new Tray(image);
  tray.setToolTip(APP_NAME);
  tray.setContextMenu(Menu.buildFromTemplate([
    {label: 'Open', click: showWindow},
    {label: 'Check all prices now', click: () => runCheck().catch(() => {})},
    {type: 'separator'},
    {label: 'Quit', click: () => { quitting = true; app.quit(); }}
  ]));
  tray.on('click', showWindow);
}

function applyLoginItem(settings) {
  if (process.platform === 'win32' || process.platform === 'darwin') {
    app.setLoginItemSettings({openAtLogin: !!settings.openAtLogin, args: ['--hidden']});
  }
}

// ------------------------------------------------------------ IPC

function handle(name, fn) {
  ipcMain.handle(name, async (_e, ...args) => {
    try {
      return {ok: true, value: await fn(...args)};
    } catch (e) {
      return {ok: false, error: e && e.message ? e.message : String(e)};
    }
  });
}

function registerIpc() {
  handle('state', () => state());
  handle('ships', async () => {
    if (!shipsCache) {
      shipsCache = await client.ships();
    }
    return shipsCache;
  });
  handle('sailings', (shipCode) => client.sailings(String(shipCode), todayDate8()));
  handle('ports', (shipCode, sailDate) => client.ports(String(shipCode), String(sailDate)));
  handle('cabins', (q) => client.cabins({
    shipCode: String(q.shipCode),
    sailDate: String(q.sailDate),
    packageCode: String(q.packageCode),
    adults: Math.min(Math.max(parseInt(q.adults, 10) || 2, 1), 8),
    children: Math.min(Math.max(parseInt(q.children, 10) || 0, 0), 8),
    currency: store.get().settings.currency
  }));
  handle('categories', () => royal.CATEGORIES);
  // A category's products: the signed-in guest's own prices when the account
  // has a booking on this sailing, else the public ones.
  handle('products', async (shipCode, sailDate, category, dayNumber) => {
    const code = String(shipCode);
    const date = String(sailDate);
    let guest = null;
    let note = '';
    if (account.login()) {
      try {
        guest = await guestForSailing(code, date);
        if (!guest) {
          note = 'Your Royal account has no booking on this sailing, so these are public prices.';
        }
      } catch (e) {
        if (e && e.signInExpired) {
          signIns.forget();
        }
        note = `Couldn't sign in to Royal (${e.message}) Showing public prices.`;
      }
    }
    const items = await client.products(code, date, String(category),
      {currency: store.get().settings.currency, dayNumber: dayNumber ? Number(dayNumber) : null, guest});
    return {items, account: !!guest, note};
  });
  handle('signIn', async (email, password, remember) => {
    const e = String(email || '').trim();
    const p = String(password || '');
    if (!e || !p) {
      throw new Error('Enter your Royal Caribbean email and password.');
    }
    signIns.forget();
    bookings.clear();
    await signIns.get(e, p, () => client.signIn(e, p));
    account.keep(e, p, !!remember);
    broadcast();
    return account.status();
  });
  handle('setRemember', (remember) => {
    const login = account.login();
    if (!login) {
      throw new Error('Sign in first.');
    }
    account.keep(login.email, login.password, !!remember);
    broadcast();
    return account.status();
  });
  handle('forgetLogin', () => {
    account.forget();
    signIns.forget();
    bookings.clear();
    broadcast();
    return account.status();
  });
  handle('addWatch', (input) => {
    const w = store.addWatch({...input, currency: store.get().settings.currency}, new Date().toISOString());
    broadcast();
    return w;
  });
  handle('updateWatch', (id, changes) => {
    const w = store.updateWatch(String(id), changes);
    broadcast();
    return w;
  });
  handle('deleteWatch', (id) => {
    store.deleteWatch(String(id));
    broadcast();
  });
  handle('checkNow', (ids) => runCheck(Array.isArray(ids) ? ids.map(String) : null));
  handle('saveSettings', (s) => {
    const settings = store.setSettings(s || {});
    applyLoginItem(settings);
    broadcast();
    return settings;
  });
  handle('testNotification', () => {
    if (!Notification.isSupported()) {
      throw new Error('Windows notifications are not available on this PC.');
    }
    new Notification({title: APP_NAME, body: 'Notifications work. You\'ll see one like this when a price drops.', icon: ICON}).show();
  });
  handle('openLink', (watch) => {
    const url = watch.type === 'cabin' ? royal.cabinBookingUrl(watch) : royal.plannerUrl(watch);
    if (!ALLOWED_LINK_HOSTS.has(new URL(url).host)) {
      throw new Error('That link is not allowed.');
    }
    return shell.openExternal(url);
  });
  handle('openDataFolder', () => shell.showItemInFolder(store.file));
}

// ------------------------------------------------------------ start

app.on('second-instance', showWindow);

app.on('before-quit', () => { quitting = true; });

app.on('window-all-closed', () => {
  if (!store || !store.get().settings.runInBackground) {
    app.quit();
  }
});

app.whenReady().then(() => {
  // Present as plain Chrome, without the Electron and app tokens.
  const ua = session.defaultSession.getUserAgent().split(' ')
    .filter((part) => /^(Mozilla|AppleWebKit|Chrome|Safari)\//.test(part) || !part.includes('/'))
    .join(' ');
  session.defaultSession.setUserAgent(ua);

  store = createStore(app.getPath('userData'));
  store.load();
  // Demo mode never touches Windows' own key store: a stand-in "encryption"
  // in the throwaway demo folder.
  const demoSafe = {
    isEncryptionAvailable: () => true,
    encryptString: (t) => Buffer.from('demo:' + Buffer.from(t).toString('base64')),
    decryptString: (b) => Buffer.from(String(b).slice(5), 'base64').toString('utf8')
  };
  account = createAccount({dir: app.getPath('userData'), safe: DEMO ? demoSafe : safeStorage});
  client = DEMO
    ? royal.createClient({http: require('../../test/fixtures').fakeHttp(), gapMs: 150})
    : royal.createClient({http});
  applyLoginItem(store.get().settings);
  registerIpc();
  createWindow();
  createTray();
  setInterval(scheduleTick, 60 * 1000);
  setTimeout(scheduleTick, 15 * 1000);
});
