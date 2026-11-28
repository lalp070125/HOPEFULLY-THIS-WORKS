'use strict';
/* GET /api/projects returns the folders; PUT /api/projects replaces them. */
const { sendJson, readJson } = require('./common');

module.exports = (ctx) => async (req, res, urlPath) => {
  if (urlPath !== '/api/projects') return false;
  if (req.method === 'GET') { sendJson(res, 200, ctx.projects.get()); return true; }
  if (req.method === 'PUT' || req.method === 'POST') {
    const body = await readJson(req, 400000);
    if (!body || typeof body !== 'object') { sendJson(res, 400, { error: 'Bad request' }); return true; }
    try { sendJson(res, 200, ctx.projects.set(body)); }
    catch (e) { console.error('Projects save failed:', e.message); sendJson(res, 500, { error: 'Could not save' }); }
    return true;
  }
  return false;
};
