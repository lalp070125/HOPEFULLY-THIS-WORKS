'use strict';
/* GET /api/weather: forecast, air quality and airport weather in one cached answer. */
const { sendJson } = require('./common');

module.exports = (ctx) => async (req, res, urlPath, query) => {
  if (req.method === 'GET' && urlPath === '/api/weather') {
    sendJson(res, 200, await ctx.weather.get(query.get('refresh') === '1'));
    return true;
  }
  return false;
};
