// Ship directory on the watch (docs/DESIGN.md §10.1, docs/WATCH_PROTOCOL.md
// Ship directory). The watch asks for one page at a time when a directory
// screen opens; the phone builds every line from the venue table, the owner's
// edits and the cabin deck. Nothing here is saved on the watch.

var venues = require('./venues');
var pack = require('./pack');
var slice = require('./slice');
var shipmap = require('./shipmap');
var gpstext = require('./gpstext');
var routestart = require('./routestart');
var pagelines = require('./pagelines');

var L = venues.lib;
var DOT = ' ' + String.fromCharCode(183) + ' ';

// Page refs. The watch only echoes them back; 0 is the first page.
var REF_DECKS = 0;
var REF_AREAS = 1;
var REF_DECK = 100;    // + deck number
var REF_AREA = 200;    // + index in AREA_KEYS
var REF_ELEVATORS = 300;
var REF_BANK = 301;    // + index in BANKS
var REF_CABIN = 400;   // Route screen only: to your stateroom (voice, docs/WATCH_PROTOCOL.md Voice)
var REF_REST_HERE = 401;  // Route screen only: to the closest restroom from where you are (voice)
var REF_PLACE = 1000;  // + index in places()
var REF_TO_CABIN = 100000;  // Route screen only: + a cabin number said by voice (never stored)
var REF_REST_DECK = 500;    // Route screen only: + a deck, the closest restroom on it from where you are (voice, D10)
var REF_FLAG = 30000;  // + a place page's ref: Flag a map problem (Map check)

// Row kinds.
var ROW_HEADER = 0;  // small-caps header, the cursor skips it
var ROW_ITEM = 1;    // name and optional sub-line; opens `ref` when not 0
var ROW_EVENT = 2;   // an event at the place: title, the watch formats the time
var ROW_PLACE = 3;   // a heading: the name and its area; the watch draws its card from dir_lines (pagelines.js)

// Row flags on items: a place the cursor can open, drawn muted (elevator banks).
var ROW_MUTED = 1;

// The elevator banks, directory places on a ship with a map (§10.2).
var BANKS = [{key: 'fwd', name: 'Fore elevators', pos: 'Fore'},
             {key: 'aft', name: 'Aft elevators', pos: 'Aft'}];

var OTHER = 'Other places';
// The seven neighborhoods, venues with none, then Ashore.
var AREA_KEYS = venues.AREAS.concat([OTHER, venues.ASHORE]);

// Shorter names where two share a line.
var SHORT_AREAS = {
  'Royal Promenade': 'Promenade',
  'Pool & Sports Zone': 'Pool & Sports',
  'Vitality Spa & Fitness': 'Spa & Fitness',
  'Entertainment Place': 'Entertainment'
};

var LINE1_MAX = 39;  // the watch keeps 40 and 32 bytes with the NUL
var LINE2_MAX = 31;

// Ship GPS block flags (page.gps.flags).
var GPS_APPROX = 1;    // the place's spot is approximate
var GPS_NO_CABIN = 2;  // no stateroom on the Me tab: no FROM block, a hint instead
var GPS_NO_FROM = 4;   // no route from the start: no FROM block, only the restroom line
var ROW_FIXED = 10;
var TEXT_MAX = 23;   // title and label
var MAX_ROWS = 40;
// One message; the watch inbox is 2048 bytes and also holds the keys.
var ROWS_MAX_BYTES = 1500;
// dir_rows and dir_lines together.
var PAGE_MAX_BYTES = 1900;

// Heading row flags (the watch's DIR_PLACE_*): a place page, whose heading
// takes the cursor; Select opens its route; Hold Select its restroom route.
var HEAD_PLACE = 1;
var HEAD_ROUTE = 2;
var HEAD_REST = 4;

function shortArea(area) {
  return SHORT_AREAS[area] || area;
}

function areaKey(v) {
  if (v.neighborhood === venues.ASHORE) {
    return venues.ASHORE;
  }
  return venues.AREAS.indexOf(v.neighborhood) !== -1 ? v.neighborhood : OTHER;
}

// Everything the directory can show: table venues and places plus the owner's
// own, with edits applied, sorted by name. Venues with no deck and no area
// (or not in the table at all) have nothing to show and are left out.
function places(shipCode, overrides) {
  return L.entries(venues.builtIn(shipCode), overrides || {}, []).filter(function(v) {
    return !v.blank && (v.decks.length > 0 || !!v.neighborhood);
  });
}

// "3-6, 8" from deck numbers.
function deckRanges(decks) {
  decks = decks.filter(function(d, i, a) { return a.indexOf(d) === i; }).sort(function(a, b) { return a - b; });
  var out = [];
  decks.forEach(function(d, i) {
    if (i && d === decks[i - 1] + 1) {
      out[out.length - 1][1] = d;
    } else {
      out.push([d, d]);
    }
  });
  return out.map(function(r) { return r[0] === r[1] ? String(r[0]) : r[0] + '-' + r[1]; }).join(', ');
}

// The two neighborhoods with the most venues in `list`, most first.
function areaSummary(list) {
  var counts = {};
  list.forEach(function(v) {
    if (venues.AREAS.indexOf(v.neighborhood) !== -1) {
      counts[v.neighborhood] = (counts[v.neighborhood] || 0) + 1;
    }
  });
  return Object.keys(counts).sort(function(a, b) {
    return counts[b] - counts[a] || venues.AREAS.indexOf(a) - venues.AREAS.indexOf(b);
  }).slice(0, 2).map(shortArea).join(DOT);
}

function byName(a, b) {
  return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
}

var POS_ORDER = ['Fore', 'Mid', 'Aft', null];

// "6", or "1 place" when nothing comes before it on the line.
function count(n, alone) {
  return alone ? n + (n === 1 ? ' place' : ' places') : String(n);
}

function item(ref, line1, line2, flags) {
  return {kind: ROW_ITEM, ref: ref, line1: line1, line2: line2 || '', flags: flags || 0};
}

// The ship's banks with their decks and spots; [] for a ship with no map.
function banksOf(ship) {
  return BANKS.map(function(b, i) {
    var m = shipmap.bank(ship, b.key);
    return m ? {ref: REF_BANK + i, name: b.name, pos: b.pos, decks: m.decks, spots: m.spots} : null;
  }).filter(Boolean);
}

// Every deck the directory knows: venues' decks and the banks' stops.
function shipDecks(list, banks) {
  var decks = [];
  function add(d) {
    if (decks.indexOf(d) === -1) {
      decks.push(d);
    }
  }
  list.forEach(function(v) {
    if (v.neighborhood !== venues.ASHORE) {
      v.decks.forEach(add);
    }
  });
  banks.forEach(function(b) { b.decks.forEach(add); });
  return decks.sort(function(a, b) { return a - b; });
}

// "all decks", or "Decks 3-16": runs over the ship's decks (`all`), so a deck
// the ship doesn't have (13) doesn't split a run.
function bankDecksText(decks, all) {
  var idx = decks.map(function(d) { return all.indexOf(d); }).filter(function(i) { return i !== -1; });
  if (idx.length === all.length) {
    return 'all decks';
  }
  idx.sort(function(a, b) { return a - b; });
  var runs = [];
  idx.forEach(function(i, n) {
    if (n && i === idx[n - 1] + 1) {
      runs[runs.length - 1][1] = i;
    } else {
      runs.push([i, i]);
    }
  });
  return (idx.length > 1 ? 'Decks ' : 'Deck ') + runs.map(function(r) {
    return r[0] === r[1] ? String(all[r[0]]) : all[r[0]] + '-' + all[r[1]];
  }).join(', ');
}

function header(text) {
  return {kind: ROW_HEADER, ref: 0, line1: text.toUpperCase(), line2: ''};
}

// Page 0: "Browse by area", then every deck with its main areas and how many
// places it has, then Ashore.
function decksPage(list, cabin) {
  var rows = [item(REF_AREAS, 'Browse by area')];
  var decks = {};
  list.forEach(function(v) {
    if (v.neighborhood !== venues.ASHORE) {
      v.decks.forEach(function(d) { (decks[d] = decks[d] || []).push(v); });
    }
  });
  Object.keys(decks).map(Number).sort(function(a, b) { return a - b; }).forEach(function(d) {
    var on = decks[d];
    var areas = areaSummary(on);
    rows.push(item(REF_DECK + d, 'Deck ' + d + (d === cabin ? DOT + 'your deck' : ''),
                   [areas, count(on.length, !areas)].filter(Boolean).join(DOT)));
  });
  var ashore = list.filter(function(v) { return v.neighborhood === venues.ASHORE; });
  if (ashore.length) {
    rows.push(item(REF_AREA + AREA_KEYS.indexOf(venues.ASHORE), 'Ashore',
                   ashore.map(function(v) { return v.name; }).join(', ')));
  }
  if (rows.length === 1) {
    rows.push(item(0, 'No venues for this ship', 'Add them on your phone'));
  }
  return {title: 'Ship', label: 'by deck', rows: rows};
}

// Page 1: each area with its decks and how many places it has, and the
// Elevators row just before Ashore.
function areasPage(list, banks) {
  var rows = [];
  var lifts = banks.length ? item(REF_ELEVATORS, 'Elevators', banks.map(function(b) { return b.pos; }).join(DOT))
                           : null;
  AREA_KEYS.forEach(function(key, i) {
    if (key === venues.ASHORE && lifts) {
      rows.push(lifts);
      lifts = null;
    }
    var inArea = list.filter(function(v) { return areaKey(v) === key; });
    if (!inArea.length) {
      return;
    }
    var decks = [];
    inArea.forEach(function(v) {
      v.decks.forEach(function(d) {
        if (decks.indexOf(d) === -1) {
          decks.push(d);
        }
      });
    });
    var where = decks.length ? (decks.length > 1 ? 'Decks ' : 'Deck ') + deckRanges(decks) : '';
    rows.push(item(REF_AREA + i, key, [where, count(inArea.length, !where)].filter(Boolean).join(DOT)));
  });
  if (rows.length === 1 && rows[0].ref === REF_ELEVATORS) {
    rows = [];  // no venues: say so rather than show the elevators alone
  }
  if (!rows.length) {
    rows.push(item(0, 'No venues for this ship', 'Add them on your phone'));
  }
  return {title: 'Ship', label: 'by area', rows: rows};
}

// The Elevators row: each bank and the decks it stops at.
function elevatorsPage(banks, all) {
  var rows = [{kind: ROW_PLACE, ref: 0, line1: 'Elevators', line2: ''}];
  banks.forEach(function(b) { rows.push(item(b.ref, b.name, bankDecksText(b.decks, all))); });
  return {title: 'Area', label: '', rows: rows};
}

// One deck: its places under Fore / Mid / Aft (and "full length" for ones with
// no position), each group ending with its elevator bank, muted, when the bank
// stops here. Venues with several entrances show on each of their decks.
function deckPage(list, deck, cabin, placeRef, banks) {
  var on = list.filter(function(v) {
    return v.neighborhood !== venues.ASHORE && v.decks.indexOf(deck) !== -1;
  });
  var rows = [];
  POS_ORDER.forEach(function(pos) {
    var here = on.filter(function(v) { return (v.position || null) === pos; }).sort(byName);
    var lifts = banks.filter(function(b) { return b.pos === pos && b.decks.indexOf(deck) !== -1; });
    if (here.length || lifts.length) {
      rows.push(header(pos || 'full length'));
      here.forEach(function(v) { rows.push(item(placeRef(v), v.name)); });
      lifts.forEach(function(b) { rows.push(item(b.ref, b.name, '', ROW_MUTED)); });
    }
  });
  if (!rows.length) {
    rows.push(item(0, 'Nothing listed on this deck'));
  }
  return {title: 'Deck ' + deck, label: '', rel: cabin === null ? null : deck - cabin, rows: rows};
}

// One area: its name, then its places by deck and position ("Deck 5 · Mid").
// A place with several entrances shows once, under the entrance nearest the
// cabin. Area names are too long for the top bar, so it says "Area".
function areaPage(list, key, cabin, placeRef) {
  var inArea = list.filter(function(v) { return areaKey(v) === key; });
  var groups = {};
  inArea.forEach(function(v) {
    var deck = v.decks.length ? (L.nearestDeck(v.decks, cabin) || v.decks[0]) : 0;
    var pos = POS_ORDER.indexOf(v.position || null);
    var k = deck * 10 + pos;
    (groups[k] = groups[k] || {deck: deck, pos: v.position, rows: []}).rows.push(v);
  });
  var rows = [{kind: ROW_PLACE, ref: 0, line1: key, line2: ''}];
  Object.keys(groups).map(Number).sort(function(a, b) { return a - b; }).forEach(function(k) {
    var g = groups[k];
    if (key !== venues.ASHORE) {
      rows.push(header(g.deck ? 'Deck ' + g.deck + (g.pos ? DOT + g.pos : '') : 'No deck'));
    }
    g.rows.sort(byName).forEach(function(v) { rows.push(item(placeRef(v), v.name)); });
  });
  return {title: 'Area', label: '', rows: rows};
}

// Events at `v` for the rest of today's watch day, with personal entries, as
// the watch's lists show them (hidden categories left out unless starred).
function eventsAt(v, ctx) {
  if (!ctx.bundle) {
    return [];
  }
  var table = venues.builtIn(ctx.shipCode);
  var codes = venues.scheduleVenues(ctx.bundle).codes;
  var key = L.norm(v.name);
  var sailDays = slice.daysFromIso(ctx.bundle.sailDate);
  var nowMin = slice.cruiseMinutes(sailDays, ctx.now);
  var dayIndex = slice.cruiseDayIndex(nowMin);
  return slice.buildEvents(ctx.bundle, ctx.settings, ctx.stars, dayIndex, sailDays).filter(function(e) {
    if (!e.venue) {
      return false;
    }
    var name = L.lookup(table, e.venue, codes[e.venue]) || e.venue;
    if (L.norm(name) !== key) {
      return false;
    }
    return e.start === slice.NO_TIME || e.start + (e.minutes || 30) > nowMin;
  });
}

// ---- Ship GPS on place pages (docs/DESIGN.md §10.2) ---------------------

// Where a venue is on the map: the plans' spots on its decks, else a rough spot
// from its deck and position (venues the plans don't label, or the owner moved
// or added). [] when it's ashore or has no deck.
function spotsOf(ship, v, cabin) {
  if (v.neighborhood === venues.ASHORE || !v.decks.length) {
    return [];
  }
  var pts = shipmap.venue(ship, v.name).filter(function(p) { return v.decks.indexOf(p.deck) !== -1; });
  if (pts.length) {
    return pts;
  }
  var a = shipmap.approx(ship, L.nearestDeck(v.decks, cabin) || v.decks[0], v.position);
  return a ? [a] : [];
}

// The stateroom from the Me tab, else the booking's (a guarantee has none).
// One the Me tab filled from an earlier sync follows the latest booking.
function stateroom(ctx) {
  var me = (ctx.settings || {}).me || {};
  var mine = (ctx.bundle || {}).mine;
  var auto = mine && me.src && me.src.stateroom && me.src.stateroom !== 'edited';
  var room = String((auto ? mine.stateroom : me.stateroom || (mine || {}).stateroom) || '');
  return /^[0-9]+$/.test(room) ? room : '';
}

// Timed starred events and personal entries from yesterday's watch day to
// today's, in cruise minutes: the stops routestart.js looks at.
function stops(ctx, sailDays, today) {
  var out = [];
  for (var d = today - 1; d <= today; d++) {
    out = out.concat(slice.buildEvents(ctx.bundle, ctx.settings, ctx.stars, d, sailDays).filter(function(e) {
      return e.start !== slice.NO_TIME && (e.flags & (slice.FLAG_STARRED | slice.FLAG_PERSONAL));
    }));
  }
  return out;
}

// A spoken start (voice, `I'm at X`) as the phone saves it: {sail (the bundle's
// sail date), at (cruise minutes), name, and venue (a directory place's name),
// cabin (a spoken cabin number, kept only while it lasts, §11) or mine (your
// stateroom, whatever it is then)}. `place`: {venue} | {cabin} | {mine: true}.
function spokenStart(place, ctx) {
  var sailDays = slice.daysFromIso(ctx.bundle.sailDate);
  var out = {sail: ctx.bundle.sailDate, at: slice.cruiseMinutes(sailDays, ctx.now || new Date()), name: place.name || ''};
  if (place.mine) {
    out.mine = true;
  } else if (place.cabin) {
    out.cabin = String(place.cabin);
  } else {
    out.venue = place.venue;
  }
  return out;
}

// A saved spoken start in routestart.js's form ({at, venue} or {at, cabin}),
// or null for none or another sailing's.
function spokenOf(ctx, room) {
  var sp = ctx.spoken;
  if (!sp || !ctx.bundle || sp.sail !== ctx.bundle.sailDate || (sp.mine && !room)) {
    return null;
  }
  return sp.mine ? {at: sp.at, cabin: room} : sp.cabin ? {at: sp.at, cabin: sp.cabin} : {at: sp.at, venue: sp.venue};
}

// Why the saved spoken start `ctx.spoken` no longer counts (routestart.spokenEnd,
// or 'another sailing'), or null while it does.
function spokenEnded(ctx) {
  if (!ctx.spoken) {
    return null;
  }
  if (!ctx.bundle || !ctx.bundle.sailDate || ctx.spoken.sail !== ctx.bundle.sailDate) {
    return 'another sailing';
  }
  var sailDays = slice.daysFromIso(ctx.bundle.sailDate);
  var now = slice.cruiseMinutes(sailDays, ctx.now || new Date());
  return routestart.spokenEnd({at: ctx.spoken.at}, stops(ctx, sailDays, slice.cruiseDayIndex(now)), now);
}

// routestart.start for ctx: the stops, the saved spoken start (ctx.spoken) and
// a start said in the question (ctx.from: {venue} | {cabin} | {mine}). Your own
// cabin said as a start is the cabin start (`FROM YOUR CABIN`), marked `said`.
function startOf(ctx, target, room) {
  var sailDays = slice.daysFromIso(ctx.bundle.sailDate);
  var now = slice.cruiseMinutes(sailDays, ctx.now);
  var from = ctx.from ? (ctx.from.mine ? (room ? {cabin: room} : null) : ctx.from) : null;
  var st = routestart.start({stops: stops(ctx, sailDays, slice.cruiseDayIndex(now)), now: now, target: target,
                             cabin: room, spoken: spokenOf(ctx, room), from: from});
  if ((st.kind === 'spoken' || st.kind === 'said') && st.cabin && st.cabin === room) {
    return {kind: 'cabin', cabin: room, said: st.kind};
  }
  return st;
}

// The route from where routestart.js says you are now (§10.4), or with `target`
// (an event {start}) where you'll be before it, to the nearest of the spots
// `to`: {start, header, from (the spot it leaves), route}, or {flags} with
// GPS_NO_CABIN or GPS_NO_FROM when there's none.
function bestRoute(to, ctx, cabin, target) {
  var ship = ctx.shipCode;
  var finder = venues.bundleFinder(ctx.bundle, ctx.settings);
  var room = stateroom(ctx);
  var start = startOf(ctx, target, room);
  var from = start.venue ? spotsOf(ship, finder.entry(start.venue), cabin) :
    start.cabin && start.kind !== 'cabin' ? [shipmap.cabin(ship, start.cabin)].filter(Boolean) : [];
  if (!from.length && room) {
    // At a stop that isn't on the map (ashore, say): from the cabin.
    start = {kind: 'cabin', cabin: room, said: start.kind === 'cabin' ? start.said : undefined};
    from = [shipmap.cabin(ship, room)].filter(Boolean);
  }
  if (!room && !from.length) {
    return {flags: GPS_NO_CABIN};
  }
  var best = null;
  from.forEach(function(f) {
    var r = shipmap.route(ship, f, to);
    var cost = r ? (r.cost === undefined ? r.metres : r.cost) : Infinity;
    if (r && (!best || cost < best.cost)) {
      best = {from: f, route: r, cost: cost};
    }
  });
  if (!best) {
    // A stateroom the map doesn't know, say.
    return {flags: GPS_NO_FROM};
  }
  return {start: start, header: gpstext.fromHeader(start, finder.short(start.venue)), from: best.from,
          route: best.route, flags: 0};
}

// Why a route starts where it does, for the usage log: 'stateroom', 'starred
// "Title" at Venue 14:00 (60 min)' or 'your entry ...', or 'nowhere'. With
// `target` (an event {start}), the start before that event.
function startReason(ctx, target) {
  if (!ctx.bundle) {
    return 'nowhere';
  }
  var room = stateroom(ctx);
  var s = startOf({bundle: ctx.bundle, settings: ctx.settings, stars: ctx.stars, now: ctx.now || new Date(),
                   spoken: ctx.spoken, from: ctx.from}, target, room);
  if (s.kind === 'spoken' || s.kind === 'said' || s.said) {
    // 'said "I'm at" Solarium at 14:05' or 'said in the question: Cabin 8200'.
    var what = s.kind === 'cabin' ? 'your cabin' : s.cabin ? 'Cabin ' + s.cabin : s.venue;
    if ((s.said || s.kind) === 'said') {
      return 'said in the question: ' + what;
    }
    var t0 = ((ctx.spoken.at % 1440) + 1440) % 1440;
    return 'said "I\'m at" ' + what + ' at ' + Math.floor(t0 / 60) + ':' + (t0 % 60 < 10 ? '0' : '') + (t0 % 60);
  }
  if (s.kind === 'stop') {
    var p = s.stop;
    var t = ((p.start % 1440) + 1440) % 1440;
    return ((p.flags & slice.FLAG_PERSONAL) ? 'your entry "' : 'starred "') + p.title + '" at ' + p.venue + ' ' +
      Math.floor(t / 60) + ':' + (t % 60 < 10 ? '0' : '') + (t % 60) + ' (' + (p.minutes || 'no') + ' min)';
  }
  return s.kind === 'cabin' ? 'stateroom' : s.kind === 'none' ? 'nowhere' : s.kind;
}

// The FROM block to the nearest of the spots `to`: {header, decks, text, flags,
// to (the spot the route reaches)}, with GPS_NO_CABIN or GPS_NO_FROM when there's
// no block to show.
function fromBlock(to, ctx, cabin) {
  var best = bestRoute(to, ctx, cabin);
  if (best.flags) {
    return {header: '', decks: 0, text: '', flags: best.flags};
  }
  var line = gpstext.fromLine(best.route, best.from, {units: (ctx.settings || {}).units,
                                                      fromCabin: best.start.kind === 'cabin'});
  return {header: best.header, decks: line.decks, text: line.text, flags: 0, to: best.route.to};
}

// A place page's Ship GPS lines (§10.2): {header, decks, text, flags, rest}, or
// null for none at all (ship not mapped, ashore, no deck, nothing to show).
// `rest` is the closest restroom from the venue ({decks, text}) or null.
function placeGps(v, ctx, cabin) {
  var ship = ctx.shipCode;
  if (!ctx.bundle || !shipmap.data(ship)) {
    return null;
  }
  var to = spotsOf(ship, v, cabin);
  if (!to.length) {
    return null;
  }
  var gps = fromBlock(to, ctx, cabin);
  if (to[0].approx) {
    gps.flags |= GPS_APPROX;
  }
  // From the entrance the route reaches, else the one on the deck nearest the cabin.
  var at = gps.to || to[0];
  delete gps.to;
  var rest = shipmap.restroom(ship, at, {gender: (ctx.settings || {}).restroomFor});
  gps.rest = rest ? gpstext.restroomLine(rest, at, {units: (ctx.settings || {}).units}) : null;
  return (gps.flags & GPS_NO_FROM) && !gps.rest ? null : gps;
}

// An elevator bank (§10.2): its name, `Aft · Decks 3-17`, the STOPS AT chips
// (page.bank) and the FROM block to its lobby on the best deck.
function bankPage(b, ctx, cabin, all) {
  var gps = ctx.bundle ? fromBlock(b.spots, ctx, cabin) : null;
  if (gps) {
    delete gps.to;
    if (gps.flags & GPS_NO_FROM) {
      gps = null;
    }
  }
  return {title: 'Place', label: '', gps: gps,
          bank: {text: b.pos + DOT + bankDecksText(b.decks, all), decks: b.decks, cabin: cabin},
          rows: [{kind: ROW_PLACE, ref: 0, line1: b.name, line2: ''}]};
}

// The last row of a place page on a mapped ship (docs/PROJECT_BRIEF.md, "Map
// check"): Select saves a map note on the phone and opens a page that says so.
function flagRow(ref) {
  return item(REF_FLAG + ref, 'Flag a map problem', 'Note it for the Map check');
}

// A map problem the app ran into on its own, for the Map check: {key, place,
// text}, or null. `v` is a venue entry, `to` its spots.
function spotProblem(v, to) {
  if (v.blank) {
    return {key: 'unknown:' + v.name, place: v.name, text: 'not in the venue table, so not on the map'};
  }
  if (!to.length && v.decks.length && v.neighborhood !== venues.ASHORE) {
    return {key: 'no-spot:' + v.name, place: v.name, text: 'no spot on the map on deck ' + v.decks.join(', ')};
  }
  return null;
}

// A place: its heading (name, area; where it is goes in page.where), the Ship GPS
// FROM block when there is one, and what's on there for the rest of today.
function placePage(v, ctx, cabin) {
  var key = areaKey(v);
  var area = key === OTHER || key === venues.ASHORE ? '' : key;
  var gps = placeGps(v, ctx, cabin);
  var where = venues.watchWhere(v, cabin);
  if (gps) {
    where.rel = null;  // the FROM line replaces "↓1 deck from cabin"
  }
  var rows = [{kind: ROW_PLACE, ref: 0, line1: v.name, line2: area}];
  var events = eventsAt(v, ctx);
  var problem = ctx.bundle && shipmap.data(ctx.shipCode) ? spotProblem(v, spotsOf(ctx.shipCode, v, cabin)) : null;
  rows.push(header(events.length ? 'Later today' : 'Today'));
  if (events.length) {
    events.forEach(function(e) {
      rows.push({kind: ROW_EVENT, ref: 0, start: e.start, minutes: e.minutes, flags: e.flags,
                 line1: e.title, line2: ''});
    });
  } else {
    rows.push(item(0, 'Nothing more today'));
  }
  var page = {title: 'Place', label: '', where: where, gps: gps, rows: rows};
  if (problem) {
    page.problem = problem;
  }
  return page;
}

// What a watch flag records about place page `ref` (the flag's ref less
// REF_FLAG): {ship, place, decks, area, shown (the FROM and restroom lines on
// the page), approx, start (why the route starts where it does)}, or null for
// a stale ref.
function flagInfo(ref, ctx) {
  var s = setup(ctx);
  var info = null;
  if (ref >= REF_BANK && ref < REF_BANK + s.banks.length) {
    var b = s.banks[ref - REF_BANK];
    var bg = ctx.bundle ? fromBlock(b.spots, s.c, s.cabin) : null;
    info = {place: b.name, decks: b.decks, area: b.pos, shown: bg && !bg.flags ? bg.header + ' ' + bg.text : ''};
  } else if (ref >= REF_PLACE && ref - REF_PLACE < s.list.length) {
    var v = s.list[ref - REF_PLACE];
    var g = placeGps(v, s.c, s.cabin);
    var shown = [];
    if (g && !(g.flags & (GPS_NO_CABIN | GPS_NO_FROM))) {
      shown.push(g.header + ' ' + g.text);
    }
    if (g && g.rest) {
      shown.push('restroom ' + g.rest.text);
    }
    info = {place: v.name, decks: v.decks, area: v.neighborhood || '', shown: shown.join('; '),
            approx: !!(g && g.flags & GPS_APPROX)};
  }
  if (info) {
    info.ship = s.c.shipCode;
    info.start = startReason(ctx);
  }
  return info;
}

// The page a flag opens: it says the note is saved (index.js saves it).
function flagPage(info) {
  return {title: 'Map check', label: '', rows: info ? [
    {kind: ROW_PLACE, ref: 0, line1: 'Flagged', line2: info.place},
    item(0, 'Saved on your phone', 'Add details: Me > Map check')
  ] : [item(0, 'Not found', 'Go back and try again')]};
}

// ---- Route screen (docs/DESIGN.md §10.3) --------------------------------

var ROUTE_REDUCED = 1;  // shown less: the planner isn't sure (§10.3)
var ROUTE_STEPS_MAX = 8;  // the watch keeps 8, the arrival last

// "Same deck as Royal Theater", "1 deck above Royal Theater".
function deckFrom(decks, name) {
  if (!decks) {
    return 'Same deck as ' + name;
  }
  return gpstext.deckText(decks) + (decks > 0 ? ' above ' : ' below ') + name;
}

// A route page with only a message in its lead line.
function routeMessage(title, lead) {
  return {title: title, header: '', lead: lead, steps: [], big: '', small: {decks: 0, text: ''}, flags: 0};
}

// The steps, at most ROUTE_STEPS_MAX with the arrival kept last.
function capSteps(list) {
  return list.length <= ROUTE_STEPS_MAX ? list : list.slice(0, ROUTE_STEPS_MAX - 1).concat(list.slice(-1));
}

// The Route screen for place page `ref` (a venue or an elevator bank): the route
// from where you are (§10.4), or with `rest` the one from the venue to its closest
// restroom. Returns {ref, rest, title, header, lead, steps: [{glyph, text}], big,
// small: {decks, text}, flags}: `lead` is a line above the steps (`Same area ·
// your deck`, or a message when there's no route), `big` and `small` the lines
// under them (the summary; for a restroom, its deck and how it relates to the
// venue).
// The Route screen to your stateroom (`Take me to my cabin`), from where
// routestart.js says you are. `from` is where it starts (a venue's name), or
// '' when that's the cabin itself (nothing to walk).
function cabinRoutePage(s, ctx) {
  var ship = s.c.shipCode;
  var room = ctx.bundle ? stateroom(s.c) : '';
  var spot = room ? shipmap.cabin(ship, room) : null;
  var page;
  if (!room) {
    page = routeMessage('Your cabin', 'Add your stateroom on the phone for walking directions');
  } else if (!spot) {
    page = routeMessage('Your cabin', 'Your cabin isn\'t on the map');
  } else {
    var best = bestRoute([spot], s.c, s.cabin);
    if (best.flags) {
      page = routeMessage('Your cabin', 'No route found');
    } else if (best.start.kind === 'cabin') {
      page = routeMessage('Your cabin', best.start.said ? 'You\'re at your cabin' : 'No starred event on now to start from');
    } else {
      page = placeRoute({name: 'Your cabin', short: 'Your cabin'}, best,
                        {units: s.c.settings.units, sides: s.c.sides, banks: shipmap.banks(ship)});
      page.from = startName(best.start, ctx.bundle, s.c.settings);
    }
  }
  page.ref = REF_CABIN;
  page.rest = false;
  return page;
}

// The Route screen to the closest restroom from where routestart.js says you
// are (`Nearest bathroom`): from a starred event on now, else the cabin.
// `from` is where it starts, as for cabinRoutePage.
// With `deck` (`closest restroom on deck 5`, D10), the closest one on that deck.
function restHerePage(s, ctx, deck) {
  var ship = s.c.shipCode;
  var page = null;
  if (!ctx.bundle || !shipmap.data(ship)) {
    page = routeMessage('Restroom', 'No route found');
  } else {
    var finder = venues.bundleFinder(ctx.bundle, s.c.settings);
    var room = stateroom(s.c);
    var start = startOf(s.c, undefined, room);
    var at = start.venue ? spotsOf(ship, finder.entry(start.venue), s.cabin)[0] :
      start.cabin && start.kind !== 'cabin' ? shipmap.cabin(ship, start.cabin) : null;
    var name = at ? startName(start, ctx.bundle, s.c.settings) : '';
    if (!at && room) {
      at = shipmap.cabin(ship, room);
      name = 'Your cabin';
    }
    if (!at) {
      page = routeMessage('Restroom', 'Add your stateroom on the phone for walking directions');
    } else {
      // "1 deck below your cabin", "CLOSEST TO YOUR CABIN".
      page = restroomRoute({name: name, short: name === 'Your cabin' ? 'your cabin' : name}, at, ship,
                           {units: s.c.settings.units, sides: s.c.sides, banks: shipmap.banks(ship), deck: deck,
                            gender: s.c.settings.restroomFor});
      page.from = name;
    }
  }
  page.ref = deck ? REF_REST_DECK + deck : REF_REST_HERE;
  page.rest = false;
  return page;
}

// What a Route screen ref goes to: {name, short, to (spots), venue (a place's
// entry)}, or null. An elevator bank has no restroom route.
function routeTarget(s, ref, rest) {
  var ship = s.c.shipCode;
  if (ref >= REF_BANK && ref < REF_BANK + s.banks.length && !rest) {
    var b = s.banks[ref - REF_BANK];
    return {name: b.name, short: b.name, to: b.spots};
  }
  if (ref >= REF_PLACE && ref - REF_PLACE < s.list.length) {
    var v = s.list[ref - REF_PLACE];
    var finder = venues.venueFinder(ship, (s.c.settings.venues || {})[ship], (s.c.settings.me || {}).deck);
    return {name: v.name, short: finder.short(v.name) || v.name, to: spotsOf(ship, v, s.cabin), venue: v};
  }
  if (ref > REF_TO_CABIN && ref < REF_TO_CABIN * 2 && !rest) {
    // A cabin said by voice: only in the ref, nothing kept (D11).
    var name = 'Cabin ' + (ref - REF_TO_CABIN);
    return {name: name, short: name, to: [shipmap.cabin(ship, ref - REF_TO_CABIN)].filter(Boolean)};
  }
  return null;
}

// Where a route starts, as a FROM row says it: `Your cabin`, `Cabin 8200` (said)
// or a venue's short name.
function startName(start, bundle, settings) {
  if (start.kind === 'cabin') {
    return 'Your cabin';
  }
  if (start.cabin) {
    return 'Cabin ' + start.cabin;
  }
  return venues.bundleFinder(bundle, settings).short(start.venue) || start.venue || '';
}

// Where routes start now, as a FROM row says it, or '' for nowhere.
function startNow(ctx) {
  if (!ctx.bundle || !ctx.bundle.sailDate) {
    return '';
  }
  var s = setup(ctx);
  var room = stateroom(s.c);
  var st = startOf(s.c, undefined, room);
  return st.kind === 'none' ? '' : startName(st, ctx.bundle, s.c.settings);
}

// Voice (voicecard.js): the nearest of the Route screen refs `refs` (places,
// elevator banks, spoken cabins) by the planner's route from where routes start
// now (§10.4), as the closest restroom is chosen. Returns {ref, from (where it
// starts: `Your cabin` or a venue's short name), name (the target's), at (the full name of the venue
// it starts at, else ''), header, flags}; flags GPS_NO_CABIN (nowhere to start)
// or GPS_NO_FROM (no route, or nothing on the map) with no route.
function nearestRef(refs, ctx) {
  var s = setup(ctx);
  var spots = [], owner = [], names = {};
  refs.forEach(function(ref) {
    var t = routeTarget(s, ref, false);
    names[ref] = t ? t.name : '';
    (t ? t.to : []).forEach(function(p) {
      spots.push(p);
      owner.push(ref);
    });
  });
  if (!ctx.bundle || !ctx.bundle.sailDate || !spots.length) {
    return {ref: refs[0], name: names[refs[0]], from: '', at: '', header: '', flags: GPS_NO_FROM};
  }
  var best = bestRoute(spots, s.c, s.cabin);
  if (best.flags) {
    return {ref: refs[0], name: names[refs[0]], from: '', at: '', header: '', flags: best.flags};
  }
  var i = spots.indexOf(best.route.to);
  if (i === -1) {
    // A reduced answer names no spot: the nearest as it measures them.
    var f = best.from;
    var score = function(p) { return Math.abs(p.deck - f.deck) * 10 + Math.abs(p.a - f.a); };
    i = 0;
    spots.forEach(function(p, k) {
      if (score(p) < score(spots[i])) {
        i = k;
      }
    });
  }
  var finder = venues.bundleFinder(ctx.bundle, s.c.settings);
  var entry = best.start.kind === 'cabin' || !best.start.venue ? null : finder.entry(best.start.venue);
  return {ref: owner[i], name: names[owner[i]], flags: 0, header: best.header, kind: best.start.kind,
          from: startName(best.start, ctx.bundle, s.c.settings),
          at: entry ? entry.name : best.start.cabin && best.start.kind !== 'cabin' ? 'Cabin ' + best.start.cabin : ''};
}

// The Route screen ref for a directory place or elevator bank named `name`, or -1.
function refOf(name, ctx) {
  var s = setup(ctx);
  for (var i = 0; i < s.list.length; i++) {
    if (s.list[i].name === name) {
      return REF_PLACE + i;
    }
  }
  for (var k = 0; k < s.banks.length; k++) {
    if (s.banks[k].name === name) {
      return s.banks[k].ref;
    }
  }
  return -1;
}

// The Route screen refs of the elevator banks.
function bankRefs(ctx) {
  return setup(ctx).banks.map(function(b) { return b.ref; });
}

function routePage(ref, rest, ctx) {
  var s = setup(ctx);
  if (ref === REF_CABIN) {
    return cabinRoutePage(s, ctx);
  }
  if (ref === REF_REST_HERE) {
    return restHerePage(s, ctx);
  }
  if (ref > REF_REST_DECK && ref < REF_REST_DECK + 100) {
    return restHerePage(s, ctx, ref - REF_REST_DECK);
  }
  var ship = s.c.shipCode;
  var opts = {units: s.c.settings.units, sides: s.c.sides, banks: shipmap.banks(ship), gender: s.c.settings.restroomFor};
  var target = routeTarget(s, ref, rest);
  var v = target && target.venue;
  var page;
  var problem = null;
  if (!ctx.bundle || !target || !target.to.length) {
    page = routeMessage('Not found', 'Go back and try again');
    if (ctx.bundle && target && v) {
      problem = spotProblem(v, target.to);
    }
  } else {
    var best = bestRoute(target.to, s.c, s.cabin);
    if (rest) {
      page = restroomRoute(target, best.route ? best.route.to || target.to[0] : target.to[0], ship, opts);
      if (!page.steps.length) {
        problem = {key: 'no-restroom:' + target.name, place: target.name, text: 'no restroom found from it'};
      }
    } else if (best.flags & GPS_NO_CABIN) {
      page = routeMessage(target.name, 'Add your stateroom on the phone for walking directions');
    } else if (best.flags) {
      page = routeMessage(target.name, 'No route found');
      problem = {key: 'no-route:' + target.name, place: target.name, text: 'no route found to it'};
    } else {
      page = placeRoute(target, best, opts);
    }
  }
  if (problem) {
    page.problem = problem;
  }
  page.ref = ref;
  page.rest = !!rest;
  return page;
}

// The Route screen to an event (Home's NEXT, §4.1): `ev` is {start (cruise
// minutes), venue and title (as the watch has them, maybe cut short)}. The route starts
// where you'll be before the event (§10.4). As routePage, with `start` in place
// of ref and rest, and no summary: `event` puts the event's time and title
// under the steps.
function eventRoutePage(ev, ctx) {
  var s = setup(ctx);
  var ship = s.c.shipCode;
  var found = eventAt(ev, s.c);
  var name = found ? found.venue : String(ev.venue || '');
  var target = null;
  var problem = null;
  if (ctx.bundle && name && shipmap.data(ship)) {
    var v = venues.bundleFinder(ctx.bundle, s.c.settings).entry(name);
    target = {name: v.name, short: v.short || v.name, to: spotsOf(ship, v, s.cabin)};
    problem = spotProblem(v, target.to);
  }
  var page;
  if (!target || !target.to.length) {
    page = routeMessage(name || 'Not found', 'No route found');
  } else {
    var best = bestRoute(target.to, s.c, s.cabin, {start: ev.start});
    if (best.flags & GPS_NO_CABIN) {
      page = routeMessage(target.name, 'Add your stateroom on the phone for walking directions');
    } else if (best.flags) {
      page = routeMessage(target.name, 'No route found');
      problem = {key: 'no-route:' + target.name, place: target.name, text: 'no route found to it'};
    } else {
      page = placeRoute(target, best, {units: s.c.settings.units, sides: s.c.sides, banks: shipmap.banks(ship)});
      page.small = {decks: 0, text: ''};
    }
  }
  if (problem) {
    page.problem = problem;
  }
  page.ref = 0;
  page.rest = false;
  page.start = ev.start;
  // Under the steps: the event's time and title (the watch sends its clock style
  // and its own copy of the title, used when the phone's events differ).
  page.event = {start: ev.start, title: found ? found.title : String(ev.title || '')};
  return page;
}

// The day's event the watch means: the one starting then at its venue (the
// watch's copy may be cut short), or null.
function eventAt(ev, c) {
  var sent = String(ev.venue || '');
  if (!c.bundle || !sent) {
    return null;
  }
  var sailDays = slice.daysFromIso(c.bundle.sailDate);
  return slice.buildEvents(c.bundle, c.settings, c.stars, slice.cruiseDayIndex(ev.start), sailDays)
    .filter(function(e) { return e.start === ev.start && e.venue && e.venue.indexOf(sent) === 0; })[0] || null;
}

// Only walking, on one deck, within one of Fore / Mid / Aft.
function sameArea(r, from, banks) {
  var to = r.to;
  return !gpstext.reduced(r) && to && from && to.deck === from.deck && banks &&
         gpstext.zone(to.a, banks) === gpstext.zone(from.a, banks) &&
         r.steps.every(function(st) { return st.do === 'walk'; });
}

function placeRoute(target, best, opts) {
  var r = best.route;
  var o = {units: opts.units, sides: opts.sides, banks: opts.banks, name: target.name};
  var page = {title: target.name, header: best.header, lead: '', steps: capSteps(gpstext.steps(r, best.from, o)),
              big: '', small: gpstext.summary(r, best.from, o), flags: gpstext.reduced(r) ? ROUTE_REDUCED : 0};
  if (sameArea(r, best.from, opts.banks)) {
    // `Same area · your deck`, one walk and the arrival; no summary.
    page.lead = 'Same area' + (best.start.kind === 'cabin' ? DOT + 'your deck' : '');
    page.small = {decks: 0, text: ''};
  }
  return page;
}

// From the venue's entrance `at` to its closest restroom: header `CLOSEST TO
// ROYAL THEATER`, and under the steps the restroom's deck and position.
function restroomRoute(target, at, ship, opts) {
  var title = 'Restroom';
  var found = shipmap.restroom(ship, at, {deck: opts.deck || 0, gender: opts.gender});
  if (!found) {
    return routeMessage(title, opts.deck ? 'No restroom on Deck ' + opts.deck + ' on the map' : 'No restroom found');
  }
  var r = found.route;
  if (!r.to) {
    r.to = {deck: found.deck, a: found.a, x: found.x};
  }
  var o = {units: opts.units, sides: opts.sides, banks: opts.banks, name: title};
  var where = 'Deck ' + found.deck + (opts.banks ? DOT + gpstext.zone(found.a, opts.banks) : '');
  return {title: title, header: (opts.deck ? 'DECK ' + opts.deck + ' FROM ' : 'CLOSEST TO ') + target.short.toUpperCase(), lead: '',
          steps: capSteps(gpstext.steps(r, at, o)), big: where,
          small: {decks: 0, text: deckFrom(found.deck - at.deck, target.short)},
          flags: gpstext.reduced(r) ? ROUTE_REDUCED : 0};
}

// The ROUTE_PAGE message (without msg_type): the page as lines for the watch
// (pagelines.js); on the Round 2 the header goes in the top bar's label. An
// event's route echoes its start. opts: {round, h24}.
function routeMsg(page, opts) {
  opts = opts || {};
  var m = {dir_ref: page.ref, route_rest: page.rest ? 1 : 0, route: pagelines.encode(pagelines.routeLines(page, opts))};
  if (opts.round && page.header) {
    // The label line is short: "NEAR ROYAL THEATER" for "CLOSEST TO ROYAL THEATER".
    m.dir_label = pack.cutText(page.header.replace(/^CLOSEST TO /, 'NEAR '), TEXT_MAX);
  }
  if (page.start !== undefined) {
    m.route_start = page.start;
  }
  return m;
}

// What every page needs: the context with defaults, the directory's places,
// the elevator banks and the cabin deck. Also applies the ship's port/starboard
// settings from the Help page (§12.7): the flip to the map, `sides` (confirmed
// on board) to the route wording.
function setup(ctx) {
  var bundle = ctx.bundle || {};
  var settings = ctx.settings || {};
  var shipCode = (bundle.ship && bundle.ship.code) || '';
  var sides = (settings.shipSides || {})[shipCode] || {};
  if (shipmap.data(shipCode)) {
    shipmap.setFlip(shipCode, {all: sides.all, decks: sides.decks});
  }
  return {
    c: {bundle: ctx.bundle, settings: settings, stars: ctx.stars || {}, now: ctx.now || new Date(),
        shipCode: shipCode, sides: sides.confirmed === true, spoken: ctx.spoken, from: ctx.from},
    list: places(shipCode, (settings.venues || {})[shipCode]),
    banks: banksOf(shipCode),
    cabin: L.cabinDeck((settings.me || {}).deck)
  };
}

// ctx: {bundle, settings, stars, now (Date)}. Returns {ref, title, label,
// rel (decks from the cabin, or null), where and gps (place pages), rows}.
function buildPage(ref, ctx) {
  var s = setup(ctx);
  var c = s.c, list = s.list, banks = s.banks, cabin = s.cabin;
  function placeRef(v) {
    return REF_PLACE + list.indexOf(v);
  }
  var page;
  if (ref === REF_AREAS) {
    page = areasPage(list, banks);
  } else if (ref > REF_DECK && ref < REF_AREA) {
    page = deckPage(list, ref - REF_DECK, cabin, placeRef, banks);
  } else if (ref >= REF_AREA && ref < REF_AREA + AREA_KEYS.length) {
    page = areaPage(list, AREA_KEYS[ref - REF_AREA], cabin, placeRef);
  } else if (ref === REF_ELEVATORS && banks.length) {
    page = elevatorsPage(banks, shipDecks(list, banks));
  } else if (ref >= REF_BANK && ref < REF_BANK + banks.length) {
    page = bankPage(banks[ref - REF_BANK], c, cabin, shipDecks(list, banks));
  } else if (ref >= REF_PLACE && ref - REF_PLACE < list.length) {
    page = placePage(list[ref - REF_PLACE], c, cabin);
  } else if (ref >= REF_FLAG) {
    page = flagPage(flagInfo(ref - REF_FLAG, ctx));
  } else if (ref === REF_DECKS) {
    page = decksPage(list, cabin);
  } else {
    // A stale ref, e.g. venue edits changed the list meanwhile.
    page = {title: 'Ship', label: '', rows: [item(0, 'Not found', 'Go back and try again')]};
  }
  page.ref = ref;
  if (page.rel === undefined) {
    page.rel = null;
  }
  // Place pages (venues and elevator banks) on a mapped ship end with Flag a
  // map problem.
  if (c.bundle && shipmap.data(c.shipCode) && ref >= REF_BANK && ref < REF_FLAG && (page.where || page.bank)) {
    page.rows.push(flagRow(ref));
  }
  return page;
}

// Per row, little-endian: uint8 kind, uint16 ref, int32 start, uint16 minutes,
// uint8 flags, then line1 and line2 as uint8 length and UTF-8 bytes.
function encodeRow(r) {
  var line1 = pack.utf8(r.line1 || '', LINE1_MAX);
  var line2 = pack.utf8(r.line2 || '', LINE2_MAX);
  var start = r.start === undefined ? slice.NO_TIME : r.start | 0;
  var minutes = Math.max(0, Math.min(0xFFFF, r.minutes | 0));
  var ref = (r.ref | 0) & 0xFFFF;
  return [r.kind & 255, ref & 255, ref >> 8,
          start & 255, (start >> 8) & 255, (start >> 16) & 255, (start >> 24) & 255,
          minutes & 255, minutes >> 8, (r.flags | 0) & 255,
          line1.length].concat(line1, [line2.length], line2);
}

// Rows as bytes: as many as fit in `maxBytes` (ROWS_MAX_BYTES by default), and
// a last row saying how many were left out.
function packRows(rows, maxBytes) {
  maxBytes = maxBytes || ROWS_MAX_BYTES;
  var bytes = [];
  var more = {kind: ROW_ITEM, ref: 0, line1: '', line2: 'The rest are on your phone'};
  var reserve = ROW_FIXED + 2 + LINE1_MAX + LINE2_MAX;
  for (var i = 0; i < rows.length; i++) {
    var b = encodeRow(rows[i]);
    var last = i === rows.length - 1;
    if (i >= MAX_ROWS - (last ? 0 : 1) || bytes.length + b.length + (last ? 0 : reserve) > maxBytes) {
      more.line1 = (rows.length - i) + ' more';
      return bytes.concat(encodeRow(more));
    }
    bytes = bytes.concat(b);
  }
  return bytes;
}

// The heading row as the watch gets it: its flags say what Select and Hold
// Select do, and line 2 is the Route screen's header until its page comes
// (the area is on the card).
function headingRow(page, r) {
  var acts = pagelines.placeActions(page);
  return {kind: ROW_PLACE, ref: 0, line1: r.line1,
          line2: acts.route ? page.gps.header : '',
          flags: (acts.place ? HEAD_PLACE : 0) | (acts.route ? HEAD_ROUTE : 0) | (acts.rest ? HEAD_REST : 0)};
}

// The DIR_PAGE message (without msg_type) for a page. A page that starts with
// a heading gets its card as lines (pagelines.js) for the watch it is sent
// to: opts.round for the Round 2.
function message(page, opts) {
  var m = {
    dir_ref: page.ref,
    dir_title: (page.title || '').slice(0, TEXT_MAX),
    dir_label: (page.label || '').slice(0, TEXT_MAX)
  };
  var rows = page.rows;
  var maxBytes = ROWS_MAX_BYTES;
  if (rows.length && rows[0].kind === ROW_PLACE) {
    m.dir_lines = pagelines.encode(pagelines.placeLines(page, opts));
    rows = [headingRow(page, rows[0])].concat(rows.slice(1));
    maxBytes = Math.min(ROWS_MAX_BYTES, PAGE_MAX_BYTES - m.dir_lines.length);
  }
  m.dir_rows = packRows(rows, maxBytes);
  if (page.rel !== null && page.rel !== undefined) {
    m.dir_rel = page.rel;
  }
  return m;
}

module.exports = {
  eventsAt: eventsAt, REF_DECKS: REF_DECKS, REF_AREAS: REF_AREAS, REF_DECK: REF_DECK, REF_AREA: REF_AREA, REF_PLACE: REF_PLACE,
  REF_ELEVATORS: REF_ELEVATORS, REF_BANK: REF_BANK, REF_FLAG: REF_FLAG, REF_CABIN: REF_CABIN, REF_REST_HERE: REF_REST_HERE,
  REF_TO_CABIN: REF_TO_CABIN, REF_REST_DECK: REF_REST_DECK, stateroomOf: stateroom, spokenStart: spokenStart,
  spokenEnded: spokenEnded, startNow: startNow, nearestRef: nearestRef, refOf: refOf, bankRefs: bankRefs,
  ROW_HEADER: ROW_HEADER, ROW_ITEM: ROW_ITEM, ROW_EVENT: ROW_EVENT, ROW_PLACE: ROW_PLACE, ROW_MUTED: ROW_MUTED,
  AREA_KEYS: AREA_KEYS, MAX_ROWS: MAX_ROWS, ROWS_MAX_BYTES: ROWS_MAX_BYTES,
  GPS_APPROX: GPS_APPROX, GPS_NO_CABIN: GPS_NO_CABIN, GPS_NO_FROM: GPS_NO_FROM,
  places: places, deckRanges: deckRanges, bankDecksText: bankDecksText, buildPage: buildPage,
  encodeRow: encodeRow, packRows: packRows, message: message, HEAD_PLACE: HEAD_PLACE, HEAD_ROUTE: HEAD_ROUTE,
  HEAD_REST: HEAD_REST, PAGE_MAX_BYTES: PAGE_MAX_BYTES,
  ROUTE_REDUCED: ROUTE_REDUCED, ROUTE_STEPS_MAX: ROUTE_STEPS_MAX,
  routePage: routePage, eventRoutePage: eventRoutePage, routeMsg: routeMsg,
  startReason: startReason, flagInfo: flagInfo
};
