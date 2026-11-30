'use strict';
/* POST /mcp: the remote MCP endpoint Claude's connector talks to. PIN is checked by the caller. */
const mcp = require('../mcp');
const { sendJson, readJson } = require('./common');

module.exports = (ctx) => async (req, res) => {
  if (req.method !== 'POST') { res.writeHead(405, { Allow: 'POST' }); return res.end(); }
  const body = await readJson(req, 50000);
  if (!body) return sendJson(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
  const { hs, metrics, railway, usageStore, healthStore, claudeLog, weather, agents, cars } = ctx;
  const deps = {
    log: claudeLog,
    usage: usageStore,
    health: healthStore,
    agents,
    cars,
    weather: () => weather.get(false),
    getLights: async () => (await hs.lights(false)),
    setLight: (id, patch) => hs.setLight(id, patch),
    snapshot: () => ({ claudeUsage: usageStore.get(), railway: railway.snapshot(), lightsOnSecToday: metrics.snapshot().onSec, uptimeSec: Math.round(process.uptime()), requestsToday: metrics.snapshot().requests, errorsToday: metrics.snapshot().errors }),
  };
  const one = async (m) => (m && typeof m === 'object' ? mcp.handle(m, deps) : { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid request' } });
  if (Array.isArray(body)) {
    const out = (await Promise.all(body.map(one))).filter(Boolean);
    if (!out.length) { res.writeHead(202); return res.end(); }
    return sendJson(res, 200, out);
  }
  const out = await one(body);
  if (!out) { res.writeHead(202); return res.end(); }
  return sendJson(res, 200, out);
};
