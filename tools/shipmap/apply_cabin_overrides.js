// Applies tools/shipmap/cabins-<SHIP>.overrides.json to src/pkjs/data/cabins-<SHIP>.js.
// Run from the repo root after extract_cabins.py (which doesn't know about the
// overrides), or on its own after editing the overrides:
//   node tools/shipmap/apply_cabin_overrides.js [HM]
// Idempotent: a cabin already at the override position is left alone.
// test/pkjs/shipmap-data.test.js checks the overrides are applied.
'use strict';
var fs = require('fs');
var path = require('path');

var ROOT = path.join(__dirname, '..', '..');

// Cabin numbers of a run as [{n, a}], in run order.
function expand(r) {
  var out = [];
  for (var k = 0; k < r[1]; k++) {
    var a = r[1] > 1 ? r[3] + (r[4] - r[3]) * k / (r[1] - 1) : r[3];
    out.push({n: r[0] + r[2] * k, a: Math.round(a * 10) / 10});
  }
  return out;
}

// Runs for a list of consecutive cabins of one row (same step, same x).
function runOf(list, step, x) {
  if (list.length === 1) {
    return [list[0].n, 1, 0, list[0].a, list[0].a, x];
  }
  return [list[0].n, list.length, step, list[0].a, list[list.length - 1].a, x];
}

function findRun(data, cabin) {
  var ids = Object.keys(data.decks);
  for (var i = 0; i < ids.length; i++) {
    var runs = data.decks[ids[i]].runs;
    for (var j = 0; j < runs.length; j++) {
      var r = runs[j];
      var k = r[2] === 0 ? (cabin === r[0] ? 0 : -1) : (cabin - r[0]) / r[2];
      if (k >= 0 && k < r[1] && k === Math.floor(k)) {
        return {deck: ids[i], runs: runs, j: j, k: k};
      }
    }
  }
  return null;
}

function apply(data, o) {
  (o.move || []).forEach(function(m) {
    var f = findRun(data, m.cabin);
    if (!f) {
      throw new Error('cabin ' + m.cabin + ' not in the data');
    }
    var r = f.runs[f.j];
    var cabins = expand(r);
    var x = m.x === undefined ? r[5] : m.x;
    if (r[1] === 1 && r[3] === m.a && r[5] === x) {
      return;
    }
    var before = cabins.slice(0, f.k), after = cabins.slice(f.k + 1);
    var repl = [];
    if (before.length) { repl.push(runOf(before, r[2], r[5])); }
    repl.push([m.cabin, 1, 0, m.a, m.a, x]);
    if (after.length) { repl.push(runOf(after, r[2], r[5])); }
    Array.prototype.splice.apply(f.runs, [f.j, 1].concat(repl));
  });
  (o.add || []).forEach(function(m) {
    if (findRun(data, m.cabin)) {
      return;
    }
    data.decks[String(m.deck)].runs.push([m.cabin, 1, 0, m.a, m.a, m.x]);
  });
  return data;
}

// extract_cabins.py writes positions with one decimal ("13.0", "-0.0");
// keep that format so a rebuild changes only the overridden cabins.
function f1(v) {
  return Object.is(v, -0) ? '-0.0' : v.toFixed(1);
}

function serialize(d) {
  var decks = Object.keys(d.decks).map(function(id) {
    var k = d.decks[id];
    var runs = k.runs.map(function(r) {
      return '[' + [r[0], r[1], r[2], f1(r[3]), f1(r[4]), f1(r[5])].join(',') + ']';
    });
    var stairs = k.stairs.map(function(s) { return '[' + f1(s[0]) + ',' + f1(s[1]) + ']'; });
    return JSON.stringify(id) + ':{"runs":[' + runs.join(',') + '],"stairs":[' + stairs.join(',') + ']}';
  });
  return '{"ship":' + JSON.stringify(d.ship) + ',"unit":' + JSON.stringify(d.unit) +
    ',"banks":{"fwd":' + f1(d.banks.fwd) + ',"aft":' + f1(d.banks.aft) + '},"decks":{' + decks.join(',') + '}}';
}

function build(ship) {
  var file = path.join(ROOT, 'src', 'pkjs', 'data', 'cabins-' + ship + '.js');
  var over = JSON.parse(fs.readFileSync(path.join(__dirname, 'cabins-' + ship + '.overrides.json'), 'utf8'));
  var src = fs.readFileSync(file, 'utf8').split('\n');
  var data = apply(JSON.parse(src[1].replace(/^module\.exports = /, '').replace(/;$/, '')), over);
  var head = src[0].replace(/ Do not edit by hand\.$/, '');
  if (head.indexOf('apply_cabin_overrides') < 0) {
    head += ' Hand-checked fixes (tools/shipmap/cabins-' + ship + '.overrides.json) are applied by tools/shipmap/apply_cabin_overrides.js.';
  }
  return head + ' Do not edit by hand.\nmodule.exports = ' + serialize(data) + ';\n';
}

if (require.main === module) {
  var ship = process.argv[2] || 'HM';
  fs.writeFileSync(path.join(ROOT, 'src', 'pkjs', 'data', 'cabins-' + ship + '.js'), build(ship));
}
module.exports = {apply: apply, build: build, serialize: serialize};
