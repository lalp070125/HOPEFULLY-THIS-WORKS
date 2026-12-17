'use strict';
/* POST /mcp: the remote MCP endpoint Claude's connector talks to. PIN is checked by the caller. */
const mcp = require('../mcp');
const { sendJson, readJson } = require('./common');

module.exports = (ctx) => async (req, res) => {
  if (req.method !== 'POST') { res.writeHead(405, { Allow: 'POST' }); return res.end(); }
  const body = await readJson(req, 50000);
  if (!body) return sendJson(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
  const { hs, metrics, railway, usageStore, healthStore, claudeLog, weather, agents, cars, tasks, activity } = ctx;
  const skySummary = () => { // cached values only: planes, next launch, ISS passes, light modes
    const { planes, launches, iss, fx, spotify } = ctx;
    if (!fx) return null;
    if (!planes.cache) planes.get().catch(() => {}); // fetched on demand: the next call shows them
    if (!iss.live) iss.get().catch(() => {}); // and the check of the orbit model against the live position
    const pc = planes.cache && planes.cache.data, n = launches.next(), p = iss.tle ? iss.upcoming() : [];
    const lc = launches.cache && launches.cache.data;
    return {
      planes: pc ? { count: pc.planes.length, at: pc.at, error: pc.error || null, nearest: pc.planes[0] ? (pc.planes[0].callsign || pc.planes[0].hex) + ' ' + pc.planes[0].altFt + ' ft ' + pc.planes[0].nm.toFixed(1) + ' nm' : null } : null,
      nextLaunch: n ? { name: n.name, net: new Date(n.net).toISOString(), status: n.status } : null,
      launches: lc ? { count: lc.launches.length, at: lc.at, error: lc.error || null } : null,
      iss: { tleEpoch: iss.tle ? new Date(iss.tle.epoch).toISOString() : null, error: iss.tle ? null : iss.tleError, check: iss.live, nextPasses: p.slice(0, 3).map((x) => ({ start: new Date(x.start).toISOString(), maxEl: x.maxEl, visible: x.visible })) },
      lightModes: fx.status(), spotify: spotify.status(),
    };
  };
  /* Shift Board, names left out (they are coworkers'): how many people, how many still have no levels picked, each name as a short
     key (first 8 hex of sha256 of the lowercased name, so a session holding a list can check who is on the team) and the last
     Developer saves with the "Added N people" count, in Pacific time */
  const shiftSummary = () => {
    const { shift } = ctx;
    if (!shift || !shift.get) return null;
    try {
      const doc = shift.get().doc || {}, people = Array.isArray(doc.people) ? doc.people : [];
      const key = (n) => require('crypto').createHash('sha256').update(String(n || '').trim().toLowerCase()).digest('hex').slice(0, 8);
      const pt = (t) => new Date(t).toLocaleString('en-US', { timeZone: 'America/Tijuana', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
      return {
        people: people.length,
        notPicked: people.filter((x) => x && x.unset).length,
        team: people.map((x) => key(x && x.name) + (x && x.unset ? ':u' : ':' + Object.keys((x && x.sk) || {}).length)),
        // who leads (Developer > Who leads), as the same keys, so a session can check they are set
        roles: (() => { const r = (doc.config && doc.config.roles) || {}, k = (id) => { const x = people.find((q) => q && q.id === id); return x ? key(x.name) : null; }; return { standManager: k(r.manager), shiftLead: k(r.lead) }; })(),
        saves: shift.history().slice(0, 6).map((x) => { const m = /Added (\d+) (?:person|people)/.exec(x.label || ''); return { at: pt(x.at), added: m ? Number(m[1]) : 0, peopleBefore: x.people }; }),
      };
    } catch (e) { return { error: e.message }; }
  };
  /* add_shift_people: the names go on the Team with no levels picked (unset, as Developer > Test day > Add to the team does),
     names already there are skipped, and it is saved through devPut, so a copy is kept first and Undo takes it back */
  const addShiftPeople = (names) => {
    const { shift } = ctx;
    if (!shift || !shift.get) return { error: 'Shift Board is not set up' };
    const cur = shift.get(), doc = JSON.parse(JSON.stringify(cur.doc || {}));
    if (!Array.isArray(doc.people) || !doc.plans) return { error: 'No Shift Board data yet' };
    const same = (x, y) => x.trim().toLowerCase() === y.trim().toLowerCase();
    const added = [], had = [];
    names.forEach((raw) => {
      const n = String(raw).replace(/[\u2013\u2014]/g, '-').replace(/\s+/g, ' ').trim()
        .replace(/[\s,(-]+(stand manager|store manager|manager|shift lead|lead)\)?$/i, '').replace(/[\s,:]*\d.*$/, '').trim().slice(0, 40);
      if (!n) return;
      if (doc.people.some((x) => x && typeof x.name === 'string' && same(x.name, n))) { if (!had.some((x) => same(x, n))) had.push(n); return; }
      doc.people.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7), name: n, sk: {}, adj: {}, stats: {}, unset: true });
      added.push(n);
    });
    if (!added.length) return { added: [], alreadyOnTeam: had, people: doc.people.length };
    const r = shift.devPut(doc, cur.version, 'Added ' + added.length + (added.length === 1 ? ' person' : ' people') + ' (levels not picked)');
    if (!r.ok) return { error: r.error || 'Could not save' };
    return { added, alreadyOnTeam: had, people: doc.people.length };
  };
  const deps = {
    addShiftPeople,
    log: claudeLog,
    usage: usageStore,
    health: healthStore,
    agents,
    cars,
    tasks,
    weather: () => weather.get(false),
    getLights: async () => (await hs.lights(false)),
    setLight: (id, patch) => hs.setLight(id, patch),
    snapshot: () => ({ claudeUsage: usageStore.get(), railway: railway.snapshot(), lightsOnSecToday: metrics.snapshot().onSec, uptimeSec: Math.round(process.uptime()), requestsToday: metrics.snapshot().requests, errorsToday: metrics.snapshot().errors, sky: skySummary(), shiftBoard: shiftSummary() }),
  };
  // Everything Claude does through the connector shows up in the app's terminal
  const label = (name, a) => { const who = a && typeof a === 'object' ? (a.name || a.title || a.task || a.id || a.agent || '') : ''; return who ? name + ' \u00b7 ' + String(who).slice(0, 50) : name; };
  const one = async (m) => {
    if (!m || typeof m !== 'object') return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid request' } };
    if (m.method === 'initialize') activity.log('claude', 'connector connected');
    if (m.method !== 'tools/call') return mcp.handle(m, deps);
    const p = m.params || {}, name = String(p.name || 'tool'), t = Date.now(), done = activity.begin('claude \u00b7 ' + name);
    let out;
    try { out = await mcp.handle(m, deps); return out; }
    finally {
      done();
      const bad = !out || out.error || (out.result && out.result.isError);
      activity.log(bad ? 'error' : 'claude', label(name, p.arguments) + (bad ? ' failed' : ''), Date.now() - t);
    }
  };
  if (Array.isArray(body)) {
    const out = (await Promise.all(body.map(one))).filter(Boolean);
    if (!out.length) { res.writeHead(202); return res.end(); }
    return sendJson(res, 200, out);
  }
  const out = await one(body);
  if (!out) { res.writeHead(202); return res.end(); }
  return sendJson(res, 200, out);
};
