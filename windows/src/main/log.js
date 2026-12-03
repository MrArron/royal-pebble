'use strict';
// The check log: one line per Royal request, sign-in, check and update step,
// so a failing price check can be traced. It lives beside the data file
// (%APPDATA%\Royal Pebble Price Watch\price-watch.log) and is kept small: past
// 512 KB it moves to price-watch.log.1 (the one before is dropped).
//
// It never holds a password, token, cookie, header or reply body. Royal's
// account and booking ids are left out of request lines. Watch names, ships,
// sail dates and prices are written, so treat a shared copy as private.

const fs = require('fs');
const path = require('path');

const MAX_BYTES = 512 * 1024;

// A request line: method, host and path, with the account id in the booking
// list path replaced; for the Cruise Planner GraphQL call, which list was
// asked for (category, day, page) and whether as the signed-in guest.
function describeRequest(url, opts) {
  let u;
  try {
    u = new URL(url);
  } catch (e) {
    return `${(opts && opts.method) || 'GET'} (bad address)`;
  }
  const method = (opts && opts.method) || 'GET';
  let where = u.host + u.pathname.replace(/(\/profileBookings\/enriched\/)[^/]+/, '$1(account)');
  if (u.pathname.endsWith('/room-selection/type-and-subtype')) {
    const q = u.searchParams;
    where += ` ship=${q.get('shipCode')} sail=${q.get('sailDate')} adults=${q.get('r0a')} children=${q.get('r0c')} ` +
      `currency=${q.get('selectedCurrencyCode')}`;
  }
  if (u.pathname.endsWith('/graphql') && opts && typeof opts.body === 'string') {
    try {
      const b = JSON.parse(opts.body);
      const v = b.variables || {};
      const day = v.filter && Array.isArray(v.filter.dayNumber) ? ` day=${v.filter.dayNumber.join(',')}` : '';
      const guest = v.reservationId && v.reservationId !== '000000' ? 'guest' : 'public';
      where += ` ${b.operationName} category=${v.category} ship=${v.shipCode} sail=${v.sailDate}${day} ` +
        `page=${v.currentPage} size=${v.pageSize} ${v.currencyCode} ${guest}`;
    } catch (e) { /* not JSON: path only */ }
  }
  if (u.pathname.endsWith('/oauth2/access_token')) {
    where += ' (sign-in)';
  }
  return `${method} ${where}`;
}

function createLog(dir, clock = () => new Date()) {
  const file = path.join(dir, 'price-watch.log');

  function write(line) {
    try {
      fs.mkdirSync(dir, {recursive: true});
      try {
        if (fs.statSync(file).size > MAX_BYTES) {
          fs.renameSync(file, file + '.1');
        }
      } catch (e) { /* no log yet */ }
      fs.appendFileSync(file, `${clock().toISOString()}  ${String(line).replace(/[\r\n]+/g, ' ')}\n`, 'utf8');
    } catch (e) { /* logging must never break a check */ }
  }

  return {
    file,
    write,
    // The newest lines, for "Copy log".
    tail(maxLines = 300) {
      let text = '';
      try {
        text = fs.readFileSync(file, 'utf8');
      } catch (e) {
        return '';
      }
      const lines = text.split('\n').filter(Boolean);
      return lines.slice(-maxLines).join('\n');
    }
  };
}

module.exports = {createLog, describeRequest, MAX_BYTES};
