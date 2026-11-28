'use strict';
/* App version = the service worker cache number (bumped on every push). */
const fs = require('fs');
const path = require('path');
module.exports = () => {
  try { return /usage-v(\d+)/.exec(fs.readFileSync(path.join(__dirname, 'sw.js'), 'utf8'))[1]; } catch (e) { return '?'; }
};
