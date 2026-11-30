'use strict';
/*
 * Web Push with no outside packages: VAPID keys (ES256), message encryption (RFC 8291, aes128gcm) and delivery.
 * Stores this server's VAPID key, the phones that turned notifications on, their alert settings and which alerts were already sent.
 * Not part of the backups on purpose: a subscription belongs to one phone.
 */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');

const b64u = (b) => Buffer.from(b).toString('base64url');
const PUSH_HOSTS = ['push.apple.com', 'googleapis.com', 'mozilla.com', 'windows.com']; // where phones' push services live
const MAX_SUBS = 5;
const ALERT_KEYS = ['heat', 'railway', 'claude', 'lights', 'hubspace', 'errors', 'cars']; // each can be switched off in Settings

class WebPush {
  /* opts: file, subject (https URL or mailto:), allowAny (tests only: any endpoint, http allowed) */
  constructor(opts) {
    this.file = opts.file;
    this.subject = opts.subject || 'mailto:owner@localhost';
    this.allowAny = !!opts.allowAny;
    this.data = { vapid: null, subs: [], prefs: { heatC: 40, units: 'c' }, sent: {} };
    try { const j = JSON.parse(fs.readFileSync(this.file, 'utf8')); if (j && typeof j === 'object') Object.assign(this.data, j); } catch (e) { /* first run */ }
    this.data.prefs.alerts = Object.assign(Object.fromEntries(ALERT_KEYS.map((k) => [k, true])), this.data.prefs.alerts || {});
    if (!this.data.vapid) {
      const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
      this.data.vapid = privateKey.export({ format: 'jwk' });
      this._save();
    }
    this.key = crypto.createPrivateKey({ key: this.data.vapid, format: 'jwk' });
    this.publicKey = b64u(Buffer.concat([Buffer.from([4]), Buffer.from(this.data.vapid.x, 'base64url'), Buffer.from(this.data.vapid.y, 'base64url')]));
  }

  _save() {
    try { fs.mkdirSync(path.dirname(this.file), { recursive: true }); fs.writeFileSync(this.file, JSON.stringify(this.data)); } catch (e) { console.error('Push save failed:', e.message); }
  }

  count() { return this.data.subs.length; }
  prefs() { return this.data.prefs; }
  setPrefs(p) {
    if (p && typeof p.heatC === 'number' && isFinite(p.heatC)) this.data.prefs.heatC = Math.max(20, Math.min(60, p.heatC));
    if (p && (p.units === 'c' || p.units === 'f')) this.data.prefs.units = p.units;
    if (p && p.alerts && typeof p.alerts === 'object') ALERT_KEYS.forEach((k) => { if (typeof p.alerts[k] === 'boolean') this.data.prefs.alerts[k] = p.alerts[k]; });
    this._save();
  }
  /* is this kind of alert switched on? (on unless turned off) */
  on(kind) { return this.data.prefs.alerts[kind] !== false; }

  _okEndpoint(u) {
    try {
      const url = new URL(u);
      if (this.allowAny) return true;
      return url.protocol === 'https:' && PUSH_HOSTS.some((h) => url.hostname === h || url.hostname.endsWith('.' + h));
    } catch (e) { return false; }
  }

  add(sub) {
    const k = sub && sub.keys;
    if (!sub || typeof sub.endpoint !== 'string' || !k || typeof k.p256dh !== 'string' || typeof k.auth !== 'string') throw Object.assign(new Error('Bad subscription'), { code: 'BAD_REQUEST' });
    if (!this._okEndpoint(sub.endpoint)) throw Object.assign(new Error('That push service is not allowed'), { code: 'BAD_REQUEST' });
    const rec = { endpoint: sub.endpoint, p256dh: k.p256dh, auth: k.auth, at: Date.now() };
    this.data.subs = this.data.subs.filter((s) => s.endpoint !== rec.endpoint);
    this.data.subs.push(rec);
    if (this.data.subs.length > MAX_SUBS) this.data.subs = this.data.subs.slice(-MAX_SUBS);
    this._save();
  }

  remove(endpoint) {
    this.data.subs = this.data.subs.filter((s) => s.endpoint !== endpoint);
    this._save();
  }

  /* each alert is sent once per key (for example 'heat:2026-11-28') */
  once(key) {
    if (this.data.sent[key]) return false;
    this.data.sent[key] = Date.now();
    const cutoff = Date.now() - 45 * 86400000;
    Object.keys(this.data.sent).forEach((k) => { if (this.data.sent[k] < cutoff) delete this.data.sent[k]; });
    this._save();
    return true;
  }
  forget(key) { delete this.data.sent[key]; this._save(); }

  _jwt(audience) {
    const head = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
    const body = b64u(JSON.stringify({ aud: audience, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: this.subject }));
    const sig = crypto.sign('sha256', Buffer.from(head + '.' + body), { key: this.key, dsaEncoding: 'ieee-p1363' });
    return head + '.' + body + '.' + b64u(sig);
  }

  /* RFC 8291: encrypt one message for a phone's key pair */
  static encrypt(payload, p256dh, auth) {
    const ua = Buffer.from(p256dh, 'base64url');
    const authSecret = Buffer.from(auth, 'base64url');
    const ecdh = crypto.createECDH('prime256v1');
    ecdh.generateKeys();
    const asPub = ecdh.getPublicKey();
    const shared = ecdh.computeSecret(ua);
    const ikm = Buffer.from(crypto.hkdfSync('sha256', shared, authSecret, Buffer.concat([Buffer.from('WebPush: info\0'), ua, asPub]), 32));
    const salt = crypto.randomBytes(16);
    const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
    const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
    const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
    const enc = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(payload), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
    const head = Buffer.alloc(21);
    salt.copy(head, 0); head.writeUInt32BE(4096, 16); head[20] = asPub.length;
    return Buffer.concat([head, asPub, enc]);
  }

  _post(sub, body) {
    return new Promise((resolve) => {
      const url = new URL(sub.endpoint);
      const mod = url.protocol === 'http:' ? http : https;
      const req = mod.request(url, {
        method: 'POST', timeout: 12000,
        headers: {
          'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', 'Content-Length': body.length,
          TTL: '3600', Urgency: 'normal',
          Authorization: 'vapid t=' + this._jwt(url.origin) + ', k=' + this.publicKey,
        },
      }, (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
      req.on('timeout', () => { req.destroy(); resolve(0); });
      req.on('error', () => resolve(0));
      req.end(body);
    });
  }

  /* payload: { title, body, tag, url }. Returns how many phones accepted it. Dead subscriptions are dropped. */
  async send(payload) {
    const text = JSON.stringify(payload);
    let ok = 0;
    for (const sub of this.data.subs.slice()) {
      let code = 0;
      try { code = await this._post(sub, WebPush.encrypt(text, sub.p256dh, sub.auth)); } catch (e) { code = 0; }
      if (code >= 200 && code < 300) ok++;
      else if (code === 404 || code === 410) this.remove(sub.endpoint);
    }
    return ok;
  }
}

module.exports = { WebPush };
