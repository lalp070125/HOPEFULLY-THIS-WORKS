'use strict';
/* BajaMotors deal tracker: cars bought at U.S. auctions, fixed up and resold in Mexico.
   One record per car, kept in a small file on the volume. Amounts are stored in US dollars; a peso amount is
   converted with the current exchange rate when it is entered. The rate comes from a free public source and is cached. */
const fs = require('fs');
const https = require('https');

const STAGES = ['watching', 'bought', 'repairing', 'listed', 'sold'];
const MAX = 200;
const RATE_MS = 6 * 3600 * 1000;
const FALLBACK_RATE = 18; // only used until the first successful lookup
const clip = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
const money = (v) => { const n = Number(v); return isFinite(n) && n >= 0 && n < 1e8 ? Math.round(n * 100) / 100 : null; };
const bad = (m) => Object.assign(new Error(m), { code: 'BAD_REQUEST' });

class CarStore {
  constructor(opts) {
    this.file = opts.file;
    this.cars = [];
    this.rate = { mxnPerUsd: FALLBACK_RATE, at: 0, source: 'fallback' };
    this.fetchRate = opts.fetchRate || CarStore.lookupRate;
    this.timer = null;
    this.reload();
  }

  reload() {
    try {
      const j = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      this.cars = Array.isArray(j.cars) ? j.cars.slice(0, MAX) : [];
      if (j.rate && typeof j.rate.mxnPerUsd === 'number' && j.rate.mxnPerUsd > 0) this.rate = j.rate;
    } catch (e) { this.cars = []; }
  }

  _save() {
    try { fs.writeFileSync(this.file, JSON.stringify({ cars: this.cars, rate: this.rate })); } catch (e) { console.error('Cars save failed:', e.message); }
  }

  /* ---------- exchange rate ---------- */
  static lookupRate() {
    return new Promise((resolve) => {
      const req = https.get('https://open.er-api.com/v6/latest/USD', { timeout: 8000, headers: { Accept: 'application/json' } }, (res) => {
        let buf = '';
        res.on('data', (c) => { buf += c; if (buf.length > 200000) req.destroy(); });
        res.on('end', () => { try { const r = JSON.parse(buf).rates; resolve(r && r.MXN > 0 ? Number(r.MXN) : null); } catch (e) { resolve(null); } });
      });
      req.on('timeout', () => req.destroy());
      req.on('error', () => resolve(null));
    });
  }

  async refreshRate(force) {
    if (!force && this.rate.source === 'open.er-api.com' && Date.now() - this.rate.at < RATE_MS) return this.rate;
    const r = await this.fetchRate();
    if (r && r > 5 && r < 100) { this.rate = { mxnPerUsd: Math.round(r * 10000) / 10000, at: Date.now(), source: 'open.er-api.com' }; this._save(); }
    return this.rate;
  }

  start() {
    if (this.timer) return;
    setTimeout(() => this.refreshRate().catch(() => {}), 5000);
    this.timer = setInterval(() => this.refreshRate().catch(() => {}), 30 * 60 * 1000);
    if (this.timer.unref) this.timer.unref();
  }

  /* ---------- cars ---------- */
  /* Turn the amounts in a request into dollars. currency 'MXN' means the numbers are pesos. */
  _usd(v, currency) {
    const n = money(v);
    if (n == null) return null;
    return currency === 'MXN' ? Math.round(n / this.rate.mxnPerUsd * 100) / 100 : n;
  }

  find(b) {
    const id = clip(b && b.id, 20);
    if (id) return this.cars.find((c) => c.id === id) || null;
    const name = clip(b && b.name, 80).toLowerCase();
    if (!name) return null;
    const exact = this.cars.filter((c) => c.name.toLowerCase() === name);
    if (exact.length === 1) return exact[0];
    const part = this.cars.filter((c) => c.name.toLowerCase().includes(name) || name.includes(c.name.toLowerCase()));
    return part.length === 1 ? part[0] : null;
  }

  /* Add a car, or update the one that matches the id or name. Returns { car, created }. */
  upsert(b) {
    if (!b || typeof b !== 'object') throw bad('Bad request');
    const cur = this.find(b);
    const cc = String(b.currency || 'USD').toUpperCase() === 'MXN' ? 'MXN' : 'USD';
    if (!cur && !clip(b.name, 80)) throw bad('name is required, for example "2018 Honda Civic"');
    if (b.stage != null && !STAGES.includes(b.stage)) throw bad('stage must be one of: ' + STAGES.join(', '));
    const now = Date.now();
    const car = cur ? Object.assign({}, cur) : { id: Math.random().toString(16).slice(2, 10), name: clip(b.name, 80), stage: 'bought', buyUsd: 0, repairUsd: 0, otherUsd: 0, askUsd: null, soldUsd: null, notes: '', createdAt: now, stageAt: now, soldAt: null };
    if (!cur && this.cars.length >= MAX) throw bad('Too many cars. Remove an old one first.');
    if (cur && clip(b.name, 80) && b.id) car.name = clip(b.name, 80);
    if (b.stage && b.stage !== car.stage) { car.stage = b.stage; car.stageAt = now; }
    // Amounts: buy/ask/sold replace the old value. repair and other can be set, or added to with addRepair / addOther.
    const set = (field, key) => { if (b[key] !== undefined) { const v = b[key] === null ? null : this._usd(b[key], cc); if (v === null && b[key] !== null) throw bad(key + ' must be a number'); car[field] = v; } };
    set('buyUsd', 'buy'); set('repairUsd', 'repair'); set('otherUsd', 'other'); set('askUsd', 'ask'); set('soldUsd', 'sold');
    const add = (field, key) => { if (b[key] !== undefined) { const v = this._usd(b[key], cc); if (v == null) throw bad(key + ' must be a number'); car[field] = Math.round(((car[field] || 0) + v) * 100) / 100; } };
    add('repairUsd', 'addRepair'); add('otherUsd', 'addOther');
    if (b.note) car.notes = clip(((car.notes ? car.notes + ' | ' : '') + b.note), 300).slice(-300);
    if (car.stage === 'sold' && !car.soldAt) car.soldAt = now;
    if (car.stage !== 'sold') car.soldAt = null;
    car.updatedAt = now;
    // only saved once every field has passed validation
    if (cur) this.cars[this.cars.indexOf(cur)] = car; else this.cars.push(car);
    this._save();
    return { car, created: !cur };
  }

  remove(b) {
    const car = this.find(b);
    if (!car) return false;
    this.cars = this.cars.filter((c) => c !== car);
    this._save();
    return true;
  }

  cost(c) { return Math.round(((c.buyUsd || 0) + (c.repairUsd || 0) + (c.otherUsd || 0)) * 100) / 100; }

  /* Totals for the Home tile. Money in a car is counted once it is bought. */
  summary() {
    const by = { watching: 0, bought: 0, repairing: 0, listed: 0, sold: 0 };
    let tied = 0, realized = 0, expected = 0;
    this.cars.forEach((c) => {
      by[c.stage] = (by[c.stage] || 0) + 1;
      if (c.stage === 'sold') realized += (c.soldUsd || 0) - this.cost(c);
      else if (c.stage !== 'watching') { tied += this.cost(c); if (c.askUsd) expected += c.askUsd - this.cost(c); }
    });
    const r = (v) => Math.round(v * 100) / 100;
    return { counts: by, active: by.bought + by.repairing + by.listed, tiedUsd: r(tied), realizedUsd: r(realized), expectedUsd: r(expected) };
  }

  list() {
    const order = { repairing: 0, listed: 1, bought: 2, watching: 3, sold: 4 };
    return this.cars.slice().sort((a, b) => (order[a.stage] - order[b.stage]) || ((b.updatedAt || 0) - (a.updatedAt || 0)))
      .map((c) => Object.assign({}, c, { costUsd: this.cost(c) }));
  }

  snapshot() { return { cars: this.list(), summary: this.summary(), rate: this.rate, stages: STAGES }; }
}

module.exports = { CarStore, STAGES };
