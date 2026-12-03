'use strict';
// Saves watches and settings as one JSON file in the Windows user's own app
// data folder (%APPDATA%\Royal Pebble Price Watch\price-watch.json), so each
// person who signs in to the PC has their own list.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DEFAULT_SETTINGS = {
  intervalHours: 6,        // 0 = only when you press Check
  currency: 'USD',
  notifications: true,
  runInBackground: true,   // closing the window keeps checking from the tray
  openAtLogin: false,
  autoUpdate: true         // look for a newer version once a day and download it
};

const INTERVALS = [0, 1, 3, 6, 12, 24];
const CURRENCIES = ['USD', 'CAD', 'GBP', 'EUR', 'AUD'];

function emptyData() {
  return {format: 'royal-pebble-price-watch', v: 1, settings: {...DEFAULT_SETTINGS}, watches: [], lastRun: null};
}

// Takes the valid values from `s` on top of `base`; anything invalid is ignored.
function sanitizeSettings(s, base = DEFAULT_SETTINGS) {
  const out = {...DEFAULT_SETTINGS, ...base};
  const src = s || {};
  if (INTERVALS.includes(Number(src.intervalHours))) {
    out.intervalHours = Number(src.intervalHours);
  }
  if (CURRENCIES.includes(src.currency)) {
    out.currency = src.currency;
  }
  for (const k of ['notifications', 'runInBackground', 'openAtLogin', 'autoUpdate']) {
    if (typeof src[k] === 'boolean') {
      out[k] = src[k];
    }
  }
  return out;
}

const WATCH_FIELDS = {
  common: ['type', 'title', 'shipCode', 'shipName', 'sailDate', 'sailDateLabel', 'nights', 'currency'],
  cabin: ['packageCode', 'cabinClass', 'adults', 'children'],
  item: ['category', 'categoryName', 'prefix', 'productId', 'unit', 'dayNumber', 'dayLabel']
};

const RULES = ['any', 'percent', 'below'];

// The Cruise Planner type id says which list an item is read from. Version
// 0.1.0 could save an item under the category chip that was selected when
// another list's prices arrived (a shore excursion filed under Drinks), and
// its checks then asked the wrong list. Put such a watch back in its own.
const CATEGORY_OF_TYPE = {pt_beverage: ['beverage', 'Drinks'], pt_internet: ['internet', 'Internet'],
  pt_dining: ['dining', 'Dining'], pt_onboardActivities: ['activities', 'Activities'], pt_activities: ['activities', 'Activities'],
  pt_spa: ['spa', 'Spa'], pt_shoreX: ['shorex', 'Shore excursions']};

function repairCategory(w) {
  if (!w || w.type !== 'item') {
    return false;
  }
  const own = CATEGORY_OF_TYPE[w.prefix];
  if (!own || own[0] === w.category) {
    return false;
  }
  w.category = own[0];
  w.categoryName = own[1];
  if (own[0] !== 'shorex') {
    w.dayNumber = null;
    w.dayLabel = '';
  }
  return true;
}

function money(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

// The alert rule (Royal Pebble's PriceWatch rules: Any drop, % below, Below my
// price) from what the page sent, onto `w`. Throws on a value that can't work.
function applyRule(w, src) {
  const rule = RULES.includes(src.rule) ? src.rule : (w.rule || 'any');
  if (rule === 'percent') {
    const p = Number(src.percent !== undefined ? src.percent : w.percent);
    if (!Number.isFinite(p) || p < 1 || p > 90) {
      throw new Error('Enter a percent from 1 to 90.');
    }
    w.percent = Math.round(p * 10) / 10;
  } else if (rule === 'below') {
    const t = money(src.target !== undefined ? src.target : w.target);
    if (t === null) {
      throw new Error('Enter your price, above zero.');
    }
    w.target = t;
  }
  w.rule = rule;
}

// Builds a new watch from what the page sent, keeping only known fields.
function newWatch(input, now) {
  const src = input || {};
  if (src.type !== 'cabin' && src.type !== 'item') {
    throw new Error('Unknown watch type.');
  }
  const w = {id: crypto.randomUUID(), created: now};
  for (const k of WATCH_FIELDS.common.concat(WATCH_FIELDS[src.type])) {
    if (src[k] !== undefined) {
      w[k] = src[k];
    }
  }
  applyRule(w, src);
  // The price when the watch was set: typed in, else today's price; with
  // neither, the next check sets it.
  const base = money(src.baseline) ?? money(src.currentPrice);
  if (base !== null) {
    w.baseline = base;
  }
  w.account = src.type === 'item' && src.account === true;
  repairCategory(w);
  w.muted = false;
  if (!w.shipCode || !/^\d{4}-\d{2}-\d{2}$/.test(String(w.sailDate || ''))) {
    throw new Error('A watch needs a ship and a sail date.');
  }
  if (w.type === 'cabin') {
    w.adults = Math.min(Math.max(parseInt(w.adults, 10) || 2, 1), 8);
    w.children = Math.min(Math.max(parseInt(w.children, 10) || 0, 0), 8);
    if (!w.packageCode || !w.cabinClass) {
      throw new Error('A cabin watch needs a sailing and a cabin class.');
    }
  } else if (!w.category || !w.productId) {
    throw new Error('An onboard watch needs a category and an item.');
  }
  if (typeof src.currentPrice === 'number' && src.currentPrice > 0) {
    w.lastPrice = src.currentPrice;
    w.lowestPrice = src.currentPrice;
    w.lastChecked = now;
    w.lastStatus = 'ok';
    w.history = [{t: now, price: src.currentPrice}];
  } else {
    w.history = [];
  }
  return w;
}

function createStore(dir) {
  const file = path.join(dir, 'price-watch.json');
  let data = emptyData();
  let repairedTitles = [];

  function load() {
    try {
      const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (raw && raw.format === 'royal-pebble-price-watch') {
        data = {
          ...emptyData(),
          settings: sanitizeSettings(raw.settings),
          watches: Array.isArray(raw.watches) ? raw.watches.filter((w) => w && w.id) : [],
          lastRun: raw.lastRun || null
        };
        const repaired = data.watches.filter(repairCategory);
        if (repaired.length) {
          repairedTitles = repaired.map((w) => w.title);
          save();
        }
      }
    } catch (e) {
      if (e.code !== 'ENOENT') {
        // Keep a copy of a damaged file instead of silently losing it.
        try {
          fs.copyFileSync(file, file + '.damaged-' + Date.now());
        } catch (e2) { /* nothing more to do */ }
      }
      data = emptyData();
    }
    return data;
  }

  function save() {
    fs.mkdirSync(dir, {recursive: true});
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tmp, file);
  }

  return {
    file,
    load,
    // Titles of watches moved back to their own category by the last load.
    repaired: () => repairedTitles,
    get: () => data,
    setSettings(s) {
      data.settings = sanitizeSettings(s, data.settings);
      save();
      return data.settings;
    },
    addWatch(input, now) {
      const w = newWatch(input, now);
      data.watches.push(w);
      save();
      return w;
    },
    updateWatch(id, changes) {
      const w = data.watches.find((x) => x.id === id);
      if (!w) {
        throw new Error('That watch no longer exists.');
      }
      const c = changes || {};
      if (c.rule !== undefined || c.percent !== undefined || c.target !== undefined || c.baseline !== undefined) {
        const next = {...w};
        applyRule(next, c);
        if (c.baseline !== undefined) {
          const b = money(c.baseline);
          if (b === null) {
            throw new Error('Enter the starting price, above zero.');
          }
          next.baseline = b;
        }
        Object.assign(w, next);
        // Re-evaluate on the next check against the new rule.
        w.alerted = false;
        w.alertedPrice = null;
      }
      if (typeof c.muted === 'boolean' && c.muted !== !!w.muted) {
        w.muted = c.muted;
        // Unmuted: it alerts again at its current price (as in the Android app).
        w.alerted = false;
        w.alertedPrice = null;
      }
      save();
      return w;
    },
    deleteWatch(id) {
      data.watches = data.watches.filter((x) => x.id !== id);
      save();
    },
    replaceWatches(list, lastRun) {
      const byId = new Map(list.map((w) => [w.id, w]));
      // Keep watches added or deleted while a check was running.
      data.watches = data.watches.map((w) => byId.get(w.id) || w);
      if (lastRun) {
        data.lastRun = lastRun;
      }
      save();
    }
  };
}

module.exports = {createStore, newWatch, sanitizeSettings, repairCategory, DEFAULT_SETTINGS, INTERVALS, CURRENCIES, RULES};
