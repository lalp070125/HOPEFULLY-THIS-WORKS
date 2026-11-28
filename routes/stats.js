'use strict';
/* Server health, Railway spend and lights-on hours for the Stats tab. */
const { sendJson } = require('./common');

module.exports = (ctx) => async (req, res, urlPath) => {
  if (req.method === 'GET' && urlPath === '/api/server') {
    const { hs, metrics, schedules, railway } = ctx;
    const snap = metrics.snapshot();
    const tok = hs.tokens;
    const state = hs.pending ? 'needs_code' : hs.lastAuthFail ? 'login_failed' : tok ? 'signed_in' : hs.configured ? 'ready' : 'not_set_up';
    sendJson(res, 200, {
      tz: metrics.tz, uptimeSec: Math.round(process.uptime()), memoryMB: Math.round(process.memoryUsage().rss / 1048576),
      node: process.version, hubspace: state,
      latency: { rows: snap.rows, overall: snap.overall, samples: snap.samples, block: snap.block },
      requests: snap.requests, errors: snap.errors, lastCommand: snap.lastCommand, onSec: snap.onSec, elapsedSec: snap.elapsedSec,
      schedules: { active: Object.values(schedules.all()).filter((x) => x.enabled).length, next: schedules.next() },
      lights: (hs.cache ? hs._publicList() : []).map((l) => ({ id: l.id, name: l.name })),
      railway: railway.snapshot(),
    });
    return true;
  }
  return false;
};
