'use strict';
/* GET /api/activity?boot=<id>&after=<seq>: what the server has been doing (for the Home terminal and the boot screen). */
const { sendJson } = require('./common');

const streams = new Set();
const MAX_STREAMS = 12;

module.exports = (ctx) => async (req, res, urlPath, query) => {
  /* GET /api/activity/stream: stays open and writes each event the moment it happens ("data: {json}" lines). */
  if (urlPath === '/api/activity/stream') {
    if (req.method !== 'GET') { sendJson(res, 405, { error: 'Method not allowed' }); return true; }
    const act = ctx.activity;
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', 'X-Accel-Buffering': 'no', Connection: 'keep-alive' });
    if (res.socket) { res.socket.setNoDelay(true); res.socket.setTimeout(0); }
    const send = (o) => { try { res.write('data: ' + JSON.stringify(o) + '\n\n'); } catch (e) { cleanup(); } };
    const onEvent = (e) => send({ t: 'event', e });
    const onBusy = () => send({ t: 'busy', busy: act.busyList() });
    const hb = setInterval(() => send({ t: 'ping', now: Date.now() }), 15000);
    const handle = { res };
    function cleanup() { clearInterval(hb); act.off('event', onEvent); act.off('busy', onBusy); streams.delete(handle); try { res.end(); } catch (e) {} }
    req.on('close', cleanup); res.on('close', cleanup);
    streams.add(handle);
    if (streams.size > MAX_STREAMS) { const oldest = streams.values().next().value; try { oldest.res.end(); } catch (e) {} streams.delete(oldest); }
    act.on('event', onEvent); act.on('busy', onBusy);
    send(Object.assign({ t: 'hello', version: ctx.version }, act.snapshot(String(query.get('boot') || ''), Number(query.get('after')))));
    return true;
  }
  if (urlPath !== '/api/activity') return false;
  if (req.method !== 'GET') { sendJson(res, 405, { error: 'Method not allowed' }); return true; }
  const snap = ctx.activity.snapshot(String(query.get('boot') || ''), Number(query.get('after')));
  snap.version = ctx.version;
  sendJson(res, 200, snap);
  return true;
};
