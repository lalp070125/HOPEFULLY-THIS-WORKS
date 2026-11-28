'use strict';
/* Phone notifications: /api/push (status), /subscribe, /unsubscribe, /prefs, /test. All behind the PIN or Face ID session. */
const { sendJson, readJson } = require('./common');

module.exports = (ctx) => async (req, res, urlPath) => {
  if (!urlPath.startsWith('/api/push')) return false;
  const { push } = ctx;
  if (req.method === 'GET' && urlPath === '/api/push') {
    sendJson(res, 200, { publicKey: push.publicKey, phones: push.count(), prefs: push.prefs() });
    return true;
  }
  if (req.method !== 'POST') return false;
  const body = await readJson(req, 4000);
  if (!body || typeof body !== 'object') { sendJson(res, 400, { error: 'Bad request' }); return true; }
  if (urlPath === '/api/push/subscribe') {
    try { push.add(body.subscription); push.setPrefs(body.prefs); sendJson(res, 200, { ok: true, phones: push.count() }); }
    catch (e) { sendJson(res, 400, { error: e.message }); }
    return true;
  }
  if (urlPath === '/api/push/unsubscribe') {
    if (typeof body.endpoint === 'string') push.remove(body.endpoint);
    sendJson(res, 200, { ok: true, phones: push.count() });
    return true;
  }
  if (urlPath === '/api/push/prefs') {
    push.setPrefs(body);
    sendJson(res, 200, { ok: true, prefs: push.prefs() });
    return true;
  }
  if (urlPath === '/api/push/test') {
    if (!push.count()) { sendJson(res, 409, { error: 'No phone has notifications turned on yet.' }); return true; }
    const sent = await push.send({ title: 'Jarvis', body: 'Notifications are working.', tag: 'test', url: '/' });
    sendJson(res, sent ? 200 : 502, sent ? { ok: true, sent } : { error: 'The push service did not accept it. Turn notifications off and on again.' });
    return true;
  }
  return false;
};
