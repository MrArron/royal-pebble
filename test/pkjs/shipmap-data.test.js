// Checks the generated ship map data for the Ship GPS (src/pkjs/data/*-<SHIP>.js)
// against itself and the venue table, for every mapped ship.
// Run: node test/pkjs/shipmap-data.test.js
var assert = require('assert');
var venues = require('../../src/pkjs/venues');

var tests = [];
function test(name, fn) { tests.push({name: name, fn: fn}); }

// What differs between ships. onDeck: whether a cabin number belongs on a deck.
var SHIPS = {
  HM: {
    decks: [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 15, 16, 17, 18],   // no deck 13
    length: 362.1,
    halfBeam: 33,   // generous: widest point with the overhangs
    cabins: 2856,
    restrooms: 23,
    // Medical Center is on deck 2, which has no walkways; CocoCay is ashore.
    unplaced: ['Medical Center', 'Perfect Day at CocoCay'],
    onDeck: function(n, d) { return n.indexOf(String(d)) === 0; },
    // The Perfect Storm's launch area is on 18; its deck 15 spot is the slide run.
    otherDeck: ['The Perfect Storm Waterslides'],
    sources: ['svg', 'app'],   // every conflict says what each of these shows
    needsHow: false
  },
  EX: {
    decks: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
    length: 311.1,
    halfBeam: 25,
    cabins: 1667,
    restrooms: 27,
    unplaced: ['Perfect Day at CocoCay'],
    // Deck 10 is numbered 12xx-16xx and the deck 12 suites 18xx.
    onDeck: function(n, d) {
      return d === (n >= 1800 && n < 1900 ? 12 : n >= 1200 && n < 1700 ? 10 : Math.floor(n / 1000));
    },
    otherDeck: [],
    sources: ['svg', 'app'],   // every conflict says what each of these shows
    needsHow: true             // every open entry says what to do on board
  }
};

Object.keys(SHIPS).forEach(function(ship) {
  var S = SHIPS[ship];
  var C = require('../../src/pkjs/data/cabins-' + ship);
  var P = require('../../src/pkjs/data/places-' + ship);
  var W = require('../../src/pkjs/data/walkways-' + ship);
  var TABLE = venues.builtIn(ship);
  var DECKS = S.decks;

  function onShip(a, x) {
    return a >= 0 && a <= S.length && Math.abs(x) <= S.halfBeam;
  }

  // Every cabin number from the runs: {number: [deck, a, x]}.
  function allCabins() {
    var out = {};
    Object.keys(C.decks).forEach(function(d) {
      C.decks[d].runs.forEach(function(r) {
        for (var k = 0; k < r[1]; k++) {
          var n = r[0] + k * r[2];
          assert.ok(!out[n], 'cabin ' + n + ' twice');
          out[n] = [Number(d), r[1] > 1 ? r[3] + (r[4] - r[3]) * k / (r[1] - 1) : r[3], r[5]];
        }
      });
    });
    return out;
  }

  function shipTest(name, fn) { test(ship + ' ' + name, fn); }

  shipTest('data: every file is for this ship', function() {
    [C, P, W, require('../../src/pkjs/data/conflicts-' + ship)].forEach(function(d) {
      assert.strictEqual(d.ship, ship);
    });
  });

  shipTest('cabins: ' + S.cabins + ' numbers, each on its own deck and on the ship', function() {
    var cabins = allCabins();
    var numbers = Object.keys(cabins);
    assert.strictEqual(numbers.length, S.cabins);
    numbers.forEach(function(n) {
      var c = cabins[n];
      assert.ok(S.onDeck(n, c[0]), 'cabin ' + n + ' on deck ' + c[0]);
      assert.ok(onShip(c[1], c[2]), 'cabin ' + n + ' off the ship');
    });
  });

  if (ship === 'HM') {
    shipTest('cabin overrides: applied, and 14146 sits between 14144 and 14148', function() {
      var fs = require('fs');
      var path = require('path');
      var over = JSON.parse(fs.readFileSync(path.join(__dirname, '../../tools/shipmap/cabins-HM.overrides.json'), 'utf8'));
      var cabins = allCabins();
      over.move.forEach(function(m) {
        assert.ok(Math.abs(cabins[m.cabin][1] - m.a) < 0.05, 'cabin ' + m.cabin + ' at its override spot');
      });
      over.add.forEach(function(m) {
        assert.deepStrictEqual([cabins[m.cabin][0], cabins[m.cabin][1], cabins[m.cabin][2]], [m.deck, m.a, m.x]);
      });
      assert.ok(cabins[14146][1] > cabins[14144][1] && cabins[14146][1] < cabins[14148][1], '14146 between 14144 and 14148');
      assert.strictEqual(cabins[14146][2], cabins[14144][2], '14146 on the same side and row as 14144');
      assert.ok(cabins[14142][1] > cabins[14140][1] && cabins[14142][1] < cabins[14144][1], '14142 still between 14140 and 14144');
      assert.ok(cabins[11677][1] > cabins[11675][1], '11677 aft of 11675');
      var built = require('../../tools/shipmap/apply_cabin_overrides').build('HM');
      assert.strictEqual(built, fs.readFileSync(path.join(__dirname, '../../src/pkjs/data/cabins-HM.js'), 'utf8'),
        'cabins-HM.js is current: run node tools/shipmap/apply_cabin_overrides.js');
    });
  }

  shipTest('banks: same spot in cabins and places, real decks only', function() {
    assert.strictEqual(C.banks.fwd, P.banks.fwd.a);
    assert.strictEqual(C.banks.aft, P.banks.aft.a);
    assert.ok(P.banks.fwd.a < P.banks.aft.a);
    ['fwd', 'aft'].forEach(function(k) {
      var b = P.banks[k];
      b.decks.forEach(function(d) { assert.ok(DECKS.indexOf(d) !== -1, k + ' deck ' + d); });
      assert.ok(b.port < 0 && b.starboard > 0, k + ' lobby doors');
      assert.deepStrictEqual(b.decks.slice().sort(function(p, q) { return p - q; }), b.decks);
    });
  });

  shipTest('venue spots: every name is in the venue table, on a real deck', function() {
    Object.keys(P.venues).forEach(function(name) {
      var v = TABLE.venues[name];
      assert.ok(v, name + ' is not in the venue table');
      P.venues[name].forEach(function(p) {
        assert.ok(DECKS.indexOf(p[0]) !== -1, name + ' deck ' + p[0]);
        assert.ok(onShip(p[1], p[2]), name + ' off the ship');
        if (v.decks.length && S.otherDeck.indexOf(name) === -1) {
          assert.ok(v.decks.indexOf(p[0]) !== -1, name + ' spot on deck ' + p[0] + ', table says ' + v.decks);
        }
      });
    });
  });

  shipTest('venue spots: only the known approximate ones have none', function() {
    var missing = Object.keys(TABLE.venues).filter(function(n) { return !P.venues[n]; }).sort();
    assert.deepStrictEqual(missing, S.unplaced);
  });

  // Source conflicts (tools/shipmap/conflicts-<SHIP>.json): settled only on board.
  shipTest('conflicts: well formed, every venue in the table, open until checked on board', function() {
    var cf = require('../../tools/shipmap/conflicts-' + ship + '.json');
    var ids = {};
    assert.ok(cf.conflicts.length > 0);
    cf.conflicts.forEach(function(c) {
      assert.ok(/^[a-z0-9-]+$/.test(c.id) && !ids[c.id], 'id ' + c.id);
      ids[c.id] = true;
      assert.ok(cf.statuses.indexOf(c.status) !== -1, c.id + ' status');
      ['kind', 'using', 'check'].concat(S.sources).forEach(function(k) {
        assert.ok(typeof c[k] === 'string' && c[k], c.id + ' ' + k);
      });
      assert.ok(c.venues || c.deck || c.whole, c.id + ' names venues, a deck or the whole ship');
      if (c.deck) { assert.ok(DECKS.indexOf(c.deck) !== -1, c.id + ' deck'); }
      (c.venues || []).forEach(function(v) { assert.ok(TABLE.venues[v], c.id + ': ' + v + ' not in the venue table'); });
      if (c.status === 'confirmed') { assert.ok(c.truth, c.id + ' confirmed without the truth'); }
    });
  });

  shipTest('conflicts: open entries are testable on board (how to check, a yes/no question)', function() {
    var cf = require('../../tools/shipmap/conflicts-' + ship + '.json');
    cf.conflicts.filter(function(c) { return c.status === 'open'; }).forEach(function(c) {
      if (S.needsHow) {
        assert.ok(/\?$/.test(c.check), c.id + ': check is a question');
        assert.ok(typeof c.how === 'string' && c.how.length >= 40, c.id + ' says how to check it on board');
        assert.ok(/Map right/.test(c.how), c.id + ' says what Map right means');
      }
      // The card shows the deck for deck entries; a whole-ship entry names none.
      if (c.kind === 'restroom') { assert.ok(c.deck, c.id + ' restroom entry names its deck'); }
    });
    var bundled = require('../../src/pkjs/data/conflicts-' + ship).conflicts;
    assert.strictEqual(bundled.length, cf.conflicts.filter(function(c) { return c.status === 'open'; }).length);
    if (S.needsHow) { bundled.forEach(function(c) { assert.ok(c.how, c.id + ' how reaches the card'); }); }
  });

  shipTest('conflicts: the phone script\'s copy is up to date (node tools/shipmap/build_conflicts.js)', function() {
    var fs = require('fs');
    var built = require('../../tools/shipmap/build_conflicts').build(ship);
    var file = fs.readFileSync(require.resolve('../../src/pkjs/data/conflicts-' + ship), 'utf8');
    assert.strictEqual(file.replace(/\r\n/g, '\n'), built);
  });

  shipTest('stairs: sorted deck lists on real decks', function() {
    P.stairs.forEach(function(s) {
      assert.ok(onShip(s[0], s[1]));
      assert.ok(s[2].length >= 1);
      s[2].forEach(function(d, i) {
        assert.ok(DECKS.indexOf(d) !== -1, 'stair deck ' + d);
        assert.ok(!i || d > s[2][i - 1]);
      });
      assert.ok(s[3] === 'core' || s[3] === 'stair');
    });
  });

  // Walkway graph: {deck: {nodes: [[id, a, x, kind]], edges: [[from, to(, '?')]], ...}}
  function deckGraph(d) {
    var g = W.decks[String(d)];
    var ids = {};
    g.nodes.forEach(function(n) {
      assert.ok(!ids[n[0]], 'deck ' + d + ' node ' + n[0] + ' twice');
      ids[n[0]] = n;
    });
    return {g: g, ids: ids};
  }

  shipTest('walkways: every deck has a graph with no dangling edges', function() {
    DECKS.forEach(function(d) {
      var dg = deckGraph(d);
      dg.g.nodes.forEach(function(n) {
        assert.ok(W.kinds[n[3]], 'deck ' + d + ' node kind ' + n[3]);
        assert.ok(onShip(n[1], n[2]), 'deck ' + d + ' node ' + n[0] + ' off the ship');
      });
      dg.g.edges.forEach(function(e) {
        assert.ok(dg.ids[e[0]] && dg.ids[e[1]], 'deck ' + d + ' edge ' + e);
        assert.ok(e.length === 2 || e[2] === '?', 'deck ' + d + ' edge flag ' + e);
      });
    });
  });

  shipTest('walkways: where a deck has a men\'s and a women\'s restroom on opposite sides, men\'s is to port', function() {
    Object.keys(W.restrooms).forEach(function(d) {
      var rows = W.restrooms[d];
      rows.forEach(function(r) {
        rows.forEach(function(o) {
          if (r[3] === 'm' && o[3] === 'w' && Math.abs(r[0] - o[0]) < 1.5 && r[1] * o[1] < 0) {
            assert.ok(r[1] < 0 && o[1] > 0, 'deck ' + d + ' at ' + r[0] + ': men\'s to port, women\'s to starboard');
          }
        });
      });
    });
  });

  shipTest('walkways: lobbies, stairs and restrooms point at real nodes', function() {
    ['fwd', 'aft'].forEach(function(k) {
      P.banks[k].decks.forEach(function(d) {
        var pair = W.lobbies[k][String(d)];
        assert.ok(pair, k + ' lobby on deck ' + d);
        var ids = deckGraph(d).ids;
        assert.ok(ids[pair[0]] && ids[pair[1]], k + ' lobby nodes on deck ' + d);
      });
    });
    W.stairs.forEach(function(s) {
      s[2].forEach(function(d, i) {
        assert.ok(deckGraph(d).ids[s[3][i]], 'stair at ' + s[0] + ' deck ' + d);
      });
    });
    var count = 0;
    Object.keys(W.restrooms).forEach(function(d) {
      W.restrooms[d].forEach(function(r) {
        count++;
        assert.ok(deckGraph(Number(d)).ids[r[2]], 'restroom deck ' + d);
        assert.ok(['m', 'w', 'mw'].indexOf(r[3]) !== -1, 'restroom kind ' + r[3]);
      });
    });
    assert.strictEqual(count, S.restrooms);
  });

  // Nodes reachable from a deck's lobbies and stairs.
  function reachable(d, certainOnly) {
    var dg = deckGraph(d);
    var adj = {};
    dg.g.edges.forEach(function(e) {
      if (certainOnly && e[2] === '?') {
        return;
      }
      (adj[e[0]] = adj[e[0]] || []).push(e[1]);
      (adj[e[1]] = adj[e[1]] || []).push(e[0]);
    });
    var seen = {};
    var todo = [];
    ['fwd', 'aft'].forEach(function(k) {
      (W.lobbies[k][String(d)] || []).forEach(function(id) { todo.push(id); });
    });
    W.stairs.forEach(function(s) {
      var i = s[2].indexOf(d);
      if (i !== -1 && s[2].length > 1) {
        todo.push(s[3][i]);
      }
    });
    while (todo.length) {
      var id = todo.pop();
      if (!seen[id]) {
        seen[id] = true;
        (adj[id] || []).forEach(function(n) { todo.push(n); });
      }
    }
    return {seen: seen, dg: dg};
  }

  shipTest('walkways: every node can reach a lobby or a stair (uncertain edges allowed)', function() {
    DECKS.forEach(function(d) {
      var r = reachable(d, false);
      var cut = r.dg.g.nodes.filter(function(n) { return !r.seen[n[0]]; });
      assert.strictEqual(cut.length, 0, 'deck ' + d + ': ' + cut.length + ' nodes cut off, e.g. ' + JSON.stringify(cut[0]));
    });
  });

  // Distance from (a, x) to the segment p-q.
  function segDist(a, x, p, q) {
    var da = q[1] - p[1], dx = q[2] - p[2];
    var len = da * da + dx * dx;
    var t = len ? Math.max(0, Math.min(1, ((a - p[1]) * da + (x - p[2]) * dx) / len)) : 0;
    var ea = p[1] + t * da - a, ex = p[2] + t * dx - x;
    return Math.sqrt(ea * ea + ex * ex);
  }

  shipTest('walkways: every cabin is within 7.5 m of a certain corridor', function() {
    var cabins = allCabins();
    var far = [];
    var byDeck = {};
    Object.keys(cabins).forEach(function(n) {
      var c = cabins[n];
      var r = byDeck[c[0]] = byDeck[c[0]] || reachable(c[0], true);
      var best = Infinity;
      r.dg.g.edges.forEach(function(e) {
        if (e[2] !== '?' && r.seen[e[0]]) {
          best = Math.min(best, segDist(c[1], c[2], r.dg.ids[e[0]], r.dg.ids[e[1]]));
        }
      });
      if (best > 7.5) {
        far.push(n + ' (' + best.toFixed(1) + ' m)');
      }
    });
    assert.strictEqual(far.length, 0, far.slice(0, 10).join(', '));
  });
});

// Explorer's plans are each drawn to their own scale (frame-EX.json), so check
// that decks line up: rooms that stack on the ship stay stacked in the data.
test('EX decks line up: stacked cabins, the stairs and the dining room', function() {
  var cabins = require('../../src/pkjs/cabins');
  [[6540, 7540, 8540, 9540, 3540, 2540], [6600, 7600, 8600, 9600, 3600, 2600], [6640, 7640, 8640, 9640]].forEach(function(col) {
    var a = col.map(function(n) { return cabins.find('EX', n).a; });
    assert.ok(Math.max.apply(null, a) - Math.min.apply(null, a) < 2, col.join(',') + ': ' + a.join(','));
  });
  var P = require('../../src/pkjs/data/places-EX');
  var aft = P.stairs.filter(function(s) { return Math.abs(s[0] - 204) < 2; });
  assert.strictEqual(aft.length, 2, 'one aft stairwell a side');
  aft.forEach(function(s) { assert.deepStrictEqual(s[2], [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]); });
  var dining = P.venues['Sapphire Dining Room'].map(function(p) { return p[1]; });
  assert.ok(Math.max.apply(null, dining) - Math.min.apply(null, dining) < 6, dining.join(','));
});

test('EX venue table positions agree with the spots on the plans', function() {
  var P = require('../../src/pkjs/data/places-EX');
  var TABLE = venues.builtIn('EX');
  Object.keys(P.venues).forEach(function(n) {
    var a = P.venues[n].reduce(function(t, p) { return t + p[1]; }, 0) / P.venues[n].length;
    var want = a < P.banks.fwd.a ? 'Fore' : a > P.banks.aft.a ? 'Aft' : 'Mid';
    assert.strictEqual(TABLE.venues[n].position, want, n + ' at a ' + a.toFixed(1));
  });
});

var failed = 0;
tests.forEach(function(t) {
  try {
    t.fn();
    console.log('ok   ' + t.name);
  } catch (e) {
    failed++;
    console.log('FAIL ' + t.name + '\n     ' + e.message);
  }
});
console.log(failed ? failed + ' failed' : 'all ' + tests.length + ' passed');
process.exitCode = failed ? 1 : 0;
