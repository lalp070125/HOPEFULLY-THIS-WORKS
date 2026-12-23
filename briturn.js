'use strict';
/*
 * Briturn plug (Luis asked, Dec 22 2026): an Off button for Raeleen's wall plug on Shift Board.
 * Briturn is a JM Zengge app, and Briturn logins work on Zengge's Magic Home cloud (the same cloud the open-source
 * "magichue" library talks to). There is no official API, so Zengge can change this without notice.
 *
 * The login is typed into Shift Board and kept here only: data/briturn.json on the server (never in git), with the
 * password encrypted. Nothing sends the password back to a phone.
 */
const https = require('https');
const crypto = require('crypto');
const fs = require('fs');

const BASES = (process.env.BRITURN_API_BASES || 'https://wifij01us.magichue.net/app,https://wifij01eu.magichue.net/app,https://wifij01cn.magichue.net/app').split(',').map((s) => s.trim()).filter(Boolean);
const LOGIN_PATHS = (process.env.BRITURN_LOGIN_PATHS || '/login/ZG,/login/MagicHue,/login/Briturn,/login/BRITURN,/login/Surplife').split(',').map((x) => x.trim()).filter(Boolean); // the end is the app's brand code: accounts are kept per brand
const UA = 'Magic Home/1.5.1(ANDROID,9,en-US)';
const OFF_HEX = '71240fa4'; // Zengge power off (0x71 0x24 0x0F + checksum), the same for its plugs and bulbs
const md5 = (s) => crypto.createHash('md5').update(String(s), 'utf8').digest('hex');

function fail(code, message) { const e = new Error(message || code); e.code = code; return e; }

function request(url, opts) {
  opts = opts || {};
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const headers = Object.assign({ 'user-agent': UA, 'accept-language': 'en-US', accept: 'application/json' }, opts.headers || {});
    let payload = null;
    if (opts.json != null) { payload = Buffer.from(JSON.stringify(opts.json)); headers['content-type'] = 'application/json'; headers['content-length'] = payload.length; }
    const req = https.request({ hostname: u.hostname, port: u.port || undefined, path: u.pathname + u.search, method: opts.method || 'GET', headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let body = null;
        try { body = JSON.parse(text); } catch (e) { /* not JSON */ }
        resolve({ status: res.statusCode, body, text });
      });
    });
    req.setTimeout(12000, () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

const okCode = (b) => b && (b.code === 0 || b.code === '0' || b.result === true || b.success === true);
const cloudMsg = (r) => { const b = r && r.body; return String((b && (b.msg || b.message || b.errorMsg || b.error)) || (r && r.status ? 'HTTP ' + r.status : 'could not reach its server')).slice(0, 140); };

class Briturn {
  constructor(opts) {
    this.file = opts.file;
    this.key = crypto.createHash('sha256').update('briturn|' + (process.env.BRITURN_KEY || process.env.APP_PIN || 'shift-board')).digest();
    this.d = {};
    this.fails = 0; this.lockUntil = 0;
    try { this.d = JSON.parse(fs.readFileSync(this.file, 'utf8')) || {}; } catch (e) { this.d = {}; }
  }

  save() {
    try { fs.mkdirSync(require('path').dirname(this.file), { recursive: true }); } catch (e) {}
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.d), { mode: 0o600 });
    fs.renameSync(tmp, this.file);
  }

  enc(s) {
    const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', this.key, iv);
    const out = Buffer.concat([c.update(String(s), 'utf8'), c.final()]);
    return [iv.toString('base64'), c.getAuthTag().toString('base64'), out.toString('base64')].join('.');
  }
  dec(s) {
    try {
      const [iv, tag, data] = String(s).split('.').map((x) => Buffer.from(x, 'base64'));
      const d = crypto.createDecipheriv('aes-256-gcm', this.key, iv); d.setAuthTag(tag);
      return Buffer.concat([d.update(data), d.final()]).toString('utf8');
    } catch (e) { return null; }
  }

  status() { // what a phone may see: never the password or the token
    const d = this.d;
    return {
      signedIn: !!(d.email && d.pw),
      email: d.email ? d.email.replace(/^(.).*(@.*)$/, '$1•••$2') : '',
      devices: (d.devices || []).map((x) => ({ mac: x.mac, name: x.name, online: x.online })),
      plug: d.plug || '',
      plugName: ((d.devices || []).find((x) => x.mac === d.plug) || {}).name || '',
      lastOff: d.lastOff || null,
    };
  }

  async tryLogin(email, password) {
    let last = null;
    const seen = []; // each server's answer, shown on a failed sign-in so Luis can send them back

    for (const base of BASES) {
      for (const p of LOGIN_PATHS) {
        let r;
        try { r = await request(base + p, { method: 'POST', json: { userID: email, password: md5(password), clientID: md5(email) } }); }
        catch (e) { last = { status: 0, body: null, text: String(e.message) }; continue; }
        const b = r.body || {};
        const token = (b.data && (b.data.token || b.data.accessToken)) || b.token;
        if (okCode(b) && token) return { base, token };
        console.log('Briturn login answer', base + p, r.status, String(r.text).slice(0, 200));
        if (r.status !== 404) seen.push(new URL(base).hostname.replace(/\.magichue\.net$/, '').replace('wifij01', '') + p.replace('/login', '') + ' ' + cloudMsg(r));
        // keep the most useful answer: one that found the account (wrong password etc.) beats "account not exist"
        if (r.status !== 404 && (!last || /not.?exist/i.test(cloudMsg(last)) || !last.body)) last = r;
      }
    }
    throw fail('LOGIN_FAILED', 'Briturn said: ' + cloudMsg(last) + (seen.length > 1 ? ' [' + seen.join(' | ').slice(0, 400) + ']' : ''));
  }

  async login(email, password) {
    email = String(email || '').trim(); password = String(password || '');
    if (!email || !password) throw fail('BAD_REQUEST', 'Type the Briturn email and password.');
    if (this.lockUntil > Date.now()) throw fail('LOCKED', 'Too many tries. Wait 5 minutes.');
    let t;
    try { t = await this.tryLogin(email, password); this.fails = 0; }
    catch (e) { if (++this.fails >= 5) { this.fails = 0; this.lockUntil = Date.now() + 5 * 60e3; } throw e; }
    this.d = { email, pw: this.enc(password), base: t.base, token: t.token, devices: [], plug: '' };
    this.save();
    await this.refresh().catch(() => {});
    return this.status();
  }

  logout() { this.d = {}; this.save(); return this.status(); }

  async relogin() {
    const pw = this.dec(this.d.pw);
    if (!this.d.email || !pw) throw fail('NOT_SIGNED_IN', 'Sign in to Briturn first.');
    const t = await this.tryLogin(this.d.email, pw);
    this.d.base = t.base; this.d.token = t.token; this.save();
  }

  async authed(fn) { // one fresh login if the saved token was refused
    if (!this.d.token) await this.relogin();
    let r = await fn();
    if (!okCode(r.body) && (r.status === 401 || r.status === 403 || /token|login|auth/i.test(cloudMsg(r)))) { await this.relogin(); r = await fn(); }
    return r;
  }

  async refresh() {
    const r = await this.authed(() => request(this.d.base + '/getMyBindDevicesAndState/ZG', { headers: { token: this.d.token } }));
    if (!okCode(r.body)) { console.log('Briturn devices answer', r.status, String(r.text).slice(0, 200)); throw fail('CLOUD', 'Briturn said: ' + cloudMsg(r)); }
    const list = Array.isArray(r.body.data) ? r.body.data : (r.body.data && (r.body.data.list || r.body.data.devices)) || [];
    this.d.devices = list.map((x) => ({
      mac: String(x.macAddress || x.mac || x.deviceMac || '').toUpperCase(),
      name: String(x.deviceName || x.name || x.localName || 'Plug').slice(0, 60),
      online: x.isOnline !== false && x.online !== false,
    })).filter((x) => x.mac);
    if (!this.d.devices.some((x) => x.mac === this.d.plug)) this.d.plug = this.d.devices.length === 1 ? this.d.devices[0].mac : '';
    this.save();
    return this.status();
  }

  pick(mac) {
    mac = String(mac || '').toUpperCase();
    if (!(this.d.devices || []).some((x) => x.mac === mac)) throw fail('BAD_REQUEST', 'That plug is not on this Briturn account.');
    this.d.plug = mac; this.save();
    return this.status();
  }

  async off() {
    if (!this.d.email) throw fail('NOT_SIGNED_IN', 'Sign in to Briturn first.');
    if (!this.d.plug) { await this.refresh(); if (!this.d.plug) throw fail('NO_PLUG', (this.d.devices || []).length ? 'Pick which plug first.' : 'No plug found on this Briturn account.'); }
    const mac = this.d.plug;
    const r = await this.authed(() => request(this.d.base + '/sendCommandBatch/ZG', { method: 'POST', headers: { token: this.d.token }, json: { dataCommandItems: [{ hexData: OFF_HEX, macAddress: mac }] } }));
    if (!okCode(r.body)) { console.log('Briturn off answer', r.status, String(r.text).slice(0, 200)); throw fail('CLOUD', 'Briturn said: ' + cloudMsg(r)); }
    this.d.lastOff = new Date().toISOString(); this.save();
    return this.status();
  }
}

module.exports = { Briturn };
