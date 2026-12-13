'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const royal = require('../src/main/royal');
const {createLog, describeRequest} = require('../src/main/log');
const {newer, versionOfYml, pickFeed, createUpdater} = require('../src/main/updater');
const {createStore, newWatch, repairCategory} = require('../src/main/store');
const fx = require('./fixtures');

const base = {shipCode: 'HM', shipName: 'Harmony of the Seas', sailDate: '2026-06-13', nights: 7};

test('a shore excursion saved under Drinks (0.1.0) goes back to Shore excursions', () => {
  const w = {id: 'z', type: 'item', ...base, title: 'Zipline', category: 'beverage', categoryName: 'Drinks',
    prefix: 'pt_shoreX', productId: 'STT9', dayNumber: 4, dayLabel: 'Day 4: Charlotte Amalie, St. Thomas'};
  assert.equal(repairCategory(w), true);
  assert.equal(w.category, 'shorex');
  assert.equal(w.categoryName, 'Shore excursions');
  assert.equal(w.dayNumber, 4, 'the day stays: excursions are read by day');
  assert.equal(repairCategory(w), false, 'nothing to do the second time');

  const drink = {type: 'item', category: 'shorex', categoryName: 'Shore excursions', prefix: 'pt_beverage', dayNumber: 3, dayLabel: 'x'};
  repairCategory(drink);
  assert.deepEqual([drink.category, drink.dayNumber, drink.dayLabel], ['beverage', null, '']);
  assert.equal(repairCategory({type: 'item', category: 'beverage', prefix: 'pt_unknownThing'}), false, 'unknown type ids are left alone');
  assert.equal(repairCategory({type: 'cabin'}), false);
});

test('the store repairs saved watches when it loads, and new watches when they are added', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pw-'));
  fs.writeFileSync(path.join(dir, 'price-watch.json'), JSON.stringify({format: 'royal-pebble-price-watch', v: 1, settings: {},
    watches: [{id: 'z', type: 'item', ...base, title: 'Zipline', category: 'beverage', categoryName: 'Drinks', prefix: 'pt_shoreX',
      productId: 'STT9', dayNumber: 4, rule: 'any', baseline: 250.99, history: []}]}));
  const s = createStore(dir);
  s.load();
  assert.equal(s.get().watches[0].category, 'shorex');
  assert.deepEqual(s.repaired(), ['Zipline']);
  assert.equal(JSON.parse(fs.readFileSync(s.file, 'utf8')).watches[0].category, 'shorex', 'saved repaired');
  const w = newWatch({type: 'item', ...base, category: 'beverage', prefix: 'pt_shoreX', productId: 'X', dayNumber: 2, currentPrice: 10}, 'now');
  assert.equal(w.category, 'shorex');
  fs.rmSync(dir, {recursive: true, force: true});
});

test('a repaired watch is checked in its own list, by day', async () => {
  const log = [];
  const client = royal.createClient({http: fx.fakeHttp(log), gapMs: 0, sleep: async () => {}});
  const {lookUp} = require('../src/main/checker');
  const w = {id: 'z', type: 'item', ...base, sailDate: '2027-03-06', title: 'Beach', category: 'beverage', prefix: 'pt_shoreX',
    productId: 'STT1', dayNumber: 3};
  const broken = await lookUp(client, [w]);
  assert.equal(broken.get('z').status, 'missing', 'as saved by 0.1.0, the wrong list is read');
  repairCategory(w);
  const fixed = await lookUp(client, [w]);
  assert.equal(fixed.get('z').price, 89.99);
});

test('request lines in the log hold no token, password, account id or booking id', () => {
  const body = JSON.stringify({operationName: 'WebProductsByCategory', variables: {category: 'shorex', shipCode: 'HM',
    sailDate: '2026-06-13', currentPage: 0, pageSize: 24, currencyCode: 'USD', passengerId: 'P123', reservationId: 'R456',
    filter: {dayNumber: [4]}}});
  const line = describeRequest('https://aws-prd.api.rccl.com/en/royal/web/graphql', {method: 'POST', body,
    headers: {'Access-Token': 'SECRET-TOKEN'}});
  assert.equal(line, 'POST aws-prd.api.rccl.com/en/royal/web/graphql WebProductsByCategory category=shorex ship=HM ' +
    'sail=2026-06-13 day=4 page=0 size=24 USD guest');
  assert.ok(!/P123|R456|SECRET/.test(line));
  const bookings = describeRequest('https://aws-prd.api.rccl.com/v1/profileBookings/enriched/ACC-99?brand=R', {method: 'GET'});
  assert.equal(bookings, 'GET aws-prd.api.rccl.com/v1/profileBookings/enriched/(account)');
  const login = describeRequest('https://www.royalcaribbean.com/auth/oauth2/access_token',
    {method: 'POST', body: 'grant_type=password&username=a%40b.c&password=hunter2'});
  assert.equal(login, 'POST www.royalcaribbean.com/auth/oauth2/access_token (sign-in)');
});

test('the client logs every request and Royal\'s "no products" answer; the log rolls over', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pw-log-'));
  const log = createLog(dir);
  const client = royal.createClient({http: fx.fakeHttp(), gapMs: 0, sleep: async () => {}, log: log.write});
  await client.signIn('guest@example.com', 'secret-pass');
  await assert.rejects(client.products('HM', '2027-03-06', 'spa'));
  const text = fs.readFileSync(log.file, 'utf8');
  assert.match(text, /royal {2}POST www\.royalcaribbean\.com\/auth\/oauth2\/access_token \(sign-in\) -> 200/);
  assert.match(text, /royal {2}no products: category=spa page=0 \(Royal said: InvalidCategoryException\)/);
  assert.ok(!text.includes('secret-pass') && !text.includes('guest@example.com') && !text.includes(fx.TOKEN));
  assert.equal(log.tail(1).split('\n').length, 1);

  fs.writeFileSync(log.file, 'x'.repeat(600 * 1024));
  log.write('after the roll');
  assert.ok(fs.existsSync(log.file + '.1'));
  assert.match(fs.readFileSync(log.file, 'utf8'), /after the roll/);
  fs.rmSync(dir, {recursive: true, force: true});
});

test('update versions: newer and latest.yml', () => {
  assert.equal(newer('0.1.1', '0.1.0'), true);
  assert.equal(newer('0.1.10', '0.1.9'), true);
  assert.equal(newer('0.1.0', '0.1.0'), false);
  assert.equal(newer('0.1.0', '0.2.0'), false);
  assert.equal(versionOfYml("version: 0.1.1\nfiles:\n  - url: Royal-Pebble-Price-Watch-Setup-0.1.1.exe\n"), '0.1.1');
  assert.equal(versionOfYml('nothing here'), null);
});

const rel = (tag, extra) => ({tag_name: tag, draft: false, prerelease: false, assets: [{name: 'royal-pebble.pbw'}], ...extra});
const withWin = (tag, extra) => rel(tag, {assets: [{name: 'latest.yml'}, {name: 'Royal-Pebble-Price-Watch-Setup-0.1.2.exe'}], ...extra});

test('pickFeed takes the newest full release that carries a latest.yml', () => {
  const list = [
    rel('v1.7.2'),                                   // watch only: skipped
    withWin('v1.7.1-test', {prerelease: true}),      // pre-release: skipped
    withWin('v1.7.0-draft', {draft: true}),          // draft: skipped
    withWin('v1.7.0'),
    withWin('v1.6.0')
  ];
  const feed = pickFeed(list);
  assert.equal(feed.tag, 'v1.7.0');
  assert.equal(feed.base, 'https://github.com/MrArron/royal-pebble/releases/download/v1.7.0');
  assert.equal(pickFeed([rel('v1.7.2')]), null);
  assert.equal(pickFeed([]), null);
  assert.equal(pickFeed(null), null);
  assert.equal(pickFeed([withWin('bad tag/../x')]), null);
  assert.equal(pickFeed([{tag_name: 'v1', assets: null}, null]), null);
});

test('the portable copy finds the newest Windows release, compares latest.yml and points to the download', async () => {
  const lines = [];
  const app = {isPackaged: true, getVersion: () => '0.1.1'};
  const urls = [];
  const portable = createUpdater({app, portable: true, log: (l) => lines.push(l), onChange: () => {}, notify: () => {},
    fetchText: async (url) => {
      urls.push(url);
      if (url.startsWith('https://api.github.com/')) {
        return {status: 200, text: JSON.stringify([rel('v1.7.1'), withWin('v1.7.0')])};
      }
      return {status: 200, text: 'version: 0.1.2\n'};
    }});
  assert.equal((await portable.check()).state, 'available');
  assert.equal(portable.status().version, '0.1.2');
  assert.equal(portable.canInstall(), false);
  assert.equal(urls[1], 'https://github.com/MrArron/royal-pebble/releases/download/v1.7.0/latest.yml');

  // Same version as the release's: nothing newer, even though the release is v1.x.
  const same = createUpdater({app: {isPackaged: true, getVersion: () => '0.1.2'}, portable: true, log: () => {},
    onChange: () => {}, notify: () => {},
    fetchText: async (url) => url.startsWith('https://api.github.com/')
      ? {status: 200, text: JSON.stringify([withWin('v1.7.0')])} : {status: 200, text: 'version: 0.1.2\n'}});
  assert.equal((await same.check()).state, 'none');

  // No release has a Windows build: no error, no second request.
  let calls = 0;
  const none = createUpdater({app, portable: true, log: () => {}, onChange: () => {}, notify: () => {},
    fetchText: async () => { calls++; return {status: 200, text: JSON.stringify([rel('v1.7.1')])}; }});
  assert.equal((await none.check()).state, 'none');
  assert.equal(calls, 1);

  // GitHub trouble shows as an error message, not a crash.
  const down = createUpdater({app, portable: true, log: () => {}, onChange: () => {}, notify: () => {},
    fetchText: async () => ({status: 403, text: ''})});
  const st = await down.check();
  assert.equal(st.state, 'error');
  assert.match(st.message, /403/);
});

test('dev builds say updates need the installed app', async () => {
  const dev = createUpdater({app: {isPackaged: false, getVersion: () => '0.1.1'}, portable: false, log: () => {},
    onChange: () => {}, notify: () => {}, fetchText: async () => { throw new Error('no requests in dev'); }});
  assert.equal((await dev.check()).state, 'unsupported');
});
