'use strict';
/*
 * Spotify: what is playing right now, for Music mode. Uses Spotify's normal sign-in (authorization code flow).
 * Needs SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET from an app at developer.spotify.com, with the redirect URI
 * https://<this app>/spotify/callback added to that app. The sign-in token is kept in spotify.json next to the
 * Hubspace session (not in backups). Spotify no longer gives new apps a song's mood or energy, so the light
 * takes its color from the album cover (jpegcolor.js).
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { request } = require('./sky');
const { coverColor, hashColor } = require('./jpegcolor');

const ACCOUNTS = process.env.SPOTIFY_ACCOUNTS_URL || 'https://accounts.spotify.com';
const API = process.env.SPOTIFY_API_URL || 'https://api.spotify.com/v1';
const SCOPES = 'user-read-currently-playing user-read-playback-state';

class Spotify {
  constructor(opts) {
    this.file = opts.file;
    this.clientId = opts.clientId || '';
    this.clientSecret = opts.clientSecret || '';
    this.redirectUri = opts.redirectUri || '';
    this.log = opts.log || (() => {});
    this.states = new Map(); // sign-in nonce -> expiry
    this.access = null; // { token, until }
    this.np = null; this.npAt = 0; this.npWait = null;
    this.backoffUntil = 0;
    this.colors = new Map(); // album id -> { color, from }
    this.lastError = null;
    this.reload();
  }

  reload() {
    let d = {};
    try { d = JSON.parse(fs.readFileSync(this.file, 'utf8')) || {}; } catch (e) {}
    this.refreshToken = d.refreshToken || null;
    this.user = d.user || null;
  }
  _save() {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(this.file, JSON.stringify({ refreshToken: this.refreshToken, user: this.user }), { mode: 0o600 });
    } catch (e) { console.error('Could not save Spotify sign-in:', e.message); }
  }

  configured() { return !!(this.clientId && this.clientSecret && this.redirectUri); }
  connected() { return this.configured() && !!this.refreshToken; }

  /* The Spotify sign-in page. The state nonce proves the answer comes back from a sign-in we started. */
  loginUrl() {
    if (!this.configured()) { const e = new Error('Spotify is not set up'); e.code = 'NOT_CONFIGURED'; throw e; }
    const now = Date.now();
    for (const [k, t] of this.states) if (t < now) this.states.delete(k);
    const state = crypto.randomBytes(16).toString('hex');
    this.states.set(state, now + 10 * 60e3);
    const q = new URLSearchParams({ client_id: this.clientId, response_type: 'code', redirect_uri: this.redirectUri, scope: SCOPES, state, show_dialog: 'false' });
    return ACCOUNTS + '/authorize?' + q.toString();
  }

  async _token(form) {
    const body = new URLSearchParams(form).toString();
    return request(ACCOUNTS + '/api/token', {
      method: 'POST', body,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(body), Authorization: 'Basic ' + Buffer.from(this.clientId + ':' + this.clientSecret).toString('base64') },
    });
  }

  /* Spotify sends the browser back here after sign-in. Returns { ok } or { error } in plain words. */
  async callback(query) {
    const state = query.get('state') || '';
    const exp = this.states.get(state);
    this.states.delete(state);
    if (!exp || exp < Date.now()) return { error: 'This sign-in link expired. Go back to the app and tap Connect again.' };
    if (query.get('error')) return { error: query.get('error') === 'access_denied' ? 'Spotify sign-in was cancelled.' : 'Spotify said: ' + String(query.get('error')).slice(0, 80) };
    const code = query.get('code');
    if (!code) return { error: 'Spotify did not send a sign-in code.' };
    try {
      const t = await this._token({ grant_type: 'authorization_code', code, redirect_uri: this.redirectUri });
      if (!t || !t.refresh_token) return { error: 'Spotify did not send a sign-in token.' };
      this.refreshToken = t.refresh_token;
      this.access = { token: t.access_token, until: Date.now() + (t.expires_in || 3600) * 1000 };
      this.user = null;
      try { const me = await request(API + '/me', { headers: { Authorization: 'Bearer ' + this.access.token } }); this.user = (me && (me.display_name || me.id)) || null; } catch (e) {}
      this._save();
      this.lastError = null;
      this.log('Spotify connected' + (this.user ? ' · ' + this.user : ''));
      return { ok: true, user: this.user };
    } catch (e) {
      console.error('Spotify sign-in failed:', e.status, e.body || e.message);
      return { error: e.status === 400 && /redirect/i.test(e.body || '') ? 'The redirect URI in your Spotify app does not match ' + this.redirectUri : 'Spotify sign-in failed. Try again.' };
    }
  }

  disconnect() {
    this.refreshToken = null; this.user = null; this.access = null; this.np = null;
    try { fs.unlinkSync(this.file); } catch (e) {}
    this.log('Spotify disconnected');
  }

  async _accessToken() {
    if (this.access && this.access.until - Date.now() > 60e3) return this.access.token;
    try {
      const t = await this._token({ grant_type: 'refresh_token', refresh_token: this.refreshToken });
      this.access = { token: t.access_token, until: Date.now() + (t.expires_in || 3600) * 1000 };
      if (t.refresh_token && t.refresh_token !== this.refreshToken) { this.refreshToken = t.refresh_token; this._save(); }
      return this.access.token;
    } catch (e) {
      if (e.status === 400 && /invalid_grant/.test(e.body || '')) { // signed out or access removed: ask to connect again
        this.lastError = 'Spotify sign-in expired. Tap Connect again.';
        this.refreshToken = null; this._save();
      }
      throw e;
    }
  }

  /* The album cover's color: read from the cover itself, or a steady color from the album's name. */
  async _color(album) {
    const key = album.id || album.name;
    if (this.colors.has(key)) return this.colors.get(key);
    let out = null;
    const imgs = (album.images || []).slice().sort((a, b) => Math.abs((a.width || 300) - 300) - Math.abs((b.width || 300) - 300));
    if (imgs[0] && imgs[0].url) {
      try {
        const buf = await request(imgs[0].url, { raw: true, ms: 8000, headers: { Accept: 'image/jpeg,image/*' } });
        const c = coverColor(buf);
        if (c.color) out = { color: c.color, from: 'cover' };
        else if (c.reason === 'grey') out = { color: { r: 255, g: 255, b: 255 }, from: 'grey cover', white: true };
      } catch (e) {}
    }
    if (!out) out = { color: hashColor(key), from: 'name' };
    if (this.colors.size > 300) this.colors.delete(this.colors.keys().next().value);
    this.colors.set(key, out);
    return out;
  }

  async _load() {
    const token = await this._accessToken();
    let d;
    try {
      d = await request(API + '/me/player/currently-playing', { headers: { Authorization: 'Bearer ' + token } });
    } catch (e) {
      if (e.status === 429) this.backoffUntil = Date.now() + Math.min(600, Number(e.headers && e.headers['retry-after']) || 30) * 1000;
      if (e.status === 401) this.access = null;
      if (e.status === 403) this.lastError = 'Spotify refused. The Spotify developer app needs its owner on Premium, and your account added under User Management.';
      throw e;
    }
    this.lastError = null;
    if (!d || !d.item || d.currently_playing_type !== 'track') return { playing: false };
    const it = d.item, album = it.album || {};
    const col = await this._color(album);
    const imgs = (album.images || []).slice().sort((a, b) => (a.width || 0) - (b.width || 0));
    const img = imgs.find((x) => (x.width || 0) >= 200) || imgs[imgs.length - 1];
    return {
      playing: !!d.is_playing, id: it.id, title: it.name, artist: (it.artists || []).map((a) => a.name).join(', '),
      album: album.name, image: img ? img.url : null, progressMs: d.progress_ms, durationMs: it.duration_ms,
      color: col.color, colorFrom: col.from, at: Date.now(),
    };
  }

  /* What is playing, cached 5 s. Never throws: errors come back as { playing: false, error }. */
  async nowPlaying() {
    if (!this.connected()) return { playing: false };
    if (Date.now() < this.backoffUntil) return this.np || { playing: false };
    if (this.np && Date.now() - this.npAt < 5000) return this.np;
    if (this.npWait) return this.npWait;
    this.npWait = this._load().then((np) => { this.np = np; this.npAt = Date.now(); return np; })
      .catch((e) => { this.npAt = Date.now(); this.np = { playing: false, error: this.lastError || 'Could not reach Spotify' }; return this.np; })
      .finally(() => { this.npWait = null; });
    return this.npWait;
  }

  status() {
    return { configured: this.configured(), connected: this.connected(), user: this.user, redirectUri: this.redirectUri, error: this.lastError };
  }
}

module.exports = { Spotify };
