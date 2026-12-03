// Development helper: opens the app in demo mode (made-up Royal data, a
// throwaway data folder), walks through the main screens and saves PNGs.
//   node build.mjs && xvfb-run -a npx electron scripts/screenshots.js <out-dir> [dark]
const fs = require('fs');
const os = require('os');
const path = require('path');

const outDir = path.resolve(process.argv.find((a, i) => i > 1 && !a.startsWith('-') && !a.endsWith('.js')) || 'screenshots');
const dark = process.argv.includes('dark');
const demoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pw-demo-'));
process.env.PRICE_WATCH_DEMO = '1';
process.env.PRICE_WATCH_DEMO_DIR = demoDir;

// A few watches with some price history, so the Watches page has something to show.
const day = 24 * 3600 * 1000;
const hist = (prices) => prices.map((p, i) => ({t: new Date(Date.now() - (prices.length - i) * day / 4).toISOString(), price: p}));
const base = {shipCode: 'HM', shipName: 'Harmony of the Seas', sailDate: '2027-03-06', sailDateLabel: 'Sat, Mar 6, 2027',
  nights: 7, currency: 'USD', created: new Date(Date.now() - 6 * day).toISOString()};
const checked = new Date(Date.now() - 40 * 60000).toISOString();
const watches = [
  {id: 'w1', type: 'cabin', ...base, title: 'Balcony cabin', packageCode: 'HM07E348', cabinClass: 'Balcony', adults: 2,
    children: 0, rule: 'below', target: 2300, baseline: 2581.06, lastPrice: 2399.06, lowestPrice: 2351.06, lastStatus: 'ok', lastChecked: checked,
    history: hist([2581.06, 2581.06, 2481.06, 2451.06, 2351.06, 2399.06, 2399.06])},
  {id: 'w2', type: 'item', ...base, title: 'Deluxe Beverage Package', category: 'beverage', categoryName: 'Drinks',
    prefix: 'pt_beverage', productId: '3224', unit: 'night', rule: 'any', baseline: 98, account: true, lastPrice: 79.99, lowestPrice: 79.99, lastStatus: 'ok',
    lastChecked: checked, alerted: true, alertedPrice: 79.99, history: hist([98, 98, 89.99, 89.99, 84.99, 79.99])},
  {id: 'w3', type: 'item', ...base, title: 'VOOM Surf + Stream 1 Device', category: 'internet', categoryName: 'Internet',
    prefix: 'pt_internet', productId: '33F1', unit: 'day', rule: 'percent', percent: 25, baseline: 27.99, lastPrice: 21.99, lowestPrice: 21.99, lastStatus: 'ok',
    lastChecked: checked, history: hist([27.99, 24.99, 24.99, 21.99])},
  {id: 'w4', type: 'item', ...base, sailDate: '2027-03-13', sailDateLabel: 'Sat, Mar 13, 2027', title: 'Coki Beach Snorkel',
    category: 'shorex', categoryName: 'Shore excursions', prefix: 'pt_shoreX', productId: 'STT2', unit: '', dayNumber: 3,
    dayLabel: 'Day 3: Charlotte Amalie, St. Thomas', rule: 'below', target: 55, lastStatus: 'missing', lastChecked: checked,
    lastMessage: 'Not for sale right now (sold out or no longer listed).', history: []}
];
fs.writeFileSync(path.join(demoDir, 'price-watch.json'), JSON.stringify({
  format: 'royal-pebble-price-watch', v: 1,
  settings: {intervalHours: 6, currency: 'USD', notifications: true, runInBackground: false, openAtLogin: false},
  watches, lastRun: {at: checked, checked: 4, failed: 0}
}));

const {app, BrowserWindow, nativeTheme} = require('electron');
app.disableHardwareAcceleration();
if (dark) {
  nativeTheme.themeSource = 'dark';
}
require('../src/main/main.js');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

app.whenReady().then(async () => {
  fs.mkdirSync(outDir, {recursive: true});
  let win;
  while (!(win = BrowserWindow.getAllWindows()[0])) {
    await wait(100);
  }
  await new Promise((r) => win.webContents.once('did-finish-load', r));
  win.setSize(1120, 780);
  win.show();
  await wait(1500);
  const js = (code) => win.webContents.executeJavaScript(code);
  const shot = async (name) => {
    await wait(700);
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(outDir, `${name}${dark ? '-dark' : ''}.png`), img.toPNG());
    console.log('saved', name);
  };

  await shot('1-watches');

  // Run a real check against the made-up data and record what the page says.
  await js(`document.querySelector('.topbar md-filled-tonal-button').click()`);
  await wait(2500);
  console.log('after check:', await js(`document.getElementById('snackbar').textContent`));
  await shot('1b-after-check');

  await js(`document.querySelector('[data-view=find]').click()`);
  await wait(1200);
  await js(`(() => { const s = document.querySelector('md-outlined-select'); s.value = 'HM';
    s.dispatchEvent(new Event('change')); })()`);
  await wait(1500);
  await shot('2-sailings');

  await js(`document.querySelector('.row.clickable').click()`);
  await wait(500);
  await js(`document.querySelector('.tab-panel md-filled-button').click()`);
  await wait(1500);
  await shot('3-cabin-fares');

  await js(`document.querySelectorAll('md-primary-tab')[1].click()`);
  await wait(2500);
  await shot('4-onboard');

  await js(`document.querySelectorAll('.tab-panel .row md-outlined-button')[1].click()`);
  await wait(800);
  await shot('5-watch-dialog');
  await js(`document.getElementById('dialog').close('cancel')`);
  await wait(500);

  await js(`document.querySelector('[data-view=settings]').click()`);
  await shot('6-settings');

  // Sign in with a made-up login (demo replies), remembered with the demo's
  // stand-in encryption, then look at the onboard prices again.
  const signedIn = await js(`window.pw.signIn('guest@example.com', 'demo-password', true).then((s) => JSON.stringify(s))`);
  console.log('signed in:', signedIn);
  await wait(500);
  await shot('7-settings-signed-in');
  const saved = fs.readFileSync(path.join(demoDir, 'royal-login.bin'), 'utf8');
  console.log('saved login has plain password:', saved.includes('demo-password'));
  const recheck = await js(`window.pw.checkNow(null).then((r) => JSON.stringify(r))`);
  console.log('check after sign-in:', recheck);
  await js(`document.querySelector('[data-view=find]').click()`);
  await wait(800);
  await js(`document.querySelectorAll('md-primary-tab')[1].click()`);
  await wait(2500);
  await shot('8-onboard-own-prices');
  await js(`document.querySelector('[data-view=watches]').click()`);
  await js(`document.querySelectorAll('.card md-icon-button')[1].click()`);
  await wait(800);
  await shot('9-rule-dialog');
  await js(`document.getElementById('dialog').close('cancel')`);

  fs.rmSync(demoDir, {recursive: true, force: true});
  app.exit(0);
});
