// Royal Pebble Price Watch: the window. Everything that touches the network or
// disk goes through window.pw (see src/main/preload.js).

import '@material/web/button/filled-button.js';
import '@material/web/button/filled-tonal-button.js';
import '@material/web/button/outlined-button.js';
import '@material/web/button/text-button.js';
import '@material/web/iconbutton/icon-button.js';
import '@material/web/icon/icon.js';
import '@material/web/select/outlined-select.js';
import '@material/web/select/select-option.js';
import '@material/web/textfield/outlined-text-field.js';
import '@material/web/dialog/dialog.js';
import '@material/web/tabs/tabs.js';
import '@material/web/tabs/primary-tab.js';
import '@material/web/chips/chip-set.js';
import '@material/web/chips/filter-chip.js';
import '@material/web/progress/circular-progress.js';
import '@material/web/progress/linear-progress.js';
import '@material/web/switch/switch.js';
import '@material/web/elevation/elevation.js';
import '@material/web/radio/radio.js';
import '@material/web/checkbox/checkbox.js';
import {argbFromHex, hexFromArgb, Hct, MaterialDynamicColors, SchemeTonalSpot, TonalPalette} from '@material/material-color-utilities';
// Royal Pebble's price watch rules, shared with the main process.
import {isHit, ruleText, triggerPrice} from '../main/checker.js';

const pw = window.pw;
// Royal Pebble's palette (the settings page and the Android app's RoyalTheme.kt: primary #006A6A).
const SEED = '#006a6a';
const GOOD = '#2e7d32';

// ------------------------------------------------------------ theme

const COLOR_KEYS = ['primary', 'onPrimary', 'primaryContainer', 'onPrimaryContainer', 'secondary', 'onSecondary',
  'secondaryContainer', 'onSecondaryContainer', 'tertiary', 'onTertiary', 'tertiaryContainer', 'onTertiaryContainer',
  'error', 'onError', 'errorContainer', 'onErrorContainer', 'background', 'onBackground', 'surface', 'onSurface',
  'surfaceVariant', 'onSurfaceVariant', 'surfaceDim', 'surfaceBright', 'surfaceContainerLowest', 'surfaceContainerLow',
  'surfaceContainer', 'surfaceContainerHigh', 'surfaceContainerHighest', 'outline', 'outlineVariant', 'shadow', 'scrim',
  'inverseSurface', 'inverseOnSurface', 'inversePrimary', 'surfaceTint'];

function applyTheme() {
  const dark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  const scheme = new SchemeTonalSpot(Hct.fromInt(argbFromHex(SEED)), dark, 0);
  const style = document.body.style;
  for (const key of COLOR_KEYS) {
    const name = '--md-sys-color-' + key.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());
    style.setProperty(name, hexFromArgb(MaterialDynamicColors[key].getArgb(scheme)));
  }
  const good = TonalPalette.fromInt(argbFromHex(GOOD));
  style.setProperty('--good-container', hexFromArgb(good.tone(dark ? 30 : 90)));
  style.setProperty('--on-good-container', hexFromArgb(good.tone(dark ? 90 : 10)));
}

// ------------------------------------------------------------ small helpers

// h('div', {class: 'x', onclick: fn}, child, 'text', ...)
function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) {
      continue;
    }
    if (k.startsWith('on') && typeof v === 'function') {
      el.addEventListener(k.slice(2), v);
    } else if (k === 'class') {
      el.className = v;
    } else if (k === 'props') {
      Object.assign(el, v);
    } else {
      el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) {
      continue;
    }
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

const icon = (name, slot) => h('md-icon', slot ? {slot} : {}, name);

function money(n, currency) {
  return new Intl.NumberFormat('en-US', {style: 'currency', currency: currency || app.state.settings.currency || 'USD'}).format(n);
}

function dateLabel(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', {weekday: 'short', month: 'short', day: 'numeric', year: 'numeric'});
}

function timeAgo(iso) {
  if (!iso) {
    return 'never';
  }
  const mins = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (mins < 1) {
    return 'just now';
  }
  if (mins < 60) {
    return `${mins} min ago`;
  }
  const d = new Date(iso);
  const sameDay = d.toDateString() === new Date().toDateString();
  return (sameDay ? 'today ' : d.toLocaleDateString('en-US', {month: 'short', day: 'numeric'}) + ', ') +
    d.toLocaleTimeString('en-US', {hour: 'numeric', minute: '2-digit'});
}

function unitLabel(unit) {
  return unit ? ` per ${unit}` : '';
}

let snackTimer = null;
function snack(text) {
  const el = document.getElementById('snackbar');
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(snackTimer);
  snackTimer = setTimeout(() => el.classList.remove('show'), 4000);
}

function loading(text) {
  return h('div', {class: 'loading'}, h('md-circular-progress', {indeterminate: true}), text);
}

function errorBox(message, retry) {
  return h('div', {class: 'error-box'}, icon('error'),
    h('div', {style: 'flex:1'}, message),
    retry ? h('md-text-button', {onclick: retry}, 'Try again') : null);
}

// ------------------------------------------------------------ app state

const app = {
  state: {settings: {currency: 'USD', intervalHours: 6}, watches: [], lastRun: null, checking: false},
  view: 'watches',
  login: {email: '', password: '', remember: false},
  find: {ships: null, shipCode: '', sailings: null, filter: '', sailing: null, tab: 'cabins',
    adults: 2, children: 0, cabins: null, categories: null, category: '', ports: null, day: 1, products: null}
};

function setView(view) {
  app.view = view;
  for (const b of document.querySelectorAll('.rail-item')) {
    if (b.dataset.view === view) {
      b.setAttribute('aria-current', 'page');
    } else {
      b.removeAttribute('aria-current');
    }
  }
  render();
}

function render() {
  const root = document.getElementById('view');
  const keepScroll = root.parentElement.scrollTop;
  root.replaceChildren(app.view === 'watches' ? renderWatches() : app.view === 'find' ? renderFind() : renderSettings());
  root.parentElement.scrollTop = keepScroll;
  const bar = document.getElementById('progress');
  bar.hidden = !app.state.checking;
  if (!app.state.checking) {
    bar.indeterminate = true;  // the next check starts as "working..."
  }
}

// ------------------------------------------------------------ watches view

function statusChip(w) {
  if (w.lastStatus === 'error') {
    return h('span', {class: 'status bad', title: w.lastMessage || ''}, icon('cloud_off'), 'Couldn\'t check');
  }
  if (w.lastStatus === 'soldout') {
    return h('span', {class: 'status bad'}, icon('block'), 'Sold out');
  }
  if (w.lastStatus === 'missing') {
    return h('span', {class: 'status', title: w.lastMessage || ''}, icon('help'), 'Not for sale now');
  }
  if (typeof w.lastPrice !== 'number') {
    return h('span', {class: 'status'}, icon('schedule'), 'Not checked yet');
  }
  if (isHit(w, w.lastPrice)) {
    return h('span', {class: 'status good'}, icon(w.muted ? 'notifications_off' : 'trending_down'),
      w.muted ? 'Dropped (muted)' : 'Price dropped');
  }
  const t = triggerPrice(w);
  if (t === null) {
    return h('span', {class: 'status'}, icon('schedule'), 'Starting price set');
  }
  const gap = w.lastPrice - t;
  return h('span', {class: 'status'}, gap > 0.004 ? `${money(gap, w.currency)} to go` : 'Waiting for a drop');
}

function sparkline(history, target) {
  if (typeof target !== 'number') {
    target = null;
  }
  const pts = (history || []).filter((p) => typeof p.price === 'number').slice(-30);
  if (pts.length < 2) {
    return null;
  }
  const W = 140;
  const H = 32;
  const prices = pts.map((p) => p.price).concat(target === null ? [] : [target]);
  const lo = Math.min(...prices);
  const hi = Math.max(...prices);
  const span = hi - lo || 1;
  const y = (v) => (H - 3 - ((v - lo) / span) * (H - 6)).toFixed(1);
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${((i / (pts.length - 1)) * W).toFixed(1)},${y(p.price)}`).join(' ');
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('class', 'spark');
  svg.setAttribute('width', W);
  svg.setAttribute('height', H);
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('aria-label', 'Price history');
  const line = document.createElementNS(ns, 'line');
  line.setAttribute('x1', 0);
  line.setAttribute('x2', W);
  line.setAttribute('y1', y(target));
  line.setAttribute('y2', y(target));
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', d);
  if (target === null) {
    svg.append(path);
  } else {
    svg.append(line, path);
  }
  return svg;
}

function watchCard(w) {
  const isCabin = w.type === 'cabin';
  const party = isCabin
    ? `${w.adults} adult${w.adults === 1 ? '' : 's'}${w.children ? `, ${w.children} child${w.children === 1 ? '' : 'ren'}` : ''}`
    : '';
  const meta = isCabin
    ? `Cheapest ${w.cabinClass} for ${party}, total fare`
    : [w.categoryName, w.dayLabel].filter(Boolean).join(' · ');
  const priceBlock = typeof w.lastPrice === 'number'
    ? h('div', {class: 'price-big'}, money(w.lastPrice, w.currency), h('span', {class: 'price-unit'}, unitLabel(w.unit)))
    : h('div', {class: 'price-big'}, '-');
  const busy = app.state.checking;

  return h('article', {class: 'card'},
    h('md-elevation'),
    h('div', {class: `card-icon ${isCabin ? '' : 'item'}`}, icon(isCabin ? 'bed' : 'local_activity')),
    h('div', {},
      h('h3', {class: 'card-title'}, w.title),
      h('div', {class: 'card-sub'}, `${w.shipName} · ${w.sailDateLabel || w.sailDate}${w.nights ? ` · ${w.nights} nights` : ''}`),
      h('div', {class: 'card-meta'}, meta),
      w.type === 'item' ? h('div', {class: 'card-meta'}, w.account ? 'Your own price (signed in)' : 'Public price') : null,
      w.lastMessage && w.lastStatus !== 'ok' ? h('div', {class: 'card-meta'}, w.lastMessage) : null),
    h('div', {class: 'card-price'},
      priceBlock,
      h('div', {class: 'card-meta'}, ruleText(w, (n) => money(n, w.currency)),
        typeof w.lowestPrice === 'number' ? ` · Lowest seen ${money(w.lowestPrice, w.currency)}` : ''),
      statusChip(w),
      sparkline(w.history, triggerPrice(w))),
    h('div', {class: 'card-actions'},
      h('md-icon-button', {title: 'Check this price now', 'aria-label': 'Check this price now', disabled: busy,
        onclick: () => checkNow([w.id])}, icon('refresh')),
      h('md-icon-button', {title: 'Change when it alerts', 'aria-label': 'Change when it alerts',
        onclick: () => editRule(w)}, icon('edit')),
      h('md-icon-button', {title: w.muted ? 'Unmute alerts' : 'Mute alerts', 'aria-label': w.muted ? 'Unmute alerts' : 'Mute alerts',
        onclick: () => pw.updateWatch(w.id, {muted: !w.muted}).then(() => snack(w.muted ? 'Alerts back on.' : 'Muted. It won\'t notify you.'),
          (e) => snack(e.message))}, icon(w.muted ? 'notifications_off' : 'notifications')),
      h('md-icon-button', {title: 'Open on royalcaribbean.com', 'aria-label': 'Open on royalcaribbean.com',
        onclick: () => pw.openLink(w).catch((e) => snack(e.message))}, icon('open_in_new')),
      h('md-icon-button', {title: 'Delete watch', 'aria-label': 'Delete watch',
        onclick: () => deleteWatch(w)}, icon('delete')),
      h('span', {class: 'checked'}, `Checked ${timeAgo(w.lastChecked)}`)));
}

function nextCheckText() {
  const {settings, lastRun, watches} = app.state;
  if (!settings.intervalHours) {
    return 'Automatic checks are off.';
  }
  if (!watches.length) {
    return `Prices are checked every ${settings.intervalHours === 1 ? 'hour' : settings.intervalHours + ' hours'} while the app is running.`;
  }
  const last = lastRun ? `Last checked ${timeAgo(lastRun.at)}. ` : '';
  return `${last}Checks every ${settings.intervalHours === 1 ? 'hour' : settings.intervalHours + ' hours'} while the app is running.`;
}

function renderWatches() {
  const {watches, checking} = app.state;
  const below = watches.filter((w) => w.lastStatus === 'ok' && typeof w.lastPrice === 'number' && isHit(w, w.lastPrice)).length;
  const frag = h('div', {},
    h('div', {class: 'topbar'},
      h('div', {class: 'headline-block'},
        h('h1', {}, 'Price watches'),
        h('div', {class: 'sub'}, watches.length
          ? `${watches.length} watch${watches.length === 1 ? '' : 'es'}${below ? `, ${below} dropped` : ''}. ${nextCheckText()}`
          : nextCheckText())),
      watches.length ? h('md-filled-tonal-button', {disabled: checking, onclick: () => checkNow(null)},
        icon('refresh', 'icon'), checking ? 'Checking...' : 'Check all now') : null,
      h('md-filled-button', {onclick: () => setView('find')}, icon('add', 'icon'), 'Add a watch')));

  const u = app.state.update;
  if (u && u.state === 'ready') {
    frag.append(h('div', {class: 'banner'}, icon('system_update'),
      h('span', {}, `Version ${u.version} is downloaded.`),
      h('md-filled-tonal-button', {onclick: () => pw.installUpdate().catch((e) => snack(e.message))}, 'Restart and update')));
  }
  if (!watches.length) {
    frag.append(h('div', {class: 'empty'},
      icon('notifications_active'),
      h('h2', {}, 'No price watches yet'),
      h('p', {}, 'Pick a ship and sailing, then watch a cabin fare or an onboard package like a drink package, ' +
        'Wi-Fi, specialty dining or a shore excursion. You\'ll get a Windows notification when it drops to your price.'),
      h('md-filled-button', {onclick: () => setView('find')}, icon('travel_explore', 'icon'), 'Find a sailing')));
    return frag;
  }
  const sorted = watches.slice().sort((a, b) => (a.sailDate + a.title).localeCompare(b.sailDate + b.title));
  frag.append(h('div', {class: 'cards'}, sorted.map(watchCard)));
  frag.append(h('p', {class: 'note'}, 'Cabin fares are Royal\'s public fares for the cheapest available cabin in that class. ' +
    'Onboard packages show your own price when you added them signed in to your Royal account (Settings), ' +
    'and the public price otherwise.'));
  return frag;
}

async function checkNow(ids) {
  try {
    const r = await pw.checkNow(ids);
    if (r && r.started) {
      const parts = [`Checked ${r.checked} price${r.checked === 1 ? '' : 's'}`];
      if (r.alerts) {
        parts.push(`${r.alerts} dropped`);
      }
      if (r.failed) {
        parts.push(`${r.failed} couldn't be checked`);
      }
      snack(parts.join(', ') + '.');
    }
  } catch (e) {
    snack(e.message);
  }
}

async function deleteWatch(w) {
  const ok = await confirmDialog('Delete this watch?', `${w.title} on ${w.shipName}, ${w.sailDateLabel || w.sailDate}.`, 'Delete');
  if (ok) {
    await pw.deleteWatch(w.id);
    snack('Watch deleted.');
  }
}

async function editRule(w) {
  const rule = await ruleDialog({
    title: 'When should it alert?',
    itemTitle: w.title,
    itemSub: `${w.shipName} · ${w.sailDateLabel || w.sailDate}`,
    current: w.lastPrice,
    watch: w,
    unit: w.unit,
    currency: w.currency,
    confirm: 'Save'
  });
  if (rule !== null) {
    try {
      await pw.updateWatch(w.id, rule);
      snack('Saved.');
    } catch (e) {
      snack(e.message);
    }
  }
}

// ------------------------------------------------------------ dialogs

function openDialog({title, content, actions}) {
  const dialog = document.getElementById('dialog');
  document.getElementById('dialog-title').textContent = title;
  document.getElementById('dialog-form').replaceChildren(...content);
  document.getElementById('dialog-actions').replaceChildren(...actions);
  dialog.returnValue = '';
  return new Promise((resolve) => {
    const done = () => {
      dialog.removeEventListener('closed', done);
      resolve(dialog.returnValue);
    };
    dialog.addEventListener('closed', done);
    dialog.show();
  });
}

async function confirmDialog(title, text, confirmLabel) {
  const v = await openDialog({
    title,
    content: [h('p', {}, text)],
    actions: [
      h('md-text-button', {form: 'dialog-form', value: 'cancel'}, 'Cancel'),
      h('md-filled-button', {form: 'dialog-form', value: 'ok'}, confirmLabel)
    ]
  });
  return v === 'ok';
}

// The alert rule, as in Royal Pebble's Android app: Any drop (the default),
// % below, or Below my price. Resolves {rule, percent, target, baseline}, or
// null if cancelled.
async function ruleDialog({title, itemTitle, itemSub, current, watch, unit, currency, confirm}) {
  const w = watch || {};
  const cur = typeof current === 'number' ? current : null;
  const moneyField = (label, value, support) => {
    const f = h('md-outlined-text-field', {
      label, type: 'number', min: '0', step: '0.01', 'supporting-text': support,
      props: {value: value === null || value === undefined ? '' : String(value)}
    });
    if (currency && currency !== 'USD') {
      f.setAttribute('suffix-text', currency);
    } else {
      f.setAttribute('prefix-text', '$');
    }
    return f;
  };
  let rule = ['any', 'percent', 'below'].includes(w.rule) ? w.rule : 'any';
  const base = moneyField(`Starting price${unitLabel(unit)}`, typeof w.baseline === 'number' ? w.baseline : cur,
    cur !== null ? `Now ${money(cur, currency)}${unitLabel(unit)}. Drops are measured from this price.`
      : 'Drops are measured from this price. Leave it empty and the next check sets it.');
  const percent = h('md-outlined-text-field', {
    label: 'Percent below the starting price', type: 'number', min: '1', max: '90', step: '1', 'suffix-text': '%',
    props: {value: String(w.percent || 10)}
  });
  const target = moneyField(`My price${unitLabel(unit)}`, typeof w.target === 'number' ? w.target : cur,
    'You\'ll get a notification when it drops below this price.');
  const choice = (value, label, sub) => h('label', {class: 'radio-row'},
    h('md-radio', {name: 'rule', value, checked: value === rule, onchange: () => { rule = value; show(); }}),
    h('span', {}, h('span', {class: 'row-title'}, label), h('span', {class: 'row-sub'}, sub)));
  const show = () => {
    base.hidden = rule === 'below';
    percent.hidden = rule !== 'percent';
    target.hidden = rule !== 'below';
  };
  show();
  const content = [
    h('div', {class: 'dialog-item'}, h('div', {class: 'row-title'}, itemTitle), h('div', {class: 'row-sub'}, itemSub)),
    h('div', {class: 'radio-group', role: 'radiogroup'},
      choice('any', 'Any drop', 'Alert when the price goes below the starting price.'),
      choice('percent', '% below', 'Alert when it\'s at least this much below the starting price.'),
      choice('below', 'Below my price', 'Alert when it goes below a price you pick.')),
    base, percent, target
  ];
  for (;;) {
    const v = await openDialog({
      title,
      content,
      actions: [
        h('md-text-button', {form: 'dialog-form', value: 'cancel'}, 'Cancel'),
        h('md-filled-button', {form: 'dialog-form', value: 'ok'}, confirm)
      ]
    });
    if (v !== 'ok') {
      return null;
    }
    const out = {rule};
    let bad = null;
    if (rule === 'below') {
      const n = Number(target.value);
      if (!(n > 0)) {
        bad = [target, 'Enter your price, above zero.'];
      }
      out.target = Math.round(n * 100) / 100;
    } else {
      if (base.value !== '') {
        const b = Number(base.value);
        if (!(b > 0)) {
          bad = [base, 'Enter the starting price, above zero.'];
        }
        out.baseline = Math.round(b * 100) / 100;
      }
      if (rule === 'percent') {
        const p = Number(percent.value);
        if (!(p >= 1 && p <= 90)) {
          bad = [percent, 'Enter a percent from 1 to 90.'];
        }
        out.percent = p;
      }
    }
    if (!bad) {
      return out;
    }
    bad[0].error = true;
    bad[0].errorText = bad[1];
  }
}

// ------------------------------------------------------------ find view

async function loadShips() {
  const f = app.find;
  f.ships = 'loading';
  render();
  try {
    f.ships = await pw.ships();
  } catch (e) {
    f.ships = {error: e.message};
  }
  render();
}

async function pickShip(code) {
  const f = app.find;
  if (code === f.shipCode && f.sailings) {
    return;
  }
  f.shipCode = code;
  f.sailings = 'loading';
  f.sailing = null;
  render();
  try {
    f.sailings = await pw.sailings(code);
  } catch (e) {
    f.sailings = {error: e.message};
  }
  render();
}

function currentShip() {
  const f = app.find;
  return Array.isArray(f.ships) ? f.ships.find((s) => s.code === f.shipCode) : null;
}

function openSailing(s) {
  const f = app.find;
  productsLoad++;  // drop replies still on their way for the last sailing
  cabinsLoad++;
  f.sailing = s;
  f.tab = 'cabins';
  f.cabins = null;
  f.categories = null;
  f.category = '';
  f.ports = null;
  f.day = 1;
  f.products = null;
  f.cruise = null;
  cruiseLoad++;
  render();
  document.querySelector('.main').scrollTop = 0;
}

function renderFind() {
  const f = app.find;
  if (f.ships === null) {
    setTimeout(loadShips, 0);
  }
  if (f.sailing) {
    return renderSailing();
  }
  const frag = h('div', {},
    h('div', {class: 'topbar'}, h('div', {class: 'headline-block'},
      h('h1', {}, 'Find prices'),
      h('div', {class: 'sub'}, 'Choose a ship, then a sailing, to see cabin fares and onboard packages.'))));

  if (f.ships === 'loading' || f.ships === null) {
    frag.append(loading('Getting the list of ships...'));
    return frag;
  }
  if (f.ships.error) {
    frag.append(errorBox(f.ships.error, loadShips));
    return frag;
  }

  const select = h('md-outlined-select', {label: 'Ship', onchange: (e) => pickShip(e.target.value)},
    f.ships.map((s) => h('md-select-option', {value: s.code, selected: s.code === f.shipCode},
      h('div', {slot: 'headline'}, s.name))));
  const filter = h('md-outlined-text-field', {
    label: 'Filter sailings', placeholder: 'Port, month or year',
    props: {value: f.filter},
    oninput: (e) => { f.filter = e.target.value; renderSailingRows(); }
  }, icon('search', 'leading-icon'));
  frag.append(h('div', {class: 'pickers'}, select, Array.isArray(f.sailings) ? filter : null));
  frag.append(h('div', {id: 'sailing-rows'}));
  setTimeout(renderSailingRows, 0);
  return frag;
}

function renderSailingRows() {
  const f = app.find;
  const box = document.getElementById('sailing-rows');
  if (!box) {
    return;
  }
  if (!f.shipCode) {
    box.replaceChildren(h('p', {class: 'hint'}, 'Pick a ship to see its upcoming sailings.'));
    return;
  }
  if (f.sailings === 'loading') {
    box.replaceChildren(loading('Getting sailings...'));
    return;
  }
  if (f.sailings && f.sailings.error) {
    box.replaceChildren(errorBox(f.sailings.error, () => { f.sailings = null; pickShip(f.shipCode); }));
    return;
  }
  const q = f.filter.trim().toLowerCase();
  const rows = (f.sailings || []).filter((s) => !q ||
    `${s.description} ${dateLabel(s.date)} ${s.date}`.toLowerCase().includes(q));
  if (!rows.length) {
    box.replaceChildren(h('p', {class: 'hint'}, q ? 'No sailings match that filter.' : 'No upcoming sailings found for this ship.'));
    return;
  }
  box.replaceChildren(h('div', {class: 'list', role: 'list'}, rows.map((s) =>
    h('div', {class: 'row clickable', role: 'listitem', tabindex: '0',
      onclick: () => openSailing(s),
      onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openSailing(s); } }},
    h('div', {},
      h('div', {class: 'row-title'}, dateLabel(s.date)),
      h('div', {class: 'row-sub'}, [s.nights ? `${s.nights} nights` : '', s.description].filter(Boolean).join(' · '))),
    icon('chevron_right')))));
}

function sailingContext() {
  const f = app.find;
  const ship = currentShip();
  const s = f.sailing;
  return {
    shipCode: f.shipCode,
    shipName: ship ? ship.name : f.shipCode,
    sailDate: s.date,
    sailDateLabel: dateLabel(s.date),
    nights: s.nights,
    packageCode: f.shipCode + s.voyageCode
  };
}

function renderSailing() {
  const f = app.find;
  const ctx = sailingContext();
  const tabs = h('md-tabs', {'aria-label': 'Price type', onchange: (e) => {
    f.tab = ['cabins', 'onboard', 'data'][e.target.activeTabIndex] || 'cabins';
    render();
  }},
  h('md-primary-tab', {active: f.tab === 'cabins'}, icon('bed', 'icon'), 'Cabin fares'),
  h('md-primary-tab', {active: f.tab === 'onboard'}, icon('local_activity', 'icon'), 'Onboard packages'),
  h('md-primary-tab', {active: f.tab === 'data'}, icon('watch', 'icon'), 'Cruise data'));

  return h('div', {},
    h('div', {class: 'topbar'},
      h('md-icon-button', {'aria-label': 'Back to sailings', title: 'Back to sailings',
        onclick: () => { f.sailing = null; render(); }}, icon('arrow_back')),
      h('div', {class: 'headline-block'},
        h('h1', {}, `${ctx.shipName}`),
        h('div', {class: 'sub'}, [ctx.sailDateLabel, ctx.nights ? `${ctx.nights} nights` : '', f.sailing.description]
          .filter(Boolean).join(' · ')))),
    tabs,
    f.tab === 'cabins' ? renderCabins(ctx) : f.tab === 'data' ? renderCruiseData(ctx) : renderOnboard(ctx));
}

// ---- cabin fares

let cabinsLoad = 0;

async function loadCabins(ctx) {
  const f = app.find;
  const ticket = ++cabinsLoad;
  const party = {adults: f.adults, children: f.children};
  f.cabins = 'loading';
  render();
  let result;
  try {
    result = await pw.cabins({...ctx, ...party});
    result.party = party;
  } catch (e) {
    result = {error: e.message};
  }
  if (ticket !== cabinsLoad) {
    return;
  }
  f.cabins = result;
  render();
}

function numberSelect(label, value, from, to, onchange) {
  const opts = [];
  for (let i = from; i <= to; i++) {
    opts.push(h('md-select-option', {value: String(i), selected: i === value}, h('div', {slot: 'headline'}, String(i))));
  }
  return h('md-outlined-select', {label, style: 'min-width:140px', onchange: (e) => onchange(Number(e.target.value))}, opts);
}

function renderCabins(ctx) {
  const f = app.find;
  const out = h('div', {class: 'tab-panel'},
    h('div', {class: 'pickers'},
      numberSelect('Adults', f.adults, 1, 6, (v) => { f.adults = v; }),
      numberSelect('Children', f.children, 0, 4, (v) => { f.children = v; }),
      h('md-filled-button', {onclick: () => loadCabins(ctx)}, icon('search', 'icon'), 'Get cabin fares')));

  if (f.cabins === null) {
    out.append(h('p', {class: 'hint'}, 'Choose who\'s sailing, then get the cheapest fare for each type of cabin.'));
    return out;
  }
  if (f.cabins === 'loading') {
    out.append(loading('Getting cabin fares from Royal Caribbean...'));
    return out;
  }
  if (f.cabins.error) {
    out.append(errorBox(f.cabins.error, () => loadCabins(ctx)));
    return out;
  }
  const party = f.cabins.party;
  const partyText = `${party.adults} adult${party.adults === 1 ? '' : 's'}${party.children ? `, ${party.children} child${party.children === 1 ? '' : 'ren'}` : ''}`;
  if (f.cabins.soldOut) {
    out.append(h('p', {class: 'hint'}, `Royal shows this sailing as sold out for ${partyText}.`));
  }
  out.append(h('div', {class: 'list'}, f.cabins.classes.map((c) => h('div', {class: 'row'},
    h('div', {},
      h('div', {class: 'row-title'}, c.name),
      h('div', {class: 'row-sub'}, `Cheapest available, total for ${partyText}`)),
    h('div', {class: 'row-price'}, c.price === null ? h('span', {class: 'muted'}, 'Sold out') : money(c.price)),
    h('md-outlined-button', {onclick: () => addWatch({
      type: 'cabin',
      ...ctx,
      title: `${c.name} cabin`,
      cabinClass: c.name,
      adults: party.adults,
      children: party.children,
      currentPrice: c.price
    }, c.price, '', `${ctx.shipName} · ${ctx.sailDateLabel} · ${partyText}`)}, icon('notifications', 'icon'), 'Watch')))));
  out.append(h('p', {class: 'note'}, 'Fares include taxes and fees as Royal shows them at checkout, for the whole party.'));
  return out;
}

// ---- cruise data for the watch and the phone apps (the old sync tool)

let cruiseLoad = 0;

async function loadCruiseData(ctx, withLogin) {
  const f = app.find;
  const ticket = ++cruiseLoad;
  f.cruise = 'loading';
  render();
  let result;
  try {
    result = await pw.cruiseData(ctx.shipCode, ctx.sailDate, withLogin);
  } catch (e) {
    result = {error: e.message};
  }
  if (ticket !== cruiseLoad) {
    return;
  }
  f.cruise = result;
  render();
}

function renderCruiseData(ctx) {
  const f = app.find;
  const signedIn = !!(app.state.account && app.state.account.signedIn);
  const login = h('md-switch', {'aria-label': 'Include my booking', props: {selected: signedIn && f.cruiseLogin !== false, disabled: !signedIn},
    onchange: (e) => { f.cruiseLogin = e.target.selected; }});
  const out = h('div', {class: 'tab-panel'},
    h('p', {class: 'hint'}, 'Download this sailing\'s itinerary and activity schedule as one block of text for Royal Pebble ' +
      'on your watch and phone. Do it while you still have internet; Royal publishes the schedule about two weeks before sailing.'),
    h('div', {class: 'setting'},
      h('div', {class: 'setting-text'},
        h('div', {class: 'setting-label'}, 'Include my booking'),
        h('div', {class: 'setting-sub'}, signedIn
          ? 'Stateroom, muster station and purchases from your Royal account. Used once; the password is never put in the file.'
          : 'Sign in to your Royal account in Settings first.')),
      login),
    h('div', {class: 'pickers'},
      h('md-filled-button', {onclick: () => loadCruiseData(ctx, signedIn && f.cruiseLogin !== false)},
        icon('download', 'icon'), 'Download cruise data')));
  if (f.cruise === 'loading') {
    out.append(loading('Downloading from Royal Caribbean. This takes about a minute.'));
  } else if (f.cruise && f.cruise.error) {
    out.append(errorBox(f.cruise.error, () => loadCruiseData(ctx, signedIn && f.cruiseLogin !== false)));
  } else if (f.cruise) {
    const c = f.cruise;
    out.append(h('div', {class: 'list'},
      h('div', {class: 'row'}, h('div', {},
        h('div', {class: 'row-title'}, c.file),
        h('div', {class: 'row-sub'}, `${c.summary} (${c.kb} KB)`),
        c.withMine ? h('div', {class: 'row-sub'}, `Includes your booking: ${c.mineSummary}`) : null,
        c.mineError ? h('div', {class: 'row-sub'}, `Your booking details were skipped: ${c.mineError}`) : null)),
      h('div', {class: 'row'},
        h('md-filled-tonal-button', {onclick: () => pw.copyCruiseData().then(() => snack('Copied. Paste it into Royal Pebble settings > Cruise > Backup: paste cruise data.'), (e) => snack(e.message))},
          icon('content_copy', 'icon'), 'Copy'),
        h('md-outlined-button', {onclick: () => pw.saveCruiseData().then((p) => p && snack('Saved.'), (e) => snack(e.message))},
          icon('save', 'icon'), 'Save as file'))));
    out.append(h('p', {class: 'note'}, 'On your phone: Royal Pebble settings > Cruise > Backup: paste cruise data, ' +
      'paste, then Save. ' + (c.withMine ? 'This file holds your stateroom: keep it private. ' : '') +
      'Run it again after booking or changing anything.'));
  }
  return out;
}

// ---- onboard packages

async function loadCategories(ctx) {
  const f = app.find;
  f.categories = 'loading';
  render();
  try {
    f.categories = await pw.categories();
    if (f.categories.length && !f.category) {
      f.category = f.categories[0].id;
      loadProducts(ctx);
      return;
    }
  } catch (e) {
    f.categories = {error: e.message};
  }
  render();
}

// Every load is numbered: a reply for a list that is no longer the one picked
// (another category, day or sailing chosen meanwhile) is dropped, so items are
// never shown, or watched, under the wrong category.
let productsLoad = 0;

async function loadProducts(ctx) {
  const f = app.find;
  const ticket = ++productsLoad;
  // What this load is for, fixed now: f.category and f.day can change while it waits.
  const category = f.category;
  const day = category === 'shorex' ? f.day : null;
  f.products = 'loading';
  render();
  let result;
  try {
    if (category === 'shorex' && !Array.isArray(f.ports)) {
      try {
        f.ports = await pw.ports(ctx.shipCode, ctx.sailDate);
      } catch (e) {
        f.ports = [];
      }
    }
    const r = await pw.products(ctx.shipCode, ctx.sailDate, category, day);
    result = {category, day, items: r.items, account: r.account, note: r.note};
  } catch (e) {
    // Royal answers an empty day or category with "no products".
    result = /listed no products/.test(e.message)
      ? {category, day, items: [], account: false, note: ''}
      : {error: e.message};
  }
  if (ticket !== productsLoad) {
    return;  // a newer load (or another sailing) took over
  }
  f.products = result;
  render();
}

function dayOptions(ctx) {
  const f = app.find;
  const ports = Array.isArray(f.ports) && f.ports.length ? f.ports : null;
  const days = ports ? ports : Array.from({length: (ctx.nights || 7) + 1}, (_, i) => ({day: i + 1, port: ''}));
  return days.map((d) => ({day: d.day, label: `Day ${d.day}${d.port ? `: ${d.port}` : ''}`}));
}

function renderOnboard(ctx) {
  const f = app.find;
  const out = h('div', {class: 'tab-panel'});
  if (f.categories === null) {
    setTimeout(() => loadCategories(ctx), 0);
    out.append(loading('Getting what\'s for sale on this sailing...'));
    return out;
  }
  if (f.categories === 'loading') {
    out.append(loading('Getting what\'s for sale on this sailing...'));
    return out;
  }
  if (f.categories.error) {
    out.append(errorBox(f.categories.error, () => loadCategories(ctx)));
    return out;
  }
  if (!f.categories.length) {
    out.append(h('p', {class: 'hint'}, 'Royal isn\'t selling packages for this sailing yet. They usually appear a few months before it sails.'));
    return out;
  }
  out.append(h('md-chip-set', {}, f.categories.map((c) => h('md-filter-chip', {
    label: c.name,
    selected: c.id === f.category,
    onclick: (e) => {
      e.preventDefault();
      if (f.category !== c.id) {
        f.category = c.id;
        loadProducts(ctx);
      } else {
        render();
      }
    }
  }))));

  if (f.category === 'shorex') {
    const opts = dayOptions(ctx);
    out.append(h('div', {class: 'pickers'}, h('md-outlined-select', {label: 'Day', onchange: (e) => {
      f.day = Number(e.target.value);
      loadProducts(ctx);
    }}, opts.map((o) => h('md-select-option', {value: String(o.day), selected: o.day === f.day},
      h('div', {slot: 'headline'}, o.label))))));
  }

  if (f.products === null && f.category) {
    setTimeout(() => loadProducts(ctx), 0);
  }
  if (f.products === null || f.products === 'loading') {
    out.append(loading('Getting prices...'));
    return out;
  }
  if (f.products.error) {
    out.append(errorBox(f.products.error, () => loadProducts(ctx)));
    return out;
  }
  const cat = f.categories.find((c) => c.id === f.products.category);
  const items = f.products.items.filter((p) => p.price !== null);
  const acct = app.state.account || {};
  if (f.products.account) {
    out.append(h('p', {class: 'hint'}, icon('person'), ` Your own prices, signed in as ${acct.email}.`));
  } else if (f.products.note) {
    out.append(h('p', {class: 'hint'}, f.products.note));
  }
  if (!items.length) {
    out.append(h('p', {class: 'hint'}, f.products.day ? 'Nothing for sale on this day.' : 'Nothing priced in this category right now.'));
    return out;
  }
  const dayLabel = f.products.day ? (dayOptions(ctx).find((o) => o.day === f.products.day) || {}).label : '';
  out.append(h('div', {class: 'list'}, items.map((p) => h('div', {class: 'row'},
    h('div', {},
      h('div', {class: 'row-title'}, p.title),
      h('div', {class: 'row-sub'}, [cat ? cat.name : '', dayLabel].filter(Boolean).join(' · '))),
    h('div', {class: 'row-price'}, money(p.price), h('span', {class: 'muted'}, unitLabel(p.unit))),
    h('md-outlined-button', {onclick: () => addWatch({
      type: 'item',
      ...ctx,
      title: p.title,
      category: f.products.category,
      categoryName: cat ? cat.name : f.products.category,
      prefix: p.prefix,
      productId: p.id,
      account: !!f.products.account,
      unit: p.unit,
      dayNumber: f.products.day || null,
      dayLabel: dayLabel || '',
      currentPrice: p.price
    }, p.price, p.unit, [ctx.shipName, ctx.sailDateLabel, dayLabel].filter(Boolean).join(' · '))},
    icon('notifications', 'icon'), 'Watch')))));
  out.append(h('p', {class: 'note'}, (f.products.account ? 'Cruise Planner prices for your booking, for one adult. '
    : 'Public Cruise Planner prices for one adult. Signed in to your Royal account (Settings), you see your own, which can be lower. ') +
    'Packages priced per night or per day are shown that way.'));
  return out;
}

async function addWatch(watch, current, unit, sub) {
  const exists = app.state.watches.find((w) => w.type === watch.type && w.shipCode === watch.shipCode &&
    w.sailDate === watch.sailDate && (watch.type === 'cabin'
    ? w.cabinClass === watch.cabinClass && w.adults === watch.adults && w.children === watch.children
    : w.productId === watch.productId && (w.dayNumber || null) === (watch.dayNumber || null)));
  if (exists) {
    snack('You\'re already watching this. Change when it alerts on the Watches page.');
    return;
  }
  const rule = await ruleDialog({
    title: 'Watch this price',
    itemTitle: watch.title,
    itemSub: sub,
    current,
    watch: {},
    unit,
    currency: app.state.settings.currency,
    confirm: 'Add watch'
  });
  if (rule === null) {
    return;
  }
  try {
    const w = await pw.addWatch({...watch, ...rule});
    snack(`Watching ${watch.title}. ${ruleText(w, (n) => money(n, w.currency))}.`);
  } catch (e) {
    snack(e.message);
  }
}

// ------------------------------------------------------------ settings view

// App updates (src/main/updater.js): the installed app downloads a newer
// version by itself and installs it on restart; the portable exe points to the
// download.
function updateText(u) {
  if (!u) {
    return '';
  }
  switch (u.state) {
    case 'checking': return 'Checking for a newer version...';
    case 'none': return `You have the newest version${u.checkedAt ? ` (checked ${timeAgo(u.checkedAt)})` : ''}.`;
    case 'downloading': return `Downloading version ${u.version}... ${u.percent || 0}%`;
    case 'ready': return `Version ${u.version} is downloaded. Restart to install it.`;
    case 'available': return `Version ${u.version} is out. Download it to replace this portable copy.`;
    case 'error': return u.message || 'Couldn\'t check for updates.';
    case 'unsupported': return u.message || 'Updates work in the installed app.';
    default: return u.portable ? 'The portable copy tells you when a newer version is out.'
      : 'Checks once a day and downloads a newer version by itself.';
  }
}

function updateSection(s) {
  const u = app.state.update;
  const action = u && u.state === 'ready'
    ? h('md-filled-button', {onclick: () => pw.installUpdate().catch((e) => snack(e.message))}, icon('restart_alt', 'icon'), 'Restart and update')
    : u && u.state === 'available'
      ? h('md-filled-button', {onclick: () => pw.openReleasePage().catch((e) => snack(e.message))}, icon('download', 'icon'), 'Download')
      : h('md-text-button', {disabled: u && (u.state === 'checking' || u.state === 'downloading'),
        onclick: () => pw.checkUpdate().catch((e) => snack(e.message))}, 'Check now');
  return h('div', {class: 'setting'},
    h('div', {class: 'setting-text'},
      h('div', {class: 'setting-label'}, 'App updates'),
      h('div', {class: 'setting-sub'}, updateText(u))),
    action,
    h('md-switch', {selected: s.autoUpdate !== false, 'aria-label': 'Check for updates automatically',
      title: 'Check for updates automatically',
      onchange: (e) => pw.saveSettings({autoUpdate: e.target.selected}).then(() => snack('Saved.'), (err) => snack(err.message))}));
}

// The check log (src/main/log.js): every Royal request and check result, with
// no password or token, to send when something goes wrong.
function logSection() {
  return h('div', {class: 'setting'},
    h('div', {class: 'setting-text'},
      h('div', {class: 'setting-label'}, 'Check log'),
      h('div', {class: 'setting-sub'}, 'Every price check and Royal request, without your password. Copy it and paste it ' +
        'into a message when a check fails. It names your watches and sailings, so share it only with someone you trust.')),
    h('md-text-button', {onclick: () => pw.openLog().catch((e) => snack(e.message))}, 'Open'),
    h('md-filled-tonal-button', {onclick: () => pw.copyLog().then(
      (n) => snack(n ? `Copied the last ${n} log lines. Paste them into a message.` : 'The log is empty so far.'),
      (e) => snack(e.message))}, icon('content_copy', 'icon'), 'Copy log'));
}

// The optional Royal login: in memory after you sign in, and saved encrypted
// on this PC only when "Remember on this PC" is ticked (src/main/account.js).
function accountSection() {
  const a = app.state.account || {};
  const box = h('div', {class: 'setting account'});
  if (a.signedIn) {
    const remember = h('md-checkbox', {checked: a.remembered, disabled: !a.canRemember && !a.remembered, 'aria-label': 'Remember on this PC',
      onchange: (e) => pw.setRemember(e.target.checked).then(
        (st) => snack(st.remembered ? 'Saved on this PC, encrypted with your Windows sign-in.' : 'Removed from this PC. Signed in until you quit.'),
        (err) => { snack(err.message); render(); })});
    box.append(
      h('div', {class: 'setting-text'},
        h('div', {class: 'setting-label'}, `Signed in as ${a.email}`),
        h('div', {class: 'setting-sub'}, a.remembered
          ? 'Saved on this PC, encrypted with your Windows sign-in, so checks keep working after a restart.'
          : 'Kept until you quit the app. Tick Remember to keep it after a restart.'),
        h('label', {class: 'check-row'}, remember, 'Remember on this PC')),
      h('md-outlined-button', {onclick: async () => {
        if (await confirmDialog('Sign out?', 'Your Royal login is forgotten everywhere on this PC. Watches you added ' +
          'signed in show "Couldn\'t check" until you sign in again.', 'Sign out')) {
          await pw.forgetLogin();
          snack('Signed out. Your login was removed from this PC.');
        }
      }}, 'Sign out'));
    return box;
  }
  // Typed values live in app.login so a re-render (a check finishing) keeps them.
  const typed = app.login;
  const email = h('md-outlined-text-field', {label: 'Royal Caribbean email', type: 'email', autocomplete: 'username',
    props: {value: typed.email}, oninput: (e) => { typed.email = e.target.value; }});
  const password = h('md-outlined-text-field', {label: 'Password', type: 'password', autocomplete: 'current-password',
    props: {value: typed.password}, oninput: (e) => { typed.password = e.target.value; }});
  const remember = h('md-checkbox', {checked: typed.remember && a.canRemember, disabled: !a.canRemember, 'aria-label': 'Remember on this PC',
    onchange: (e) => { typed.remember = e.target.checked; }});
  const signIn = h('md-filled-button', {onclick: async () => {
    signIn.disabled = true;
    try {
      await pw.signIn(email.value, password.value, remember.checked);
      app.login = {email: '', password: '', remember: false};
      snack('Signed in. Onboard prices now show your own price for sailings you\'ve booked.');
    } catch (e) {
      snack(e.message);
      signIn.disabled = false;
    }
  }}, 'Sign in');
  box.append(
    h('div', {class: 'setting-text'},
      h('div', {class: 'setting-label'}, 'Royal account (optional)'),
      h('div', {class: 'setting-sub'}, 'Sign in to see and watch your own Cruise Planner prices for sailings you\'ve booked ' +
        '(Crown & Anchor and booked-guest sales can be lower). Without it, the app uses public prices.'),
      h('div', {class: 'login-fields'}, email, password),
      h('label', {class: 'check-row'}, remember, a.canRemember ? 'Remember on this PC (encrypted with your Windows sign-in)'
        : 'Remember on this PC (not available: Windows can\'t encrypt it here)')),
    signIn);
  return box;
}

function renderSettings() {
  const s = app.state.settings;
  const save = async (changes) => {
    try {
      await pw.saveSettings(changes);
      snack('Saved.');
    } catch (e) {
      snack(e.message);
    }
  };
  const intervals = [[0, 'Off (only when I press Check)'], [1, 'Every hour'], [3, 'Every 3 hours'], [6, 'Every 6 hours'],
    [12, 'Every 12 hours'], [24, 'Once a day']];
  const sw = (key) => h('md-switch', {selected: s[key], 'aria-label': key,
    onchange: (e) => save({[key]: e.target.selected})});

  return h('div', {},
    h('div', {class: 'topbar'}, h('div', {class: 'headline-block'}, h('h1', {}, 'Settings'))),
    h('div', {class: 'settings'},
      accountSection(),
      h('div', {class: 'setting'},
        h('div', {class: 'setting-text'},
          h('div', {class: 'setting-label'}, 'Check prices automatically'),
          h('div', {class: 'setting-sub'}, 'Runs while the app is open or in the tray. Checks are spaced out to go easy on Royal\'s website.')),
        h('md-outlined-select', {onchange: (e) => save({intervalHours: Number(e.target.value)})},
          intervals.map(([v, label]) => h('md-select-option', {value: String(v), selected: v === s.intervalHours},
            h('div', {slot: 'headline'}, label))))),
      h('div', {class: 'setting'},
        h('div', {class: 'setting-text'},
          h('div', {class: 'setting-label'}, 'Currency'),
          h('div', {class: 'setting-sub'}, 'Used for new lookups and watches. Royal may not price every sailing in every currency.')),
        h('md-outlined-select', {onchange: (e) => save({currency: e.target.value})},
          ['USD', 'CAD', 'GBP', 'EUR', 'AUD'].map((c) => h('md-select-option', {value: c, selected: c === s.currency},
            h('div', {slot: 'headline'}, c))))),
      h('div', {class: 'setting'},
        h('div', {class: 'setting-text'},
          h('div', {class: 'setting-label'}, 'Windows notifications'),
          h('div', {class: 'setting-sub'}, 'Show a notification when a watched price drops. Mute one watch from its card.')),
        h('md-text-button', {onclick: () => pw.testNotification().then(() => snack('Test notification sent.'), (e) => snack(e.message))}, 'Send a test'),
        sw('notifications')),
      h('div', {class: 'setting'},
        h('div', {class: 'setting-text'},
          h('div', {class: 'setting-label'}, 'Keep running in the tray'),
          h('div', {class: 'setting-sub'}, 'Closing the window keeps checking prices. Quit from the tray icon.')),
        sw('runInBackground')),
      h('div', {class: 'setting'},
        h('div', {class: 'setting-text'},
          h('div', {class: 'setting-label'}, 'Start when I sign in to Windows'),
          h('div', {class: 'setting-sub'}, 'Opens quietly in the tray so checks keep running.')),
        sw('openAtLogin')),
      updateSection(s),
      logSection()),
    h('div', {class: 'about'},
      h('p', {}, `Royal Pebble Price Watch ${app.state.version || ''}. Not affiliated with Royal Caribbean. ` +
        'It reads Royal\'s website prices through unofficial endpoints that can change or stop working at any time.'),
      h('p', {}, 'Your watches are saved only on this PC, for your Windows account. Your Royal login is sent only to Royal, ' +
        'and saved only if you tick Remember, encrypted with your Windows sign-in.'),
      h('md-text-button', {onclick: () => pw.openDataFolder()}, icon('folder_open', 'icon'), 'Show data file')));
}

// ------------------------------------------------------------ start

applyTheme();
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);

for (const b of document.querySelectorAll('.rail-item')) {
  b.addEventListener('click', () => setView(b.dataset.view));
}

// A sign-in or sign-out changes which onboard prices apply: read them again.
const accountKey = (s) => (s && s.account && s.account.signedIn ? s.account.email : '');

pw.onState((s) => {
  if (accountKey(s) !== accountKey(app.state)) {
    app.find.products = null;
  }
  app.state = s;
  render();
});
pw.onProgress((p) => {
  const bar = document.getElementById('progress');
  bar.hidden = false;
  bar.indeterminate = false;
  bar.value = p.total ? p.done / p.total : 0;
});

pw.state().then((s) => {
  app.state = s;
  render();
});
