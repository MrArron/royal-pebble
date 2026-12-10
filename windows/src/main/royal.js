'use strict';
// Royal Caribbean requests for the Windows price watch.
//
// Built on Royal Pebble's own Royal code:
// - src/pkjs/royal.js (the watch app's phone companion, shared through
//   ./shared): the API host and app key, the text cleaner, the ship list and
//   itinerary parsers, and the sign-in;
// - the Android app's Cruise Planner list (android/royal/.../RoyalCatalog.kt):
//   the same `WebProductsByCategory` query, categories, page size and page cap,
//   and its booking lookup (RoyalClient.fetchCatalog) for a signed-in guest's
//   own prices.
// Cabin fares (the room-selection page) and shore excursions by day are
// Windows additions; that endpoint knowledge comes from
// jdeath/CheckRoyalCaribbeanPrice (MIT License, Copyright (c) 2025 jdeath),
// mainly its BrowseRoyalCaribbeanPrice.py.
//
// Requests go out one at a time with a pause between them, so a check never
// hammers Royal's servers.

const pk = require('./shared');
const {makeXhr} = require('./xhr');
const {describeRequest} = require('./log');

const API = pk.API;
const APPKEY = pk.APPKEY;
const WEB = 'https://www.royalcaribbean.com';
const GRAPHQL = API + '/en/royal/web/graphql';

// RoyalCatalog.kt: Royal rejects pages over 24 for a booking's guest; read at
// most 6 pages a category. Without a booking (public prices) jdeath's page
// size of 12 is used, with up to 12 pages.
const PAGE_SIZE_GUEST = 24;
const PAGE_SIZE_PUBLIC = 12;
const MAX_PAGES = 6;

// The Android app's Cruise Planner categories (RoyalCatalog.CATEGORIES), plus
// shore excursions, which this app lists by day.
const CATEGORIES = [
  {id: 'beverage', name: 'Drinks'},
  {id: 'internet', name: 'Internet'},
  {id: 'dining', name: 'Dining'},
  {id: 'activities', name: 'Activities'},
  {id: 'spa', name: 'Spa'},
  {id: 'shorex', name: 'Shore excursions', byDay: true}
];

// Cruise Planner type ids (a product's `type.id`, the link's `/category/<id>/`)
// to the category the list is read by.
const CATEGORY_OF_TYPE = {
  pt_beverage: 'beverage',
  pt_internet: 'internet',
  pt_dining: 'dining',
  pt_onboardActivities: 'activities',
  pt_activities: 'activities',
  pt_spa: 'spa',
  pt_shoreX: 'shorex'
};

function categoryOfType(typeId) {
  return CATEGORY_OF_TYPE[String(typeId || '')] || null;
}

const ERR_NO_PRODUCTS = 'Royal Caribbean listed no products for this category.';
const ERR_NO_BOOKING = 'Signed in, but found no booking on your account for that ship and date.';

class RoyalError extends Error {}

// ------------------------------------------------------------ text helpers

const clean = pk.clean;

function titleCase(s) {
  const t = clean(s);
  if (t !== t.toUpperCase()) {
    return t;
  }
  return t.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

// '20270306' -> '2027-03-06'
function isoDate(date8) {
  return `${date8.slice(0, 4)}-${date8.slice(4, 6)}-${date8.slice(6, 8)}`;
}

function date8Of(date) {
  return String(date).replace(/-/g, '');
}

// "$1,234.50" -> 1234.5. Returns null for anything that isn't a positive price.
function parseMoney(value) {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === 'number') {
    return value > 0 ? value : null;
  }
  const n = parseFloat(String(value).replace(/[^0-9.]/g, ''));
  return Number.isFinite(n) && n > 0 ? n : null;
}

// Finds `"key": [ ... ]` in a block of text (Royal's room-selection page sends
// its data inside a React server-component stream, not as plain JSON) and
// parses just that array by counting brackets.
function extractJsonArray(text, key) {
  const re = new RegExp('"' + key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '"\\s*:\\s*\\[');
  const m = re.exec(text);
  if (!m) {
    return null;
  }
  const start = m.index + m[0].length - 1;
  let depth = 0;
  let inString = false;
  let escape = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (escape) {
      escape = false;
    } else if (ch === '\\' && inString) {
      escape = true;
    } else if (ch === '"') {
      inString = !inString;
    } else if (!inString) {
      if (ch === '[') {
        depth++;
      } else if (ch === ']') {
        depth--;
        if (depth === 0) {
          try {
            return JSON.parse(text.slice(start, i + 1));
          } catch (e) {
            return null;
          }
        }
      }
    }
  }
  return null;
}

// The token's expiry (`exp`, seconds) in ms, or null (RoyalParse.expiresAtMs).
function expiresAtMs(token) {
  try {
    const part = String(token || '').split('.')[1] || '';
    const exp = JSON.parse(Buffer.from(part, 'base64url').toString('utf8')).exp;
    return typeof exp === 'number' ? exp * 1000 : null;
  } catch (e) {
    return null;
  }
}

// ------------------------------------------------------------ parsers

const parseShips = pk.parseShips;

function parseSailings(json, today) {
  const voyages = (((json || {}).payload) || {}).voyages;
  const list = Array.isArray(voyages) ? voyages : [];
  const out = [];
  const seen = new Set();
  for (const v of list) {
    if (!v || !/^\d{8}$/.test(String(v.sailDate || ''))) {
      continue;
    }
    const date8 = String(v.sailDate);
    if (today && date8 < today) {
      continue;
    }
    const key = date8 + '|' + (v.voyageCode || '');
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    out.push({
      date: isoDate(date8),
      nights: parseInt(v.duration, 10) || null,
      description: titleCase(v.voyageDescription),
      voyageCode: v.voyageCode || ''
    });
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

// Ports by day number (from the shared itinerary parser), for labelling shore
// excursion days.
function parsePorts(json) {
  return pk.parseItinerary(json)
    .filter((d) => parseInt(d.day, 10) > 0)
    .map((d) => ({day: parseInt(d.day, 10), port: d.type === 'CRUISING' ? 'At sea' : titleCase(d.port), type: d.type}));
}

// Cheapest fare per stateroom class. Returns {soldOut, classes: [{name, price}]}.
// `price` is the total for the whole party (Royal's invoice total), or null
// when every cabin of that class is sold out.
function parseCabinPrices(text) {
  const rooms = extractJsonArray(String(text || ''), 'rooms');
  if (rooms === null) {
    // Not "sold out": the page didn't hold the data we know how to read.
    throw new RoyalError('Royal Caribbean sent cabin fares in a form this app does not understand.');
  }
  const first = rooms.find((r) => r && typeof r === 'object');
  const types = (((first || {}).options) || {}).stateroomTypes || [];
  const classes = [];
  for (const t of types) {
    if (!t || typeof t !== 'object') {
      continue;
    }
    let cheapest = null;
    for (const sub of t.stateroomSubtypes || []) {
      const total = parseMoney((((sub || {}).pricing || {}).invoice || {}).total);
      if (total !== null && (cheapest === null || total < cheapest)) {
        cheapest = total;
      }
    }
    classes.push({name: titleCase(t.name) || 'Cabin', price: cheapest});
  }
  return {soldOut: classes.every((c) => c.price === null), classes};
}

// RoyalCatalog.priceText's sales units.
const UNITS = {perDay: 'day', perNight: 'night', perSeat: 'guest', perPackage: 'package'};

// One page of the Cruise Planner list (RoyalCatalog.parsePage): its items,
// whether more follow, and an error when Royal listed no products. A product
// without an id, type id or title can't be watched, so it is left out.
function parsePage(json, group) {
  const products = ((((json || {}).data) || {}).products) || {};
  const list = products.commerceProducts;
  if (!Array.isArray(list)) {
    return {items: [], hasNext: false, error: ERR_NO_PRODUCTS};
  }
  const items = [];
  for (const p of list) {
    const id = String((p && p.id) || '').trim();
    const prefix = String(((p && p.type) || {}).id || '').trim();
    const title = clean(p && p.title);
    if (!id || !prefix || !title) {
      continue;
    }
    const ps = (Array.isArray(p.price) ? p.price[0] : p.price) || {};
    // The advertised (promotional) price, then the base price, then the
    // shipboard price, as CheckRoyalCaribbeanPrice reads them.
    const price = parseMoney(ps.formattedPromotionalPrice) ??
      parseMoney(ps.formattedBasePrice) ?? parseMoney(ps.shipboardPrice);
    const unit = UNITS[((ps.salesUnit) || {}).code] || '';
    items.push({id, prefix, title, price, unit, group: group || ''});
  }
  return {items, hasNext: !!((products.pageInfo || {}).hasNextPage)};
}

// The booking a signed-in guest's prices are asked for (RoyalClient.fetchCatalog).
function pickBooking(json, shipCode, date8) {
  const bookings = ((((json || {}).payload) || {}).profileBookings) || [];
  const match = bookings.filter((b) => b && b.shipCode === shipCode && date8Of(b.sailDate || '') === date8 &&
    b.passengerId && b.bookingId);
  if (!match.length) {
    return null;
  }
  return {passengerId: String(match[0].passengerId), reservationId: String(match[0].bookingId)};
}

// ------------------------------------------------------------ booking links

function cabinBookingUrl(w) {
  const q = new URLSearchParams({
    packageCode: w.packageCode,
    sailDate: w.sailDate,
    country: 'USA',
    selectedCurrencyCode: w.currency || 'USD',
    shipCode: w.shipCode,
    r0a: String(w.adults),
    r0c: String(w.children)
  });
  return `${WEB}/room-selection/type-and-subtype?${q}`;
}

// The item's Cruise Planner page (`/category/<type id>/product/<id>`, the link
// the Android app reads). Royal asks you to sign in to see it.
function plannerUrl(w) {
  const prefix = w.prefix || `pt_${w.category}`;
  return `${WEB}/account/cruise-planner/category/${encodeURIComponent(prefix)}/product/` +
    `${encodeURIComponent(w.productId)}?shipCode=${encodeURIComponent(w.shipCode)}&sailDate=${date8Of(w.sailDate)}`;
}

// ------------------------------------------------------------ client

// RoyalCatalog.kt's query, word for word.
const PRODUCTS_QUERY = `query WebProductsByCategory($category: String!, $passengerId: String, $shipCode: ShipCodeScalar!, $sailDate: LocalDateScalar!, $reservationId: String, $pageSize: Long, $currentPage: Long, $sorting: Sorting, $filter: FilterInput, $currencyCode: String!) {
  products(category: $category guestTypes: [ADULT] passengerId: $passengerId shipCode: $shipCode sailDate: $sailDate reservationId: $reservationId pageSize: $pageSize currentPage: $currentPage sorting: $sorting filter: $filter currencyIso: $currencyCode) {
    ... on CommerceProductResultSuccess { __typename commerceProducts { id baseId title type { id name }
      price { currency promotionalPrice shipboardPrice formattedBasePrice formattedPromotionalPrice formattedDailyPrice salesUnit { code name label } } }
      pageInfo { totalResults totalPages hasNextPage } }
    ... on CommerceProductExceptions { exceptions { ... on InvalidCategoryException { exceptionType message code title } } }
  } }`;

// http(url, {method, headers, body}) -> Promise<{status, text}>
// `log(line)` gets one line per request (./log describeRequest: no tokens,
// headers or bodies) and per Royal complaint.
function createClient({http, gapMs = 1200, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), log = () => {}}) {
  let last = 0;
  let chain = Promise.resolve();
  let cruiseBusy = false;

  // Requests run strictly one after another, at least `gapMs` apart.
  function request(url, opts) {
    const run = chain.then(async () => {
      const wait = last + gapMs - Date.now();
      if (wait > 0) {
        await sleep(wait);
      }
      const started = Date.now();
      try {
        const res = await http(url, opts);
        log(`royal  ${describeRequest(url, opts)} -> ${res.status} in ${Date.now() - started} ms`);
        return res;
      } catch (e) {
        log(`royal  ${describeRequest(url, opts)} -> no answer (${(e && e.message) || e}) in ${Date.now() - started} ms`);
        throw e;
      } finally {
        last = Date.now();
      }
    });
    chain = run.catch(() => {});
    return run;
  }

  // The shared client's sign-in uses XMLHttpRequest; give it one that goes
  // through the same queue.
  const Xhr = makeXhr(request);

  // GETs and catalog reads: up to 3 tries for network trouble and 5xx, never
  // for 4xx (cruise_sync.py's rule, as in the Android client).
  async function call(url, opts) {
    let lastErr = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt) {
        await sleep(2000 * attempt);
      }
      let res;
      try {
        res = await request(url, opts);
      } catch (e) {
        lastErr = new RoyalError('Could not reach Royal Caribbean. Check your internet connection.');
        continue;
      }
      if (res.status === 401) {
        const err = new RoyalError('Your Royal sign-in ran out. The next check signs in again.');
        err.signInExpired = true;
        throw err;
      }
      if (res.status === 403) {
        throw new RoyalError('Royal Caribbean refused the request (403). Try again later.');
      }
      if (res.status >= 400 && res.status < 500) {
        throw new RoyalError(`Royal Caribbean returned error ${res.status}.`);
      }
      if (res.status >= 500) {
        lastErr = new RoyalError(`Royal Caribbean's server had a problem (${res.status}). Try again later.`);
        continue;
      }
      return res.text;
    }
    throw lastErr;
  }

  function parse(text) {
    try {
      return JSON.parse(text);
    } catch (e) {
      throw new RoyalError('The reply from Royal Caribbean was not valid data.');
    }
  }

  async function getJson(url, auth) {
    return parse(await call(url, {method: 'GET', headers: {AppKey: APPKEY, Accept: 'application/json', ...(auth || {})}}));
  }

  async function graphql(body, auth) {
    return parse(await call(GRAPHQL, {
      method: 'POST',
      headers: {AppKey: APPKEY, Accept: 'application/json', 'Content-Type': 'application/json', ...(auth || {})},
      body: JSON.stringify(body)
    }));
  }

  return {
    async ships() {
      return parseShips(await getJson(`${API}/en/royal/web/v2/ships`));
    },

    async sailings(shipCode, today) {
      return parseSailings(await getJson(`${API}/en/royal/web/v3/ships/${encodeURIComponent(shipCode)}/voyages`), today);
    },

    async ports(shipCode, sailDate) {
      return parsePorts(await getJson(`${API}/en/royal/web/v3/ships/${encodeURIComponent(shipCode)}/sailDate/${date8Of(sailDate)}`));
    },

    // {shipCode, sailDate (YYYY-MM-DD), packageCode, adults, children, currency}
    async cabins(q) {
      const params = new URLSearchParams({
        packageCode: q.packageCode,
        sailDate: q.sailDate,
        country: 'USA',
        selectedCurrencyCode: q.currency || 'USD',
        shipCode: q.shipCode,
        cabinClassType: 'INTERIOR',  // Royal still returns every class
        roomIndex: '0',
        r0a: String(q.adults),
        r0c: String(q.children),
        r0b: 'n', r0r: 'n', r0s: 'n', r0q: 'n', r0t: 'n',
        r0d: 'INTERIOR',
        r0D: 'y',
        rgVisited: 'true',
        r0C: 'y'
      });
      const text = await call(`${WEB}/room-selection/type-and-subtype?${params}`, {
        method: 'GET',
        headers: {Accept: 'text/x-component', 'Accept-Language': 'en-US,en;q=0.9', RSC: '1'}
      });
      return parseCabinPrices(text);
    },

    // The cruise data bundle for the watch and the phone apps (docs/DATA_FORMAT.md):
    // itinerary and activity schedule, plus, with `auth` (a sign-in from
    // signIn), the signed-in booking (`mine`). It is the shared client's own
    // download (src/pkjs/royal.js), the same one the phone's Download runs, so
    // the bundle is the one the old sync tool (tools/cruise-sync) wrote.
    // Resolves {bundle, summary, mineError, mineSummary}; `mineError` is set
    // when the sailing downloaded but the booking details did not.
    cruiseData(ship, sailDate, auth) {
      if (cruiseBusy) {
        return Promise.reject(new RoyalError('A cruise data download is already running.'));
      }
      cruiseBusy = true;
      const before = global.XMLHttpRequest;
      global.XMLHttpRequest = Xhr;  // the shared client's later pages need it too
      const done = () => {
        global.XMLHttpRequest = before;
        cruiseBusy = false;
      };
      const noTool = (text) => String(text).replace(/ ?(Try the backup tool|Use the Windows sync tool instead)\./, '.');
      return new Promise((resolve, reject) => {
        pk.download({code: ship.code, name: ship.name}, sailDate, (err, bundle) => {
          if (err) {
            done();
            reject(new RoyalError(noTool(err)));
            return;
          }
          const result = (mineError, mine) => {
            done();
            if (mine) {
              bundle.mine = mine;
            }
            resolve({
              bundle,
              summary: pk.scheduleSummary(bundle.schedule),
              mineError: mineError ? noTool(mineError) : '',
              mineSummary: mine ? pk.mineSummary(mine) : ''
            });
          };
          if (!auth) {
            result('', null);
            return;
          }
          pk.fetchMine(auth.headers, ship.code, date8Of(sailDate), bundle.schedule,
            (err2, mine) => (err2 ? result(String(err2), null) : result('', mine)));
        });
      });
    },

    // Signs in with the shared client (src/pkjs/royal.js login): one request,
    // never retried. Resolves {headers, accountId, expiresAtMs}.
    signIn(email, password) {
      return new Promise((resolve, reject) => {
        const before = global.XMLHttpRequest;
        global.XMLHttpRequest = Xhr;
        try {
          pk.login(email, password, (err, headers) => {
            if (err) {
              const e = new RoyalError(err);
              e.rejected = /didn't accept that email and password/.test(err);
              reject(e);
              return;
            }
            resolve({headers, accountId: headers['account-id'], expiresAtMs: expiresAtMs(headers['Access-Token'])});
          });
        } finally {
          global.XMLHttpRequest = before;
        }
      });
    },

    // The signed-in guest's booking on this sailing: {passengerId, reservationId},
    // or null when the account has none there.
    async booking(auth, shipCode, sailDate) {
      const account = encodeURIComponent(auth.accountId);
      let json;
      try {
        json = await getJson(`${API}/v1/profileBookings/enriched/${account}?brand=R&includeCheckin=true`, auth.headers);
      } catch (e) {
        // Royal's edge turned the enriched list away (403) on 2026-12-10; the plain list still has the ids.
        if (!/\(403\)/.test(String(e && e.message))) {
          throw e;
        }
        json = await getJson(`${API}/v1/profileBookings/${account}?brand=R`, auth.headers);
      }
      return pickBooking(json, shipCode, date8Of(sailDate));
    },

    // Every product in a category (one day only for shore excursions), as
    // listed publicly, or for `guest` ({auth, passengerId, reservationId}): the
    // prices that guest sees in the Cruise Planner.
    async products(shipCode, sailDate, category, {currency = 'USD', dayNumber = null, guest = null} = {}) {
      const group = (CATEGORIES.find((c) => c.id === category) || {}).name || category;
      const pageSize = guest ? PAGE_SIZE_GUEST : PAGE_SIZE_PUBLIC;
      const filter = {includeVariantProducts: false};
      if (dayNumber) {
        filter.dayNumber = [Number(dayNumber)];
      }
      const all = [];
      const seen = new Set();
      for (let page = 0; page < MAX_PAGES * (guest ? 1 : 2); page++) {
        const json = await graphql({
          operationName: 'WebProductsByCategory',
          query: PRODUCTS_QUERY,
          variables: {
            category,
            passengerId: guest ? guest.passengerId : '',
            reservationId: guest ? guest.reservationId : '000000',
            shipCode,
            sailDate: isoDate(date8Of(sailDate)),
            pageSize,
            currentPage: page,
            sorting: {sortKey: 'RANK', sortKeyOrder: 'ASCENDING'},
            currencyCode: currency,
            filter
          }
        }, guest ? guest.auth.headers : null);
        const parsed = parsePage(json, group);
        if (parsed.error) {
          const ex = ((((json || {}).data || {}).products || {}).exceptions) || ((json || {}).errors) || [];
          const what = (Array.isArray(ex) ? ex : [ex]).map((x) => [x && (x.exceptionType || x.code), x && x.message]
            .filter(Boolean).join(': ')).filter(Boolean).join('; ').slice(0, 300);
          log(`royal  no products: category=${category}${dayNumber ? ` day=${dayNumber}` : ''} page=${page}` +
            `${what ? ` (Royal said: ${what})` : ''}`);
          if (page === 0) {
            throw new RoyalError(parsed.error);
          }
          break;
        }
        let fresh = 0;
        for (const it of parsed.items) {
          if (!seen.has(it.id)) {
            seen.add(it.id);
            all.push(it);
            fresh++;
          }
        }
        // A page of repeats means the list stopped paging; don't keep asking.
        if (!fresh || !parsed.hasNext) {
          break;
        }
      }
      return all;
    }
  };
}

// The bundle as text for a file or the clipboard: compact and ASCII-only, as
// cruise_sync.py wrote it (json.dumps with separators and ensure_ascii).
function bundleText(bundle) {
  return JSON.stringify(bundle).replace(/[\u007f-\uffff]/g,
    (c) => '\\u' + ('0000' + c.charCodeAt(0).toString(16)).slice(-4));
}

// 'cruise-watch-HM-20270306.json', the sync tool's file name.
function bundleFileName(shipCode, sailDate) {
  return `cruise-watch-${shipCode}-${date8Of(sailDate)}.json`;
}

module.exports = {
  bundleText, bundleFileName,
  API, WEB, APPKEY, CATEGORIES, RoyalError, ERR_NO_BOOKING, categoryOfType,
  clean, titleCase, isoDate, date8Of, parseMoney, extractJsonArray, expiresAtMs,
  parseShips, parseSailings, parsePorts, parseCabinPrices, parsePage, pickBooking,
  cabinBookingUrl, plannerUrl, PRODUCTS_QUERY,
  createClient
};
