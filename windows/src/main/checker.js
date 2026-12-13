'use strict';
// Runs price checks for a list of watches and decides when to alert.
//
// The alert rules are Royal Pebble's price watch rules (the Android app's
// android/royal/.../alerts/PriceWatch.kt), so a watch behaves the same here:
// - Any drop (the default): any price below the price when the watch was set.
// - % below: at least that many percent below the price when it was set.
// - Below my price: below a price you type.
// The price when the watch was set is the one shown when you add it, or the
// first check's. A further drop alerts again; a price back above the trigger
// is forgotten. A muted watch never alerts; unmuting lets it alert again at
// its current price.
//
// Watches that share a lookup share one request: all the cabin watches for one
// sailing and party size use one fare lookup, and all the onboard watches in
// one Cruise Planner category (and day, for shore excursions) use one read.

const HISTORY_LIMIT = 60;
const RULES = ['any', 'percent', 'below'];

function round2(v) {
  return Math.round(v * 100) / 100;
}

function ruleOf(w) {
  return RULES.includes(w.rule) ? w.rule : 'any';
}

function baselineOf(w) {
  return typeof w.baseline === 'number' && w.baseline > 0 ? w.baseline : null;
}

// The price at or below which the watch alerts, or null while it waits for a
// starting price (PriceWatch.triggerPrice).
function triggerPrice(w) {
  const base = baselineOf(w);
  switch (ruleOf(w)) {
    case 'percent':
      return base === null ? null : round2(base * (1 - (Number(w.percent) || 0) / 100));
    case 'below':
      return Number(w.target) > 0 ? Number(w.target) : null;
    default:
      return base;
  }
}

// PriceWatch.isHit: "% below" counts the exact price; the others need a price
// strictly below the trigger.
function isHit(w, price) {
  const t = triggerPrice(w);
  if (t === null) {
    return false;
  }
  return ruleOf(w) === 'percent' ? price <= t + 0.004 : price < t - 0.004;
}

// PriceWatch.ruleText.
function ruleText(w, fmt) {
  const base = baselineOf(w);
  switch (ruleOf(w)) {
    case 'percent': {
      const p = String(Number(w.percent) || 0);
      const t = triggerPrice(w);
      return t === null ? `${p}% below the starting price (set by the next check)`
        : `${p}% below ${fmt(base)} (${fmt(t)} or less)`;
    }
    case 'below':
      return `Below ${fmt(Number(w.target) || 0)}`;
    default:
      return base === null ? 'Any drop (starting price set by the next check)' : `Any drop below ${fmt(base)}`;
  }
}

function cabinKey(w, currency) {
  return ['cabin', w.shipCode, w.sailDate, w.packageCode, w.adults, w.children, currency].join('|');
}

function itemKey(w, currency) {
  return ['item', w.shipCode, w.sailDate, w.category, w.dayNumber || '', currency, w.account ? 'account' : 'public'].join('|');
}

function normalizeName(s) {
  return String(s || '').toLowerCase().replace(/[^a-z]/g, '');
}

// -> Map(watchId -> {status, price, message})
//    status: 'ok' | 'soldout' | 'missing' | 'error'
// Each watch is checked in the currency it was created in, so a later change of
// the currency setting never compares a price with one in another currency.
// Onboard watches set while signed in (`account`) are checked as that guest:
// `guestFor(watch)` resolves {auth, passengerId, reservationId} or throws.
async function lookUp(client, watches, {currency: fallback = 'USD', onProgress, guestFor} = {}) {
  const groups = new Map();
  for (const w of watches) {
    const cur = w.currency || fallback;
    const key = w.type === 'cabin' ? cabinKey(w, cur) : itemKey(w, cur);
    if (!groups.has(key)) {
      groups.set(key, []);
    }
    groups.get(key).push(w);
  }

  const results = new Map();
  let done = 0;
  for (const members of groups.values()) {
    const first = members[0];
    const currency = first.currency || fallback;
    try {
      if (first.type === 'cabin') {
        const fares = await client.cabins({...first, currency});
        for (const w of members) {
          const cls = fares.classes.find((c) => normalizeName(c.name) === normalizeName(w.cabinClass));
          if (!cls) {
            results.set(w.id, fares.soldOut
              ? {status: 'soldout', price: null, message: 'This sailing is sold out.'}
              : {status: 'missing', price: null, message: `Royal no longer lists ${w.cabinClass} cabins.`});
          } else if (cls.price === null) {
            results.set(w.id, {status: 'soldout', price: null, message: `${w.cabinClass} cabins are sold out.`});
          } else {
            results.set(w.id, {status: 'ok', price: cls.price, message: ''});
          }
        }
      } else {
        let guest = null;
        if (first.account) {
          if (!guestFor) {
            throw new Error('Sign in to your Royal account (Settings) to check your own price.');
          }
          guest = await guestFor(first);
        }
        const items = await client.products(first.shipCode, first.sailDate, first.category,
          {currency, dayNumber: first.dayNumber || null, guest});
        for (const w of members) {
          const it = items.find((p) => p.id === w.productId);
          if (!it) {
            results.set(w.id, {status: 'missing', price: null,
              message: 'Not for sale right now (sold out or no longer listed).'});
          } else if (it.price === null) {
            results.set(w.id, {status: 'missing', price: null, message: 'Royal shows no price for this right now.'});
          } else {
            results.set(w.id, {status: 'ok', price: it.price, message: ''});
          }
        }
      }
    } catch (e) {
      for (const w of members) {
        results.set(w.id, {status: 'error', price: null, message: e.message || String(e)});
      }
    }
    done += members.length;
    if (onProgress) {
      onProgress(done, watches.length);
    }
  }
  return results;
}

// Applies one result to a watch. Returns {watch, alert} where alert is null or
// {title, body}.
function applyResult(watch, result, now, formatMoney) {
  const w = {...watch, history: Array.isArray(watch.history) ? watch.history.slice() : []};
  w.lastChecked = now;
  w.lastStatus = result.status;
  w.lastMessage = result.message || '';
  let alert = null;

  if (result.status === 'ok') {
    const price = result.price;
    w.lastPrice = price;
    w.lowestPrice = (typeof w.lowestPrice === 'number' && w.lowestPrice <= price) ? w.lowestPrice : price;
    if (baselineOf(w) === null) {
      w.baseline = price;  // the starting price, from the first check
    }
    w.history.push({t: now, price});
    if (w.history.length > HISTORY_LIMIT) {
      w.history = w.history.slice(-HISTORY_LIMIT);
    }
    if (isHit(w, price)) {
      const further = typeof w.alertedPrice === 'number' ? price < w.alertedPrice - 0.004 : true;
      if (!w.muted && (!w.alerted || further)) {
        const unit = w.unit ? ` per ${w.unit}` : '';
        alert = {
          title: `Price drop: ${w.title}`,
          body: `Now ${formatMoney(price)}${unit}. Your watch: ${ruleText(w, formatMoney)}. ` +
            `${w.shipName}, ${w.sailDateLabel || w.sailDate}.`
        };
        w.alerted = true;
        w.alertedPrice = price;
      }
    } else {
      w.alerted = false;
      w.alertedPrice = null;
    }
  }
  return {watch: w, alert};
}

module.exports = {lookUp, applyResult, triggerPrice, isHit, ruleText, cabinKey, itemKey, normalizeName, HISTORY_LIMIT, RULES};
