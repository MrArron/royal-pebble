'use strict';
// The watch app's phone companion Royal client (src/pkjs/royal.js), shared with
// this Windows app so ships, itineraries and the sign-in work the same way here
// as on the watch and in the Android app. In a source checkout it is read from
// src/pkjs; build.mjs copies it into dist/shared for the packaged app.

const fs = require('fs');
const path = require('path');

const CANDIDATES = [
  path.join(__dirname, '..', '..', '..', 'src', 'pkjs', 'royal.js'),
  path.join(__dirname, '..', '..', 'dist', 'shared', 'royal.js')
];

const file = CANDIDATES.find((f) => fs.existsSync(f));
if (!file) {
  throw new Error('Royal Pebble\'s Royal client (src/pkjs/royal.js) is missing. Run `npm run build`.');
}

module.exports = require(file);
