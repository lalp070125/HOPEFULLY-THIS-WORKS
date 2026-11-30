'use strict';
/* BajaMotors: GET /api/cars lists them with totals and the exchange rate; POST /api/cars adds or updates one;
   DELETE /api/cars?id= removes one. Claude normally does this through the connector tools. */
const { sendJson, readJson } = require('./common');

module.exports = (ctx) => async (req, res, urlPath, query) => {
  if (urlPath !== '/api/cars') return false;
  const { cars } = ctx;
  if (req.method === 'GET') {
    cars.refreshRate().catch(() => {});
    sendJson(res, 200, cars.snapshot());
    return true;
  }
  if (req.method === 'POST') {
    const body = await readJson(req, 4000);
    if (!body || typeof body !== 'object') { sendJson(res, 400, { error: 'Bad request' }); return true; }
    try { const r = cars.upsert(body); sendJson(res, 200, { ok: true, created: r.created, car: r.car }); }
    catch (e) { sendJson(res, e.code === 'BAD_REQUEST' ? 400 : 500, { error: e.message }); }
    return true;
  }
  if (req.method === 'DELETE') { sendJson(res, 200, { ok: cars.remove({ id: query.get('id') }) }); return true; }
  return false;
};
