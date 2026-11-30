'use strict';
/* Starts a Claude session for a dashboard task through a Claude Code routine's API trigger.
   Set ROUTINE_FIRE_URL (https://api.anthropic.com/v1/claude_code/routines/trig_.../fire) and ROUTINE_FIRE_TOKEN (sk-ant-oat01-...). */
const https = require('https');
const http = require('http');
const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//; // plain http only for testing on this machine

class Routine {
  constructor(opts) {
    opts = opts || {};
    this.url = opts.url !== undefined ? opts.url : (process.env.ROUTINE_FIRE_URL || '');
    this.token = opts.token !== undefined ? opts.token : (process.env.ROUTINE_FIRE_TOKEN || '');
  }

  configured() { return (/^https:\/\/[^\s]+\/fire$/.test(this.url) || (LOCAL.test(this.url) && /\/fire$/.test(this.url))) && this.token.length > 10; }

  /* Resolves { session, url } or throws an Error with a message safe to show on the phone. */
  fire(text) {
    if (!this.configured()) return Promise.reject(new Error('Claude is not connected yet.'));
    const body = JSON.stringify({ text: String(text).slice(0, 60000) });
    return new Promise((resolve, reject) => {
      let u;
      try { u = new URL(this.url); } catch (e) { return reject(new Error('ROUTINE_FIRE_URL is not a valid address.')); }
      const req = (u.protocol === 'http:' ? http : https).request({
        hostname: u.hostname, port: u.port || (u.protocol === 'http:' ? 80 : 443), path: u.pathname + u.search, method: 'POST', timeout: 15000,
        headers: {
          Authorization: 'Bearer ' + this.token, 'anthropic-version': '2026-10-21', 'anthropic-beta': 'experimental-cc-routine-2026-04-01',
          'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body),
        },
      }, (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          let j = {};
          try { j = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (e) {}
          if (res.statusCode === 200 && j.claude_code_session_id) return resolve({ session: j.claude_code_session_id, url: j.claude_code_session_url || '' });
          const s = res.statusCode;
          const why = s === 401 ? 'The routine token was refused. Make a new one.'
            : s === 404 ? 'The routine was not found. Check ROUTINE_FIRE_URL.'
            : s === 429 ? 'Too many runs this hour. Try again in a bit.'
            : s === 400 ? (j.error && j.error.message ? j.error.message : 'Claude refused the request (is the routine paused?).')
            : s === 403 ? 'This account cannot use routines.'
            : 'Claude is busy (' + s + '). Try again.';
          reject(new Error(why));
        });
      });
      req.on('timeout', () => { req.destroy(new Error('timeout')); });
      req.on('error', (e) => reject(new Error(e.message === 'timeout' ? 'Claude did not answer in time. Try again.' : 'Could not reach Claude. Try again.')));
      req.end(body);
    });
  }
}

/* What the routine receives: the task plus how to report back. */
function taskPrompt(t) {
  return 'Dashboard task ' + t.id + ' from Luis (sent from his phone):\n\n' + t.text + '\n\n' +
    'Use the dashboard connector. Do the task, then call update_task with task "' + t.id + '", status "done" and a short note (under 300 characters) saying what you did or the answer. ' +
    'If you need something from Luis, call update_task with status "open" and put your question in the note. Call update_task with status "working" first if this will take a while.';
}

module.exports = { Routine, taskPrompt };
