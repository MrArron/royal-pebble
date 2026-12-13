'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const royal = require('../src/main/royal');
const {lookUp, applyResult, triggerPrice, isHit, ruleText} = require('../src/main/checker');
const {createStore, newWatch} = require('../src/main/store');
const fx = require('./fixtures');

const fmt = (n) => '$' + n.toFixed(2);
const now = '2027-01-10T15:00:00.000Z';

const base = {shipCode: 'HM', shipName: 'Harmony of the Seas', sailDate: '2027-03-06', sailDateLabel: 'Sat, Mar 6, 2027', nights: 7};
const cabin = (id, cls, extra) => ({id, type: 'cabin', ...base, packageCode: 'HM07E348', adults: 2, children: 0,
  cabinClass: cls, title: cls + ' cabin', history: [], ...extra});
const item = (id, category, productId, extra) => ({id, type: 'item', ...base, category, productId,
  title: productId, unit: 'night', history: [], ...extra});

// The same cases as the Android app's PriceWatchTest.
test('rules match the Android app (PriceWatchTest)', () => {
  const any = {rule: 'any', baseline: 80};
  assert.equal(triggerPrice(any), 80);
  assert.equal(isHit(any, 80), false);
  assert.equal(isHit(any, 79.99), true);
  assert.equal(isHit(any, 85), false);

  const pct = {rule: 'percent', baseline: 80, percent: 20};
  assert.equal(triggerPrice(pct), 64);
  assert.equal(isHit(pct, 64), true);
  assert.equal(isHit(pct, 64.5), false);

  const below = {rule: 'below', target: 70};
  assert.equal(triggerPrice(below), 70);
  assert.equal(isHit(below, 69), true);
  assert.equal(isHit(below, 70), false);

  const noStart = {rule: 'any'};
  assert.equal(triggerPrice(noStart), null);
  assert.equal(isHit(noStart, 1), false);

  assert.equal(ruleText(any, fmt), 'Any drop below $80.00');
  assert.equal(ruleText(pct, fmt), '20% below $80.00 ($64.00 or less)');
  assert.equal(ruleText(below, fmt), 'Below $70.00');
  assert.equal(ruleText(noStart, fmt), 'Any drop (starting price set by the next check)');
});

test('lookUp shares one request per sailing and category', async () => {
  const log = [];
  const client = royal.createClient({http: fx.fakeHttp(log), gapMs: 0, sleep: async () => {}});
  const watches = [
    cabin('a', 'Balcony'), cabin('b', 'Interior'), cabin('c', 'Suite'),
    item('d', 'beverage', '3224'), item('e', 'beverage', '3226'), item('f', 'beverage', 'GONE'),
    item('g', 'shorex', 'STT1', {dayNumber: 3})
  ];
  const r = await lookUp(client, watches);
  assert.equal(log.length, 3);  // one cabin page, one beverage page, one shore excursion page
  assert.deepEqual(r.get('a'), {status: 'ok', price: 2399.06, message: ''});
  assert.equal(r.get('b').price, 1689.42);
  assert.equal(r.get('c').status, 'soldout');
  assert.equal(r.get('d').price, 79.99);
  assert.equal(r.get('f').status, 'missing');
  assert.equal(r.get('g').price, 89.99);
});

test('lookUp checks each watch in its own currency', async () => {
  const log = [];
  const client = royal.createClient({http: fx.fakeHttp(log), gapMs: 0, sleep: async () => {}});
  await lookUp(client, [item('d', 'beverage', '3224', {currency: 'USD'}), item('e', 'beverage', '3226', {currency: 'CAD'})],
    {currency: 'GBP'});
  const sent = log.map((l) => JSON.parse(l.opts.body).variables.currencyCode).sort();
  assert.deepEqual(sent, ['CAD', 'USD']);
});

test('lookUp checks signed-in watches as the guest, public ones publicly', async () => {
  const log = [];
  const client = royal.createClient({http: fx.fakeHttp(log), gapMs: 0, sleep: async () => {}});
  const auth = await client.signIn('guest@example.com', 'secret');
  let asked = 0;
  const guestFor = async () => { asked++; return {auth, passengerId: 'P1', reservationId: 'R1'}; };
  const r = await lookUp(client, [item('mine', 'beverage', '3224', {account: true}), item('pub', 'beverage', '3224')], {guestFor});
  assert.equal(r.get('mine').price, 71.99);
  assert.equal(r.get('pub').price, 79.99);
  assert.equal(asked, 1);
  // Without a login, a signed-in watch says so instead of quietly using a public price.
  const none = await lookUp(client, [item('mine', 'beverage', '3224', {account: true})]);
  assert.equal(none.get('mine').status, 'error');
  assert.match(none.get('mine').message, /Sign in/);
});

test('lookUp marks a whole group as failed when Royal errors', async () => {
  const client = royal.createClient({gapMs: 0, sleep: async () => {}, http: async () => ({status: 403, text: ''})});
  const r = await lookUp(client, [item('d', 'beverage', '3224'), item('e', 'beverage', '3226')]);
  assert.equal(r.get('d').status, 'error');
  assert.match(r.get('e').message, /refused/);
});

test('any drop: the first check sets the starting price; a further drop alerts again', () => {
  let out = applyResult(item('d', 'beverage', '3224'), {status: 'ok', price: 80}, now, fmt);
  assert.equal(out.alert, null);
  assert.equal(out.watch.baseline, 80, 'starting price from the first check');

  out = applyResult(out.watch, {status: 'ok', price: 80}, now, fmt);
  assert.equal(out.alert, null, 'the same price is not a drop');

  out = applyResult(out.watch, {status: 'ok', price: 74.5}, now, fmt);
  assert.ok(out.alert);
  assert.match(out.alert.body, /Now \$74\.50 per night\. Your watch: Any drop below \$80\.00\./);

  out = applyResult(out.watch, {status: 'ok', price: 74.5}, now, fmt);
  assert.equal(out.alert, null, 'same price: no repeat');

  out = applyResult(out.watch, {status: 'ok', price: 70}, now, fmt);
  assert.ok(out.alert, 'dropped further');

  out = applyResult(out.watch, {status: 'ok', price: 90}, now, fmt);
  assert.equal(out.alert, null);
  assert.equal(out.watch.alerted, false, 'forgotten above the trigger');

  out = applyResult(out.watch, {status: 'ok', price: 79}, now, fmt);
  assert.ok(out.alert, 'below again');
  assert.equal(out.watch.lowestPrice, 70);
  assert.equal(out.watch.baseline, 80, 'the starting price stays');
  assert.equal(out.watch.history.length, 7);
});

test('a muted watch never alerts; unmuting alerts again at its current price', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pw-'));
  const s = createStore(dir);
  s.load();
  const w = s.addWatch({type: 'item', ...base, category: 'beverage', productId: '3224', title: 'Deluxe', unit: 'night',
    rule: 'below', target: 75}, now);
  s.updateWatch(w.id, {muted: true});
  let out = applyResult(s.get().watches[0], {status: 'ok', price: 70}, now, fmt);
  assert.equal(out.alert, null);
  s.replaceWatches([out.watch]);
  s.updateWatch(w.id, {muted: false});
  out = applyResult(s.get().watches[0], {status: 'ok', price: 70}, now, fmt);
  assert.ok(out.alert);
  fs.rmSync(dir, {recursive: true, force: true});
});

test('a failed check keeps the last price and does not alert or re-arm', () => {
  let out = applyResult(item('d', 'beverage', '3224', {rule: 'below', target: 75}), {status: 'ok', price: 70}, now, fmt);
  out = applyResult(out.watch, {status: 'error', price: null, message: 'offline'}, now, fmt);
  assert.equal(out.alert, null);
  assert.equal(out.watch.lastPrice, 70);
  assert.equal(out.watch.lastStatus, 'error');
  assert.equal(out.watch.alerted, true);
});

test('history is capped', () => {
  let w = item('d', 'beverage', '3224');
  for (let i = 0; i < 80; i++) {
    w = applyResult(w, {status: 'ok', price: 50 + i}, now, fmt).watch;
  }
  assert.equal(w.history.length, 60);
  assert.equal(w.history[59].price, 129);
});

test('newWatch keeps known fields and checks the rule', () => {
  const w = newWatch({type: 'item', ...base, category: 'beverage', prefix: 'pt_beverage', productId: '3224', title: 'Deluxe',
    unit: 'night', currentPrice: 79.99, account: true, evil: 'x'}, now);
  assert.equal(w.rule, 'any');
  assert.equal(w.baseline, 79.99, 'starting price: today\'s');
  assert.equal(w.prefix, 'pt_beverage');
  assert.equal(w.account, true);
  assert.equal(w.evil, undefined);
  assert.equal(w.lastPrice, 79.99);
  const p = newWatch({type: 'item', ...base, category: 'beverage', productId: '1', rule: 'percent', percent: '15', baseline: '100'}, now);
  assert.equal(p.percent, 15);
  assert.equal(p.baseline, 100);
  assert.throws(() => newWatch({type: 'item', ...base, category: 'beverage', productId: '1', rule: 'below', target: 0}, now), /above zero/);
  assert.throws(() => newWatch({type: 'item', ...base, category: 'beverage', productId: '1', rule: 'percent', percent: 95}, now), /1 to 90/);
  assert.throws(() => newWatch({type: 'cabin', ...base}, now), /cabin class/);
  assert.throws(() => newWatch({type: 'other'}, now), /Unknown/);
  assert.equal(newWatch({type: 'cabin', ...base, packageCode: 'X', cabinClass: 'Balcony', account: true}, now).account, false,
    'cabin fares are always public');
});

test('store saves per user, survives reload, keeps a damaged file aside', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pw-'));
  const s = createStore(dir);
  s.load();
  const w = s.addWatch({type: 'cabin', ...base, packageCode: 'HM07E348', cabinClass: 'Balcony', adults: 2, children: 0,
    title: 'Balcony cabin', currentPrice: 2399.06}, now);
  s.setSettings({intervalHours: 12, currency: 'CAD', bogus: true});
  s.updateWatch(w.id, {rule: 'below', target: 2250});

  const again = createStore(dir);
  again.load();
  assert.equal(again.get().watches.length, 1);
  assert.equal(again.get().watches[0].rule, 'below');
  assert.equal(again.get().watches[0].target, 2250);
  assert.equal(again.get().watches[0].baseline, 2399.06);
  assert.equal(again.get().settings.intervalHours, 12);
  assert.equal(again.get().settings.currency, 'CAD');
  assert.equal(again.get().settings.bogus, undefined);

  again.setSettings({intervalHours: 5});  // not an offered choice
  assert.equal(again.get().settings.intervalHours, 12, 'invalid value ignored');
  assert.throws(() => again.updateWatch(w.id, {rule: 'percent', percent: 0}), /1 to 90/);
  assert.equal(again.get().watches[0].rule, 'below', 'a refused change leaves the watch as it was');

  fs.writeFileSync(again.file, '{ not json');
  const broken = createStore(dir);
  broken.load();
  assert.equal(broken.get().watches.length, 0);
  assert.ok(fs.readdirSync(dir).some((f) => f.includes('.damaged-')));
  fs.rmSync(dir, {recursive: true, force: true});
});
