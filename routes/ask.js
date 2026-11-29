'use strict';
/* POST /api/ask: streams a short answer from Claude as plain text (used by the terminal on Home).
   Needs ANTHROPIC_API_KEY in Railway Variables. Optional: ASK_MODEL. The PIN is checked by the caller. */
const https = require('https');
const { sendJson, readJson } = require('./common');

const MODEL = process.env.ASK_MODEL || 'claude-sonnet-5-5';
const TZ = process.env.SCHEDULE_TZ || 'America/Tijuana';
const MAX_MESSAGES = 20;
const MAX_CHARS = 4000;
const MAX_TOKENS = 1024;
const PER_MINUTE = 20;
const MAX_BUSY = 2;

function system() {
  const now = new Date().toLocaleString('en-US', { timeZone: TZ, dateStyle: 'full', timeStyle: 'short' });
  return [
    'You are the assistant inside a small terminal on a phone dashboard. Answers show on a narrow screen, so keep them short.',
    'Answer directly. No greeting, no restating the question, no backstory, no caveats unless they change the answer.',
    'A plain question gets one or two sentences. If it has a one-word or one-number answer, give just that.',
    'When asked for code or a command, reply with the code in a fenced block (```js, ```sh, ```python and so on) and at most one short line around it.',
    'Use plain text only: no headings, bold, tables or bullet lists.',
    'Give dates and times in Pacific time (' + TZ + '), never UTC. It is now ' + now + ' Pacific.'
  ].join('\n');
}

function clean(list) {
  if (!Array.isArray(list) || !list.length || list.length > MAX_MESSAGES) return null;
  const out = [];
  for (const m of list) {
    if (!m || (m.role !== 'user' && m.role !== 'assistant') || typeof m.content !== 'string') return null;
    const content = m.content.trim().slice(0, MAX_CHARS);
    if (!content) return null;
    out.push({ role: m.role, content });
  }
  if (out[0].role !== 'user' || out[out.length - 1].role !== 'user') return null;
  for (let i = 1; i < out.length; i++) if (out[i].role === out[i - 1].role) return null;
  return out;
}

function upstreamMessage(status) {
  if (status === 401 || status === 403) return 'The Anthropic key was rejected. Check ANTHROPIC_API_KEY in Railway.';
  if (status === 404) return 'Model not found. Check ASK_MODEL in Railway.';
  if (status === 429) return 'The AI service is busy. Try again in a moment.';
  return 'The AI service had a problem. Try again.';
}

/* Sends the question upstream and writes the answer text to res as it arrives. Resolves when done. */
function stream(key, messages, res) {
  return new Promise((resolve) => {
    let started = false;
    let done = false;
    const finish = () => { if (done) return; done = true; if (!res.writableEnded) res.end(); resolve(); };
    const fail = (status, msg) => {
      if (done) return;
      if (!started) { done = true; sendJson(res, status, { error: msg }); resolve(); return; }
      res.write('\n[' + msg + ']');
      finish();
    };
    const payload = JSON.stringify({ model: MODEL, max_tokens: MAX_TOKENS, stream: true, system: system(), messages });
    const up = https.request({
      hostname: 'api.anthropic.com',
      path: '/v1/messages',
      method: 'POST',
      headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload), 'x-api-key': key, 'anthropic-version': '2023-06-01' },
    }, (r) => {
      if (r.statusCode !== 200) {
        let t = '';
        r.on('data', (c) => { if (t.length < 400) t += c; });
        r.on('end', () => { console.error('Ask: upstream said', r.statusCode, t.slice(0, 300)); fail(502, upstreamMessage(r.statusCode)); });
        return;
      }
      r.setEncoding('utf8');
      let buf = '';
      r.on('data', (chunk) => {
        buf += chunk;
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const ev = buf.slice(0, i);
          buf = buf.slice(i + 2);
          const line = ev.split('\n').find((l) => l.startsWith('data:'));
          if (!line) continue;
          let d;
          try { d = JSON.parse(line.slice(5)); } catch (e) { continue; }
          if (d.type === 'content_block_delta' && d.delta && d.delta.type === 'text_delta' && d.delta.text) {
            if (!started) {
              started = true;
              res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
            }
            res.write(d.delta.text);
          } else if (d.type === 'error') {
            console.error('Ask: stream error', JSON.stringify(d.error || {}).slice(0, 300));
            fail(502, 'The AI service had a problem. Try again.');
          }
        }
      });
      r.on('end', () => { if (!started) fail(502, 'No answer came back. Try again.'); else finish(); });
      r.on('error', () => fail(502, 'The connection dropped. Try again.'));
    });
    up.setTimeout(60000, () => up.destroy(new Error('timeout')));
    up.on('error', (e) => { console.error('Ask: request failed:', e && e.message); fail(502, 'Could not reach the AI service.'); });
    res.on('close', () => { if (!done) { done = true; up.destroy(); resolve(); } }); // the phone went away
    up.end(payload);
  });
}

module.exports = () => {
  const hits = [];
  let busy = 0;
  return async (req, res, urlPath) => {
    if (urlPath !== '/api/ask') return false;
    if (req.method !== 'POST') { sendJson(res, 405, { error: 'Use POST' }); return true; }
    const key = process.env.ANTHROPIC_API_KEY;
    if (!key) { sendJson(res, 503, { error: 'Add ANTHROPIC_API_KEY in Railway Variables, then redeploy.' }); return true; }
    const body = await readJson(req, 60000);
    const messages = body && clean(body.messages);
    if (!messages) { sendJson(res, 400, { error: 'Bad request' }); return true; }
    const now = Date.now();
    while (hits.length && hits[0] < now - 60000) hits.shift();
    if (hits.length >= PER_MINUTE || busy >= MAX_BUSY) { sendJson(res, 429, { error: 'Slow down a little and try again.' }); return true; }
    hits.push(now);
    busy++;
    try { await stream(key, messages, res); } finally { busy--; }
    return true;
  };
};
