'use strict';
// Minimal Hubspace (Afero cloud) client. Zero dependencies.
// There is no official Hubspace API. This follows the login and device calls used by the
// open-source "aioafero" library, so Home Depot can change it without notice.

const https = require('https');
const http = require('http');
const crypto = require('crypto');
const zlib = require('zlib');
const fs = require('fs');
const path = require('path');

const CFG = {
  authBase: process.env.AFERO_AUTH_BASE || 'https://accounts.hubspaceconnect.com',
  apiBase: process.env.AFERO_API_BASE || 'https://api2.afero.net',
  apiHost: 'api2.afero.net',
  dataHost: 'semantics2.afero.net',
  realm: 'thd',
  clientId: 'hubspace_android',
  redirectUri: 'hubspace-app://loginredirect',
};
const UA = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Mobile Safari/537.36';
const LIST_CACHE_MS = 8000;
const LOGIN_COOLDOWN_MS = 5 * 60 * 1000;

function fail(code, message) {
  const e = new Error(message || code);
  e.code = code;
  return e;
}

/* ---------- tiny HTTP helper (no redirects, manual Host header allowed) ---------- */
function request(url, opts) {
  opts = opts || {};
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const lib = u.protocol === 'http:' ? http : https;
    const headers = Object.assign({ 'user-agent': UA }, opts.headers || {});
    let payload = null;
    if (opts.body != null) {
      payload = Buffer.from(opts.body);
      headers['content-length'] = payload.length;
    }
    const req = lib.request({
      protocol: u.protocol,
      hostname: u.hostname,
      port: u.port || undefined,
      path: u.pathname + u.search,
      method: opts.method || 'GET',
      headers: headers,
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        let buf = Buffer.concat(chunks);
        try { if (String(res.headers['content-encoding'] || '').includes('gzip')) buf = zlib.gunzipSync(buf); } catch (e) { /* keep raw */ }
        resolve({ status: res.statusCode, headers: res.headers, text: buf.toString('utf8') });
      });
    });
    req.setTimeout(opts.timeout || 15000, () => req.destroy(new Error('Request timed out')));
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

class Jar {
  constructor() { this.c = new Map(); }
  store(res) {
    const lines = res.headers['set-cookie'] || [];
    for (const line of lines) {
      const pair = line.split(';')[0];
      const i = pair.indexOf('=');
      if (i < 1) continue;
      const k = pair.slice(0, i).trim();
      const v = pair.slice(i + 1).trim();
      if (v === '' || /max-age=0/i.test(line)) this.c.delete(k); else this.c.set(k, v);
    }
  }
  header() { return Array.from(this.c).map(([k, v]) => k + '=' + v).join('; '); }
}

/* ---------- helpers ---------- */
const b64url = (buf) => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const authUrl = (endpoint) => CFG.authBase + '/auth/realms/' + CFG.realm + '/' + endpoint;

function decodeEntities(s) {
  return String(s).replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0*61;|&#x0*3d;/gi, '=').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
}

// Finds <form id="..."> and returns its session_code / execution / tab_id from the action URL.
function formParams(html, formId) {
  const tag = String(html).match(new RegExp('<form\\b[^>]*\\bid="' + formId + '"[^>]*>', 'i'));
  if (!tag) return null;
  const action = tag[0].match(/\baction="([^"]*)"/i);
  if (!action) return null;
  let u;
  try { u = new URL(decodeEntities(action[1]), CFG.authBase); } catch (e) { return null; }
  const p = { session_code: u.searchParams.get('session_code'), execution: u.searchParams.get('execution'), tab_id: u.searchParams.get('tab_id') };
  return p.session_code && p.execution && p.tab_id ? p : null;
}

function codeFromLocation(loc) {
  if (!loc) throw fail('INVALID_RESPONSE', 'Login redirect was missing');
  let code = null;
  try { code = new URL(loc, CFG.authBase).searchParams.get('code'); } catch (e) { /* fall through */ }
  if (!code) throw fail('INVALID_RESPONSE', 'Login redirect had no code');
  return code;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------- light mapping ---------- */
// The device list has been seen with states under "states" and under "state.values".
function statesOf(d) {
  if (Array.isArray(d.states)) return d.states;
  if (d.state && Array.isArray(d.state.values)) return d.state.values;
  if (Array.isArray(d.state)) return d.state;
  return [];
}

// Supported white temperatures from the device's function definitions (best effort).
function tempSupport(d) {
  const fns = (d.description && d.description.functions) || d.functions || [];
  const f = Array.isArray(fns) ? fns.find((x) => x && x.functionClass === 'color-temperature') : null;
  const list = [];
  let min = null;
  let max = null;
  if (f && Array.isArray(f.values)) {
    f.values.forEach((v) => {
      const n = parseInt(String(v && (v.name != null ? v.name : v.value)), 10);
      if (Number.isFinite(n)) list.push(n);
      const r = v && v.range;
      if (r && Number.isFinite(Number(r.min)) && Number.isFinite(Number(r.max))) { min = Number(r.min); max = Number(r.max); }
    });
  }
  if (list.length) { min = Math.min.apply(null, list); max = Math.max.apply(null, list); }
  if (!(min >= 1000 && max <= 10000 && min < max)) { min = 2000; max = 6500; list.length = 0; }
  return { list: list, min: min, max: max, fn: f };
}

// Writes temperatures in the same style the light reports them (4000K vs 4000).
function fmtTemp(sample, n) {
  if (typeof sample === 'number') return n;
  const s = String(sample == null ? '' : sample);
  return /^\d+$/.test(s) ? String(n) : n + 'K';
}

function toLight(d) {
  if (!d || (d.typeId && d.typeId !== 'metadevice.device')) return null;
  const dev = (d.description && d.description.device) || {};
  const cls = dev.deviceClass || d.deviceClass;
  if (cls !== 'light' || !d.id) return null;
  const states = statesOf(d);
  const find = (fc) => states.find((s) => s.functionClass === fc);
  const inst = (s) => (s && s.functionInstance != null ? s.functionInstance : null);
  const power = find('power');
  const bright = find('brightness');
  const avail = find('available');
  const tempS = find('color-temperature');
  const colorS = find('color-rgb');
  const modeS = find('color-mode');
  const n = Number(bright && bright.value);

  const support = tempS ? tempSupport(d) : null;
  const tn = tempS ? parseInt(String(tempS.value), 10) : NaN;

  let color = null;
  if (colorS && colorS.value && typeof colorS.value === 'object') {
    const c = colorS.value['color-rgb'] || colorS.value;
    const r = Number(c.r);
    const g = Number(c.g);
    const b = Number(c.b);
    if ([r, g, b].every(Number.isFinite)) color = { r: Math.round(r), g: Math.round(g), b: Math.round(b) };
  }
  const mode = modeS && (modeS.value === 'color' || modeS.value === 'white') ? modeS.value : null;

  return {
    pub: {
      id: String(d.id),
      name: d.friendlyName || dev.defaultName || 'Light',
      on: !!power && String(power.value).toLowerCase() === 'on',
      brightness: bright && Number.isFinite(n) ? Math.round(n) : null,
      canDim: !!bright,
      available: avail ? avail.value !== false : true,
      canTemp: !!tempS,
      canColor: !!colorS,
      temp: Number.isFinite(tn) ? tn : null,
      tempMin: support ? support.min : null,
      tempMax: support ? support.max : null,
      color: color,
      mode: mode,
      maker: dev.manufacturerName ? String(dev.manufacturerName).slice(0, 60) : null,
      model: dev.model ? String(dev.model).slice(0, 60) : null,
      product: dev.defaultName ? String(dev.defaultName).slice(0, 80) : null,
      image: dev.defaultImage ? String(dev.defaultImage).slice(0, 80) : null, // Hubspace's picture name, usually the bulb shape
    },
    // Reuse each light's own functionInstance names when sending commands.
    power: power ? { functionClass: 'power', functionInstance: inst(power) } : null,
    bright: bright ? { functionClass: 'brightness', functionInstance: inst(bright) } : null,
    temp: tempS ? { functionClass: 'color-temperature', functionInstance: inst(tempS), sample: tempS.value, list: support.list, min: support.min, max: support.max } : null,
    color: colorS ? { functionClass: 'color-rgb', functionInstance: inst(colorS) } : null,
    mode: modeS ? { functionClass: 'color-mode', functionInstance: inst(modeS) } : null,
    fn: support ? support.fn : null,
    raw: { tempS: tempS, colorS: colorS, modeS: modeS },
  };
}

/* ---------- client ---------- */
class Hubspace {
  constructor(o) {
    this.username = o.username || '';
    this.password = o.password || '';
    this.sessionFile = o.sessionFile || '';
    this.tokens = null;       // { idToken, refresh, expiresAt }
    this.pending = null;      // partial login waiting for an emailed code
    this.accountId = null;
    this.cache = null;        // { at, map }
    this.lastAuthFail = null; // { at, error }
    this._refreshing = null;
    this._loginRunning = null;

    let seed = o.refreshToken || '';
    if (!seed && this.sessionFile) {
      try { seed = JSON.parse(fs.readFileSync(this.sessionFile, 'utf8')).refreshToken || ''; } catch (e) { /* no saved session */ }
    }
    if (seed) this.tokens = { idToken: '', refresh: seed, expiresAt: 0 };
  }

  get configured() { return !!(this.tokens || (this.username && this.password)); }

  _persist() {
    if (!this.sessionFile || !this.tokens) return;
    try {
      fs.mkdirSync(path.dirname(this.sessionFile), { recursive: true });
      fs.writeFileSync(this.sessionFile, JSON.stringify({ refreshToken: this.tokens.refresh }), { mode: 0o600 });
    } catch (e) { /* ephemeral disk is fine, a new login will be needed after redeploy */ }
  }

  _setTokens(j) {
    if (!j || !j.refresh_token || !j.access_token || !j.id_token) throw fail('INVALID_RESPONSE', 'Token response was incomplete');
    const life = Number(j.expires_in) > 0 ? Number(j.expires_in) : 118;
    this.tokens = { idToken: j.id_token, refresh: j.refresh_token, expiresAt: Date.now() + (life - 2) * 1000 };
    this.pending = null;
    this.lastAuthFail = null;
    this._persist();
  }

  async _tokenPost(form) {
    const res = await request(authUrl('protocol/openid-connect/token'), {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', host: new URL(CFG.authBase).host },
      body: new URLSearchParams(form).toString(),
    });
    let j = null;
    try { j = JSON.parse(res.text); } catch (e) { throw fail('INVALID_RESPONSE', 'Login server sent an unexpected reply'); }
    return { status: res.status, json: j };
  }

  async _exchange(code, verifier) {
    const r = await this._tokenPost({
      grant_type: 'authorization_code', code: code, redirect_uri: CFG.redirectUri,
      code_verifier: verifier, client_id: CFG.clientId,
    });
    if (r.status !== 200) throw fail('INVALID_AUTH', 'Hubspace rejected the login');
    this._setTokens(r.json);
  }

  async _postCode(jar, params, form, extraHeaders) {
    const q = new URLSearchParams({ session_code: params.session_code, execution: params.execution, client_id: CFG.clientId, tab_id: params.tab_id });
    const res = await request(authUrl('login-actions/authenticate') + '?' + q.toString(), {
      method: 'POST',
      headers: Object.assign({
        'content-type': 'application/x-www-form-urlencoded',
        'x-requested-with': 'io.afero.partner.hubspace',
        cookie: jar.header(),
      }, extraHeaders || {}),
      body: new URLSearchParams(form).toString(),
    });
    jar.store(res);
    return res;
  }

  // Password login. Throws OTP_REQUIRED when Hubspace emails a code.
  async login() {
    if (!this.username || !this.password) throw fail('NOT_CONFIGURED', 'No Hubspace login set');
    const verifier = b64url(crypto.randomBytes(40)).replace(/[^a-zA-Z0-9]/g, '');
    const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
    const jar = new Jar();

    const q = new URLSearchParams({
      response_type: 'code', client_id: CFG.clientId, redirect_uri: CFG.redirectUri,
      code_challenge: challenge, code_challenge_method: 'S256', scope: 'openid offline_access',
    });
    const first = await request(authUrl('protocol/openid-connect/auth') + '?' + q.toString());
    jar.store(first);
    if (first.status === 302) return this._exchange(codeFromLocation(first.headers.location), verifier);
    if (first.status !== 200) throw fail('INVALID_RESPONSE', 'Login page returned ' + first.status);

    const params = formParams(first.text, 'kc-form-login');
    if (!params) throw fail('INVALID_RESPONSE', 'Login form not found');

    const res = await this._postCode(jar, params, { username: this.username, password: this.password, credentialId: '' });
    if (res.text.includes('kc-otp-login-form')) {
      const otp = formParams(res.text, 'kc-otp-login-form');
      if (!otp) throw fail('INVALID_RESPONSE', 'Code form not found');
      this.pending = { jar: jar, params: otp, verifier: verifier };
      throw fail('OTP_REQUIRED', 'Hubspace emailed a login code');
    }
    if (res.status !== 302) throw fail('INVALID_AUTH', 'Hubspace rejected the username or password');
    return this._exchange(codeFromLocation(res.headers.location), verifier);
  }

  async submitOtp(code) {
    const p = this.pending;
    if (!p) throw fail('OTP_REQUIRED', 'No login is waiting for a code');
    const res = await this._postCode(p.jar, p.params, { action: 'submit', flowName: 'doLogIn', emailCode: String(code).trim() });
    if (res.status !== 302) {
      const fb = res.text.match(/class="[^"]*kc-feedback-text[^"]*"[^>]*>([\s\S]*?)<\/span>/i);
      const fresh = formParams(res.text, 'kc-otp-login-form');
      if (fresh) p.params = fresh;
      throw fail('INVALID_OTP', fb ? decodeEntities(fb[1]).replace(/<[^>]+>/g, '').trim() : 'That code was not accepted');
    }
    await this._exchange(codeFromLocation(res.headers.location), p.verifier);
  }

  _refresh() {
    if (!this._refreshing) {
      this._refreshing = (async () => {
        const r = await this._tokenPost({
          grant_type: 'refresh_token', refresh_token: this.tokens.refresh,
          scope: 'openid email offline_access profile', client_id: CFG.clientId,
        });
        if (r.status !== 200) {
          if (r.json && r.json.error === 'invalid_grant') {
            this.tokens = null; this.accountId = null;
            throw fail('INVALID_AUTH', 'Saved Hubspace session expired');
          }
          throw fail('INVALID_RESPONSE', 'Token refresh failed (' + r.status + ')');
        }
        this._setTokens(r.json);
      })().finally(() => { this._refreshing = null; });
    }
    return this._refreshing;
  }

  // Returns a valid bearer (id_token), logging in or refreshing as needed.
  async token() {
    if (this.pending) throw fail('OTP_REQUIRED', 'Hubspace emailed a login code');
    if (this.tokens && Date.now() < this.tokens.expiresAt) return this.tokens.idToken;
    if (this.lastAuthFail && Date.now() - this.lastAuthFail.at < LOGIN_COOLDOWN_MS) throw this.lastAuthFail.error;

    if (this.tokens) {
      try { await this._refresh(); return this.tokens.idToken; } catch (e) {
        if (e.code !== 'INVALID_AUTH') throw e;
      }
    }
    if (!this.username || !this.password) throw fail('NOT_CONFIGURED', 'No Hubspace login set');
    if (!this._loginRunning) {
      this._loginRunning = this.login().finally(() => { this._loginRunning = null; });
    }
    try { await this._loginRunning; } catch (e) {
      if (e.code === 'INVALID_AUTH') this.lastAuthFail = { at: Date.now(), error: e };
      throw e;
    }
    return this.tokens.idToken;
  }

  async _api(method, apiPath, o) {
    o = o || {};
    let retries = 0;
    let reauthed = false;
    for (;;) {
      const bearer = await this.token();
      const headers = { authorization: 'Bearer ' + bearer, host: o.host || CFG.apiHost };
      let body = null;
      if (o.json) { body = JSON.stringify(o.json); headers['content-type'] = 'application/json; charset=utf-8'; }
      const qs = o.query ? '?' + new URLSearchParams(o.query).toString() : '';
      const res = await request(CFG.apiBase + apiPath + qs, { method: method, headers: headers, body: body });
      if ((res.status === 429 || res.status === 503 || res.status === 504) && retries < 3) {
        retries += 1; await sleep(250 * retries); continue;
      }
      if ((res.status === 401 || res.status === 403) && !reauthed) {
        reauthed = true; if (this.tokens) this.tokens.expiresAt = 0; continue;
      }
      if (res.status === 401 || res.status === 403) throw fail('INVALID_AUTH', 'Hubspace refused the request');
      if (res.status >= 400) throw fail('API_ERROR', 'Hubspace returned ' + res.status);
      try { return JSON.parse(res.text); } catch (e) { throw fail('INVALID_RESPONSE', 'Hubspace sent an unexpected reply'); }
    }
  }

  async _account() {
    if (this.accountId) return this.accountId;
    const j = await this._api('GET', '/v1/users/me', { host: CFG.apiHost });
    const a = j && j.accountAccess && j.accountAccess[0] && j.accountAccess[0].account;
    if (!a || !a.accountId) throw fail('INVALID_RESPONSE', 'No Hubspace account found');
    this.accountId = a.accountId;
    return this.accountId;
  }

  async lights(force) {
    if (!force && this.cache && Date.now() - this.cache.at < LIST_CACHE_MS) return this._publicList();
    const acct = await this._account();
    const list = await this._api('GET', '/v1/accounts/' + acct + '/metadevices', {
      host: CFG.dataHost, query: { expansions: 'state,capabilities,semantics' },
    });
    if (!Array.isArray(list)) throw fail('INVALID_RESPONSE', 'Device list was not a list');
    const map = new Map();
    list.map(toLight).filter(Boolean).forEach((l) => map.set(l.pub.id, l));
    // Safe diagnostics (no tokens): what each light exposes, logged once per light.
    this._logged = this._logged || new Set();
    list.forEach((d) => {
      const l = toLight(d);
      if (!l || this._logged.has(l.pub.id)) return;
      this._logged.add(l.pub.id);
      if (!l.power) {
        console.log('Light without a power state:', l.pub.name, 'keys=' + Object.keys(d).join(','),
          'states=' + statesOf(d).map((s) => s.functionClass + '/' + s.functionInstance).join(','));
      }
      if (l.temp || l.color) {
        console.log('Light color support:', l.pub.name,
          'temp=' + JSON.stringify(l.raw.tempS), 'color=' + JSON.stringify(l.raw.colorS), 'mode=' + JSON.stringify(l.raw.modeS),
          'tempFn=' + JSON.stringify(l.fn).slice(0, 400));
      }
    });
    this.cache = { at: Date.now(), map: map };
    return this._publicList();
  }

  _publicList() {
    return Array.from(this.cache.map.values()).map((l) => l.pub).sort((a, b) => a.name.localeCompare(b.name));
  }

  async setLight(id, patch) {
    if (!this.cache || !this.cache.map.has(id)) await this.lights(true);
    const l = this.cache.map.get(id);
    if (!l) throw fail('NOT_FOUND', 'Light not found');

    const now = Date.now();
    const values = [];
    if (typeof patch.brightness === 'number' && l.bright) {
      const b = Math.max(1, Math.min(100, Math.round(patch.brightness)));
      values.push({ functionClass: l.bright.functionClass, functionInstance: l.bright.functionInstance, value: b, lastUpdateTime: now });
    }
    if (typeof patch.on === 'boolean' && l.power) {
      values.push({ functionClass: l.power.functionClass, functionInstance: l.power.functionInstance, value: patch.on ? 'on' : 'off', lastUpdateTime: now });
    }

    // White temperature or color. Each one also switches the light's color mode.
    let appliedTemp = null;
    let appliedColor = null;
    if (typeof patch.temperature === 'number' && l.temp) {
      let k = Math.round(patch.temperature);
      if (l.temp.list.length >= 2) {
        k = l.temp.list.reduce((best, t) => (Math.abs(t - k) < Math.abs(best - k) ? t : best), l.temp.list[0]);
      } else {
        k = Math.max(l.temp.min, Math.min(l.temp.max, k));
      }
      appliedTemp = k;
      if (l.mode) values.push({ functionClass: l.mode.functionClass, functionInstance: l.mode.functionInstance, value: 'white', lastUpdateTime: now });
      values.push({ functionClass: l.temp.functionClass, functionInstance: l.temp.functionInstance, value: fmtTemp(l.temp.sample, k), lastUpdateTime: now });
    } else if (patch.color && l.color) {
      const c = patch.color;
      appliedColor = { r: Math.round(c.r), g: Math.round(c.g), b: Math.round(c.b) };
      if (l.mode) values.push({ functionClass: l.mode.functionClass, functionInstance: l.mode.functionInstance, value: 'color', lastUpdateTime: now });
      values.push({ functionClass: l.color.functionClass, functionInstance: l.color.functionInstance, value: { 'color-rgb': appliedColor }, lastUpdateTime: now });
    }
    if (!values.length) throw fail('BAD_REQUEST', 'This light has no control the app can use for that yet.');

    const acct = await this._account();
    await this._api('PUT', '/v1/accounts/' + acct + '/metadevices/' + encodeURIComponent(id) + '/state', {
      host: CFG.dataHost, json: { metadeviceId: id, values: values },
    });

    // Apply what we sent to the cache so the next read matches.
    if (typeof patch.on === 'boolean') l.pub.on = patch.on;
    if (typeof patch.brightness === 'number' && l.bright) l.pub.brightness = Math.max(1, Math.min(100, Math.round(patch.brightness)));
    if (appliedTemp != null) { l.pub.temp = appliedTemp; l.pub.mode = 'white'; l.temp.sample = fmtTemp(l.temp.sample, appliedTemp); }
    if (appliedColor) { l.pub.color = appliedColor; l.pub.mode = 'color'; }
    this.cache.at = now;
    return l.pub;
  }
}

module.exports = { Hubspace };
