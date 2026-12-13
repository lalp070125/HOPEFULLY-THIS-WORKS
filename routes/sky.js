'use strict';
/*
 * Sky and light modes:
 *   GET  /api/planes            aircraft near home
 *   GET  /api/launches          upcoming SpaceX launches
 *   GET  /api/iss               Space Station position and passes over home
 *   GET  /api/fx                light mode switches and what they are doing
 *   POST /api/fx                { launch, iss, weather, music, quiet } (booleans)
 *   POST /api/fx/test/:kind     try a mode for 8 seconds (launch, iss, vfr, mvfr, ifr, lifr, music)
 *   GET  /api/spotify           Spotify status and what is playing
 *   POST /api/spotify/login     the Spotify sign-in link
 *   POST /api/spotify/disconnect
 */
const { sendJson, readJson } = require('./common');
const { CAT_COLORS } = require('../lightfx');

module.exports = (ctx) => async (req, res, urlPath, query) => {
  const { planes, launches, iss, fx, spotify } = ctx;
  if (req.method === 'GET' && urlPath === '/api/planes') { sendJson(res, 200, await planes.get()); return true; }
  if (req.method === 'GET' && urlPath === '/api/launches') { sendJson(res, 200, await launches.get(query.get('refresh') === '1')); return true; }
  if (req.method === 'GET' && urlPath === '/api/iss') { sendJson(res, 200, await iss.get()); return true; }

  if (urlPath === '/api/fx') {
    if (req.method === 'GET') { sendJson(res, 200, Object.assign(fx.status(), { spotify: spotify.status() })); return true; }
    if (req.method === 'POST') {
      const b = await readJson(req);
      if (!b || typeof b !== 'object') { sendJson(res, 400, { error: 'Send JSON.' }); return true; }
      sendJson(res, 200, Object.assign(fx.set(b), { spotify: spotify.status() }));
      return true;
    }
  }
  const m = urlPath.match(/^\/api\/fx\/test\/([a-z]+)$/);
  if (m && req.method === 'POST') {
    const kind = m[1];
    let color = null, label = 'test';
    if (kind === 'launch') color = { r: 255, g: 90, b: 0 };
    else if (kind === 'iss') color = { r: 0, g: 80, b: 255 };
    else if (CAT_COLORS[kind.toUpperCase()]) { color = CAT_COLORS[kind.toUpperCase()]; label = kind.toUpperCase(); }
    else if (kind === 'music') {
      const np = await spotify.nowPlaying();
      if (!np || !np.playing || !np.color) { sendJson(res, 409, { error: spotify.connected() ? 'Play a song on Spotify first.' : 'Connect Spotify first.' }); return true; }
      color = np.color; label = np.title;
    }
    if (!color) { sendJson(res, 404, { error: 'No such light mode.' }); return true; }
    const r = await fx.flash(kind, color, 8000, { force: true, label: 'test · ' + label });
    if (r.held) { sendJson(res, 409, { error: 'No lights are reachable right now.' }); return true; }
    sendJson(res, 200, Object.assign({ ok: true, color }, fx.status()));
    return true;
  }

  if (req.method === 'GET' && urlPath === '/api/spotify') {
    sendJson(res, 200, Object.assign(spotify.status(), { now: spotify.connected() ? await spotify.nowPlaying() : null }));
    return true;
  }
  if (req.method === 'POST' && urlPath === '/api/spotify/login') {
    if (!spotify.configured()) { sendJson(res, 503, { status: 'not_configured', error: 'Add SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET in Railway Variables first.', redirectUri: spotify.redirectUri }); return true; }
    sendJson(res, 200, { url: spotify.loginUrl() });
    return true;
  }
  if (req.method === 'POST' && urlPath === '/api/spotify/disconnect') {
    spotify.disconnect();
    sendJson(res, 200, spotify.status());
    return true;
  }
  return false;
};
