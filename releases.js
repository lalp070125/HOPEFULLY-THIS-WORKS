'use strict';
/*
 * "You're on the new version": what changed in each version and when it went live.
 * - changes.json (in the repo): one short entry per version, newest first, written with each push
 *   ({ v, title, text }; v is the CACHE number in sw.js). Plain words for Luis, no real names (the repo is public).
 * - deploys.json (on the volume, next to the other data files): the time each version first started here,
 *   which is when that push went live.
 * GET /whatsnew.json (no PIN; nothing in it that is not already in the public repo) returns
 * { v, at, changes: [{ v, title, text, at }] }; whatsnew.js shows it once per version per device.
 */
const fs = require('fs');
const path = require('path');
const { writeAtomic } = require('./shiftstore');

const KEEP = 30;

class Releases {
  constructor(opts) {
    this.file = path.join(opts.dataDir, 'deploys.json');
    this.v = Number(opts.version) || 0;
    try { this.changes = JSON.parse(fs.readFileSync(path.join(__dirname, 'changes.json'), 'utf8')).filter((c) => c && Number.isInteger(c.v)); } catch (e) { this.changes = []; }
    try { this.deploys = JSON.parse(fs.readFileSync(this.file, 'utf8')) || {}; } catch (e) { this.deploys = {}; }
    if (this.v && !this.deploys[this.v]) { // the first start of this version: it just went live
      this.deploys[this.v] = new Date().toISOString();
      Object.keys(this.deploys).map(Number).sort((a, b) => b - a).slice(KEEP).forEach((k) => { delete this.deploys[k]; });
      try { writeAtomic(this.file, JSON.stringify(this.deploys)); } catch (e) { console.error('Could not save deploys.json:', e.message); }
    }
  }

  info() {
    return {
      v: this.v, at: this.deploys[this.v] || null,
      changes: this.changes.filter((c) => c.v <= this.v).slice(0, 8).map((c) => ({ v: c.v, title: String(c.title || ''), text: String(c.text || ''), at: this.deploys[c.v] || null })),
    };
  }
}

module.exports = { Releases };
