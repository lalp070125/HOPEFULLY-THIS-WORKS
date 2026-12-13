'use strict';
/*
 * Shift Board API. server.js checks the Shift Board code (SHIFT_PIN, or Luis's APP_PIN) before calling this;
 * this module is NOT in the APP_PIN route list, and SHIFT_PIN opens nothing but these routes.
 *   GET /api/shift/state            { doc, version, savedAt }
 *   PUT /api/shift/state            { doc, base } -> { version }  (409 with the current document if base is old)
 */
const { sendJson, readJson } = require('./common');

module.exports = (ctx) => async (req, res, urlPath) => {
  const store = ctx.shift;
  if (urlPath === '/api/shift/state') {
    if (req.method === 'GET') { sendJson(res, 200, store.get()); return true; }
    if (req.method === 'PUT') {
      const b = await readJson(req, 2 * 1024 * 1024);
      if (!b || typeof b !== 'object') { sendJson(res, 400, { error: 'Send JSON' }); return true; }
      const r = store.put(b.doc, b.base);
      if (r.ok) sendJson(res, 200, { version: r.version, savedAt: r.savedAt });
      else sendJson(res, r.status, Object.assign({ error: r.error }, r.current || {}));
      return true;
    }
  }
  return false;
};
