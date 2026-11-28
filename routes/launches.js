'use strict';
/* GET /api/launches: orbital launches in the next 7 days (cached an hour on the server). */
const { sendJson } = require('./common');

module.exports = (ctx) => async (req, res, urlPath) => {
  if (req.method === 'GET' && urlPath === '/api/launches') {
    sendJson(res, 200, await ctx.launches.get());
    return true;
  }
  return false;
};
