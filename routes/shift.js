'use strict';
/*
 * Shift Board API. server.js checks the Shift Board code before calling this and sets req.shiftRole:
 * 'owner' for Luis (APP_PIN or his Face ID session), 'lead' for the shift lead (SHIFT_PIN). This module is NOT in
 * the APP_PIN route list, and SHIFT_PIN opens nothing but these routes.
 *   GET  /api/shift/state            { doc, version, savedAt, role, picture }
 *   PUT  /api/shift/state            { doc, base } -> { version }  (409 with the current document if base is old)
 *                                    A lead's save never changes doc.config (the Developer page's rules).
 *   POST /api/shift/picture          { image, media, day } -> { people, dayShown, notes }  (needs ANTHROPIC_API_KEY)
 *   GET  /api/shift/requests         { items: [{ id, at, text, done }] }  the requests sent from Shift Board, newest first
 *   POST /api/shift/requests         { text, where } -> { item, items }  a fix request or question for Luis (he reads and
 *                                    marks them done in his HOME app, /api/requests, which this code cannot open)
 * Owner only (the lead's code gets 401):
 *   GET  /api/shift/dev/history      { items: [{ id, at, label, people }], backups: {...} }  undo copies newest first, safety copies
 *   PUT  /api/shift/dev/state        { doc, base, label } -> { version }  saves a copy first, for undo
 *   POST /api/shift/dev/undo         { base } -> { version, label, doc }
 */
const { sendJson, readJson } = require('./common');
const picture = require('../shiftpicture');

const MEDIA = ['image/jpeg', 'image/png', 'image/webp'];

module.exports = (ctx) => async (req, res, urlPath) => {
  const store = ctx.shift, owner = req.shiftRole === 'owner';
  if (urlPath === '/api/shift/state') {
    if (req.method === 'GET') { sendJson(res, 200, Object.assign(store.get(), { role: owner ? 'owner' : 'lead', picture: picture.ready() })); return true; }
    if (req.method === 'PUT') {
      const b = await readJson(req, 2 * 1024 * 1024);
      if (!b || typeof b !== 'object') { sendJson(res, 400, { error: 'Send JSON' }); return true; }
      if (!owner && b.doc && typeof b.doc === 'object' && !Array.isArray(b.doc)) { // the rules stay as Luis set them
        const cur = store.doc && store.doc.config;
        if (cur) b.doc.config = cur; else delete b.doc.config;
      }
      const r = store.put(b.doc, b.base);
      if (r.ok) sendJson(res, 200, { version: r.version, savedAt: r.savedAt });
      else sendJson(res, r.status, Object.assign({ error: r.error }, r.current || {}));
      return true;
    }
  }

  if (urlPath === '/api/shift/requests') {
    const reqs = ctx.shiftRequests;
    if (req.method === 'GET') { sendJson(res, 200, { items: reqs.sent() }); return true; }
    if (req.method === 'POST') {
      const b = await readJson(req, 20000);
      if (!b || typeof b.text !== 'string') { sendJson(res, 400, { error: 'Send {text}' }); return true; }
      const r = reqs.add(b.text, typeof b.where === 'string' ? b.where : '');
      if (r.ok) sendJson(res, 200, { item: { id: r.item.id, at: r.item.at, text: r.item.text, done: null }, items: reqs.sent() });
      else sendJson(res, r.status, { error: r.error });
      return true;
    }
  }

  if (urlPath === '/api/shift/picture' && req.method === 'POST') {
    if (!picture.ready()) { sendJson(res, 503, { status: 'no_key', error: 'Reading pictures needs ANTHROPIC_API_KEY in Railway.' }); return true; }
    const b = await readJson(req, 9 * 1024 * 1024);
    const image = b && typeof b.image === 'string' ? b.image : '';
    if (!image || image.length > 8.5 * 1024 * 1024 || !/^[A-Za-z0-9+/]+=*$/.test(image)) { sendJson(res, 400, { error: 'Send a picture' }); return true; }
    const media = MEDIA.indexOf(b.media) >= 0 ? b.media : 'image/jpeg';
    const day = String(b.day || 'the day shown').replace(/[^\w ,()'-]/g, '').slice(0, 60) || 'the day shown';
    try { sendJson(res, 200, await picture.readSchedule({ image, media, day })); }
    catch (e) {
      if (e instanceof picture.PictureError) sendJson(res, e.status, { status: e.code, error: e.message });
      else { console.error('Shift Board picture error:', e && e.message); sendJson(res, 500, { error: 'Could not read the picture.' }); }
    }
    return true;
  }

  if (urlPath.startsWith('/api/shift/dev/')) { // Luis's Developer page: never the shift lead's code
    if (!owner) { sendJson(res, 401, { status: 'owner_only', error: 'Only Luis can open the Developer page.' }); return true; }
    if (urlPath === '/api/shift/dev/history' && req.method === 'GET') { sendJson(res, 200, { items: store.history(), backups: store.backupStatus() }); return true; }
    if (urlPath === '/api/shift/dev/state' && req.method === 'PUT') {
      const b = await readJson(req, 2 * 1024 * 1024);
      if (!b || typeof b !== 'object') { sendJson(res, 400, { error: 'Send JSON' }); return true; }
      const r = store.devPut(b.doc, b.base, b.label);
      if (r.ok) sendJson(res, 200, { version: r.version, savedAt: r.savedAt });
      else sendJson(res, r.status, Object.assign({ error: r.error }, r.current || {}));
      return true;
    }
    if (urlPath === '/api/shift/dev/undo' && req.method === 'POST') {
      const b = await readJson(req, 10000);
      const r = store.undo(b && b.base);
      if (r.ok) sendJson(res, 200, Object.assign({ version: r.version, savedAt: r.savedAt, label: r.label }, { doc: store.doc }));
      else sendJson(res, r.status, Object.assign({ error: r.error }, r.current || {}));
      return true;
    }
    sendJson(res, 404, { error: 'Not found' });
    return true;
  }
  return false;
};
