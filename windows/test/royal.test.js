'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const royal = require('../src/main/royal');
const pk = require('../../src/pkjs/royal.js');
const fx = require('./fixtures');

const noSleep = () => Promise.resolve();

test('uses the watch app\'s shared Royal client (src/pkjs/royal.js)', () => {
  assert.equal(royal.API, pk.API);
  assert.equal(royal.APPKEY, pk.APPKEY);
  assert.equal(royal.parseShips, pk.parseShips);
  assert.equal(royal.clean, pk.clean);
});

test('ships: Royal only, tidy names, sorted', () => {
  const ships = royal.parseShips(fx.ships);
  assert.deepEqual(ships.map((s) => s.name), ['Harmony of the Seas', 'Icon of the Seas', 'Wonder of the Seas']);
});

test('sailings: future only, no duplicates or broken rows, sorted', () => {
  const s = royal.parseSailings(fx.voyages, '20260602');
  assert.deepEqual(s.map((x) => x.date), ['2027-03-06', '2027-03-13', '2027-03-20']);
  assert.equal(s[0].nights, 7);
  assert.equal(s[0].voyageCode, '07E348');
  assert.equal(s[0].description, '7 Night Eastern Caribbean & Perfect Day');
});

test('ports: from the shared itinerary parser, day numbers with sea days named', () => {
  const p = royal.parsePorts(fx.itinerary);
  assert.equal(p.length, 8);
  assert.deepEqual(p[1], {day: 2, port: 'At sea', type: 'CRUISING'});
  assert.equal(p[2].port, 'Charlotte Amalie, St. Thomas');
});

test('cabins: cheapest per class from the RSC stream, sold-out classes null', () => {
  const r = royal.parseCabinPrices(fx.cabins);
  assert.equal(r.soldOut, false);
  assert.deepEqual(r.classes, [
    {name: 'Interior', price: 1689.42},
    {name: 'Ocean View', price: 2105.18},
    {name: 'Balcony', price: 2399.06},
    {name: 'Suite', price: null}
  ]);
});

test('cabins: empty rooms means sold out; missing rooms is an error, not sold out', () => {
  assert.equal(royal.parseCabinPrices('1:{"rooms":[]}').soldOut, true);
  assert.throws(() => royal.parseCabinPrices('<html>Access denied</html>'), royal.RoyalError);
});

test('extractJsonArray ignores brackets inside strings', () => {
  assert.deepEqual(royal.extractJsonArray('x {"a":"]","rooms":["[x]", {"b":"\\"]"}]} y', 'rooms'), ['[x]', {b: '"]'}]);
});

test('Cruise Planner page (RoyalCatalog.parsePage): type id, promotional price first, units', () => {
  const page = royal.parsePage(fx.productsPage('beverage', 0), 'Drinks');
  assert.deepEqual(page.items.map((p) => [p.id, p.prefix, p.price, p.unit]), [
    ['3224', 'pt_beverage', 79.99, 'night'], ['3226', 'pt_beverage', 42.49, 'night'],
    ['3301', 'pt_beverage', 13.99, 'night'], ['9999', 'pt_beverage', null, '']]);
  assert.equal(page.items[0].group, 'Drinks');
  assert.equal(page.hasNext, false);
  assert.equal(royal.parsePage(fx.productsPage('internet', 0)).items[0].unit, 'day');
  assert.equal(royal.parsePage(fx.productsPage('dining', 0)).items[1].title, 'Chops Grille Dinner');
  assert.equal(royal.parsePage(fx.productsPage('dining', 0)).items[1].unit, 'guest');
  assert.match(royal.parsePage({data: {}}).error, /no products/);
  // A product without a type id can't make a Cruise Planner link: left out.
  const noType = {data: {products: {commerceProducts: [{id: 'A', title: 'x', price: []}]}}};
  assert.equal(royal.parsePage(noType).items.length, 0);
});

test('parseMoney and token expiry', () => {
  assert.equal(royal.parseMoney('$1,234.50'), 1234.5);
  assert.equal(royal.parseMoney(0), null);
  assert.equal(royal.parseMoney('Free'), null);
  assert.equal(royal.parseMoney(null), null);
  assert.equal(royal.expiresAtMs(fx.TOKEN), 4102444800000);
  assert.equal(royal.expiresAtMs('garbled'), null);
});

test('client: public catalog read sends RoyalCatalog\'s query, filters shore excursions by day', async () => {
  const log = [];
  const client = royal.createClient({http: fx.fakeHttp(log), gapMs: 0, sleep: noSleep});
  const items = await client.products('HM', '2027-03-06', 'shorex', {dayNumber: 3});
  assert.equal(items.length, 2);
  const body = JSON.parse(log[0].opts.body);
  assert.equal(log[0].opts.headers.AppKey, royal.APPKEY);
  assert.equal(log[0].opts.headers['Access-Token'], undefined);
  assert.equal(body.operationName, 'WebProductsByCategory');
  assert.equal(body.query, royal.PRODUCTS_QUERY);
  assert.deepEqual(body.variables.filter, {includeVariantProducts: false, dayNumber: [3]});
  assert.equal(body.variables.sailDate, '2027-03-06');
  assert.equal(body.variables.reservationId, '000000');
  assert.equal(body.variables.pageSize, 12);
  assert.equal(log.length, 1);  // hasNextPage false: one request
});

test('client: an unknown category is "no products"', async () => {
  const client = royal.createClient({http: fx.fakeHttp(), gapMs: 0, sleep: noSleep});
  await assert.rejects(client.products('HM', '2027-03-06', 'spa'), /listed no products/);
});

test('client: stops paging when Royal repeats a page', async () => {
  const many = Array.from({length: 12}, (_, i) => ({id: 'P' + i, title: 'x', type: {id: 'pt_beverage'}, price: [{formattedBasePrice: '$1'}]}));
  let calls = 0;
  const client = royal.createClient({gapMs: 0, sleep: noSleep, http: async () => {
    calls++;
    return {status: 200, text: JSON.stringify({data: {products: {commerceProducts: many, pageInfo: {hasNextPage: true}}}})};
  }});
  const items = await client.products('HM', '2027-03-06', 'beverage');
  assert.equal(items.length, 12);
  assert.equal(calls, 2);
});

test('client: signs in with the shared client, finds the booking, reads the guest\'s own prices', async () => {
  const log = [];
  const client = royal.createClient({http: fx.fakeHttp(log), gapMs: 0, sleep: noSleep});
  const auth = await client.signIn('guest@example.com', 'secret');
  assert.equal(auth.accountId, fx.LOGIN.account);
  assert.equal(auth.headers['Access-Token'], fx.TOKEN);
  assert.equal(auth.expiresAtMs, 4102444800000);
  assert.match(log[0].url, /\/auth\/oauth2\/access_token$/);
  assert.equal(log[0].opts.method, 'POST');

  const booking = await client.booking(auth, 'HM', '2027-03-06');
  assert.deepEqual(booking, {passengerId: 'P1', reservationId: 'R1'});
  assert.equal(await client.booking(auth, 'HM', '2027-04-01'), null);

  const items = await client.products('HM', '2027-03-06', 'beverage', {guest: {auth, ...booking}});
  assert.equal(items[0].price, 71.99);  // the made-up guest price
  const body = JSON.parse(log[log.length - 1].opts.body);
  assert.equal(body.variables.passengerId, 'P1');
  assert.equal(body.variables.reservationId, 'R1');
  assert.equal(body.variables.pageSize, 24);
  assert.equal(log[log.length - 1].opts.headers['Access-Token'], fx.TOKEN);
});

test('client: a refused login says so and is not retried', async () => {
  const log = [];
  const client = royal.createClient({http: fx.fakeHttp(log), gapMs: 0, sleep: noSleep});
  await assert.rejects(client.signIn('guest@example.com', 'wrong'), (e) => e.rejected && /didn't accept/.test(e.message));
  assert.equal(log.length, 1);
});

test('client: cabin request carries party size and currency', async () => {
  const log = [];
  const client = royal.createClient({http: fx.fakeHttp(log), gapMs: 0, sleep: noSleep});
  await client.cabins({shipCode: 'HM', sailDate: '2027-03-06', packageCode: 'HM07E348', adults: 3, children: 1, currency: 'CAD'});
  const u = new URL(log[0].url);
  assert.equal(u.host, 'www.royalcaribbean.com');
  assert.equal(u.searchParams.get('r0a'), '3');
  assert.equal(u.searchParams.get('r0c'), '1');
  assert.equal(u.searchParams.get('selectedCurrencyCode'), 'CAD');
  assert.equal(u.searchParams.get('packageCode'), 'HM07E348');
  assert.equal(log[0].opts.headers.RSC, '1');
});

test('client: 403 is reported plainly and not retried; 5xx is retried', async () => {
  let calls = 0;
  const c403 = royal.createClient({gapMs: 0, sleep: noSleep, http: async () => { calls++; return {status: 403, text: ''}; }});
  await assert.rejects(c403.ships(), /refused/);
  assert.equal(calls, 1);
  calls = 0;
  const c500 = royal.createClient({gapMs: 0, sleep: noSleep, http: async () => {
    calls++;
    return calls < 3 ? {status: 503, text: ''} : {status: 200, text: JSON.stringify(fx.ships)};
  }});
  assert.equal((await c500.ships()).length, 3);
  assert.equal(calls, 3);
});

test('client: requests are spaced out, one at a time', async () => {
  const waits = [];
  let active = 0;
  let maxActive = 0;
  const client = royal.createClient({
    gapMs: 1000,
    sleep: async (ms) => { waits.push(ms); },
    http: async (url, opts) => {
      active++;
      maxActive = Math.max(maxActive, active);
      await new Promise((r) => setTimeout(r, 5));
      active--;
      return fx.fakeHttp()(url, opts);
    }
  });
  await Promise.all([client.ships(), client.sailings('HM'), client.signIn('guest@example.com', 'secret')]);
  assert.equal(maxActive, 1);
  assert.equal(waits.length, 2);
  assert.ok(waits.every((ms) => ms > 900));
});

test('links stay on royalcaribbean.com and use the Cruise Planner type id', () => {
  const cabin = royal.cabinBookingUrl({packageCode: 'HM07E348', sailDate: '2027-03-06', shipCode: 'HM', adults: 2, children: 0});
  assert.equal(new URL(cabin).host, 'www.royalcaribbean.com');
  const item = royal.plannerUrl({category: 'shorex', prefix: 'pt_shoreX', productId: 'STT1', shipCode: 'HM', sailDate: '2027-03-06'});
  assert.equal(item, 'https://www.royalcaribbean.com/account/cruise-planner/category/pt_shoreX/product/STT1?shipCode=HM&sailDate=20270306');
});

// ---- cruise data (the old tools/cruise-sync, now in the app)

const fs = require('fs');
const path = require('path');
const PRODUCTS = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'test', 'fixtures', 'products-HM-sample.json'), 'utf8'));
const EXPECTED_SCHEDULE = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'test', 'fixtures', 'expected-schedule.json'), 'utf8'));

// Royal's replies for a download: the shared products fixture, one page, and
// for a signed-in run the shared made-up booking replies.
function cruiseHttp(log) {
  const base = fx.fakeHttp(log);
  return async (url, opts) => {
    if (/\/v3\/products\?/.test(url)) {
      log.push({url, opts});
      return {status: 200, text: JSON.stringify({payload: {products: PRODUCTS}})};
    }
    const rest = url.replace(royal.API + '/en/royal/web/commerce-api', '').replace(royal.API + '/en/royal/web', '').split('?')[0];
    if (!/profileBookings/.test(url) && fx.LOGIN.replies[rest]) {
      log.push({url, opts});
      return {status: 200, text: JSON.stringify(fx.LOGIN.replies[rest])};
    }
    return base(url, opts);
  };
}

test('cruise data: public download gives the shared fixture\'s schedule, as the sync tool wrote it', async () => {
  const log = [];
  const client = royal.createClient({http: cruiseHttp(log), gapMs: 0, sleep: noSleep});
  const before = global.XMLHttpRequest;
  const r = await client.cruiseData({code: 'HM', name: 'Harmony of the Seas'}, '2027-03-06', null);
  assert.equal(global.XMLHttpRequest, before, 'the global XMLHttpRequest is put back');
  assert.equal(r.bundle.format, 'cruise-watch');
  assert.equal(r.bundle.v, 1);
  assert.equal(r.bundle.sailDate, '2027-03-06');
  assert.deepEqual(r.bundle.ship, {code: 'HM', name: 'Harmony of the Seas'});
  assert.equal(r.bundle.mine, undefined);
  assert.deepEqual(r.bundle.schedule, EXPECTED_SCHEDULE);
  assert.match(r.summary, /^\d+ events \(\d+ shore excursion sessions\)/);
  assert.ok(log.every((c) => !(c.opts.headers || {})['Access-Token']), 'no login sent');
});

test('cruise data: signed in adds mine, with the booking summary', async () => {
  const log = [];
  const client = royal.createClient({http: cruiseHttp(log), gapMs: 0, sleep: noSleep});
  const auth = await client.signIn('me@example.com', 'pw');
  const r = await client.cruiseData({code: 'HM', name: 'Harmony of the Seas'}, '2027-03-06', auth);
  assert.equal(r.mineError, '');
  assert.ok(r.bundle.mine && r.bundle.mine.stateroom);
  assert.match(r.mineSummary, /^booking found: /);
  const text = royal.bundleText(r.bundle);
  assert.ok(!text.includes('me@example.com') && !text.includes('"pw"'), 'the login is not in the file');
  assert.ok(!text.includes(auth.headers['Access-Token']), 'the token is not in the file');
});

test('cruise data: a failed booking lookup keeps the sailing and says so', async () => {
  const log = [];
  const http = cruiseHttp(log);
  const client = royal.createClient({gapMs: 0, sleep: noSleep, http: async (url, opts) =>
    /profileBookings/.test(url) ? {status: 404, text: ''} : http(url, opts)});
  const auth = await client.signIn('me@example.com', 'pw');
  const r = await client.cruiseData({code: 'HM', name: 'Harmony'}, '2027-03-06', auth);
  assert.equal(r.bundle.mine, undefined);
  assert.ok(r.mineError);
  assert.ok(r.bundle.schedule.events.length);
});

test('cruise data: errors say no "sync tool", and the XMLHttpRequest comes back', async () => {
  const client = royal.createClient({gapMs: 0, sleep: noSleep, http: async () => ({status: 403, text: ''})});
  const before = global.XMLHttpRequest;
  await assert.rejects(client.cruiseData({code: 'HM', name: 'Harmony'}, '2027-03-06', null),
    (e) => /refused the request \(403\)/.test(e.message) && !/tool/.test(e.message));
  assert.equal(global.XMLHttpRequest, before);
});

test('cruise data: file name and text match the sync tool\'s', () => {
  assert.equal(royal.bundleFileName('HM', '2027-03-06'), 'cruise-watch-HM-20270306.json');
  const text = royal.bundleText({a: 'café', b: [1]});
  assert.equal(text, '{"a":"caf\\u00e9","b":[1]}');
});
