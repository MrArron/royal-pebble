// Unit tests for voice commands (src/pkjs/voice.js + src/pkjs/data/voice-HM.js).
// Run: node test/pkjs/voice.test.js [-v]    (-v prints every corpus case)
//
// Cabin numbers here and in the fixtures are made up (CLAUDE.md): none is on the
// Harmony plans, and the parser is given this list instead of the real one.
var assert = require('assert');
var fs = require('fs');
var path = require('path');
var voice = require('../../src/pkjs/voice');
var cabins = require('../../src/pkjs/cabins');
var buildVoice = require('../../tools/voice/build_voice');

var ROOT = path.join(__dirname, '..', '..');
var VERBOSE = process.argv.indexOf('-v') !== -1;

var FAKE_CABINS = ['8924', '6902', '9850', '10930', '10932', '11844', '14906', '9804', '1792', '7646', '12990'];
var OPTS = {ship: 'HM', isCabin: function(n) { return FAKE_CABINS.indexOf(String(n)) !== -1; }};

function load(name) {
  return JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'fixtures', name), 'utf8'));
}
var CORPUS = load('voice-corpus-HM.json');
var HOLDOUT = load('voice-holdout-HM.json');

var tests = [];
function test(name, fn) { tests.push({name: name, fn: fn}); }

// ------------------------------------------------------------------ scoring

// The corpus rules: intent must match, and the cabin; a slot's target when the
// case gives one, else its span (squashed) or token; reason / topic for refusals
// and out-of-scope answers. Slots aren't compared for INCOMPLETE / NO_MATCH.
function check(c) {
  var e = c.expect, g = voice.parse(c.text, OPTS), why = [];
  function slot(k) {
    var t = e[k + '_target'];
    if (t) {
      return t === g[k + '_target'];
    }
    if (e[k] === null || /^@/.test(e[k] || '')) {
      return (e[k] || null) === (g[k] || null);
    }
    return voice.squash(e[k]) === voice.squash(g[k] || '');
  }
  if (e.intent !== g.intent) {
    why.push('intent ' + g.intent);
  } else {
    if ((e.cabin || null) !== (g.cabin || null)) {
      why.push('cabin ' + g.cabin);
    }
    if (e.intent === 'LOCATION_REFUSED' && e.reason && e.reason !== g.reason) {
      why.push('reason ' + g.reason);
    } else if (e.intent === 'OUT_OF_SCOPE_KNOWN' && e.topic && e.topic !== g.topic) {
      why.push('topic ' + g.topic);
    } else if (['LOCATION_REFUSED', 'OUT_OF_SCOPE_KNOWN', 'INCOMPLETE', 'NO_MATCH'].indexOf(e.intent) === -1) {
      ['A', 'B'].forEach(function(k) {
        if (!slot(k)) {
          why.push(k + ' ' + g[k] + '/' + g[k + '_target']);
        }
      });
      if (e.deck && e.deck !== g.deck) {
        why.push('deck ' + g.deck);
      }
    }
  }
  return {ok: !why.length, why: why, got: g};
}

function score(cases, label) {
  var pass = 0, fails = [];
  cases.forEach(function(c) {
    var r = check(c);
    if (r.ok) {
      pass++;
    } else {
      fails.push(c.id + ' ' + JSON.stringify(c.text) + ': ' + r.why.join('; '));
    }
    if (VERBOSE) {
      console.log((r.ok ? '  ok   ' : '  FAIL ') + c.id + ' ' + JSON.stringify(c.text) + ' -> ' + JSON.stringify(r.got));
    }
  });
  console.log('  ' + label + ': ' + pass + '/' + cases.length + ' (' + (100 * pass / cases.length).toFixed(1) + '%)');
  fails.forEach(function(f) { console.log('    miss ' + f); });
  return pass / cases.length;
}

// ------------------------------------------------------------------ tests

test('observed Windjammer mishearings all resolve (airplane-mode test, 2026-09-28)', function() {
  ['Wind Jammer', 'wind jammer', 'windjam', 'windmill', 'Windjammer'].forEach(function(w) {
    var r = voice.parse('How do I get to the ' + w + '?', OPTS);
    assert.strictEqual(r.intent, 'ROUTE', w);
    assert.strictEqual(r.B_target, 'Windjammer Marketplace', w);
  });
  var r = voice.parse('Windmill to my cabin.', OPTS);
  assert.strictEqual(r.A_target, 'Windjammer Marketplace');
  assert.strictEqual(r.B, '@mycabin');
});

test('the other observed phrases', function() {
  var r = voice.parse("I'm at the escape room. How do I get to the Aqua Theater?", OPTS);
  assert.deepStrictEqual([r.intent, r.A_target, r.B_target], ['ROUTE_COMBINED', 'Royal Escape Room', 'AquaTheater']);
  r = voice.parse('Boardwalk to the Solarium', OPTS);
  assert.deepStrictEqual([r.intent, r.A_target, r.B_target], ['ROUTE', 'Boardwalk', 'Solarium']);
});

// The owner's first test on the watch (Android dictation, 1.5.10). The corpus has
// them too (tag watch_test); this checks what the corpus doesn't: the start.
test('first watch test: Solarium mishearings, "I have the", commas', function() {
  function p(t) {
    var r = voice.parse(t, OPTS);
    return [r.intent, r.A_target, r.B_target, !!r.atA];
  }
  assert.deepStrictEqual(p('I have the salarium. Where can I get a drink?'), ['CLOSEST_BAR', 'Solarium', null, true]);
  assert.deepStrictEqual(p("I'm at the Solari."), ['SET_LOCATION', 'Solarium', null, false]);
  assert.deepStrictEqual(p('From the boardwalk to the sailboat'), ['ROUTE', 'Boardwalk', 'Solarium', false]);
  assert.deepStrictEqual(p('From the boardwalk to the solar'), ['ROUTE', 'Boardwalk', 'Solarium', false]);
  assert.deepStrictEqual(p("I'm at the solarium, where can I get a drink"), ['CLOSEST_BAR', 'Solarium', null, true]);
  assert.deepStrictEqual(p("I'm at the solarium where can I get a drink"), ['CLOSEST_BAR', 'Solarium', null, true]);
  assert.deepStrictEqual(p('I am at the Solarium.'), ['SET_LOCATION', 'Solarium', null, false]);
  assert.deepStrictEqual(p("I've at the Solarium, how do I get to the boardwalk"), ['ROUTE_COMBINED', 'Solarium', 'Boardwalk', true]);
  // "I have the ..." only when a place follows; other commas don't split.
  assert.strictEqual(voice.parse('I have the question', OPTS).intent, 'NO_MATCH');
  assert.strictEqual(voice.parse('I have the arcade', OPTS).intent, 'NO_MATCH', 'a group is no "I\'m at"');
  assert.deepStrictEqual(p('From the boardwalk, to the solarium'), ['ROUTE', 'Boardwalk', 'Solarium', false]);
  // The slot that matched nothing, for the card and the log.
  assert.strictEqual(voice.parse('From the boardwalk to the zebra', OPTS).miss, 'B');
  assert.strictEqual(voice.parse('From the zebra to the boardwalk', OPTS).miss, 'A');
  assert.strictEqual(voice.parse('From the zebra to the giraffe', OPTS).miss, 'AB');
});

test('matcher: exact, part and fuzzy, and when it refuses', function() {
  var m = voice.matcher('HM');
  assert.strictEqual(m('the wind jam are').how, 'part');
  assert.strictEqual(m('the Cartier store').t, 'Cartier');
  assert.strictEqual(m('solarim').how, 'fuzzy');
  assert.strictEqual(m('solarim').t, 'Solarium');
  assert.strictEqual(m('main dining room', 5).t, 'Main Dining Room 5');
  assert.strictEqual(m('the arcade').t, 'Arcade|Video Arcade', 'a group: route to the nearest');
  assert.strictEqual(m('solar').how, 'exact', 'heard on the watch (1.5.10), stored');
  assert.strictEqual(m('solari').t, 'Solarium', 'heard on the watch (1.5.10)');
  // A clipped name: longer phrases that only add words to it don't count; another place does.
  var mini = voice.makeMatcher({t: ['Solarium', 'Solarium Bar', 'Solarium Bistro', 'Solera'], p: ['', '', '', 'solara'], f: {}});
  assert.deepStrictEqual([mini('solari').t, mini('solari').how], ['Solarium', 'fuzzy']);
  assert.strictEqual(mini('solar'), null, 'Solarium or Solera');
  assert.strictEqual(mini('solariumb'), null, 'Solarium Bar or Solarium Bistro');
  assert.strictEqual(m('bar'), null);
  assert.strictEqual(m('wine bar'), null);
  assert.strictEqual(m('play some music'), null);
  assert.notStrictEqual((m('150 central') || {}).t, 'Central Park', 'digits are never noise');
});

test('squash: the same normalisation for transcripts and the lexicon', function() {
  assert.strictEqual(voice.squash("The Lime & Coconut"), 'limeandcoconut');
  assert.strictEqual(voice.squash('Aqua Theatre'), 'aquatheater');
  assert.strictEqual(voice.squash('Social100 (Ages 13-17)'), 'social100');
  assert.strictEqual(voice.squash('one fifty Central Park'), '150centralpark');
});

test('cabins: to/two decided by the (fake) cabin list, never stored', function() {
  var r = voice.parse('Cabin 8924 two the Solarium', OPTS);
  assert.deepStrictEqual([r.A, r.B_target], ['@cabin:8924', 'Solarium']);
  r = voice.parse("I'm in cabin eight nine to four.", OPTS);
  assert.strictEqual(r.cabin, '8924');
  r = voice.parse("I'm in cabin 8923.", OPTS);
  assert.strictEqual(r.cabin, '8923', 'kept for "No cabin 8923 on Harmony"');
  // With no cabin list at all, a number that isn't said with "cabin" stays a number.
  r = voice.parse('8924 to 6902', {ship: 'HM'});
  assert.notStrictEqual(r.intent, 'SET_LOCATION');
});

test('fixture cabin numbers are made up (not on the Harmony plans)', function() {
  var seen = {};
  CORPUS.cases.concat(HOLDOUT.cases).forEach(function(c) {
    (c.text + JSON.stringify(c.expect)).replace(/\d{4,5}/g, function(n) { seen[n] = true; });
  });
  FAKE_CABINS.forEach(function(n) { seen[n] = true; });
  Object.keys(seen).forEach(function(n) {
    assert.strictEqual(cabins.find('HM', n), null, n + ' is a real HM cabin: use a made-up number');
  });
});

test('closest bar: voice only, any bar or a drink, the nearest like restrooms (owner, 2026-09-28)', function() {
  var ask = ['Where is the bar?', 'Closest place to get a drink', 'Where can I get a drink?', 'Nearest bar',
    'Take me to the closest bar', 'I need a drink', 'Where can I get a beer', 'bar near me', 'Take me to a bar',
    'Where can I grab a cocktail', 'where can we get drinks', 'I could use a beer', "Hey, where's the closest bar?",
    'closest place for a drink'];
  ask.forEach(function(t) {
    var r = voice.parse(t, OPTS);
    assert.deepStrictEqual([r.intent, r.A, r.B], ['CLOSEST_BAR', null, null], t);
  });
  // From a named place, said or set in the same breath.
  var r = voice.parse('Where is the nearest bar from the Solarium?', OPTS);
  assert.deepStrictEqual([r.intent, r.A_target], ['CLOSEST_BAR', 'Solarium']);
  r = voice.parse("I'm at the Solarium. Where can I get a drink?", OPTS);
  assert.deepStrictEqual([r.intent, r.A_target], ['CLOSEST_BAR', 'Solarium']);
  // A named bar is a venue, not "closest bar"; "the pub" is the one pub.
  assert.strictEqual(voice.parse('Where is Schooner Bar?', OPTS).B_target, 'Schooner Bar');
  assert.strictEqual(voice.parse('How do I get to the sand bar', OPTS).B_target, 'The Lime & Coconut');
  assert.strictEqual(voice.parse('Closest pub', OPTS).B_target, 'Boot & Bonnet Pub');
  // "drink" used to fuzzy-match Studio B.
  assert.strictEqual(voice.parse('drink', OPTS).intent, 'CLOSEST_BAR');
  // "The bar" is many places, so it can't be where you are.
  r = voice.parse("I'm at the bar", OPTS);
  assert.deepStrictEqual([r.intent, r.reason], ['LOCATION_REFUSED', 'bar']);
  // The candidates: bars open to everyone (no Casino Royale, Crown or Suite Lounge).
  var bars = voice.bars('HM');
  assert.ok(bars.length >= 10 && bars.indexOf('Schooner Bar') !== -1 && bars.indexOf('Solarium Bar') !== -1);
  ['Casino Royale', 'Crown Lounge', 'Suite Lounge', 'Social100 (Ages 13-17)', 'Starbucks'].forEach(function(n) {
    assert.strictEqual(bars.indexOf(n), -1, n);
  });
});

test('closest coffee: voice only, the nearest coffee place (owner, 2026-09-28)', function() {
  ['closest coffee', 'Where can I get a coffee?', 'I need coffee', 'closest place to get coffee',
   'Where can I get a latte', 'I could use a cup of coffee', 'nearest coffee shop'].forEach(function(t) {
    var r = voice.parse(t, OPTS);
    assert.deepStrictEqual([r.intent, r.A, r.B], ['CLOSEST_COFFEE', null, null], t);
  });
  var r = voice.parse('Where can I get a latte from the Boardwalk', OPTS);
  assert.deepStrictEqual([r.intent, r.A_target], ['CLOSEST_COFFEE', 'Boardwalk']);
  assert.strictEqual(voice.parse('Where is Starbucks', OPTS).B_target, 'Starbucks');
  r = voice.parse("I'm at the coffee shop", OPTS);
  assert.deepStrictEqual([r.intent, r.reason], ['LOCATION_REFUSED', 'coffee']);
  assert.deepStrictEqual(voice.coffee('HM').slice().sort(), ['Cafe Promenade', 'Park Cafe', 'Starbucks']);
});

test('a snack or a bite outside dining hours: Cafe Promenade, open 24 hours (owner, 2026-09-28)', function() {
  ['Where can I get a snack?', "I'm hungry", 'Where can I get something to eat', 'late night food',
   'Where can I grab a bite to eat', 'midnight snack', 'Where can I eat'].forEach(function(t) {
    var r = voice.parse(t, OPTS);
    assert.deepStrictEqual([r.intent, r.B_target, r.via], ['ROUTE', 'Cafe Promenade', 'snack'], t);
  });
  var r = voice.parse("I'm at the Solarium. I'm hungry.", OPTS);
  assert.deepStrictEqual([r.intent, r.A_target, r.B_target, r.via], ['ROUTE_COMBINED', 'Solarium', 'Cafe Promenade', 'snack']);
  // Named food places stay themselves.
  assert.strictEqual(voice.parse('where can I get pizza', OPTS).B_target, "Sorrento's");
  assert.strictEqual(voice.parse('Where is Cafe Promenade', OPTS).via, undefined);
});

test('a deck said right after the place, no "on"/"at" (owner, at sea 2026-12-14)', function() {
  var r = voice.parse('Boleros from Royal Theater deck four.', OPTS);
  assert.strictEqual(r.A_target, 'Royal Theater');
  assert.strictEqual(r.B_target, 'Boleros');
  assert.strictEqual(voice.parse('Polaros from Royal Theater deck four.', OPTS).B_target, 'Boleros');  // heard at sea
  r = voice.parse('How do I get to the Windjammer from Royal Theater deck 4', OPTS);
  assert.strictEqual(r.A_target, 'Royal Theater');
  r = voice.parse('Royal Theater on deck 4 to Boleros', OPTS);
  assert.strictEqual(r.A_target, 'Royal Theater');
});

test('flags: multi-spot, ashore and group places are refused as a location, hot tubs have no route yet', function() {
  assert.strictEqual(voice.parse("I'm on the running track.", OPTS).reason, 'multi_spot');
  assert.strictEqual(voice.parse("I'm at CocoCay.", OPTS).reason, 'ashore');
  assert.strictEqual(voice.parse("I'm at the arcade.", OPTS).reason, 'group', 'which arcade?');
  var r = voice.parse('How do I get to the hot tub?', OPTS);
  assert.deepStrictEqual([r.intent, r.reason], ['NO_MATCH', 'not_mapped']);
});

test('the generated lexicon is up to date and within budget', function() {
  var data = fs.readFileSync(path.join(ROOT, 'src', 'pkjs', 'data', 'voice-HM.js'), 'utf8');
  assert.ok(data.length <= 16 * 1024, 'voice-HM.js is ' + data.length + ' bytes (budget 16 KB)');
  var src = fs.readFileSync(path.join(ROOT, 'src', 'pkjs', 'voice.js'), 'utf8');
  assert.ok(src.length <= 52 * 1024, 'voice.js is ' + src.length + ' bytes (budget 52 KB raw, about 30 KB minified)');
  ['HM', 'EX'].forEach(function(ship) {
    var file = fs.readFileSync(path.join(ROOT, 'src', 'pkjs', 'data', 'voice-' + ship + '.js'), 'utf8');
    assert.ok(file.length <= 16 * 1024, 'voice-' + ship + '.js is ' + file.length + ' bytes (budget 16 KB)');
    var build = buildVoice.build(ship);
    // (A Windows checkout may give the file CRLF line ends.)
    assert.strictEqual(build.src, file.replace(/\r\n/g, '\n'), 'run node tools/voice/build_voice.js');
    assert.deepStrictEqual(build.bad, [], ship + ': every source phrase resolves to its place');
  });
});

test('Explorer has its own places', function() {
  var ex = {ship: 'EX', isCabin: OPTS.isCabin};
  [['how do I get to the theater', 'The Palace Theatre'], ['take me to the windjammer', 'Windjammer Marketplace'],
   ['where is the pub', 'Crown & Kettle Pub'], ['how do I get to mini golf', 'Explorer Dunes'],
   ['take me to main dining room four', 'Main Dining Room 4'],
   ['take me to the dining room', 'Main Dining Room 3|Main Dining Room 4|Main Dining Room 5']].forEach(function(p) {
    assert.strictEqual(voice.parse(p[0], ex).B_target, p[1], p[0]);
  });
  assert.strictEqual(voice.parse('closest coffee', ex).intent, 'CLOSEST_COFFEE');
  assert.deepStrictEqual(voice.coffee('EX'), ['Cafe Promenade']);
  assert.strictEqual(voice.parse('where is central park', ex).intent, 'NO_MATCH', 'a Harmony place');
});

test('negative and gibberish utterances never match a place', function() {
  var neg = CORPUS.cases.concat(HOLDOUT.cases).filter(function(c) {
    return c.expect.intent === 'NO_MATCH';
  });
  var wrong = neg.filter(function(c) {
    var g = voice.parse(c.text, OPTS);
    return g.A_target || g.B_target || ['ROUTE', 'ROUTE_COMBINED', 'SET_LOCATION'].indexOf(g.intent) !== -1;
  }).map(function(c) { return c.text; });
  console.log('    ' + (neg.length - wrong.length) + '/' + neg.length + ' negatives stay unmatched');
  assert.deepStrictEqual(wrong, []);
});

test('corpus scores (fixed corpus, its held-out part, the new held-out set)', function() {
  var all = score(CORPUS.cases, 'corpus, all ' + CORPUS.cases.length);
  var held = score(CORPUS.cases.filter(function(c) { return c.tags.indexOf('holdout') !== -1; }), 'corpus, held out');
  var fresh = score(HOLDOUT.cases, 'new held-out set, written before tuning');
  assert.ok(all >= 0.97, 'corpus pass rate ' + all);
  assert.ok(held >= 0.9, 'held-out pass rate ' + held);
  assert.ok(fresh >= 0.8, 'new held-out pass rate ' + fresh);
});

test('Dec 12-14 log: misheard places are matched by consonants or suggested', function() {
  // Observed on board: "Vanda Jammer" for the Windjammer, "Polaros" for Boleros.
  assert.strictEqual(voice.parse('Directions to Vanda Jammer.', OPTS).B_target, 'Windjammer Marketplace');
  assert.strictEqual(voice.parse('Directions to Polaros', OPTS).B_target, 'Boleros');
  // Same consonants, different vowels, nothing stored for it.
  assert.strictEqual(voice.parse('how do I get to the Windjimmer', OPTS).B_target, 'Windjammer Marketplace');
  // Too far to route, close enough to ask.
  var p = voice.parse('Directions to the polar bear', OPTS);
  assert.strictEqual(p.intent, 'NO_MATCH');
  assert.strictEqual(p.suggest, 'Solarium Bar');
  // Nothing close: no guess.
  assert.strictEqual(voice.parse('Directions to the spot', OPTS).suggest, undefined);
  assert.strictEqual(voice.parse('Directions to banana', OPTS).suggest, undefined);
});

// ------------------------------------------------------------------ own places

var PLACES = [{name: "Aunt Jo's cabin", cabin: '9804'}, {name: "Aunt Jo's cabin balcony", cabin: '7646'},
              {name: 'the usual spot', place: 'Windjammer'}];
function withPlaces(text) {
  return voice.parse(text, {ship: 'HM', isCabin: OPTS.isCabin, places: PLACES});
}

test('own place: a cabin name routes to that cabin', function() {
  ['How do I get to aunt jo\'s cabin', 'How to get to Aunt Jos cabin', 'how do i get to aunt jo cabin',
   'directions to Aunt Jo\u2019s cabin', 'take me to aunt jos cabin', 'navigate to aunt jos cabin'].forEach(function(t) {
    var g = withPlaces(t);
    assert.strictEqual(g.intent, 'ROUTE', t);
    assert.strictEqual(g.cabin, '9804', t);
  });
});
test('own place: "X to aunt jo\'s cabin" and "I\'m at" use the cabin', function() {
  var g = withPlaces('Windjammer to aunt jo\'s cabin');
  assert.strictEqual(g.intent, 'ROUTE');
  assert.strictEqual(g.cabin, '9804');
  assert.ok(g.A_target);
  g = withPlaces("I'm at aunt jo's cabin, how do I get to the Windjammer");
  assert.strictEqual(g.cabin, '9804');
  assert.ok(g.B_target);
});
test('own place: longest name wins', function() {
  assert.strictEqual(withPlaces("how do i get to aunt jo's cabin balcony").cabin, '7646');
});
test('own place: a venue name resolves like the venue', function() {
  var g = withPlaces('how do I get to the usual spot');
  assert.strictEqual(g.intent, 'ROUTE');
  assert.ok(g.B_target && /windjammer/i.test(g.B_target), g.B_target);
});
test('own place: without the list the name means nothing, and "my cabin" is unchanged', function() {
  assert.notStrictEqual(voice.parse("how do i get to aunt jo's cabin", OPTS).intent, 'ROUTE');
  var g = withPlaces('take me to my cabin');
  assert.strictEqual(g.B, '@mycabin');
});
test('own place: cleanPlaces trims, drops bad rows, dedupes, caps', function() {
  var many = [];
  for (var i = 0; i < 30; i++) { many.push({name: 'n' + i, cabin: '9804'}); }
  assert.strictEqual(voice.cleanPlaces(many).length, 20);
  var c = voice.cleanPlaces([{name: '  Mom\'s   cabin ', cabin: '98a04'}, {name: "moms cabin", cabin: '1111'},
    {name: '', cabin: '9804'}, {name: 'x', cabin: '12'}, {name: 'Pool', place: 'Solarium'}, null, {name: '@bad', cabin: '9804'}]);
  assert.deepStrictEqual(c, [{name: "Mom's cabin", cabin: '9804'}, {name: 'Pool', place: 'Solarium'}]);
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
