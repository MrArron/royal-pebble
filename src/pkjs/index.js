// Cruise Watch phone companion (PebbleKit JS).
//
// Keeps the full cruise bundle in phone storage and sends the watch today's
// slice (docs/WATCH_PROTOCOL.md). Until real data is saved it uses a demo cruise.

var slice = require('./slice');
var pack = require('./pack');
var demo = require('./demo');
var bundleLib = require('./bundle');
var royal = require('./royal');
var config = require('./config');
var venues = require('./venues');
var directory = require('./directory');
var routestart = require('./routestart');
var voicecard = require('./voicecard');
var voice = require('./voice');
var textfit = require('./textfit');
var gpstext = require('./gpstext');
var shipmap = require('./shipmap');
var logLib = require('./log');

var MSG_BEGIN = 1;
var MSG_INFO = 2;
var MSG_EVENTS = 3;
var MSG_END = 4;
var MSG_ALARMS = 5;
var MSG_NOTICE = 6;
var MSG_STAR_ACK = 7;
var MSG_DIR_PAGE = 8;
var MSG_REQUEST = 10;
var MSG_DEMO_NEXT = 12;
var MSG_STAR_CHANGES = 13;
var MSG_SAVED = 14;
var MSG_DIR_REQUEST = 15;
var MSG_ROUTE_REQUEST = 16;
var MSG_ROUTE_PAGE = 17;
var MSG_LOG = 18;
var MSG_VOICE = 19;       // watch -> phone: what dictation heard, or a confirm
var MSG_VOICE_CARD = 20;  // phone -> watch

// Keep each events chunk well under the watch's 2048-byte inbox.
var CHUNK_BYTES = 1500;

var STORE_BUNDLE = 'bundle';
var STORE_SETTINGS = 'settings';
var STORE_STARS = 'stars';
// When each star last changed (ms), from the watch or the settings page, so the
// latest change wins when both changed one before they synced.
var STORE_STAR_TIMES = 'starTimes';
var STORE_STATUS = 'status';  // {error, at} from the last failed download
var STORE_SHIPS = 'ships';    // {at, list: [{code, name}]}
var STORE_TEST = 'testAlerts';  // time Test alerts was tapped (ms)
// Starred events a re-sync moved or cancelled: {at, list} for the settings
// page (replaced by every sync of the same sailing), and notices not yet
// delivered to the watch.
var STORE_STAR_CHANGES = 'starChanges';
var STORE_NOTICES = 'notices';
// What the watch last reported about its storage (MSG_SAVED): {sailDate,
// cutoff (the first starred event or alert it couldn't save), bytes, max}.
var STORE_WATCH_SAVED = 'watchSaved';
// Ready to sail evidence (docs/DESIGN.md §12.2): the phone's UTC offset as last
// seen {offset (minutes east), at, changedFrom, changedAt}; the last alert the
// watch reported firing {at (ms), late (s), opened}; when Share my plan's Copy
// was last used (ms).
var STORE_CLOCK = 'phoneClock';
var STORE_ALERT_FIRED = 'alertFired';
var STORE_BACKUP_AT = 'backupAt';

var SHIPS_MAX_AGE_MS = 30 * 24 * 3600 * 1000;

// The demo is built around the time it was first shown and kept for 12 hours,
// so a launch caused by one of its alerts doesn't move every time again.
var STORE_DEMO = 'demo';  // {variant, at}
// Voice `I'm at X` (routestart.js, D22): {sail, at, name, venue | cabin | mine}
// from directory.spokenStart, removed when it ends. A spoken cabin number is kept
// only while it's the start (§11).
var STORE_SPOKEN = 'spokenStart';
// Help > Try a voice phrase: the last phrase and the card it gave {text, lines, at}.
var STORE_VOICE_TEST = 'voiceTest';
var DEMO_MAX_AGE_MS = 12 * 3600 * 1000;

var s_demoVariant = (load(STORE_DEMO, {}).variant) || 0;
var s_demo = null;       // demo data while no bundle is saved
var s_sliceId = 0;
var s_sending = false;   // one send at a time: a slice or a star ack
var s_resend = false;
var s_ack = null;        // star ack to send: {seq, resend}
var s_dirRef = null;     // ship directory page the watch asked for
var s_route = null;      // route the watch asked for: {ref, rest} or {start, venue}
var s_voice = null;      // voice turn to answer: {seq, text, state}
var s_voiceRoute = null; // the last voice card's route, until Select opens it: {seq, ref, rest, start}
var s_voiceConfirm = null; // the last voice card's confirm (`I'm at`, Forget where I am): {seq, start, forget}
var s_routeFrom = null;  // a start said in the question, for that Route screen: {ref, rest, place}

function load(key, fallback) {
  try {
    var text = localStorage.getItem(key);
    return text ? JSON.parse(text) : fallback;
  } catch (e) {
    return fallback;
  }
}

function save(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

// The spoken start while it lasts (routestart.js, D22), else null; one that
// has ended is removed and logged.
function spokenNow(data) {
  var saved = load(STORE_SPOKEN, null);
  if (!saved) {
    return null;
  }
  var why = directory.spokenEnded({bundle: data.bundle, settings: data.settings, stars: data.stars,
                                   now: new Date(), spoken: saved});
  if (why) {
    localStorage.removeItem(STORE_SPOKEN);
    usage.add('voice', 'start ' + saved.name + ' ended (' + why + ')');
    return null;
  }
  return saved;
}

// The context directory.js and voicecard.js work from, with the spoken start.
function ctxOf(data) {
  return {bundle: data.bundle, settings: data.settings, stars: data.stars, now: new Date(), spoken: spokenNow(data)};
}

// Saves a voice card's start ({place, name}) as the spoken start: when the card
// of `I'm at X`, or of `I'm at X, how do I get to Y` (D4), is shown (1.5.10). The
// watch doesn't report Back on it, so undo is `Forget where I am`.
function setSpoken(start, seq, how) {
  var data = currentData();
  if (!data.bundle || !data.bundle.sailDate) {
    return;
  }
  var place = {name: start.name, venue: start.place.venue, cabin: start.place.cabin, mine: start.place.mine};
  var sp = directory.spokenStart(place, ctxOf(data));
  save(STORE_SPOKEN, sp);
  usage.add('voice', 'turn ' + seq + ' ' + how + ': start set to ' + sp.name + ' for ' + routestart.SPOKEN_FOR + ' min');
}

// ---- Usage log (log.js). The saved cruise's sail date gives each entry its
// cruise day; it's cached so a burst of entries doesn't re-read the bundle.
var s_sailDate;  // undefined until read; null with no cruise saved
var s_lastSaved = '';  // the watch's last storage report, as logged
var usage = logLib.makeLog(localStorage, {
  sailDate: function() {
    if (s_sailDate === undefined) {
      var b = load(STORE_BUNDLE, null);
      s_sailDate = b ? b.sailDate : null;
    }
    return s_sailDate;
  },
  // The Android app keeps more log (its own storage; hostInfo is read late,
  // since SIDE is set further down).
  capChars: function() { return hostInfo().logCapChars; }
});

// "Title, 2027-03-07 20:00, Venue" from a star key (slice.starKey); reserved
// marks say so.
function starText(key) {
  var reserved = slice.isReservedKey(key);
  var p = String(reserved ? key.slice(2) : key).split('|');
  return (reserved ? 'reserved mark: ' : '') + p[0] + ', ' + p[1] + (p[2] ? ' ' + p[2] : '') + (p[3] ? ', ' + p[3] : '');
}

// About how many bytes an AppMessage carries (values plus a small header each).
function msgBytes(m) {
  return Object.keys(m).reduce(function(n, k) {
    var v = m[k];
    var len = typeof v === 'string' ? v.length + 1 : (v && typeof v.length === 'number' ? v.length : 4);
    return n + 7 + len;
  }, 0);
}

function watchInfo() {
  try {
    return Pebble.getActiveWatchInfo ? Pebble.getActiveWatchInfo() : null;
  } catch (e) {
    return null;
  }
}

// How the watch's pages are laid out (pagelines.js): the Pebble Round 2's are
// centered and shorter.
function pageOpts() {
  var w = watchInfo();
  return {round: textfit.platformOf(w) === 'gabbro'};
}

function phoneText() {
  return logLib.phoneFromUa(typeof navigator !== 'undefined' && navigator.userAgent);
}

// Event handlers log what goes wrong in them before the error surfaces.
function guard(name, fn) {
  return function(e) {
    try {
      return fn(e);
    } catch (err) {
      usage.add('error', name + ': ' + ((err && err.message) || err));
      usage.flush();
      throw err;
    }
  };
}

// Which side is running this file: 'app' inside the Royal Pebble Android app
// (its host marks it, __host.android; docs/WATCH_PROTOCOL.md, Android companion
// app), 'js' in PebbleKit JS. Serving lines in the usage log start with it
// ("[app] ", "[js] "), so a log shows who answered the watch.
var SIDE = typeof __host !== 'undefined' && __host && __host.android ? 'app' : 'js';

// What the Android app tells this file about itself (host.js __host.info):
// {version (the app's, with its commit in CI builds), commit, serves (App
// serves the watch), wireLog, logCapChars (the usage log's cap)}. Empty in
// PebbleKit JS.
function hostInfo() {
  return SIDE === 'app' && __host.info && typeof __host.info === 'object' ? __host.info : {};
}

// A line about something this side served the watch (or sent it).
function served(kind, detail) {
  usage.add(kind, '[' + SIDE + '] ' + detail);
}

// {bundle, settings, stars, isDemo, isEmpty}. With no cruise saved, PebbleKit
// JS sends the demo cruise; the Android app, whose cruise store starts empty
// even when the settings page has a cruise, sends an empty one instead (the
// watch shows NO CRUISE YET), so a new install never looks like real data.
function currentData() {
  var bundle = load(STORE_BUNDLE, null);
  if (bundle) {
    return {bundle: bundle, settings: load(STORE_SETTINGS, {}), stars: load(STORE_STARS, {}), isDemo: false};
  }
  if (SIDE === 'app') {
    return {bundle: demo.empty(new Date()), settings: load(STORE_SETTINGS, {}), stars: {}, isDemo: false,
            isEmpty: true};
  }
  if (!s_demo) {
    var saved = load(STORE_DEMO, {});
    var at = saved.variant === s_demoVariant && Date.now() - saved.at < DEMO_MAX_AGE_MS ? saved.at : Date.now();
    save(STORE_DEMO, {variant: s_demoVariant, at: at});
    s_demo = demo.make(new Date(at), s_demoVariant);
  }
  // Personal fields saved in settings show up in the demo too.
  var me = (load(STORE_SETTINGS, {}).me) || {};
  Object.keys(me).forEach(function(k) {
    if (me[k]) {
      s_demo.settings.me[k] = me[k];
    }
  });
  return {bundle: s_demo.bundle, settings: s_demo.settings, stars: s_demo.stars, isDemo: true};
}

// The Royal Pebble Android app serves the watch instead (docs/WATCH_PROTOCOL.md,
// Android companion app; Me > Help > Android app serves the watch): this side
// then sends nothing and answers nothing, so the two never both answer. The
// app runs this same file in its own engine, whose host marks it
// (__host.android), and there it always serves.
function appServes() {
  return SIDE === 'js' && load(STORE_SETTINGS, {}).androidServes === true;
}

// Which data a line is about: "demo 2", "no cruise" or "cruise HM 2026-06-13".
function dataText(data) {
  return data.isDemo ? 'demo ' + s_demoVariant : data.isEmpty ? 'no cruise' :
    'cruise ' + ((data.bundle.ship && data.bundle.ship.code) || '?') + ' ' + data.bundle.sailDate;
}

// Real cruise data, whose stars, notices and map notes are kept.
function isReal(data) {
  return !data.isDemo && !data.isEmpty;
}

function sailDateInt(iso) {
  var p = iso.split('-');
  return (+p[0]) * 10000 + (+p[1]) * 100 + (+p[2]);
}

// done(ok, {ms, bytes, retries}).
function sendQueue(messages, done) {
  var i = 0;
  var retried = false;
  var retries = 0;
  var started = Date.now();
  var bytes = messages.reduce(function(n, m) { return n + msgBytes(m); }, 0);
  function finish(ok) {
    done(ok, {ms: Date.now() - started, bytes: bytes, retries: retries});
  }
  function next() {
    if (i >= messages.length) {
      finish(true);
      return;
    }
    Pebble.sendAppMessage(messages[i], function() {
      i++;
      retried = false;
      next();
    }, function(e) {
      if (!retried) {
        retried = true;
        retries++;
        setTimeout(next, 500);
      } else {
        console.log('Send failed at message ' + i + ': ' + JSON.stringify(e));
        usage.add('error', 'send failed at message ' + (i + 1) + ' of ' + messages.length + ': ' +
                  JSON.stringify(e && e.data ? e.data : e).slice(0, 160));
        finish(false);
      }
    });
  }
  next();
}

function sendText(ok, info) {
  return (ok ? 'sent' : 'FAILED') + ' in ' + info.ms + ' ms, about ' + info.bytes + ' bytes' +
    (info.retries ? ', ' + info.retries + ' retries' : '');
}

// Test alerts stay on for an hour after they were turned on.
var TEST_HOUR = 3600 * 1000;

function testAlertsOn() {
  var at = load(STORE_TEST, 0);
  return at > 0 && Date.now() - at < TEST_HOUR;
}

function sendSlice() {
  if (appServes()) {
    return;
  }
  if (s_sending) {
    s_resend = true;
    return;
  }
  var built = Date.now();
  var data = currentData();
  var sl = slice.buildSlice(data.bundle, data.settings, data.stars, new Date(),
                            testAlertsOn() ? new Date(load(STORE_TEST, 0)) : null);
  built = Date.now() - built;
  if (data.isEmpty) {
    sl.day.status = demo.EMPTY_STATUS;
    sl.day.location = demo.EMPTY_LOCATION;
    sl.info.clockNote = demo.EMPTY_CLOCK;
  }
  s_sliceId = (s_sliceId + 1) & 0x7FFF;

  var messages = [{
    msg_type: MSG_BEGIN,
    slice_id: s_sliceId,
    sail_date: sailDateInt(sl.sailDate),
    day_index: sl.dayIndex,
    day_kind: sl.day.kind,
    day_status: sl.day.status,
    day_location: sl.day.location,
    all_aboard: sl.day.allAboard,
    local_offset: sl.day.localOffset,
    arrive: sl.day.arrive,
    depart: sl.day.depart,
    terminal: sl.day.terminal,
    terminal_text: pack.cutText(sl.day.terminalText, 23),
    warn_period: sl.day.warnPeriod,
    ship_name: pack.cutText(sl.shipName, 31),
    sail_port: pack.cutText(sl.sailPort, 31),
    cruise_starred: Math.min(sl.cruiseStarred, 255),
    tmr_kind: sl.tomorrow.kind,
    tmr_status: pack.cutText(sl.tomorrow.status, 15),
    tmr_location: pack.cutText(sl.tomorrow.location, 31),
    tmr_arrive: sl.tomorrow.arrive,
    tmr_depart: sl.tomorrow.depart,
    tmr_all_aboard: sl.tomorrow.allAboard,
    tmr_starred: Math.min(sl.tomorrow.starred, 255),
    tmr_featured: Math.min(sl.tomorrow.featured, 255),
    tmr_first: pack.cutText(sl.tomorrow.first, 39),
    tmr_first_start: sl.tomorrow.firstStart,
    tmr_last: pack.cutText(sl.tomorrow.last, 39),
    tmr_last_kind: sl.tomorrow.lastKind,
    tmr_to_reserve: Math.min(sl.tomorrow.toReserve, 255),
    event_count: sl.events.length,
    theme: sl.theme,
    show_featured: sl.showFeatured,
    button_hints: sl.buttonHints,
    is_demo: data.isDemo ? 1 : 0,
    reminder_lead: sl.reminderLead,
    alarm_count: sl.alarms.length
  }, {
    msg_type: MSG_INFO,
    slice_id: s_sliceId,
    info_stateroom: sl.info.stateroom,
    info_deck: sl.info.deck,
    info_stairs: sl.info.stairs,
    info_muster: sl.info.muster,
    info_dining: sl.info.dining,
    info_clock: sl.info.clockNote,
    info_sync: sl.info.lastSync
  }];
  pack.packEvents(sl.events, CHUNK_BYTES).forEach(function(chunk) {
    messages.push({msg_type: MSG_EVENTS, slice_id: s_sliceId, event_first: chunk.first, events: chunk.bytes});
  });
  pack.packAlarms(sl.alarms, CHUNK_BYTES).forEach(function(chunk) {
    messages.push({msg_type: MSG_ALARMS, slice_id: s_sliceId, alarm_first: chunk.first, alarms: chunk.bytes});
  });
  messages.push({msg_type: MSG_END, slice_id: s_sliceId});
  // After the slice, so the watch already has the moved stars.
  var notices = isReal(data) ? load(STORE_NOTICES, []) : [];
  if (notices.length) {
    messages.push({msg_type: MSG_NOTICE, notice_count: notices.length, notices: pack.packNotices(notices)});
  }

  s_sending = true;
  var started = Date.now();
  sendQueue(messages, function(ok, info) {
    s_sending = false;
    served('slice', dataText(data) + ', day ' + sl.dayIndex + ', ' +
              sl.events.length + ' events, ' + sl.alarms.length + ' alerts, ' + messages.length + ' messages, built in ' +
              built + ' ms, ' + sendText(ok, info));
    if (ok && notices.length) {
      save(STORE_NOTICES, []);
      console.log('Sent ' + notices.length + ' schedule change notices');
      served('notice', notices.length + ' schedule change notices sent to the watch');
    }
    console.log('Slice ' + s_sliceId + (ok ? ' sent: ' : ' failed: ') + sl.events.length + ' events, ' + sl.alarms.length + ' alerts, ' +
                messages.length + ' messages, ' + (Date.now() - started) + ' ms');
    sendNext();
  });
}

// After a send: a waiting star ack goes first, so the watch drops the changes
// it acks before a resent slice arrives (it re-applies unacked ones to slices).
function sendNext() {
  if (s_ack) {
    sendAck();
  } else if (s_dirRef !== null) {
    sendDirPage();
  } else if (s_route) {
    sendRoute();
  } else if (s_voice) {
    sendVoiceCard();
  } else if (s_resend) {
    s_resend = false;
    sendSlice();
  }
}

function sendAck() {
  var ack = s_ack;
  s_ack = null;
  s_sending = true;
  sendQueue([{msg_type: MSG_STAR_ACK, star_ack: ack.seq}], function(ok) {
    s_sending = false;
    console.log('Star ack ' + ack.seq + (ok ? ' sent' : ' failed'));
    if (ack.resend) {
      s_resend = true;
    }
    sendNext();
  });
}

// A ship directory page (docs/WATCH_PROTOCOL.md, Ship directory). Only the
// latest request is answered; the watch shows one page at a time.
function sendDirPage() {
  var ref = s_dirRef;
  s_dirRef = null;
  var built = Date.now();
  var data = currentData();
  var ctx = ctxOf(data);
  if (ref >= directory.REF_FLAG) {
    flagFromWatch(ref - directory.REF_FLAG, ctx, !isReal(data));
  }
  var page = directory.buildPage(ref, ctx);
  mapProblem(page, !isReal(data));
  var msg = directory.message(page, pageOpts());
  built = Date.now() - built;
  msg.msg_type = MSG_DIR_PAGE;
  s_sending = true;
  sendQueue([msg], function(ok, info) {
    s_sending = false;
    // A place page shows its walking distance and where it's measured from.
    var gps = page.gps && page.gps.text ? ', gps "' + (page.gps.header || '') + ' ' + page.gps.text + '" (start: ' +
      directory.startReason(ctx) + ')' :
      page.gps && page.gps.flags ? ', gps flags ' + page.gps.flags : '';
    served('dir', 'page ' + ref + ' "' + page.title + (page.label ? ' ' + page.label : '') + '": ' +
              page.rows.length + ' rows' + gps + ', built in ' + built + ' ms, ' + sendText(ok, info));
    console.log('Directory page ' + ref + (ok ? ' sent: ' : ' failed: ') + page.rows.length + ' rows, ' +
                msg.dir_rows.length + ' bytes');
    sendNext();
  });
}

// The answer to a voice turn (docs/WATCH_PROTOCOL.md, Voice): a card the watch
// draws. Only the latest turn is answered.
function sendVoiceCard() {
  var turn = s_voice;
  s_voice = null;
  var data = currentData();
  var ctx = ctxOf(data);
  var card = voicecard.answer(turn.text, ctx, data.isDemo, turn.state, textfit.platformOf(watchInfo()));
  if (card.note) {
    // A voice note (N4): the words after "note" or "bug report", in the usage log with its time stamp.
    // The usage log never goes into the repo (CLAUDE.md, Secrets).
    served('note', (card.note.kind === 'bug' ? 'BUG REPORT: ' : 'NOTE: ') + card.note.text + ' (voice turn ' + turn.seq + ')');
  }
  s_sending = true;
  sendQueue([{msg_type: MSG_VOICE_CARD, voice_seq: turn.seq, voice_card: voicecard.packCard(card)}],
            function(ok, info) {
    s_sending = false;
    // Spoken cabin numbers may appear here (owner, 2026-09-26); the log never goes into the repo.
    s_voiceRoute = ok && card.action === voicecard.ACT_ROUTE ?
      {seq: turn.seq, ref: card.ref | 0, rest: !!card.rest, start: card.start || null} : null;
    s_voiceConfirm = ok && card.action === voicecard.ACT_CONFIRM && (card.start || card.forget) ?
      {seq: turn.seq, start: card.start || null, forget: !!card.forget} : null;
    var saveStart = ok && card.start && card.start.set;
    served('voice', 'turn ' + turn.seq + ' heard "' + turn.text + '" -> ' + card.log + ': ' +
              ['nothing to do', 'route', 'confirm', card.onboard ? 'set on board' : 'back ashore'][card.action] +
              (card.ref ? ' ' + card.ref + (card.rest ? ' restroom' : '') : '') +
              (card.start ? (card.start.set ? ' setting start ' : ' from ') + card.start.name : '') +
              ' (' + card.rows.slice(1).map(function(r) { return (r.label ? r.label + ' ' : '') + r.value; }).join(', ') + '), ' +
              sendText(ok, info));
    if (saveStart) {
      setSpoken(card.start, turn.seq, 'card shown');  // Select or Hold keep it; undo: Forget where I am
    }
    sendNext();
  });
}

// A Route screen (docs/WATCH_PROTOCOL.md, Route screen): to a place, to its
// closest restroom, or to Home's NEXT event. Only the latest request is answered.
function sendRoute() {
  var req = s_route;
  s_route = null;
  var built = Date.now();
  var data = currentData();
  var ctx = ctxOf(data);
  if (s_routeFrom && req.venue === undefined && s_routeFrom.ref === req.ref && s_routeFrom.rest === req.rest) {
    ctx.from = s_routeFrom.place;  // "from X to Y": this route starts at X
  }
  var page = req.venue !== undefined ? directory.eventRoutePage(req, ctx) : directory.routePage(req.ref, req.rest, ctx);
  mapProblem(page, !isReal(data));
  var msg = directory.routeMsg(page, {round: pageOpts().round, h24: req.h24});
  built = Date.now() - built;
  msg.msg_type = MSG_ROUTE_PAGE;
  s_sending = true;
  sendQueue([msg], function(ok, info) {
    s_sending = false;
    served('route', (req.venue !== undefined ? 'to event at ' + req.venue + ' (start ' + req.start + ')' :
                        (req.rest ? 'restroom from place ' : 'to place ') + req.ref) +
              ': "' + page.title + '", ' + (page.header ? page.header + ', ' : '') +
              (page.steps.length ? [page.steps.length + ' steps', [page.big, page.small && page.small.text]
                .filter(function(t) { return t; }).join(' / ')].filter(function(t) { return t; }).join(', ') :
                'no route: ' + page.lead) +
              // A restroom route starts at the venue, whatever the start setting.
              (req.rest ? '' : ', start: ' + directory.startReason(ctx, req.venue !== undefined ? {start: req.start} : undefined)) +
              ', planned in ' + built + ' ms, ' + sendText(ok, info));
    console.log('Route ' + (req.venue !== undefined ? 'to event at ' + req.start : req.ref) +
                (req.rest ? ' (restroom)' : '') + (ok ? ' sent: ' : ' failed: ') +
                page.steps.length + ' steps, ' + msg.route.length + ' bytes');
    sendNext();
  });
}

// Map check (docs/PROJECT_BRIEF.md): Flag a map problem on a place page saves a
// note with what the page showed. The watch may ask again after a timeout, so
// a second flag of the same place within a minute is the same one.
var s_lastFlag = null;  // {ref, ms}
function flagFromWatch(ref, ctx, isDemo) {
  var info = directory.flagInfo(ref, ctx);
  if (!info) {
    usage.add('map', 'flag from the watch for a page that no longer exists (' + ref + ')');
    return;
  }
  var ms = Date.now();
  if (s_lastFlag && s_lastFlag.ref === ref && ms - s_lastFlag.ms < 60000) {
    return;
  }
  s_lastFlag = {ref: ref, ms: ms};
  var note = {type: 'flag', ship: info.ship, place: info.place, decks: info.decks, area: info.area,
              shown: info.shown, start: info.start};
  if (info.approx) {
    note.approx = true;
  }
  if (isDemo) {
    note.demo = true;
  }
  usage.addMapNote(note);
  usage.add('map', 'flagged on the watch: ' + info.place + (info.shown ? ' (page showed ' + info.shown + ')' : '') +
            ', start: ' + info.start + (isDemo ? ', demo data' : ''));
}

// A map problem the app ran into while building a page (a venue with no spot,
// no route found): saved once as a Map check note, then counted.
function mapProblem(page, isDemo) {
  var p = page.problem;
  if (!p || isDemo) {
    return;
  }
  var ship = (currentData().bundle.ship || {}).code || '';
  if (usage.appFound(ship + ':' + p.key, {ship: ship, place: p.place, problem: p.text})) {
    usage.add('map', 'found by the app: ' + p.place + ', ' + p.text);
  }
}

// Star changes made on the watch, possibly long ago with the phone away. The
// watch keeps them until acked and sends them again after every slice.
function starChangesReceived(bytes) {
  var changes = pack.decodeStarChanges(bytes || []);
  if (!changes.length) {
    return;
  }
  var data = currentData();
  var times = isReal(data) ? load(STORE_STAR_TIMES, {}) : null;
  var r = slice.applyWatchStarChanges(data.bundle, data.settings, data.stars, times, changes);
  if (isReal(data)) {
    save(STORE_STARS, data.stars);
    save(STORE_STAR_TIMES, times);
  }
  r.applied.forEach(function(c) {
    var what = c.reserved ? (c.on ? 'Marked reserved' : 'Marked not reserved') : (c.on ? 'Starred' : 'Unstarred');
    console.log(what + ' on the watch: ' + c.key);
    served('star', what.toLowerCase() + ' on the watch: ' + starText(c.key));
  });
  r.ignored.forEach(function(c) {
    console.log('Older than a change on the phone, ignored: ' + c.key);
    served('star', 'watch change older than the phone\'s, ignored: ' + starText(c.key));
  });
  r.unmatched.forEach(function(c) {
    console.log('No such event, ignored: ' + c.title);
    served('star', 'watch change for no such event, ignored: ' + c.title);
  });
  var seq = changes.reduce(function(max, c) { return Math.max(max, c.seq); }, 0);
  // When the watch shows something the phone didn't take, send it a new slice.
  var resend = r.ignored.length + r.unmatched.length > 0;
  s_ack = s_ack ? {seq: Math.max(s_ack.seq, seq), resend: s_ack.resend || resend} : {seq: seq, resend: resend};
  if (!s_sending) {
    sendNext();
  }
}

// Usage log entries from the watch (docs/WATCH_PROTOCOL.md, Usage log), added
// at the watch's own time. Its cruise minutes count from the slice's sail date.
function watchLogReceived(bytes, dropped) {
  var sailIso = currentData().bundle.sailDate;
  var entries = pack.decodeLogEntries(bytes || []);
  console.log('Watch log: ' + entries.length + ' entries' + (dropped ? ', ' + dropped + ' lost' : ''));
  entries.forEach(function(e) {
    var r = logLib.watchEntry(e, sailIso);
    usage.add(r.kind, r.detail, e.at * 1000);
    if (e.code === 6) {
      // An alert fired on the watch (code 6): proof that wakeups work (Ready to sail, Alerts tested).
      save(STORE_ALERT_FIRED, {at: e.at * 1000, late: e.a, opened: e.c === 1});
    }
  });
  if (dropped > 0) {
    usage.add('error', 'watch log queue was full: ' + dropped + ' oldest entries lost');
  }
}

// ---- Settings page

// The phone's clock offset (minutes east of UTC), remembered so a jump (the
// phone's automatic time zone following the ship's cell network) shows in the
// usage log and Ready to sail. Returns {offset, changedFrom, changedAt}.
function noteClock(now) {
  var offset = -new Date(now).getTimezoneOffset();
  var last = load(STORE_CLOCK, null);
  var rec = {offset: offset, at: now};
  if (last && typeof last.offset === 'number' && last.offset !== offset) {
    rec.changedFrom = last.offset;
    rec.changedAt = now;
    usage.add('clock', 'phone clock moved from ' + logLib.utcText(last.offset) + ' to ' + logLib.utcText(offset) +
              ' (the watch follows the phone; confirm ship time)');
  } else if (last && last.changedAt) {
    rec.changedFrom = last.changedFrom;
    rec.changedAt = last.changedAt;
  }
  save(STORE_CLOCK, rec);
  return {offset: rec.offset, changedFrom: rec.changedFrom, changedAt: rec.changedAt};
}

function nowStamp() {
  return slice.formatSync(new Date().toISOString());
}

function pageState(ships) {
  var bundle = load(STORE_BUNDLE, null);
  var settings = load(STORE_SETTINGS, {});
  var cruise = null;
  if (bundle) {
    var events = (bundle.schedule && bundle.schedule.events) || [];
    cruise = {
      shipCode: bundle.ship && bundle.ship.code,
      shipName: (bundle.ship && bundle.ship.name) || 'Your ship',
      sailDate: bundle.sailDate,
      days: bundle.itinerary.length,
      nights: Math.max(0, bundle.itinerary.length - 1),
      published: events.length > 0,
      events: events.length,
      savedDays: slice.savedDays(bundle),
      lastSync: slice.formatSync(bundle.generated),
      generatedMs: Date.parse(bundle.generated) || 0
    };
  }
  return {
    ships: ships,
    cruise: cruise,
    // For Settings > Days: Royal's itinerary and the per-day settings. `royal`
    // is Royal's gangway time (port-local minutes, from login data) or null.
    itinerary: bundle ? bundle.itinerary.map(function(d) {
      return {date: d.date, type: d.type, port: d.port, arrive: d.arrive, depart: d.depart,
              royal: slice.royalAllAboard(bundle, d)};
    }) : [],
    days: settings.days || {},
    // For Settings > Filters.
    categories: bundle ? slice.categorySummary(bundle) : [],
    hiddenCats: slice.hiddenCats(settings),
    ageFilters: slice.ageFilters(settings),
    showFeatured: settings.showFeatured !== false,
    // For Settings > Events.
    schedule: bundle && bundle.schedule && bundle.schedule.events && bundle.schedule.events.length ?
      bundle.schedule : null,
    // Last chance and only show tags by star key (slice.finalShows).
    finals: bundle ? slice.finalShows(bundle) : {},
    stars: bundle ? load(STORE_STARS, {}) : {},
    starChanges: bundle ? load(STORE_STAR_CHANGES, null) : null,
    // Starred events or alerts the watch had no room to save: {date, time}.
    watchFull: bundle ? savedCutoff(bundle) : null,
    // For Cruise > Ready to sail: each day's events before the watch's limit.
    dayLoad: bundle ? slice.dayLoad(bundle, settings, load(STORE_STARS, {})) : [],
    maxEvents: slice.MAX_EVENTS,
    watchStorage: watchStorage(),
    // For Cruise > Ready to sail: what the watch and the phone have shown.
    watchSaved: load(STORE_WATCH_SAVED, null),
    alertFired: load(STORE_ALERT_FIRED, null),
    clock: noteClock(Date.now()),
    backupAt: load(STORE_BACKUP_AT, 0),
    testAlerts: testAlertsOn(),
    personal: settings.personal || [],
    // Booked excursions and other timed orders from login data (read-only).
    orders: bundle ? slice.bookedList(bundle, settings) : [],
    // For Cruise > Ship venues: the built-in table and the owner's edits for
    // this ship (kept per ship code, so they survive re-downloads).
    venues: bundle && bundle.ship && bundle.ship.code ? {
      ship: bundle.ship.code,
      table: venues.builtIn(bundle.ship.code),
      overrides: (settings.venues || {})[bundle.ship.code] || {}
    } : null,
    status: load(STORE_STATUS, {}),
    places: settings.places || [],
    me: settings.me || {},
    // For Me: what fills Deck, Nearest stairs and Muster (§12.6).
    meRef: config.meRef(bundle, bundle && bundle.ship ? shipmap.decks(bundle.ship.code) : []),
    theme: settings.theme || 'light',
    reminderLead: settings.reminderLead || 15,
    reserveAlertAt: slice.reserveAlertAt(settings),
    units: settings.units || 'm',
    alwaysHints: settings.alwaysHints === true,
    restroomFor: settings.restroomFor === 'm' || settings.restroomFor === 'w' ? settings.restroomFor : '',
    androidServes: settings.androidServes === true,
    // For Help > Port and starboard: only on a ship with a map (§12.7).
    shipSides: shipSidesState(bundle, settings),
    gpsShips: shipmap.shipNames(),
    // For Me > Map check: only on a ship with a map.
    mapCheck: mapCheckState(bundle),
    // Help > Try a voice phrase: the last test's card.
    voiceTest: load(STORE_VOICE_TEST, null),
    api: royal.API,
    appKey: royal.APPKEY
  };
}

function shipSidesState(bundle, settings) {
  var code = bundle && bundle.ship && bundle.ship.code;
  if (!code || !shipmap.data(code)) {
    return null;
  }
  var s = (settings.shipSides || {})[code] || {};
  return {ship: code, name: bundle.ship.name || code, decks: shipmap.decks(code), all: s.all === true,
          flipDecks: s.decks || [], confirmed: s.confirmed === true};
}

// Me > Map check (docs/PROJECT_BRIEF.md): the ship's open conflicts and the
// notes saved for it.
function mapCheckState(bundle) {
  var code = bundle && bundle.ship && bundle.ship.code;
  if (!code || !shipmap.data(code)) {
    return null;
  }
  return {ship: code, name: bundle.ship.name || code, decks: shipmap.decks(code),
          conflicts: shipmap.conflicts(code),
          notes: usage.mapNotes().filter(function(n) { return !n.ship || n.ship === code; })};
}

// Help > Port and starboard as the page returned it: {ship, all, decks, confirmed}.
function cleanShipSides(r) {
  if (!r || typeof r.ship !== 'string' || !shipmap.data(r.ship)) {
    return null;
  }
  var known = shipmap.decks(r.ship);
  var decks = (Array.isArray(r.decks) ? r.decks : []).filter(function(d, i, a) {
    return known.indexOf(d) !== -1 && a.indexOf(d) === i;
  }).sort(function(a, b) { return a - b; });
  return {all: r.all === true, decks: decks, confirmed: r.confirmed === true};
}

function savedCutoff(bundle) {
  var saved = load(STORE_WATCH_SAVED, null);
  if (!saved || saved.sailDate !== bundle.sailDate) {
    return null;
  }
  return slice.cutoffWhen(bundle.sailDate, saved.cutoff, new Date());
}

function watchStorage() {
  var saved = load(STORE_WATCH_SAVED, null);
  return saved && saved.max > 0 ? {bytes: saved.bytes || 0, max: saved.max} : null;
}

// The Pebble app's WebView doesn't load a data: URL of about 2 MB or more
// (probe, 2026-09-26), so the page gets the newest log entries that keep it
// under this. A page that never returns a result (it may not have loaded)
// halves the limit for the next open, until one does.
var PAGE_URL_MAX = 1800 * 1024;
var STORE_PAGE = 'settingsPage';  // {pending, urlKB, shrink}

// Opens right away (the phone app expects openURL during showConfiguration).
// The page fetches the ship list itself when the cached one is missing or old,
// and hands it back for caching.
function openSettings() {
  console.log('Opening settings');
  var built = Date.now();
  var last = load(STORE_PAGE, {});
  var shrink = last.shrink || 0;
  if (last.pending && last.urlKB > 1024) {
    shrink = Math.min(shrink + 1, 4);
    usage.add('error', 'last settings page (' + last.urlKB + ' KB) returned nothing; this one is kept under ' +
              Math.round((PAGE_URL_MAX >> shrink) / 1024) + ' KB');
  }
  var cached = load(STORE_SHIPS, null);
  var state = pageState((cached && cached.list) || []);
  state.shipsStale = !cached || !cached.list || !cached.list.length || Date.now() - cached.at > SHIPS_MAX_AGE_MS;
  var bundle = load(STORE_BUNDLE, null);
  var hdr = logLib.header({bundle: bundle, watch: watchInfo(), phone: phoneText(), label: usage.label(),
                           count: usage.count(), dropped: usage.pageState('').dropped, now: new Date(),
                           serving: servingText(currentData())});
  state.usage = usage.pageState(hdr);
  var url = config.pageUrl(state);
  var max = PAGE_URL_MAX >> shrink;
  if (url.length > max) {
    var rest = url.length - logLib.encodedLength(state.usage.text);
    state.usage = usage.pageState(hdr, Math.max(0, max - rest));
    url = config.pageUrl(state);
  }
  save(STORE_PAGE, {pending: true, urlKB: Math.round(url.length / 1024), shrink: shrink});
  usage.add('settings', 'page opened: ' + Math.round(url.length / 1024) + ' KB URL, built in ' +
            (Date.now() - built) + ' ms, log ' + state.usage.shown + ' of ' + state.usage.count + ' entries shown');
  usage.flush();
  Pebble.openURL(url);
}

// `how`: 'downloaded', 'downloaded with login' or 'pasted'.
function useBundle(bundle, how) {
  // Stars of rescheduled events follow them; cancelled ones are dropped. The
  // user hears about both on the watch and the settings page.
  var old = load(STORE_BUNDLE, null);
  var sameSailing = bundleLib.sameSailing(old, bundle);
  // A phone download has no login data; keep the old bundle's for the same sailing.
  var keptMine = bundleLib.keepMine(old, bundle);
  var settings = load(STORE_SETTINGS, {});
  var r = slice.reconcileStars(old, bundle, load(STORE_STARS, {}), settings, new Date(),
                               load(STORE_STAR_TIMES, {}));
  // Change times of events no longer listed (and not starred) are dropped.
  save(STORE_STAR_TIMES, slice.pruneStarTimes(r.times, bundle, settings, r.stars));
  if (r.changes.length) {
    save(STORE_STARS, r.stars);
    // Added to any the watch hasn't received yet.
    save(STORE_NOTICES, load(STORE_NOTICES, []).concat(slice.buildNotices(bundle.sailDate, r.changes)).slice(-8));
    r.changes.forEach(function(c) {
      var text = c.title + ' ' + c.date + ' ' + (c.time || '') +
        (c.to ? ' -> ' + c.to.date + ' ' + (c.to.time || '') + ' ' + c.to.venue : '');
      console.log('Star ' + c.kind + ': ' + text);
      usage.add('resync', 'starred event ' + c.kind + ': ' + text);
    });
  }
  if (sameSailing) {
    save(STORE_STAR_CHANGES, {at: nowStamp(), list: r.changes});
  } else {
    save(STORE_STAR_CHANGES, null);
    save(STORE_NOTICES, []);
  }
  var text = JSON.stringify(bundle);
  localStorage.setItem(STORE_BUNDLE, text);
  save(STORE_STATUS, {});
  s_demo = null;
  s_sailDate = bundle.sailDate;
  console.log('Cruise data saved: ' + bundle.ship.code + ' ' + bundle.sailDate + ', ' +
              bundle.itinerary.length + ' days, ' + bundle.schedule.events.length + ' events');
  // Counts only, no contents.
  usage.add('bundle', how + ': ship ' + bundle.ship.code + ', ' + (sameSailing ? 'same sailing' : 'new sailing') +
            ', ' + bundle.itinerary.length + ' days, ' + bundle.schedule.events.length + ' events, ' +
            Math.round(text.length / 1024) + ' KB, ' + r.changes.length + ' starred events moved or cancelled' +
            (keptMine ? ', login data kept' : ''));
  if (bundle.mine) {
    var bk = slice.bookedSummary(bundle, settings);
    usage.add('booked', bk.orders + ' timed bookings, ' + bk.matched + ' matched schedule events (starred, booked), ' +
              bk.own + ' shown as bookings (' + bk.dining + ' dining reservations at their venues)' + (bk.unmatched.length ? '; shows and classes not in the schedule: ' +
              bk.unmatched.join(', ') : ''));
  }
}

function settingsClosed(text) {
  var r;
  // The Pebble app on Android hands the result over already URL-decoded
  // (docs/PROJECT_BRIEF.md, Measurements), so read it as it is first: decoding again would
  // change text holding a valid escape (a note with "%41"). Decode only when
  // it doesn't parse.
  try {
    r = JSON.parse(text);
  } catch (e) {
    try {
      r = JSON.parse(decodeURIComponent(text));
    } catch (e2) {
      console.log('Settings: could not read the result');
      usage.add('error', 'settings page result unreadable (' + text.length + ' chars)');
      return;
    }
  }
  // Advanced download: the email and password leave the result before anything
  // else reads it, and go only to the sign-in (docs/DESIGN.md §12.2).
  var login = r.login;
  delete r.login;
  usage.add('settings', 'page closed: ' + (r.action || 'save') + ', result ' + Math.round(text.length / 1024) + ' KB');
  // Share my plan: counts only (docs/DESIGN.md §12.2).
  var imp = r.imported;
  if (imp && typeof imp === 'object') {
    usage.add('settings', 'plan imported: ' + (imp.of | 0) + ' differences; ' + (imp.stars | 0) + ' stars added, ' +
              (imp.unstarred | 0) + ' unstarred, ' + (imp.personal | 0) + ' personal entries, ' + (imp.days | 0) +
              ' day settings, ' + (imp.venues | 0) + ' venue fixes, ' + (imp.cabin | 0) + ' cabin details');
  }
  if (typeof r.backupAt === 'number' && r.backupAt > 0) {
    save(STORE_BACKUP_AT, r.backupAt);
    usage.add('backup', 'plan copied from the settings page');
  }
  usage.applySettings(r.usage);
  usage.applyMapNotes(r.mapCheck).forEach(function(d) { usage.add('map', 'note ' + d); });

  if (Array.isArray(r.ships) && r.ships.length) {
    save(STORE_SHIPS, {at: Date.now(), list: r.ships});
  }

  var settings = load(STORE_SETTINGS, {});
  var before = JSON.parse(JSON.stringify(settings));
  settings.me = r.me || settings.me || {};
  settings.theme = r.theme === 'dark' ? 'dark' : 'light';
  settings.reminderLead = [5, 15, 30].indexOf(r.reminderLead) !== -1 ? r.reminderLead : 15;
  settings.reserveAlertAt = slice.reserveAlertAt(r);
  // Walking distances on the watch's place pages (docs/DESIGN.md §12.6).
  if (gpstext.UNITS.indexOf(r.units) !== -1) {
    settings.units = r.units;
  }
  if (typeof r.showFeatured === 'boolean') {
    settings.showFeatured = r.showFeatured;
  }
  // Home's button hints at every open, not just the first few (§4.6).
  if (typeof r.alwaysHints === 'boolean') {
    settings.alwaysHints = r.alwaysHints;
  }
  // Which restrooms "closest restroom" looks for: men's, women's, or either ('').
  if (r.restroomFor === 'm' || r.restroomFor === 'w' || r.restroomFor === '') {
    settings.restroomFor = r.restroomFor;
  }
  // The Android app serves the watch: this side stays quiet (appServes).
  if (typeof r.androidServes === 'boolean') {
    settings.androidServes = r.androidServes;
  }
  // Port/starboard flip and "sides confirmed", kept per ship (§12.7).
  var sides = cleanShipSides(r.shipSides);
  if (sides) {
    settings.shipSides = settings.shipSides || {};
    settings.shipSides[r.shipSides.ship] = sides;
  }
  var personal = slice.cleanPersonal(r.personal);
  if (personal) {
    settings.personal = personal;
  }
  // Only stars changed on the page come back, so ones set on the watch meanwhile
  // stay; if the watch changed the same star after the page did, the watch wins.
  if (r.stars && load(STORE_BUNDLE, null)) {
    Object.keys(r.stars).forEach(function(key) {
      usage.add('star', (slice.isReservedKey(key) ? (r.stars[key] ? 'marked' : 'unmarked') :
                         (r.stars[key] ? 'starred' : 'unstarred')) + ' on the phone: ' + starText(key));
    });
    var times = load(STORE_STAR_TIMES, {});
    save(STORE_STARS, slice.applyStarChanges(load(STORE_STARS, {}), r.stars, times, r.starTimes, Date.now()));
    save(STORE_STAR_TIMES, times);
  }
  // Venue edits come back whole for the ship the page showed.
  var venueEdits = r.venues && typeof r.venues.ship === 'string' && venues.cleanOverrides(r.venues.overrides);
  if (venueEdits) {
    settings.venues = settings.venues || {};
    if (Object.keys(venueEdits).length) {
      settings.venues[r.venues.ship] = venueEdits;
    } else {
      delete settings.venues[r.venues.ship];
    }
    console.log('Venue edits for ' + r.venues.ship + ': ' + Object.keys(venueEdits).length + ' venues');
  }
  // Your own names for places ("mom's cabin") come back whole.
  if (Array.isArray(r.places)) {
    settings.places = voice.cleanPlaces(r.places);
    console.log('My places: ' + settings.places.length);
  }
  var hidden = slice.cleanHiddenCats(r.hiddenCats);
  if (hidden) {
    settings.hiddenCats = hidden;
  }
  var ageFilters = slice.cleanAgeFilters(r.ageFilters);
  if (ageFilters) {
    settings.ageFilters = ageFilters;
  }
  // Per-day settings come back for every day the page showed; null clears one.
  if (r.days && typeof r.days === 'object') {
    settings.days = settings.days || {};
    Object.keys(r.days).forEach(function(date) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        return;
      }
      var day = slice.cleanDaySettings(r.days[date]);
      if (day) {
        settings.days[date] = day;
      } else {
        delete settings.days[date];
      }
    });
  }
  save(STORE_SETTINGS, settings);
  logLib.diffSettings(before, settings).forEach(function(d) { usage.add('setting', d); });

  // Settings > Me > Test alerts is a switch: on starts the test alerts from
  // now (kept for an hour), off clears the ones still to come.
  if (typeof r.testAlerts === 'boolean' && r.testAlerts !== testAlertsOn()) {
    console.log('Test alerts ' + (r.testAlerts ? 'on' : 'off'));
    usage.add('alert', r.testAlerts ? 'test alerts turned on' : 'test alerts turned off');
    save(STORE_TEST, r.testAlerts ? Date.now() : 0);
  }

  if (r.bundle) {
    var error = bundleLib.validate(r.bundle);
    if (error) {
      save(STORE_STATUS, {error: 'Pasted data: ' + error, at: nowStamp()});
      usage.add('error', 'pasted cruise data rejected: ' + error);
    } else {
      useBundle(r.bundle, 'pasted');
    }
  }
  sendSlice();
  voiceTest(r.voiceTest);

  if (r.download && r.download.ship && r.download.ship.code && r.download.sailDate) {
    startDownload(r.download, r.action === 'download-login' ? login : null);
  }
  login = null;
}

// Help > Try a voice phrase: the card the watch would get for `text`, saved for
// the page's next open and logged. Nothing is set or opened (no Select).
function voiceTest(text) {
  if (typeof text !== 'string' || !text.trim()) {
    return;
  }
  text = text.trim().slice(0, 255);
  var data = currentData();
  var card = voicecard.answer(text, ctxOf(data), data.isDemo, 0);
  var lines = voicecard.cardLines(card);
  save(STORE_VOICE_TEST, {text: text, lines: lines, at: Date.now(), demo: data.isDemo});
  usage.add('voice', 'test on the phone: heard "' + text + '" -> ' + card.log + ' (' + lines.slice(1, card.log ? -1 : lines.length).join(' / ') + ')');
}

// `login`: {email, password} for the Advanced download, or null. The log gets
// only whether it was used and how it went, never the login or Royal's replies.
function startDownload(dl, login) {
  var withLogin = !!(login && typeof login.email === 'string' && login.email &&
                     typeof login.password === 'string' && login.password);
  console.log('Downloading ' + dl.ship.code + ' ' + dl.sailDate + (withLogin ? ' with login' : ''));
  usage.add('download', 'asked for ' + dl.ship.code + ' ' + dl.sailDate + (withLogin ? ' with login' : ''));
  var started = Date.now();
  function done(err, bundle, mineErr) {
    if (err) {
      console.log('Download failed: ' + err);
      usage.add('download', 'FAILED after ' + (Date.now() - started) + ' ms: ' + err);
      save(STORE_STATUS, {error: err, at: nowStamp()});
      return;
    }
    usage.add('download', 'done in ' + (Date.now() - started) + ' ms: ' + royal.scheduleSummary(bundle.schedule));
    if (withLogin) {
      usage.add('download', 'login download: ' + (mineErr ? 'failed: ' + mineErr : 'ok, ' + royal.mineSummary(bundle.mine)));
    }
    useBundle(bundle, withLogin ? 'downloaded with login' : 'downloaded');
    if (mineErr) {
      // After useBundle, which clears the status.
      save(STORE_STATUS, {title: 'Booking details not downloaded',
                          error: 'Your sailing downloaded, but your booking details didn\'t: ' + mineErr,
                          at: nowStamp()});
    }
    sendSlice();
  }
  if (withLogin) {
    royal.downloadWithLogin(dl.ship, dl.sailDate, login.email, login.password, done);
  } else {
    royal.download(dl.ship, dl.sailDate, done);
  }
  login = null;
}

Pebble.addEventListener('showConfiguration', guard('showConfiguration', openSettings));

Pebble.addEventListener('webviewclosed', guard('webviewclosed', function(e) {
  var page = load(STORE_PAGE, {});
  if (e && e.response) {
    save(STORE_PAGE, {pending: false, urlKB: page.urlKB, shrink: 0});
    settingsClosed(e.response);
  } else {
    // Closed with no result: backed out, or the page never loaded. Left pending,
    // so a big page that keeps failing gets smaller (openSettings).
    usage.add('settings', 'page closed without saving');
  }
}));

Pebble.addEventListener('ready', guard('ready', function() {
  console.log('Cruise Watch companion ready, phone time ' + new Date().toString());
  var w = watchInfo();
  usage.noteVersion();
  usage.add('phone', 'companion started (watch app open, phone connected); watch ' +
            ((w && (w.model || w.platform)) || 'unknown') + (w && w.firmware ? ' firmware ' + w.firmware.major + '.' +
            w.firmware.minor + '.' + w.firmware.patch : '') + ', log ' + usage.count() + ' entries, ' +
            Math.round(usage.chars() / 1024) + ' KB');
  s_quietSeen = {};
  var clk = noteClock(Date.now());
  usage.add('clock', 'phone clock ' + logLib.utcText(clk.offset) + ' at start; ship clock note ' +
            (((load(STORE_SETTINGS, {}).me || {}).clockNote || '').trim() ? 'set' : 'not set'));
  usage.add('phone', servingText(currentData()));
  if (appServes()) {
    usage.add('phone', 'the Android app serves the watch: this side stays quiet');
    return;
  }
  sendSlice();
}));

// Who serves the watch, in which build, with which switches and data: one
// line at every start, so a shared log says which side answered.
function servingText(data) {
  if (SIDE === 'app') {
    var h = hostInfo();
    return '[app] Android app ' + (h.version || '?') + (h.commit ? ' (' + h.commit + ')' : '') + ' serves the watch with JS ' +
      logLib.APP_VERSION + '; app switch App serves the watch: ' + (h.serves === false ? 'off' : 'on') +
      ', watch message log: ' + (h.wireLog ? 'on' : 'off') + '; data: ' + dataText(data);
  }
  var quiet = appServes();
  return '[js] PebbleKit JS ' + logLib.APP_VERSION + '; settings page switch Android app serves the watch: ' +
    (quiet ? 'on, so this side stays quiet (if the app\'s App serves the watch is off, nothing answers the watch)' :
      'off, so this side serves the watch') + '; data: ' + dataText(data);
}

// Only in the Android app (android/watch WatchServer.storeChanged): its own
// screens saved cruise data or settings, so the watch gets a fresh slice, as
// after the settings page closes here. PebbleKit JS never fires it.
Pebble.addEventListener('storechanged', guard('storechanged', function() {
  s_sailDate = undefined;  // a new cruise may have been saved: log days follow it
  served('sync', 'the Android app saved new data: ' + dataText(currentData()));
  sendSlice();
}));

// Message types this side left to the Android app since it started: each is
// logged once, so the log shows the watch kept talking and who didn't answer.
var s_quietSeen = {};

Pebble.addEventListener('appmessage', guard('appmessage', function(e) {
  var p = e.payload;
  if (appServes()) {
    if (!s_quietSeen[p.msg_type]) {
      s_quietSeen[p.msg_type] = true;
      usage.add('phone', '[js] quiet: left the watch\'s ' + logLib.msgTypeName(p.msg_type) +
                ' to the Android app (logged once until PebbleKit JS restarts)');
    }
    return;
  }
  switch (p.msg_type) {
    case MSG_REQUEST:
      served('sync', 'watch asked for data');
      sendSlice();
      break;
    case MSG_STAR_CHANGES:
      starChangesReceived(p.star_changes);
      break;
    case MSG_LOG:
      watchLogReceived(p.log_entries, p.log_dropped | 0);
      break;
    case MSG_DIR_REQUEST:
      s_dirRef = p.dir_ref | 0;
      if (!s_sending) {
        sendNext();
      }
      break;
    case MSG_ROUTE_REQUEST:
      // route_rest bit 0: to the closest restroom; bit 1: the watch shows 24-hour time.
      var h24 = !!((p.route_rest | 0) & 2);
      var rest = !!((p.route_rest | 0) & 1);
      s_route = p.route_start !== undefined ? {start: p.route_start | 0, venue: String(p.route_venue || ''),
                                               title: String(p.route_title || ''), h24: h24}
                                            : {ref: p.dir_ref | 0, rest: rest, h24: h24};
      if (s_routeFrom && (p.route_start !== undefined || s_routeFrom.ref !== (p.dir_ref | 0) ||
                          s_routeFrom.rest !== rest)) {
        s_routeFrom = null;  // another route: back to where routes start
      }
      if (s_voiceRoute && p.route_start === undefined && s_voiceRoute.ref === (p.dir_ref | 0) &&
          s_voiceRoute.rest === rest) {
        // What the user did with a voice card (VOICE_FINAL_PLAN §10.1).
        usage.add('voice', 'turn ' + s_voiceRoute.seq + ' Select: route opened');
        var st = s_voiceRoute.start;
        if (st) {
          s_routeFrom = {ref: s_voiceRoute.ref, rest: s_voiceRoute.rest, place: st.place};
          // With "I'm at" (st.set, D4) it was saved when the card was shown.
        }
        s_voiceRoute = null;
      }
      if (!s_sending) {
        sendNext();
      }
      break;
    case MSG_VOICE:
      if (p.voice_text === undefined) {
        var conf = s_voiceConfirm && s_voiceConfirm.seq === (p.voice_seq | 0) ? s_voiceConfirm : null;
        s_voiceConfirm = null;
        if (conf && conf.start) {
          // Saved when the card was shown.
          usage.add('voice', 'turn ' + conf.seq + ' Select: start ' + conf.start.name + ' kept');
        } else if (conf && conf.forget) {
          var had = load(STORE_SPOKEN, null);
          localStorage.removeItem(STORE_SPOKEN);
          usage.add('voice', 'turn ' + conf.seq + ' confirmed on the watch: start ' +
                    (had ? had.name + ' cleared (Forget where I am)' : 'already gone'));
        } else {
          usage.add('voice', 'turn ' + (p.voice_seq | 0) + ' confirmed on the watch');
        }
        break;
      }
      if (s_voiceConfirm && s_voiceConfirm.start) {
        usage.add('voice', 'turn ' + s_voiceConfirm.seq + ' asked again: start ' + s_voiceConfirm.start.name + ' kept');
      }
      s_voiceConfirm = null;
      s_routeFrom = null;
      if (s_voiceRoute) {
        usage.add('voice', 'turn ' + s_voiceRoute.seq + ' route not opened (asked again or Back)');
        s_voiceRoute = null;
      }
      s_voice = {seq: p.voice_seq | 0, text: String(p.voice_text), state: p.voice_state | 0};
      if (!s_sending) {
        sendNext();
      }
      break;
    case MSG_SAVED:
      save(STORE_WATCH_SAVED, {sailDate: currentData().bundle.sailDate, cutoff: p.saved_cutoff,
                               bytes: p.saved_bytes, max: p.saved_max, at: Date.now()});
      if (p.saved_cutoff !== slice.NO_TIME) {
        console.log('Watch storage full from cruise minute ' + p.saved_cutoff);
      }
      console.log('Watch saved ' + p.saved_bytes + ' of ' + p.saved_max + ' bytes');
      // Reported after every slice; logged when it changes. The size follows
      // the slice the watch saved (its texts and the events still to come), so
      // the line names the data this side last sent: demo and real data differ.
      var report = 'storage: schedule uses ' + p.saved_bytes + ' of ' + p.saved_max + ' bytes' +
        (p.saved_cutoff !== slice.NO_TIME ? ', FULL from cruise minute ' + p.saved_cutoff : '') +
        ' (' + dataText(currentData()) + ')';
      if (report !== s_lastSaved) {
        s_lastSaved = report;
        served('watch', report);
      }
      break;
    case MSG_DEMO_NEXT:
      // The Android app has no demo (currentData): the watch only asks when its slice is one.
      if (!load(STORE_BUNDLE, null) && SIDE === 'js') {
        served('demo', 'next demo screen (variant ' + ((s_demoVariant + 1) % demo.VARIANTS) + ')');
        s_demoVariant = (s_demoVariant + 1) % demo.VARIANTS;
        save(STORE_DEMO, {variant: s_demoVariant, at: Date.now()});
        s_demo = null;
        sendSlice();
      }
      break;
  }
}));
