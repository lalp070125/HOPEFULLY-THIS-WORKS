'use strict';
/* Face ID / Touch ID login using WebAuthn passkeys, with no outside packages.
   The phone keeps a private key behind Face ID. The server keeps only the public key, checks a signed challenge,
   and hands back a short-lived session token (kept in memory, so a restart simply asks for Face ID again). */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const CHALLENGE_MS = 2 * 60 * 1000;
const SESSION_MS = 12 * 60 * 60 * 1000;
const MAX_CREDS = 5;

const b64u = (buf) => Buffer.from(buf).toString('base64url');
const fromB64u = (s) => Buffer.from(String(s || ''), 'base64url');
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest();

/* Minimal CBOR reader: enough for WebAuthn attestation objects and COSE keys. */
function cborRead(buf, st, depth) {
  if ((depth || 0) > 8) throw new Error('CBOR too deep');
  if (st.p >= buf.length) throw new Error('CBOR ended early');
  const b = buf[st.p++];
  const mt = b >> 5;
  const ai = b & 31;
  let n;
  if (ai < 24) n = ai;
  else if (ai === 24) { n = buf[st.p]; st.p += 1; }
  else if (ai === 25) { n = buf.readUInt16BE(st.p); st.p += 2; }
  else if (ai === 26) { n = buf.readUInt32BE(st.p); st.p += 4; }
  else if (ai === 27) { n = Number(buf.readBigUInt64BE(st.p)); st.p += 8; }
  else throw new Error('CBOR form not supported');
  switch (mt) {
    case 0: return n;
    case 1: return -1 - n;
    case 2: case 3: {
      if (st.p + n > buf.length) throw new Error('CBOR ended early');
      const v = buf.subarray(st.p, st.p + n);
      st.p += n;
      return mt === 3 ? v.toString('utf8') : Buffer.from(v);
    }
    case 4: {
      if (n > 64) throw new Error('CBOR array too big');
      const a = [];
      for (let i = 0; i < n; i++) a.push(cborRead(buf, st, (depth || 0) + 1));
      return a;
    }
    case 5: {
      if (n > 64) throw new Error('CBOR map too big');
      const m = new Map();
      for (let i = 0; i < n; i++) { const k = cborRead(buf, st, (depth || 0) + 1); m.set(k, cborRead(buf, st, (depth || 0) + 1)); }
      return m;
    }
    case 7: return n === 20 ? false : n === 21 ? true : n === 22 ? null : undefined;
    default: throw new Error('CBOR type not supported');
  }
}
const cbor = (buf, st) => cborRead(buf, st || { p: 0 }, 0);

function fail(msg) { const e = new Error(msg); e.code = 'BAD_REQUEST'; return e; }

class Passkeys {
  constructor(opts) {
    this.file = opts.file;
    this.creds = [];
    this.challenges = new Map(); // challenge -> { kind, exp }
    this.sessions = new Map(); // token -> exp
    try { const j = JSON.parse(fs.readFileSync(this.file, 'utf8')); if (j && Array.isArray(j.creds)) this.creds = j.creds; } catch (e) { /* none yet */ }
  }

  _save() {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = this.file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify({ creds: this.creds }, null, 2), { mode: 0o600 });
      fs.renameSync(tmp, this.file);
    } catch (e) { console.error('Could not save passkeys:', e.message); }
  }

  count() { return this.creds.length; }
  list() { return this.creds.map((c) => ({ id: c.id, name: c.name, createdAt: c.createdAt, lastUsedAt: c.lastUsedAt || null })); }
  ids() { return this.creds.map((c) => c.id); }

  remove(id) {
    const before = this.creds.length;
    this.creds = this.creds.filter((c) => c.id !== id);
    if (this.creds.length !== before) this._save();
    return before - this.creds.length;
  }

  _newChallenge(kind) {
    const now = Date.now();
    this.challenges.forEach((v, k) => { if (v.exp <= now) this.challenges.delete(k); });
    if (this.challenges.size > 200) this.challenges.clear();
    const ch = b64u(crypto.randomBytes(32));
    this.challenges.set(ch, { kind, exp: now + CHALLENGE_MS });
    return ch;
  }
  loginChallenge() { return this._newChallenge('get'); }
  registerChallenge() { return this._newChallenge('create'); }

  /* Check clientDataJSON: right type, a challenge we issued (single use), and this site's origin. */
  _checkClient(clientDataB64, kind, expect) {
    let cd;
    try { cd = JSON.parse(fromB64u(clientDataB64).toString('utf8')); } catch (e) { throw fail('Bad client data'); }
    if (!cd || cd.type !== (kind === 'create' ? 'webauthn.create' : 'webauthn.get')) throw fail('Wrong request type');
    const ch = this.challenges.get(cd.challenge);
    this.challenges.delete(cd.challenge);
    if (!ch || ch.kind !== kind || ch.exp < Date.now()) throw fail('Challenge expired. Try again.');
    if (cd.origin !== expect.origin) throw fail('Wrong site');
    return sha256(fromB64u(clientDataB64));
  }

  /* expect = { rpId, origin } */
  register(body, expect, name) {
    if (this.creds.length >= MAX_CREDS) throw fail('Too many Face ID devices. Remove one first.');
    this._checkClient(body.clientDataJSON, 'create', expect);
    let att;
    try { att = cbor(fromB64u(body.attestationObject)); } catch (e) { throw fail('Bad attestation'); }
    const authData = att instanceof Map ? att.get('authData') : null;
    if (!Buffer.isBuffer(authData) || authData.length < 55) throw fail('Bad authenticator data');
    if (!authData.subarray(0, 32).equals(sha256(Buffer.from(expect.rpId)))) throw fail('Wrong site');
    const flags = authData[32];
    if (!(flags & 0x01) || !(flags & 0x04) || !(flags & 0x40)) throw fail('Face ID was not confirmed');
    const idLen = authData.readUInt16BE(53);
    if (idLen < 1 || idLen > 1023 || 55 + idLen > authData.length) throw fail('Bad credential id');
    const credId = authData.subarray(55, 55 + idLen);
    let key;
    try { key = cbor(authData.subarray(55 + idLen)); } catch (e) { throw fail('Bad key'); }
    if (!(key instanceof Map) || key.get(1) !== 2 || key.get(3) !== -7 || key.get(-1) !== 1) throw fail('Only P-256 keys are supported');
    const x = key.get(-2), y = key.get(-3);
    if (!Buffer.isBuffer(x) || !Buffer.isBuffer(y) || x.length !== 32 || y.length !== 32) throw fail('Bad key');
    const jwk = { kty: 'EC', crv: 'P-256', x: b64u(x), y: b64u(y) };
    crypto.createPublicKey({ key: jwk, format: 'jwk' }); // throws if it is not a valid point
    const id = b64u(credId);
    if (body.id && body.id !== id) throw fail('Credential id mismatch');
    this.creds = this.creds.filter((c) => c.id !== id);
    this.creds.push({ id, jwk, name: String(name || 'iPhone').slice(0, 40), createdAt: Date.now(), lastUsedAt: null });
    this._save();
    return id;
  }

  /* Returns a session token when the signature checks out. */
  login(body, expect) {
    const cred = this.creds.find((c) => c.id === body.id);
    if (!cred) throw fail('Unknown passkey');
    const clientHash = this._checkClient(body.clientDataJSON, 'get', expect);
    const authData = fromB64u(body.authenticatorData);
    if (authData.length < 37) throw fail('Bad authenticator data');
    if (!authData.subarray(0, 32).equals(sha256(Buffer.from(expect.rpId)))) throw fail('Wrong site');
    const flags = authData[32];
    if (!(flags & 0x01) || !(flags & 0x04)) throw fail('Face ID was not confirmed');
    const ok = crypto.verify('sha256', Buffer.concat([authData, clientHash]), { key: crypto.createPublicKey({ key: cred.jwk, format: 'jwk' }), dsaEncoding: 'der' }, fromB64u(body.signature));
    if (!ok) throw fail('Face ID check failed');
    cred.lastUsedAt = Date.now();
    this._save();
    return this.newSession();
  }

  newSession() {
    const now = Date.now();
    this.sessions.forEach((exp, t) => { if (exp <= now) this.sessions.delete(t); });
    if (this.sessions.size > 50) this.sessions.clear();
    const token = crypto.randomBytes(32).toString('hex');
    this.sessions.set(token, now + SESSION_MS);
    return { token, expiresAt: now + SESSION_MS };
  }

  sessionValid(token) {
    if (!token || typeof token !== 'string' || token.length !== 64) return false;
    const exp = this.sessions.get(token);
    if (!exp) return false;
    if (exp <= Date.now()) { this.sessions.delete(token); return false; }
    return true;
  }
}

module.exports = { Passkeys, cbor };
