'use strict';
// Made-up Royal Caribbean replies, shaped like the real ones as read by
// CheckRoyalCaribbeanPrice and Royal Pebble's Android app (RoyalCatalog.kt).
// Used by the tests and by the screenshot demo (PRICE_WATCH_DEMO=1, never in a
// packaged build). Dates are placeholders. The signed-in booking list is the
// repo's shared made-up login fixture (test/fixtures/login-HM-sample.json).

const fs = require('fs');
const path = require('path');

const LOGIN = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'test', 'fixtures', 'login-HM-sample.json'), 'utf8'));

// A made-up token: header.payload.signature, with the account id the shared
// fixture uses and an expiry far ahead.
function b64url(o) {
  return Buffer.from(JSON.stringify(o)).toString('base64url');
}
const TOKEN = `${b64url({alg: 'none'})}.${b64url({sub: LOGIN.account, exp: 4102444800})}.sig`;

const ships = {payload: {ships: [
  {shipCode: 'HM', name: 'HARMONY OF THE SEAS', brand: 'R'},
  {shipCode: 'IC', name: 'Icon of the Seas', brand: 'R'},
  {shipCode: 'WN', name: 'WONDER OF THE SEAS', brand: 'R'},
  {shipCode: 'XC', name: 'Celebrity Example', brand: 'C'}
]}};

const voyages = {payload: {voyages: [
  {sailDate: '20270306', duration: 7, voyageCode: '07E348', voyageDescription: '7 NIGHT EASTERN CARIBBEAN & PERFECT DAY'},
  {sailDate: '20270313', duration: 7, voyageCode: '07W349', voyageDescription: '7 Night Western Caribbean & Perfect Day'},
  {sailDate: '20270313', duration: 7, voyageCode: '07W349', voyageDescription: 'duplicate row'},
  {sailDate: '20270320', duration: 4, voyageCode: '04B350', voyageDescription: '4 NIGHT BAHAMAS & PERFECT DAY CRUISE'},
  {sailDate: '20200101', duration: 3, voyageCode: '03X001', voyageDescription: 'long gone'},
  {duration: 5, voyageCode: 'bad'}
]}};

const itinerary = {payload: {sailingInfo: [{itinerary: {events: [
  {day: 1, port: {portName: 'PORT CANAVERAL (ORLANDO), FLORIDA', portType: 'EMBARK'}},
  {day: 2, port: {portName: 'CRUISING', portType: 'CRUISING'}},
  {day: 3, port: {portName: 'CHARLOTTE AMALIE, ST. THOMAS', portType: 'DOCKED'}},
  {day: 4, port: {portName: 'Basseterre, St. Kitts', portType: 'DOCKED'}},
  {day: 5, port: {portName: 'CRUISING', portType: 'CRUISING'}},
  {day: 6, port: {portName: 'PERFECT DAY AT COCOCAY', portType: 'DOCKED'}},
  {day: 7, port: {portName: 'NASSAU, BAHAMAS', portType: 'DOCKED'}},
  {day: 8, port: {portName: 'PORT CANAVERAL (ORLANDO), FLORIDA', portType: 'DEBARK'}}
]}}]}};

function cabinPage(prices) {
  const types = Object.entries(prices).map(([name, totals]) => ({
    name,
    id: name.toUpperCase(),
    stateroomSubtypes: totals.map((t, i) => ({code: name[0] + i, pricing: t === null ? null : {invoice: {total: t, currency: 'USD'}}}))
  }));
  // A React server-component stream: lines of "id:json", not one JSON document.
  return '0:["$","$L1",null,{}]\n' +
    '2:I["(app)/page","default"]\n' +
    '3:["$","div",null,{"data":{"note":"a \\"quoted\\" [bracket] in a string","rooms":' +
    JSON.stringify([{options: {stateroomTypes: types}}]) + ',"other":[1,2,3]}}]\n';
}

const cabins = cabinPage({
  INTERIOR: [1689.42, 1712.42, null],
  'OCEAN VIEW': [2105.18, 2150.18],
  Balcony: [2481.06, 2399.06, 2600],
  Suite: [null, null]
});

const TYPE_IDS = {beverage: 'pt_beverage', internet: 'pt_internet', dining: 'pt_dining', shorex: 'pt_shoreX'};
const UNIT_CODES = {'Per Night': 'perNight', 'Per Day': 'perDay', 'Per Person': 'perSeat'};

function product(id, title, promo, base, unit, category) {
  return {id, baseId: id, title, type: {id: TYPE_IDS[category], name: category}, price: [{currency: 'USD', promotionalPrice: null,
    shipboardPrice: null, formattedPromotionalPrice: promo, formattedBasePrice: base,
    salesUnit: unit ? {code: UNIT_CODES[unit], name: unit, label: unit} : null}]};
}

const productsByCategory = {
  beverage: [
    product('3224', 'Deluxe Beverage Package', '$79.99', '$98.00', 'Per Night', 'beverage'),
    product('3226', 'Refreshment Package', '$42.49', '$52.00', 'Per Night', 'beverage'),
    product('3301', 'Classic Soda Package', null, '$13.99', 'Per Night', 'beverage'),
    product('9999', 'Unpriced Thing', null, null, null, 'beverage')
  ],
  internet: [
    product('33F1', 'VOOM Surf + Stream 1 Device', '$21.99', '$27.99', 'Per Day', 'internet'),
    product('33F2', 'VOOM Surf + Stream 2 Devices', '$38.99', '$49.99', 'Per Day', 'internet')
  ],
  dining: [
    product('UDP1', ' Unlimited Dining Package', '$52.00', '$65.00', 'Per Night', 'dining'),
    product('CH01', 'Chops Grille® Dinner', '$59.00', '$64.00', 'Per Person', 'dining')
  ],
  shorex: [
    product('STT1', 'St. Thomas Beach Escape', '$89.99', '$99.99', 'Per Person', 'shorex'),
    product('STT2', 'Coki Beach Snorkel', '$64.99', '$64.99', 'Per Person', 'shorex')
  ]
};

// The signed-in guest sees lower prices (made up): 10% off.
function guestPrice(text) {
  return text ? '$' + (Number(text.slice(1)) * 0.9).toFixed(2) : text;
}

function productsPage(category, page, pageSize = 12, guest = false) {
  let all = productsByCategory[category];
  if (!all) {
    return {data: {products: {exceptions: [{exceptionType: 'InvalidCategoryException'}]}}};
  }
  if (guest) {
    all = all.map((p) => ({...p, price: p.price.map((x) => ({...x, formattedPromotionalPrice: guestPrice(x.formattedPromotionalPrice),
      formattedBasePrice: guestPrice(x.formattedBasePrice)}))}));
  }
  const items = all.slice(page * pageSize, page * pageSize + pageSize);
  return {data: {products: {__typename: 'CommerceProductResultSuccess', commerceProducts: items,
    pageInfo: {totalResults: all.length, totalPages: Math.ceil(all.length / pageSize), hasNextPage: (page + 1) * pageSize < all.length}}}};
}

// A fake http() for createClient. `log` collects the URLs asked for.
function fakeHttp(log = [], overrides = {}) {
  return async (url, opts) => {
    log.push({url, opts});
    if (overrides[url]) {
      return overrides[url];
    }
    if (url.endsWith('/v2/ships')) {
      return {status: 200, text: JSON.stringify(ships)};
    }
    if (/\/voyages$/.test(url)) {
      return {status: 200, text: JSON.stringify(voyages)};
    }
    if (/\/sailDate\/\d{8}$/.test(url)) {
      return {status: 200, text: JSON.stringify(itinerary)};
    }
    if (url.includes('/room-selection/type-and-subtype')) {
      return {status: 200, text: cabins};
    }
    if (url.endsWith('/auth/oauth2/access_token')) {
      return /password=wrong/.test(String(opts.body)) ? {status: 401, text: '{}'}
        : {status: 200, text: JSON.stringify({access_token: TOKEN})};
    }
    if (url.includes('/v1/profileBookings/enriched/')) {
      const key = '/v1/profileBookings/enriched/' + decodeURIComponent(new URL(url).pathname.split('/').pop());
      return LOGIN.replies[key] ? {status: 200, text: JSON.stringify(LOGIN.replies[key])} : {status: 401, text: ''};
    }
    if (url.endsWith('/graphql')) {
      const v = JSON.parse(opts.body).variables;
      const guest = !!(opts.headers || {})['Access-Token'];
      return {status: 200, text: JSON.stringify(productsPage(v.category, v.currentPage, v.pageSize, guest))};
    }
    return {status: 404, text: ''};
  };
}

module.exports = {ships, voyages, itinerary, cabins, cabinPage, productsByCategory, productsPage, fakeHttp, LOGIN, TOKEN};
