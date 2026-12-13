'use strict';
/*
 * Shift Board "Add from a picture": reads names and start/end times from a photo of a work schedule with
 * Claude's vision (Anthropic Messages API). Runs only when ANTHROPIC_API_KEY is set in Railway; the key is
 * never in the code. The photo goes to the API once and is never written to disk or logged.
 * Zero dependencies: plain fetch (Node 18+). ANTHROPIC_BASE_URL can point it at a mock server for tests.
 */
const MODEL = 'claude-opus-5-5';
const PRICE_IN = 4 / 1e6, PRICE_OUT = 20 / 1e6; // US dollars per token for this model
const DAILY_MAX = 40; // pictures per Pacific day, so a stuck phone or a wrong hand cannot run up the bill

const SYSTEM = [
  'You read photos of shift schedules from a drive-thru coffee shop and copy out who works and when.',
  'Copy each name exactly as it is written, with its initials and spelling; do not guess a full name.',
  'Give times in 24-hour HH:MM. Shifts start between 04:00 and 21:00 and last 3 to 10 hours, so when a time has no AM or PM,',
  'pick the reading that fits that, and prefer the earlier start when two readings fit: "6-2:30" is 06:00 to 14:30, "12-8" is 12:00 to 20:00.',
  'If a time cannot be read, leave start and end empty. Leave out anyone marked off, on vacation or crossed out.',
  'If the schedule covers several days, copy only the people working on the day asked for. If you cannot tell which part is that day,',
  'copy everyone shown and say so in notes. Keep notes to one short sentence, or leave it empty.',
].join(' ');

const SCHEMA = {
  type: 'object', additionalProperties: false, required: ['day_shown', 'people', 'notes'],
  properties: {
    day_shown: { type: 'string', description: 'The day or date the photo shows for these shifts, as written, or empty' },
    people: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['name', 'start', 'end'],
        properties: {
          name: { type: 'string', description: 'The name exactly as written' },
          start: { type: 'string', description: 'Start time, 24-hour HH:MM, or empty' },
          end: { type: 'string', description: 'End time, 24-hour HH:MM, or empty' },
        },
      },
    },
    notes: { type: 'string', description: 'One short sentence about anything unclear, or empty' },
  },
};

const pacificDay = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Tijuana' });
let today = '', usedToday = 0, busy = 0;

class PictureError extends Error {
  constructor(status, error, code) { super(error); this.status = status; this.code = code || 'error'; }
}

function ready() { return !!process.env.ANTHROPIC_API_KEY; }

async function send(body, withFallback) {
  const base = (process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com').replace(/\/+$/, '');
  const headers = { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2026-10-21' };
  const payload = Object.assign({}, body);
  if (withFallback) { headers['anthropic-beta'] = 'server-side-fallback-2026-07-01'; payload.fallbacks = 'default'; } // a declined request is retried on another model by the API
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 110000);
  try {
    const r = await fetch(base + '/v1/messages', { method: 'POST', headers, body: JSON.stringify(payload), signal: ctl.signal });
    let data = null;
    try { data = await r.json(); } catch (e) {}
    return { status: r.status, data: data || {} };
  } catch (e) {
    if (e && e.name === 'AbortError') throw new PictureError(504, 'Reading the picture took too long. Try again.', 'timeout');
    throw new PictureError(502, 'Could not reach Claude. Try again in a moment.', 'network');
  } finally { clearTimeout(timer); }
}

const TIME = /^([01]?\d|2[0-3]):([0-5]\d)$/;
const cleanTime = (t) => { const m = TIME.exec(String(t || '').trim()); return m ? m[1].padStart(2, '0') + ':' + m[2] : ''; };

/* image: base64 JPEG/PNG/WebP; day: e.g. "Monday, December 14, 2026 (tomorrow)" */
async function readSchedule({ image, media, day }) {
  if (!ready()) throw new PictureError(503, 'Reading pictures needs ANTHROPIC_API_KEY in Railway.', 'no_key');
  const d = pacificDay();
  if (d !== today) { today = d; usedToday = 0; }
  if (usedToday >= DAILY_MAX) throw new PictureError(429, 'That is ' + DAILY_MAX + ' pictures today. Add the rest by hand, or try again tomorrow.', 'daily_max');
  if (busy >= 2) throw new PictureError(429, 'Another picture is still being read. Try again in a moment.', 'busy');
  busy++; usedToday++;
  const started = Date.now();
  try {
    const body = {
      model: MODEL,
      max_tokens: 16000,
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
      system: SYSTEM,
      messages: [{ role: 'user', content: [
        { type: 'image', source: { type: 'base64', media_type: media, data: image } },
        { type: 'text', text: 'Who works on ' + day + '? Copy every scheduled person for that day from this photo.' },
      ] }],
    };
    let r = await send(body, true);
    const msg = (r.data.error && r.data.error.message) || '';
    if (r.status === 400 && /fallback/i.test(msg)) r = await send(body, false); // the fallback option was refused: once more without it
    if (r.status !== 200) {
      const m = (r.data.error && r.data.error.message) || '';
      console.error('Shift Board picture: the API answered', r.status, (r.data.error && r.data.error.type) || '');
      if (r.status === 401 || r.status === 403) throw new PictureError(502, 'The ANTHROPIC_API_KEY in Railway was not accepted. Check it in the Anthropic Console.', 'bad_key');
      if (/credit balance/i.test(m)) throw new PictureError(502, 'The Anthropic account is out of credit. Add credit in the Anthropic Console.', 'no_credit');
      if (r.status === 413 || /too large|image exceeds/i.test(m)) throw new PictureError(413, 'That picture is too big. Try another one.', 'too_big');
      if (r.status === 429) throw new PictureError(429, 'Too many pictures at once. Try again in a minute.', 'rate');
      if (r.status === 529 || r.status >= 500) throw new PictureError(503, 'Claude is busy right now. Try again in a moment.', 'busy');
      throw new PictureError(502, 'Could not read the picture. Try again.', 'api');
    }
    const res = r.data;
    if (res.stop_reason === 'refusal') throw new PictureError(422, 'Claude could not read this picture. Try a clearer photo of the schedule.', 'refused');
    if (res.stop_reason === 'max_tokens') throw new PictureError(422, 'That picture has too much on it. Take a photo of just the one day.', 'too_long');
    const text = (res.content || []).filter((b) => b && b.type === 'text').map((b) => b.text).join('');
    let out = null;
    try { out = JSON.parse(text); } catch (e) {}
    if (!out || !Array.isArray(out.people)) throw new PictureError(422, 'Could not find a schedule in that picture. Try a clearer photo.', 'unreadable');
    const people = out.people.slice(0, 80).map((p) => ({ name: String((p && p.name) || '').replace(/\s+/g, ' ').trim().slice(0, 60), start: cleanTime(p && p.start), end: cleanTime(p && p.end) })).filter((p) => p.name);
    const u = res.usage || {};
    const tokensIn = (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0), tokensOut = u.output_tokens || 0;
    return {
      people, dayShown: String(out.day_shown || '').slice(0, 60), notes: String(out.notes || '').slice(0, 300),
      ms: Date.now() - started, cost: Math.round((tokensIn * PRICE_IN + tokensOut * PRICE_OUT) * 1000) / 1000, tokensIn, tokensOut,
    };
  } finally { busy--; }
}

module.exports = { readSchedule, ready, PictureError };
