'use strict';
/* Requests sent from Shift Board (fix requests and questions from the shift lead), for Luis's HOME app.
   Behind the APP_PIN gate like every other route here: the Shift Board code never opens it.
   GET  /api/requests              { items: [{ id, at, text, where, done }], open }  newest first
   POST /api/requests {id, done}   marks one done (done: true) or open again (done: false) -> { item, open }
   POST /api/requests {id, delete: true}   takes it off the list for good -> { deleted: id, open } */
const { sendJson, readJson } = require('./common');

module.exports = (ctx) => async (req, res, urlPath) => {
  if (urlPath !== '/api/requests') return false;
  const store = ctx.shiftRequests;
  if (req.method === 'GET') { sendJson(res, 200, { items: store.list(), open: store.open() }); return true; }
  if (req.method === 'POST') {
    const b = await readJson(req);
    if (b && typeof b.id === 'string' && b.delete === true) {
      const r = store.remove(b.id);
      if (r.ok) sendJson(res, 200, { deleted: b.id, open: store.open() });
      else sendJson(res, r.status, { error: r.error });
      return true;
    }
    if (!b || typeof b.id !== 'string' || typeof b.done !== 'boolean') { sendJson(res, 400, { error: 'Send {id, done} or {id, delete: true}' }); return true; }
    const r = store.setDone(b.id, b.done);
    if (r.ok) sendJson(res, 200, { item: r.item, open: store.open() });
    else sendJson(res, r.status, { error: r.error });
    return true;
  }
  return false;
};
