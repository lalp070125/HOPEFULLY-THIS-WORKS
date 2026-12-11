'use strict';
/* Lights, light schedules and the Hubspace login code. Each route module returns a handler that answers true when it handled the request. */
const { sendJson, readJson } = require('./common');

module.exports = (ctx) => async (req, res, urlPath, query) => {
  const { hs, schedules, routines } = ctx;

  if (req.method === 'GET' && urlPath === '/api/lights') {
    const lights = await hs.lights(query.get('refresh') === '1');
    sendJson(res, 200, { lights: lights });
    return true;
  }

  const m = urlPath.match(/^\/api\/lights\/([^/]+)$/);
  if (req.method === 'POST' && m) {
    const body = await readJson(req);
    if (!body || typeof body !== 'object') { sendJson(res, 400, { error: 'Bad request' }); return true; }
    const patch = {};
    if (typeof body.on === 'boolean') patch.on = body.on;
    if (typeof body.brightness === 'number') patch.brightness = body.brightness;
    if (typeof body.temperature === 'number' && body.temperature >= 1000 && body.temperature <= 10000) patch.temperature = body.temperature;
    const c = body.color;
    if (c && typeof c === 'object' && [c.r, c.g, c.b].every((v) => Number.isInteger(v) && v >= 0 && v <= 255)) {
      patch.color = { r: c.r, g: c.g, b: c.b };
    }
    const light = await hs.setLight(decodeURIComponent(m[1]), patch);
    sendJson(res, 200, { light: light });
    return true;
  }

  if (req.method === 'GET' && urlPath === '/api/schedules') {
    sendJson(res, 200, { schedules: schedules.all(), tz: schedules.tz });
    return true;
  }

  const sm = urlPath.match(/^\/api\/schedules\/([^/]+)$/);
  if (req.method === 'POST' && sm) {
    const body = await readJson(req);
    if (!body || typeof body !== 'object') { sendJson(res, 400, { error: 'Bad request' }); return true; }
    const saved = schedules.set(decodeURIComponent(sm[1]), { enabled: body.enabled, from: body.from, to: body.to });
    sendJson(res, 200, { schedule: saved });
    return true;
  }

  // Routines (Automations page): list, turn Good Morning / Good Night on or off or change their time, run one now
  if (req.method === 'GET' && urlPath === '/api/routines') {
    sendJson(res, 200, { routines: routines.all(), tz: routines.tz });
    return true;
  }
  const rm = urlPath.match(/^\/api\/routines\/([a-z]+)(\/run)?$/);
  if (req.method === 'POST' && rm) {
    if (!routines.all()[rm[1]]) { sendJson(res, 404, { error: 'No such routine.' }); return true; }
    if (rm[2]) { sendJson(res, 200, { routine: await routines.runNow(rm[1]) }); return true; }
    const body = await readJson(req);
    if (!body || typeof body !== 'object') { sendJson(res, 400, { error: 'Bad request' }); return true; }
    sendJson(res, 200, { routine: routines.set(rm[1], { enabled: body.enabled, at: body.at }) });
    return true;
  }

  if (req.method === 'POST' && urlPath === '/api/otp') {
    const body = await readJson(req);
    const code = body && typeof body.code === 'string' ? body.code.trim() : '';
    if (!/^[0-9A-Za-z]{4,12}$/.test(code)) { sendJson(res, 400, { error: 'Enter the code from the email.' }); return true; }
    try {
      await hs.submitOtp(code);
      sendJson(res, 200, { ok: true });
    } catch (e) {
      if (e.code === 'INVALID_OTP') sendJson(res, 400, { error: e.message });
      else throw e;
    }
    return true;
  }

  return false;
};
