#!/usr/bin/env node
// Re-seed the label file build_places.js reads from an existing places-<SHIP>.js, for when the deck-plan SVGs
// aren't at hand (a cloud session): every venue spot, restroom, stairwell, elevator lobby and generic kind
// becomes one label, so build_places.js gives back the same file. Then edit places-<SHIP>.overrides.json (add,
// drop, rename) and run build_places.js to apply Royal app fixes. The PC's extract_places.py stays the way to
// redo a ship from a new profile.
//
// Usage: node tools/shipmap/places_to_labels.js <places.js> <out labels.json>
'use strict';
var fs = require('fs');
var P = require(require('path').resolve(process.argv[2]));
var labels = [];
var id = 0;
function add(deck, a, x, text, extra) {
  var l = {id: id++, deck: deck, text: text, a: a, x: x, parts: 1, conf: 100};
  Object.keys(extra || {}).forEach(function(k) { l[k] = extra[k]; });
  labels.push(l);
}
Object.keys(P.venues).forEach(function(n) {
  P.venues[n].forEach(function(p) { add(p[0], p[1], p[2], n.toUpperCase()); });
});
Object.keys(P.restrooms).forEach(function(d) {
  P.restrooms[d].forEach(function(p) { add(Number(d), p[0], p[1], '(wc)', {conf: 0}); });
});
var KIND_TEXT = {bar: 'BAR', pool: 'SWIMMING POOL', whirlpool: 'WHIRLPOOL'};
Object.keys(P.other).forEach(function(k) {
  var parts = k.split(':');
  P.other[k].forEach(function(p) { add(Number(parts[1]), p[0], p[1], KIND_TEXT[parts[0]]); });
});
var banks = {};
Object.keys(P.banks).forEach(function(b) {
  var bk = P.banks[b];
  banks[b] = bk.a;
  bk.decks.forEach(function(d) {
    [bk.port, bk.starboard].forEach(function(x) {
      if (x !== null) { add(d, bk.a, x, 'ELEV', {parts: 5}); }
    });
  });
});
var stairSteps = [];
P.stairs.forEach(function(s) {
  s[2].forEach(function(d) { stairSteps.push({deck: d, a: s[0], x: s[1], len_m: 3, wide_m: 3}); });
});
fs.writeFileSync(process.argv[3], JSON.stringify({ship: P.ship, banks: banks, labels: labels, stairSteps: stairSteps}));
