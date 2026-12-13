'use strict';
/*
 * Shift Board: who works which spot, rotation by rotation, with lunches, for a drive-thru coffee shift.
 * The lead picks who is working and when they come in; the board fills every rotation from each person's
 * strengths (Hungarian algorithm), plans 30-minute lunches, and makes a picture to save to Photos.
 * Data lives on the server (/api/shift/state, its own code); names never go in the code or the repo.
 */
(() => {
  /* ---------- the shop: spots, how many people each needs, and the rules ---------- */
  const SKILLS = [['fs', 'Front Shots'], ['fm', 'Front Milk'], ['bs', 'Back Shots'], ['bm', 'Back Milk'], ['m3', '3rd Machine'], ['bnb', 'BnB'], ['text', 'Text'], ['lane', 'Lane'], ['blend', 'Blender'], ['expo', 'Expo'], ['dr', 'DR']];
  const SKILL_NAME = Object.fromEntries(SKILLS);
  /* key, name on the board, full name, skill, usual number of people, lunch group (one out at a time) */
  const POS = [
    ['fs', 'FS', 'Front Shots', 'fs', 1, 'fs'], ['fm', 'FM', 'Front Milk', 'fm', 1, 'fm'], ['bs', 'BS', 'Back Shots', 'bs', 1, 'bs'], ['bm', 'BM', 'Back Milk', 'bm', 1, 'bm'],
    ['m3', '3rd', '3rd Machine', 'm3', 1, 'm3'], ['bnb', 'BnB', 'BnB', 'bnb', 3, 'bnb'], ['t1', 'Text 1', 'Text 1', 'text', 3, 't1'], ['t2', 'Text 2', 'Text 2', 'text', 3, 't2'],
    ['l1', 'Lane 1', 'Lane 1', 'lane', 1, 'lane'], ['l2', 'Lane 2', 'Lane 2', 'lane', 1, 'lane'], ['bl', 'Blender', 'Blender', 'blend', 1, 'bl'],
    ['e1', 'Expo 1', 'Expo 1', 'expo', 1, 'expo'], ['e2', 'Expo 2', 'Expo 2', 'expo', 1, 'expo'], ['dr', 'DR', 'DR', 'dr', 1, 'dr']];
  const GROUP_NAME = { bnb: 'BnB', t1: 'Text 1', t2: 'Text 2', lane: 'Lane', expo: 'Expo', dr: 'DR' };
  const LEVEL = ['No', 'OK', 'Good', 'Best'];
  const BASE = [0, 45, 70, 90]; // score out of 100 that each level starts at
  const KEY_SPOTS = ['fs', 'fm', 'bs', 'bm', 'm3', 'blend']; // nobody goes to lunch from these
  const DEFAULTS = {
    count: {}, rotate: 2, lunchEarliest: 120, lunchLatest: 270, onePerGroup: true,
    lunchOk: { bnb: true, text: true, lane: true, expo: true, dr: false },
    critical: { fs: true, fm: true, bs: true, bm: true, m3: true }, minKey: 60, mode: 'safe', learners: 2,
  };
  const REVIEW_SPOTS = [['Shots', ['fs', 'bs']], ['Milk', ['fm', 'bm']], ['3rd Machine', ['m3']], ['Blender', ['blend']], ['BnB', ['bnb']], ['Text', ['text']], ['Lane', ['lane']], ['Expo', ['expo']], ['DR', ['dr']]];
  const GROUPS = [['Shots', ['fs', 'bs']], ['Milk', ['fm', 'bm']], ['Machines', ['m3', 'blend']], ['Text & Lane', ['text', 'lane']], ['Expo, BnB & DR', ['expo', 'bnb', 'dr']]];

  const $ = (id) => document.getElementById(id);
  const el = (tag, props, ...kids) => { const n = Object.assign(document.createElement(tag), props || {}); n.append(...kids.filter((k) => k != null)); return n; };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const dayFrom = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };
  const clock = (m) => ((Math.floor(m / 60) + 11) % 12 + 1) + ':' + pad(m % 60) + (m % 1440 < 720 ? ' AM' : ' PM');
  const hour = (m) => ((Math.floor(m / 60) + 11) % 12 + 1) + (m % 60 ? ':' + pad(m % 60) : '');
  const range = (sp) => hour(sp.s) + '–' + hour(sp.e);
  const longDate = (d) => new Date(d + 'T12:00').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  let rnd = Math.random;

  /* ---------- data ---------- */
  const CODE_KEY = 'shift-code', CACHE_KEY = 'shift-cache';
  let code = '';
  try { code = localStorage.getItem(CODE_KEY) || ''; } catch (e) {}
  // Opened from Luis's HOME app: it hands over its sign-in for this visit only (never saved on disk here)
  const ss = (k, v) => { try { if (v === undefined) return sessionStorage.getItem(k) || ''; if (v) sessionStorage.setItem(k, v); else sessionStorage.removeItem(k); } catch (e) {} return ''; };
  const fromHome = ss('shift-from') === 'home';
  if (!code && ss('shift-pass')) code = ss('shift-pass');
  let state = norm(null), version = 0, loaded = false, stash = null;
  let date = dayFrom(1), view = null, page = 'home', rvDraft = null;
  const openCards = new Set();

  function norm(doc) {
    const s = doc && typeof doc === 'object' ? doc : {};
    s.v = 1;
    s.people = Array.isArray(s.people) ? s.people : [];
    s.plans = s.plans && typeof s.plans === 'object' ? s.plans : {};
    s.settings = Object.assign({}, DEFAULTS, s.settings || {});
    s.settings.lunchOk = Object.assign({}, DEFAULTS.lunchOk, s.settings.lunchOk || {});
    s.settings.critical = Object.assign({}, DEFAULTS.critical, s.settings.critical || {});
    s.settings.count = s.settings.count || {};
    s.people.forEach((p) => { p.sk = p.sk || {}; p.adj = p.adj || {}; p.stats = p.stats || {}; });
    return s;
  }
  const S = () => state.settings;
  const person = (id) => state.people.find((x) => x.id === id);
  const nameOf = (id) => (person(id) || {}).name || '?';
  const level = (per, skill) => (per && per.sk[skill]) || 0;
  const rating = (per, skill) => { const l = level(per, skill); return l ? Math.round(clamp(BASE[l] + ((per.adj && per.adj[skill]) || 0), 1, 100)) : 0; };
  const critical = (skill) => !!S().critical[skill];
  const lunchOk = (skill) => KEY_SPOTS.indexOf(skill) < 0 && !!S().lunchOk[skill];
  const count = (k) => (S().count[k] != null ? S().count[k] : POS.find((x) => x[0] === k)[4]);
  const posOf = (key) => POS.find((x) => x[0] === key.split('#')[0]);

  /* ---------- server ---------- */
  async function call(method, body) {
    try {
      const r = await fetch('/api/shift/state', { method, cache: 'no-store', headers: Object.assign({ 'x-shift-code': code }, body ? { 'content-type': 'application/json' } : {}), body: body ? JSON.stringify(body) : undefined });
      let data = {};
      try { data = await r.json(); } catch (e) {}
      return { status: r.status, data };
    } catch (e) { return { status: 0, data: {} }; }
  }
  let saveTimer = null, pending = false, pushing = false;
  function cache() { try { localStorage.setItem(CACHE_KEY, JSON.stringify({ doc: state, version, pending })); } catch (e) {} }
  function save() {
    if (stash) return; // test shift: never saved
    state.updated = Date.now();
    const days = Object.keys(state.plans).sort();
    while (days.length > 150) delete state.plans[days.shift()];
    pending = true; cache();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(push, 600);
  }
  async function push() {
    if (!pending || stash || !loaded) return;
    if (pushing) { clearTimeout(saveTimer); saveTimer = setTimeout(push, 400); return; }
    pushing = true; pending = false;
    const r = await call('PUT', { doc: state, base: version });
    pushing = false;
    if (r.status === 200) { version = r.data.version; cache(); }
    else if (r.status === 409 && r.data.doc) { version = r.data.version; state = norm(r.data.doc); cache(); render(); say('It changed on another phone, so this shows the newest copy.'); }
    else if (r.status === 401 || r.status === 503) { pending = true; cache(); showLogin(r.data.error || 'Enter your code again.'); }
    else { pending = true; cache(); say('Not saved yet: no connection. It saves when you are back online.'); }
  }
  let sayTimer = null;
  const say = (t) => { // a small toast at the top that fades away
    const n = $('status');
    clearTimeout(sayTimer);
    if (!t) { n.classList.remove('on'); return; }
    n.textContent = t; n.classList.add('on');
    sayTimer = setTimeout(() => n.classList.remove('on'), 2800);
  };

  /* ---------- the plan for one day ---------- */
  const blank = () => ({ working: [], times: {}, lens: [], rounds: [], lunch: {}, lunchSet: {}, done: false });
  function fixPlan(p) { ['times', 'lunch', 'lunchSet'].forEach((k) => { p[k] = p[k] || {}; }); p.lens = p.lens || []; p.rounds = p.rounds || []; p.working = p.working || []; return p; }
  const plan = () => fixPlan(state.plans[date] || (state.plans[date] = blank()));
  const peek = () => fixPlan(state.plans[date] || blank());
  const modeOf = (p) => p.mode || S().mode;
  const crewOf = (p) => p.working.filter(person);
  function timeOf(p, id) {
    const t = p.times[id] || {}, per = person(id) || {};
    const h = t.h || per.hrs || 8, s = t.s != null ? t.s : p.start != null ? p.start : 360;
    return { s, h, e: s + h * 60 };
  }
  const here = (p, id, t) => { const x = timeOf(p, id); return x.s <= t && t < x.e; };
  function spans(p) {
    const crew = crewOf(p);
    if (!crew.length) return [];
    const t0 = Math.min(...crew.map((id) => timeOf(p, id).s)), t1 = Math.max(...crew.map((id) => timeOf(p, id).e));
    const out = [];
    let t = t0;
    while (t < t1) {
      let e = t + (p.lens[out.length] || S().rotate || 2) * 60;
      if (t1 - e < 60) e = t1;
      out.push({ s: t, e });
      t = e;
    }
    return out;
  }
  /* one slot per person needed; every spot gets its first person before any gets a second */
  function slots() {
    const out = [];
    POS.forEach((pos, i) => { for (let n = 0; n < count(pos[0]); n++) out.push({ key: n ? pos[0] + '#' + (n + 1) : pos[0], pos, n, rank: (5 - n) * 20 + POS.length - i }); });
    return out;
  }
  /* lunch: over 5 hours gets 30 minutes, starting 2 h after they come in at the earliest and before the 5th hour ends */
  function lunchWindow(p, id) {
    const T = timeOf(p, id), out = [];
    if (T.h <= 5) return out;
    for (let t = T.s + S().lunchEarliest; t <= Math.min(T.s + S().lunchLatest, T.e - 30); t += 30) out.push(t);
    return out;
  }
  const spanOf = (sps, t) => sps.findIndex((sp) => sp.s <= t && t < sp.e);

  /* ---------- the matcher: best total assignment (Hungarian algorithm) ---------- */
  function hungarian(cost) {
    const n = cost.length, m = cost[0].length, u = Array(n + 1).fill(0), v = Array(m + 1).fill(0), match = Array(m + 1).fill(0), way = Array(m + 1).fill(0);
    for (let i = 1; i <= n; i++) {
      match[0] = i;
      let j0 = 0;
      const min = Array(m + 1).fill(Infinity), used = Array(m + 1).fill(false);
      do {
        used[j0] = true;
        const i0 = match[j0];
        let delta = Infinity, j1 = 0;
        for (let j = 1; j <= m; j++) if (!used[j]) {
          const c = cost[i0 - 1][j - 1] - u[i0] - v[j];
          if (c < min[j]) { min[j] = c; way[j] = j0; }
          if (min[j] < delta) { delta = min[j]; j1 = j; }
        }
        for (let j = 0; j <= m; j++) if (used[j]) { u[match[j]] += delta; v[j] -= delta; } else min[j] -= delta;
        j0 = j1;
      } while (match[j0] !== 0);
      do { const j1 = way[j0]; match[j0] = match[j1]; j0 = j1; } while (j0);
    }
    const out = Array(n).fill(-1);
    for (let j = 1; j <= m; j++) if (match[j]) out[match[j] - 1] = j - 1;
    return out;
  }

  /* ---------- building one rotation ---------- */
  const emptyRound = () => ({ assign: {}, practice: {}, shadow: {}, locks: [] });
  function dayHistory(p, upto) {
    const prev = {}, done = {}, practiced = new Set();
    p.rounds.slice(0, upto).forEach((r, i) => {
      for (const k in r.assign) {
        const skill = posOf(k)[3], id = r.assign[k];
        (done[id] = done[id] || new Set()).add(skill);
        if (i === upto - 1) prev[id] = skill;
        if (r.practice[k] === id) practiced.add(id);
      }
    });
    return { prev, done, practiced };
  }
  function buildRound(p, i, lunch) {
    const sp = spans(p)[i], old = p.rounds[i] || emptyRound();
    const pool = crewOf(p).filter((id) => here(p, id, sp.s)), all = slots();
    const { prev, done, practiced } = dayHistory(p, i);
    const last = i ? p.rounds[i - 1] : null;
    const benched = new Set(last ? pool.filter((id) => here(p, id, sp.s - 30) && Object.values(last.assign).indexOf(id) < 0) : []);
    const lunchHere = new Set(lunch ? Object.keys(lunch).filter((id) => lunch[id] >= sp.s && lunch[id] < sp.e) : []);
    const locked = {};
    (old.locks || []).forEach((k) => { if (pool.indexOf(old.assign[k]) >= 0 && all.some((s) => s.key === k)) locked[k] = old.assign[k]; });
    const value = (id, slot) => {
      const per = person(id), skill = slot.pos[3], r = rating(per, skill);
      if (!r) return 0; // marked No: never there
      if (lunchHere.has(id) && !lunchOk(skill)) return 0; // lunch this rotation: on a shared spot first
      let v = 1e7 + slot.rank * 10000 + r * (critical(skill) ? 30 : 10);
      if (critical(skill) && r < S().minKey) v -= 8000; // a slow person only if nobody stronger is free
      if (prev[id] === skill) v -= 600; else if (done[id] && done[id].has(skill)) v -= 150;
      if (benched.has(id)) v += 300;
      return v + rnd();
    };
    const solve = (fixed) => {
      const out = Object.assign({}, fixed), taken = new Set(Object.values(fixed));
      const open = all.filter((s) => !fixed[s.key]), free = pool.filter((id) => !taken.has(id));
      if (!open.length || !free.length) return out;
      const cost = open.map((s) => free.map((id) => { const v = value(id, s); return v ? -v : 1e12; }).concat(Array(open.length).fill(0)));
      hungarian(cost).forEach((j, n) => { if (j >= 0 && j < free.length && cost[n][j] < 1e11) out[open[n].key] = free[j]; });
      return out;
    };
    const covered = (a) => Object.keys(a).sort().join();
    // Training: a few people take a spot they are still learning (never a key spot), only if no spot goes empty
    const want = modeOf(p) === 'training' ? S().learners : 0;
    const fixed = Object.assign({}, locked), practice = {};
    if (want) {
      const target = covered(solve(locked)), usedSkill = new Set(), cands = [];
      pool.forEach((id) => {
        if (practiced.has(id)) return;
        const per = person(id);
        all.forEach((s) => {
          const skill = s.pos[3], l = level(per, skill);
          if (!l || critical(skill) || lunchHere.has(id) && !lunchOk(skill)) return;
          if (!(l === 1 || rating(per, skill) < 60) || (done[id] && done[id].has(skill))) return;
          const n = (per.stats[skill] && per.stats[skill].n) || 0;
          cands.push({ id, s, score: -n * 3 + (l === 1 ? 20 : 0) + rnd() * 5 });
        });
      });
      cands.sort((a, b) => b.score - a.score);
      for (const c of cands) {
        if (Object.keys(practice).length >= want) break;
        const k = c.s.key;
        if (fixed[k] || usedSkill.has(c.s.pos[3]) || Object.values(fixed).indexOf(c.id) >= 0) continue;
        if (covered(solve(Object.assign({}, fixed, { [k]: c.id }))) !== target) continue;
        fixed[k] = c.id; practice[k] = c.id; usedSkill.add(c.s.pos[3]);
      }
    }
    const assign = solve(fixed);
    // Training: people left over learn next to someone strong (key spots included: watching is safe)
    const shadow = {};
    if (want) {
      const busy = new Set(Object.values(assign));
      pool.filter((id) => !busy.has(id)).forEach((id) => {
        const spot = all.filter((s) => assign[s.key] && !shadow[s.key] && level(person(id), s.pos[3]) < 2 && rating(person(assign[s.key]), s.pos[3]) >= 70)
          .map((s) => ({ s, score: (critical(s.pos[3]) ? 20 : 0) - ((person(id).stats[s.pos[3]] || {}).n || 0) * 2 - (done[id] && done[id].has(s.pos[3]) ? 50 : 0) + rnd() }))
          .sort((a, b) => b.score - a.score)[0];
        if (spot) shadow[spot.s.key] = id;
      });
    }
    return { assign, practice, shadow, locks: Object.keys(locked) };
  }

  /* ---------- the whole day: who holds each spot, hand-offs when people come and go, lunches ---------- */
  function timeline(p) {
    const crew = crewOf(p), sps = spans(p), all = slots(), T = {}, lunch = p.lunch || {};
    crew.forEach((id) => { T[id] = timeOf(p, id); });
    const segs = {};
    all.forEach((s) => { segs[s.key] = []; });
    const atLunch = (id, t) => lunch[id] != null && lunch[id] <= t && t < lunch[id] + 30;
    const lunchIn = (id, sp) => lunch[id] != null && lunch[id] >= sp.s && lunch[id] < sp.e;
    const byRank = all.slice().sort((a, b) => b.rank - a.rank);
    let now = {};
    sps.forEach((sp, r) => {
      for (let t = sp.s; t < sp.e; t += 30) {
        if (t === sp.s) {
          now = {};
          all.forEach((s) => { const own = p.rounds[r] && p.rounds[r].assign[s.key]; if (own && T[own] && here(p, own, t) && Object.values(now).indexOf(own) < 0) now[s.key] = own; });
        } else for (const k in now) if (!here(p, now[k], t)) delete now[k];
        const locks = (p.rounds[r] && p.rounds[r].locks) || [];
        byRank.forEach((s) => { // someone left or a spot is empty: the best free person takes it
          if (now[s.key]) return;
          const busy = new Set(Object.values(now));
          const ok = (id) => here(p, id, t) && level(person(id), s.pos[3]) && !atLunch(id, t) && !(lunchIn(id, sp) && !lunchOk(s.pos[3]));
          let next = crew.filter((id) => !busy.has(id) && ok(id)).sort((a, b) => rating(person(b), s.pos[3]) - rating(person(a), s.pos[3]) || T[b].e - T[a].e)[0];
          if (!next && t > sp.s) { // nobody free: an extra person moves over from a spot that matters less (an extra on BnB or Text)
            const from = byRank.slice().reverse().find((d) => d.rank < s.rank && now[d.key] && locks.indexOf(d.key) < 0 && ok(now[d.key]));
            if (from) { next = now[from.key]; delete now[from.key]; }
          }
          if (next) now[s.key] = next;
        });
        all.forEach((s) => {
          const list = segs[s.key], last = list[list.length - 1], id = now[s.key] || null;
          if (last && last.r === r && last.id === id && last.e === t) last.e = t + 30; else list.push({ id, s: t, e: t + 30, r });
        });
      }
    });
    const slotAt = (id, t) => all.find((s) => segs[s.key].some((g) => g.id === id && g.s <= t && t < g.e)) || null;
    const lunches = crew.filter((id) => lunch[id] != null).map((id) => ({ id, t: lunch[id], slot: slotAt(id, lunch[id]) }))
      .sort((a, b) => a.t - b.t || nameOf(a.id).localeCompare(nameOf(b.id)));
    return { T, spans: sps, slots: all, segs, lunches, slotAt };
  }

  /* lunch times: spread out, inside each person's window, where they are already on a shared spot if possible */
  function planLunches(p) {
    const tl = timeline(p), out = {}, load = {}, groupOut = {};
    const people = crewOf(p).map((id) => ({ id, w: lunchWindow(p, id) })).filter((x) => x.w.length)
      .sort((a, b) => a.w.length - b.w.length || a.w[a.w.length - 1] - b.w[b.w.length - 1]);
    const take = (id, t, g) => { out[id] = t; load[t] = (load[t] || 0) + 1; if (g) groupOut[t + '|' + g] = 1; };
    people.forEach(({ id, w }) => {
      const set = p.lunchSet[id];
      if (set != null && w.indexOf(set) >= 0) { const sl = tl.slotAt(id, set); take(id, set, sl && sl.pos[5]); return; }
      const mid = (w[0] + w[w.length - 1]) / 2;
      let best = null;
      w.forEach((t) => {
        const sl = tl.slotAt(id, t), g = sl ? sl.pos[5] : null;
        let score = (load[t] || 0) * 4 + Math.abs(t - mid) / 60 + rnd() * 0.2;
        if (sl && !lunchOk(sl.pos[3])) score += 6; // would have to move off a key spot
        if (g && S().onePerGroup && groupOut[t + '|' + g]) score += 10;
        if (!best || score < best.score) best = { t, g, score };
      });
      take(id, best.t, best.g);
    });
    return out;
  }
  function findClash(tl) {
    const seen = {};
    for (const b of tl.lunches) {
      if (!b.slot || !lunchOk(b.slot.pos[3])) continue;
      const k = b.t + '|' + b.slot.pos[5];
      if (seen[k]) return { x: b.id, t: b.t, g: b.slot.pos[5], other: seen[k] };
      seen[k] = b.id;
    }
    return null;
  }
  /* one person out per shared group at a time: move a lunch inside the rotation, or swap two people's spots */
  function fixLunchGroups(p) {
    if (!S().onePerGroup) return;
    for (let pass = 0; pass < 20; pass++) {
      const tl = timeline(p), c = findClash(tl);
      if (!c) return;
      const i = spanOf(tl.spans, c.t), sp = tl.spans[i];
      const groupOut = (t2) => tl.lunches.some((b) => b.id !== c.x && b.t === t2 && b.slot && b.slot.pos[5] === c.g);
      const alt = p.lunchSet[c.x] != null ? null : lunchWindow(p, c.x).filter((t2) => t2 !== c.t && t2 >= sp.s && t2 < sp.e && !groupOut(t2)).sort((a, b) => Math.abs(a - c.t) - Math.abs(b - c.t))[0];
      if (alt != null) { p.lunch[c.x] = alt; continue; }
      const r = p.rounds[i], kx = Object.keys(r.assign).find((k) => r.assign[k] === c.x);
      if (kx && r.locks.indexOf(kx) < 0) {
        const sx = posOf(kx), out = new Set(tl.lunches.filter((b) => b.t === c.t && b.slot).map((b) => b.slot.pos[5]));
        const ky = Object.keys(r.assign).find((k) => {
          const y = r.assign[k], sy = posOf(k);
          return y !== c.x && r.locks.indexOf(k) < 0 && lunchOk(sy[3]) && sy[5] !== c.g && !out.has(sy[5]) && level(person(c.x), sy[3]) && level(person(y), sx[3]) && p.lunch[y] !== c.t;
        });
        if (ky) { const y = r.assign[ky]; r.assign[ky] = c.x; r.assign[kx] = y; continue; }
      }
      return; // cannot fix it: it shows as a warning
    }
  }
  function fill(reshuffle) {
    const p = plan();
    if (!crewOf(p).length) return;
    if (reshuffle || !p.seed) p.seed = Math.floor(Math.random() * 1e9);
    const n = spans(p).length;
    rnd = mulberry(p.seed);
    p.lunch = {};
    for (let i = 0; i < n; i++) p.rounds[i] = buildRound(p, i, null); // a first draft
    p.rounds.length = n;
    p.lunch = planLunches(p); // lunches that fit the draft
    rnd = mulberry(p.seed + 1);
    for (let i = 0; i < n; i++) p.rounds[i] = buildRound(p, i, p.lunch); // and the real rotations, with the lunch rules
    fixLunchGroups(p);
    p.done = true;
    rnd = Math.random;
    save();
  }
  const refill = () => { const p = peek(); if (p.done && crewOf(p).length) fill(false); else if (p.done) { p.done = false; p.rounds = []; p.lunch = {}; } };

  /* what goes on the board for one rotation: one line per spot */
  function rows(p, tl, i, star) {
    const r = p.rounds[i] || emptyRound();
    return POS.filter((pos) => count(pos[0])).map((pos) => {
      const names = tl.slots.filter((s) => s.pos === pos).map((s) => {
        const parts = tl.segs[s.key].filter((g) => g.r === i);
        return parts.map((g, n) => (g.id ? nameOf(g.id) + (star && star.has(g.id) ? '*' : '') + (r.practice[s.key] === g.id && !n ? ' (learning)' : '') : 'OPEN') + (n ? ' at ' + hour(g.s) : '')).join(' → ');
      });
      return [pos, names.join(', ')];
    });
  }
  function lineup(p, tl, i) {
    const sp = tl.spans[i], r = p.rounds[i] || emptyRound();
    const busyAt = (id, t) => tl.slots.some((s) => tl.segs[s.key].some((g) => g.id === id && g.s <= t && t < g.e));
    const shadows = tl.slots.filter((s) => { const id = r.shadow[s.key]; return id && r.assign[s.key] && here(p, id, sp.s) && !busyAt(id, sp.s); }).map((s) => ({ slot: s, id: r.shadow[s.key], with: r.assign[s.key] }));
    const learning = new Set(shadows.map((x) => x.id));
    // float: here but not on a spot when they start this rotation (they may pick one up later, which the board shows)
    const floats = crewOf(p).filter((id) => { const T = tl.T[id]; return T.s < sp.e && T.e > sp.s && !learning.has(id) && !busyAt(id, Math.max(sp.s, T.s)); });
    return { shadows, floats };
  }
  const floatName = (tl, sp, id, starred) => nameOf(id) + (starred && starred.has(id) ? '*' : '') + (tl.T[id].s > sp.s ? ' (in at ' + hour(tl.T[id].s) + ')' : '');
  function problems(p, tl, i) {
    const out = [], sp = tl.spans[i];
    const open = tl.slots.filter((s) => tl.segs[s.key].some((g) => g.r === i && !g.id));
    const names = (list) => [...new Set(list.map((s) => s.pos[1]))].join(', ');
    if (open.some((s) => !s.n)) out.push('Nobody on ' + names(open.filter((s) => !s.n)) + ' for part of this rotation: nobody trained is free then.');
    if (open.some((s) => s.n)) out.push({ note: 'Fewer people than spots for part of this rotation, so ' + names(open.filter((s) => s.n)) + ' ' + (new Set(open.filter((s) => s.n).map((s) => s.pos[0])).size > 1 ? 'are' : 'is') + ' one or more short.' });
    tl.slots.forEach((s) => {
      if (!critical(s.pos[3])) return;
      tl.segs[s.key].filter((g) => g.r === i && g.id).forEach((g) => { if (rating(person(g.id), s.pos[3]) < S().minKey) out.push(nameOf(g.id) + ' is on ' + s.pos[1] + ' but is not strong there yet: nobody stronger is free.'); });
    });
    tl.lunches.filter((b) => b.t >= sp.s && b.t < sp.e).forEach((b) => {
      if (b.slot && !lunchOk(b.slot.pos[3])) out.push(nameOf(b.id) + ' has lunch at ' + hour(b.t) + ' but is on ' + b.slot.pos[1] + '. Move them to a shared spot or change the lunch.');
    });
    if (S().onePerGroup) {
      const seen = {};
      tl.lunches.filter((b) => b.t >= sp.s && b.t < sp.e && b.slot && lunchOk(b.slot.pos[3])).forEach((b) => {
        const k = b.t + '|' + b.slot.pos[5];
        if (seen[k]) out.push(nameOf(seen[k]) + ' and ' + nameOf(b.id) + ' are both out from ' + GROUP_NAME[b.slot.pos[5]] + ' at ' + hour(b.t) + '.');
        seen[k] = b.id;
      });
    }
    return out;
  }

  /* ---------- after the shift: a few questions; scores change a little, quietly ---------- */
  function countPlan(d) {
    const p = state.plans[d];
    if (!p || p.counted || !p.done || !crewOf(fixPlan(p)).length) return false;
    const tl = timeline(p);
    tl.slots.forEach((s) => tl.segs[s.key].forEach((g) => {
      const per = g.id && person(g.id);
      if (!per) return;
      const st = per.stats[s.pos[3]] || (per.stats[s.pos[3]] = { n: 0 });
      st.n = Math.round((st.n + (g.e - g.s) / 120) * 10) / 10; // in rotations of 2 hours
      if (!st.last || st.last < d) st.last = d;
      if (p.rounds[g.r] && p.rounds[g.r].practice[s.key] === g.id) st.learn = (st.learn || 0) + 1;
    }));
    p.counted = true;
    return true;
  }
  function applyReview(d, rv) {
    const p = fixPlan(state.plans[d]), tl = timeline(p);
    const slow = new Set(), allDay = !rv.when.length || rv.when.indexOf('all') >= 0;
    rv.slow.forEach((name) => { const g = REVIEW_SPOTS.find((x) => x[0] === name); if (g) g[1].forEach((k) => slow.add(k)); });
    const base = { smooth: 1.5, okay: 0.5, rough: 0 }[rv.overall] || 0;
    tl.slots.forEach((s) => tl.segs[s.key].forEach((g) => {
      const per = g.id && person(g.id);
      if (!per) return;
      const skill = s.pos[3], w = (g.e - g.s) / 120;
      const isSlow = slow.has(skill) && (allDay || rv.when.indexOf(g.r) >= 0);
      let change = isSlow ? -(critical(skill) ? 3 : 2) * w : base * w;
      if (!isSlow && p.rounds[g.r] && p.rounds[g.r].practice[s.key] === g.id) change += w; // learning and it went fine
      per.adj[skill] = Math.round(clamp((per.adj[skill] || 0) + change, -30, 15) * 10) / 10;
    }));
    p.review = { overall: rv.overall, slow: rv.slow, when: rv.when, short: rv.short, at: Date.now() };
    countPlan(d);
  }
  function reviewDue() {
    const now = new Date(), mins = now.getHours() * 60 + now.getMinutes(), t = dayFrom(0);
    const days = Object.keys(state.plans).filter((d) => d <= t && d >= dayFrom(-4)).sort().reverse();
    for (const d of days) {
      const p = fixPlan(state.plans[d]);
      if (!p.done || p.review || p.reviewSkipped || !crewOf(p).length) continue;
      if (d === t) { const sps = spans(p); if (!sps.length || mins < sps[sps.length - 1].e - 30) continue; }
      return d;
    }
    return null;
  }

  /* ---------- profiles ---------- */
  function profile(per) {
    const rated = SKILLS.filter(([k]) => level(per, k)).map(([k, n]) => ({ k, n, r: rating(per, k), st: per.stats[k] || {} }));
    const best = rated.filter((x) => x.r >= 70).sort((a, b) => b.r - a.r);
    let tag = 'Learning';
    if (best.length) {
      if (rated.filter((x) => x.r >= 70).length >= 7) tag = 'All-rounder';
      else tag = GROUPS.map(([n, ks]) => [n, ks.reduce((t, k) => t + rating(per, k), 0) / ks.length]).sort((a, b) => b[1] - a[1])[0][0];
    }
    return { tag, rated, best, weak: rated.filter((x) => x.r < 55), usual: best.length ? 'Best at: ' + best.slice(0, 3).map((x) => x.n).join(', ') : 'No strong spot yet' };
  }

  /* ---------- test shift: made-up people, nothing saved ---------- */
  function startTest() {
    if (!stash) stash = { state, date, view };
    const names = 'Ava Ben Cam Dani Eli Finn Gia Hugo Ivy Jax Kira Luca Mila Nico Opal Paz Quinn Remy Sage Tess Uma Vic Wes Zoe'.split(' ');
    const r = mulberry(7);
    state = norm({ settings: JSON.parse(JSON.stringify(stash.state.settings)), plans: {}, people: names.map((name, i) => {
      const sk = {}, home = GROUPS[i % 5][1], second = GROUPS[(i * 2 + 1) % 5][1], rookie = i > 20;
      SKILLS.forEach(([k]) => {
        sk[k] = rookie ? (r() < 0.4 ? 1 : 0) : home.indexOf(k) >= 0 ? 3 : second.indexOf(k) >= 0 ? 2 : ['bnb', 'text'].indexOf(k) >= 0 ? 1 + Math.floor(r() * 3) : Math.floor(r() * 3);
      });
      return { id: 'test' + i, name, sk, adj: {}, stats: {} };
    }) });
    date = dayFrom(1); view = null;
    const p = plan();
    p.working = state.people.map((x) => x.id); p.start = 360;
    p.working.forEach((id, i) => { p.times[id] = i % 6 === 5 ? { s: 480, h: 6 } : i % 6 === 4 ? { s: 420, h: 7 } : { s: 360, h: [8, 8, 8, 7, 8, 8, 6, 8, 5, 4][i % 10] }; });
    fill(true);
    go('board');
  }
  function endTest() {
    if (!stash) return;
    state = stash.state; date = stash.date; view = stash.view; stash = null; rvDraft = null;
    stack.length = 0;
    navTo(() => { page = 'home'; showPage(); }, 'back');
  }

  /* ---------- board pictures (no scores, ever) ---------- */
  const INK = '#b0246b', DARK = '#1d2433', GREY = '#6b7283';
  function canvasFor(drawFn) {
    const c = document.createElement('canvas'), g = c.getContext('2d');
    c.width = 1080; c.height = 10;
    const h = drawFn(g, true); // measure, then draw
    const k = Math.min(1, Math.sqrt(15e6 / (1080 * h))); // iPhones refuse canvases over ~16.7 million pixels
    c.width = Math.floor(1080 * k); c.height = Math.ceil(h * k);
    g.setTransform(k, 0, 0, k, 0, 0);
    drawFn(g, false);
    return c;
  }
  const font = (g, s, w) => { g.font = (w || 700) + ' ' + s + 'px -apple-system, system-ui, sans-serif'; };
  function wrap(g, text, width) {
    const out = [];
    let cur = '';
    String(text).split(' ').forEach((word) => { const next = cur ? cur + ' ' + word : word; if (cur && g.measureText(next).width > width) { out.push(cur); cur = word; } else cur = next; });
    if (cur) out.push(cur);
    return out;
  }
  function drawBoard(p, tl, list) {
    return canvasFor((g, dry) => {
      const W = 1080;
      if (!dry) { g.fillStyle = '#fbfaf7'; g.fillRect(0, 0, W, 1e5); }
      let y = 0;
      g.textAlign = 'center';
      if (!dry) { g.fillStyle = GREY; font(g, 34, 500); g.fillText((stash ? 'TEST · ' : '') + longDate(date), W / 2, 62); }
      y = 80;
      list.forEach((i, n) => {
        const sp = tl.spans[i], { shadows, floats } = lineup(p, tl, i);
        const lunches = tl.lunches.filter((b) => b.t >= sp.s && b.t < sp.e);
        const starred = new Set(lunches.map((b) => b.id));
        if (n) { y += 30; if (!dry) { g.fillStyle = '#e2ddd0'; g.fillRect(50, y, W - 100, 4); } y += 20; }
        g.textAlign = 'center';
        y += 100;
        if (!dry) { g.fillStyle = INK; font(g, 92, 800); g.fillText(range(sp), W / 2, y); }
        y += 40;
        g.textAlign = 'left';
        rows(p, tl, i, starred).forEach(([pos, names]) => {
          font(g, 46, 700);
          const lines = wrap(g, names, 760);
          if (!dry) {
            g.fillStyle = INK; font(g, 46, 800); g.fillText(pos[1] + ':', 50, y + 44, 212);
            g.fillStyle = names === 'OPEN' ? '#b23a1e' : DARK; font(g, 46, 700); lines.forEach((line, k) => g.fillText(line, 270, y + 44 + k * 56, 760));
          }
          y += lines.length * 56 + 18;
        });
        if (lunches.length) {
          y += 64;
          if (!dry) { g.fillStyle = INK; font(g, 56, 800); g.fillText('Lunch', 50, y); g.fillRect(50, y + 14, 180, 6); }
          y += 34;
          lunches.forEach((b) => { y += 52; if (!dry) { g.fillStyle = DARK; font(g, 40, 800); g.fillText('*' + nameOf(b.id) + ' @ ' + hour(b.t), 50, y, 980); } });
        }
        const extra = [];
        font(g, 36, 500);
        if (floats.length) extra.push(...wrap(g, 'Float: ' + floats.map((id) => floatName(tl, sp, id, starred)).join(', '), 980));
        shadows.forEach((x) => extra.push(nameOf(x.id) + ' learning ' + x.slot.pos[1] + ' with ' + nameOf(x.with)));
        if (extra.length) { y += 30; extra.forEach((line) => { y += 48; if (!dry) { g.fillStyle = DARK; font(g, 36, 500); g.fillText(line, 50, y, 980); } }); }
        y += 20;
      });
      return y + 40;
    });
  }
  /* what each person needs to hear when they walk in */
  function dayOf(p, tl, id) {
    const T = tl.T[id], steps = [];
    tl.spans.forEach((sp, i) => {
      if (T.e <= sp.s || T.s >= sp.e) return;
      const r = p.rounds[i] || emptyRound();
      const mine = tl.slots.flatMap((s) => tl.segs[s.key].filter((g) => g.r === i && g.id === id).map((g) => ({ t: g.s, what: s.pos[1] }))).sort((a, b) => a.t - b.t);
      if (!mine.length) {
        const k = Object.keys(r.shadow).find((q) => r.shadow[q] === id && r.assign[q]);
        mine.push({ t: Math.max(sp.s, T.s), what: k ? 'learn ' + posOf(k)[1] : 'float' });
      } else if (mine[0].t > Math.max(sp.s, T.s)) mine.unshift({ t: Math.max(sp.s, T.s), what: 'float' });
      mine.forEach((m) => { if (!steps.length || steps[steps.length - 1].what !== m.what) steps.push(m); });
    });
    const lunch = tl.lunches.find((b) => b.id === id);
    return { T, first: steps.length ? steps[0].what : 'float', then: steps.slice(1).map((m) => hour(m.t) + ': ' + m.what), lunch };
  }
  function drawArrivals(p, tl) {
    const days = crewOf(p).map((id) => Object.assign({ id }, dayOf(p, tl, id))).sort((a, b) => a.T.s - b.T.s || nameOf(a.id).localeCompare(nameOf(b.id)));
    const times = [...new Set(days.map((d) => d.T.s))];
    return canvasFor((g, dry) => {
      const W = 1080;
      if (!dry) {
        g.fillStyle = '#fbfaf7'; g.fillRect(0, 0, W, 1e5);
        g.textAlign = 'center'; g.fillStyle = INK; font(g, 72, 800); g.fillText('Who goes where', W / 2, 110);
        g.fillStyle = GREY; font(g, 34, 500); g.fillText((stash ? 'TEST · ' : '') + longDate(date), W / 2, 165);
      }
      g.textAlign = 'left';
      let y = 190;
      times.forEach((t) => {
        y += 90;
        if (!dry) { g.fillStyle = INK; font(g, 48, 800); g.fillText('In at ' + clock(t), 50, y - 18); g.fillRect(50, y, 980, 5); }
        days.filter((d) => d.T.s === t).forEach((d) => {
          y += 58;
          if (!dry) { g.fillStyle = DARK; font(g, 46, 800); g.fillText(nameOf(d.id), 50, y, 430); g.fillStyle = INK; g.fillText(d.first, 500, y, 530); }
          font(g, 32, 500);
          const parts = d.then.concat(d.lunch ? ['lunch ' + hour(d.lunch.t)] : [], ['out at ' + hour(d.T.e)]);
          const lines = [];
          let cur = '';
          parts.forEach((part) => { const next = cur ? cur + '  ·  ' + part : part; if (cur && g.measureText(next).width > 980) { lines.push(cur); cur = part; } else cur = next; });
          if (cur) lines.push(cur);
          lines.forEach((line) => { y += 40; if (!dry) { g.fillStyle = GREY; font(g, 32, 500); g.fillText(line, 50, y, 980); } });
          y += 8;
        });
      });
      return y + 40;
    });
  }
  async function savePicture(c, name, btn) {
    const blob = await new Promise((res) => c.toBlob(res, 'image/png'));
    if (!blob) { btn.textContent = 'Could not make the picture'; return; }
    const file = new File([blob], name, { type: 'image/png' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file] }); btn.textContent = 'Saved · save again'; return; }
      catch (e) { if (e && e.name === 'AbortError') return; }
    }
    const a = el('a', { href: URL.createObjectURL(blob), download: name });
    document.body.appendChild(a); a.click(); a.remove();
    btn.textContent = 'Downloaded · or press and hold the picture';
  }
  function showPictures() {
    const p = peek();
    if (!p.done || !crewOf(p).length) return;
    const tl = timeline(p), all = tl.spans.map((x, i) => i);
    const pics = [['Whole day', drawBoard(p, tl, all)], ...tl.spans.map((sp, i) => [range(sp), drawBoard(p, tl, [i])]), ['Who goes where (by person)', drawArrivals(p, tl)]];
    $('picsList').replaceChildren(...pics.map(([label, c], n) => {
      const img = el('img', { src: c.toDataURL('image/png'), alt: 'Board, ' + label });
      const b = el('button', { className: 'primary', type: 'button', textContent: 'Save ' + (n ? label : 'whole day') + ' picture' });
      b.onclick = () => savePicture(c, (stash ? 'test-' : '') + 'board-' + date + '-' + (n ? label.replace(/[^0-9a-z]+/gi, '-') : 'day') + '.png', b);
      return el('div', { className: 'pic' }, el('p', { textContent: label }), img, b);
    }));
    $('pics').hidden = false; $('pics').scrollTop = 0;
  }

  /* ---------- screens ---------- */
  const ICO = {
    cal: '<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M4 10h16M9 3v4M15 3v4"/>',
    board: '<rect x="5" y="4" width="14" height="17" rx="2.5"/><path d="M9 3.5h6v2H9zM8.5 10h7M8.5 13.5h7M8.5 17h4"/>',
    team: '<circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0"/><circle cx="17" cy="9.5" r="2.6"/><path d="M15.8 14.3A4.6 4.6 0 0 1 21 18.5"/>',
    chat: '<path d="M5 5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-7l-5 4v-4H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z"/><path d="M8.5 11l2.2 2.2L15.5 8.5"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    image: '<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><circle cx="9" cy="10" r="1.6"/><path d="M20.5 16l-5-5-8 8"/>',
    star: '<path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/>',
    cup: '<path d="M5 9h11v5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5z"/><path d="M16 10h1.5a2.5 2.5 0 0 1 0 5H16"/><path d="M8 3.5v2.5M11.5 3.5v2.5"/>',
    spark: '<path d="M12 3.5l1.9 5.1 5.1 1.9-5.1 1.9L12 17.5l-1.9-5.1L5 10.5l5.1-1.9z"/><path d="M18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8"/>',
    chev: '<path d="M9 5l7 7-7 7"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  };
  const svg = (k) => '<svg viewBox="0 0 24 24">' + ICO[k] + '</svg>';
  function icon(k, cls) { const n = el('span', { className: cls || 'lv-ic' }); n.innerHTML = svg(k); return n; }
  const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
  const shortDate = (d) => new Date(d + 'T12:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  const dayWord = (d) => (d === dayFrom(0) ? 'Today' : d === dayFrom(1) ? 'Tomorrow' : d === dayFrom(-1) ? 'Yesterday' : shortDate(d));
  const madeFor = (d) => { const p = state.plans[d]; return !!(p && p.done && crewOf(fixPlan(p)).length); };

  /* pages: like the HOME app, forward pushes in from the right and back pops */
  const PAGES = { home: 'v-home', shift: 'v-shift', board: 'v-board', team: 'v-team', after: 'v-after', settings: 'v-settings' };
  const stack = [];
  function navTo(change, dir) {
    const root = document.documentElement, done = () => root.removeAttribute('data-nav');
    if (document.hidden || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) { change(); return; }
    root.setAttribute('data-nav', dir);
    if (document.startViewTransition) { const t = document.startViewTransition(change); t.finished.then(done, done); return; }
    change();
    const v = document.querySelector('.view.active');
    if (!v) { done(); return; }
    v.classList.remove('nav-in'); void v.offsetWidth; v.classList.add('nav-in');
    setTimeout(() => { v.classList.remove('nav-in'); done(); }, 420);
  }
  function showPage() {
    Object.entries(PAGES).forEach(([k, id]) => $(id).classList.toggle('active', k === page));
    window.scrollTo(0, 0);
    render();
  }
  function go(to) { if (to === page) { render(); return; } stack.push(page); navTo(() => { page = to; showPage(); }, 'fwd'); }
  function back() { const to = stack.pop() || 'home'; navTo(() => { page = to; showPage(); }, 'back'); }

  function chip(text, on, fn, cls) { const b = el('button', { className: 'chip' + (cls ? ' ' + cls : ''), type: 'button', textContent: text }); b.setAttribute('aria-pressed', String(!!on)); b.onclick = fn; return b; }
  function toggle(list, v) { const i = list.indexOf(v); if (i < 0) list.push(v); else list.splice(i, 1); }
  function timeSelect(value, label, fn) {
    const s = el('select');
    s.setAttribute('aria-label', label);
    for (let m = 240; m <= 1260; m += 30) s.append(el('option', { value: m, textContent: clock(m) }));
    s.value = String(value); s.onchange = () => fn(Number(s.value));
    return s;
  }
  function hoursSelect(value, label, fn) {
    const s = el('select');
    s.setAttribute('aria-label', label);
    [4, 5, 6, 7, 8].forEach((n) => s.append(el('option', { value: n, textContent: n + ' h' })));
    s.value = String(value); s.onchange = () => fn(Number(s.value));
    return s;
  }
  const changed = () => { refill(); save(); renderShift(); };

  /* ---------- home: four big cards, a wide card for right now, a small strip ---------- */
  function greeting() { const h = new Date().getHours(); return h >= 5 && h < 12 ? 'Good morning' : h >= 12 && h < 17 ? 'Good afternoon' : 'Good evening'; }
  function homeCard(o) {
    const c = el('div', { className: 'mn-card' });
    const hit = el('button', { className: 'mn-hit', type: 'button' });
    hit.setAttribute('aria-label', o.title + ', ' + o.sub + ', ' + o.pill);
    hit.onclick = o.onTap;
    const sub = el('small', { textContent: o.sub });
    if (o.dot) { const d = el('i', { className: 'mn-dot' }); d.style.setProperty('--dc', o.dot); sub.prepend(d); }
    const pill = el('div', { className: 'mn-pill' + (o.hot ? ' hot' : '') });
    pill.innerHTML = svg(o.pillIcon);
    pill.append(el('span', { textContent: o.pill }));
    c.append(hit, el('div', { className: 'mn-ctop' }, icon(o.icon), icon('chev', 'mn-chev')), el('div', { className: 'mn-ct' }, el('b', { textContent: o.title }), sub), pill);
    return c;
  }
  function boardDay() { // today while today's board is still running, else tomorrow
    const t = dayFrom(0);
    if (madeFor(t)) { const sps = spans(fixPlan(state.plans[t])); if (sps.length && nowMin() < sps[sps.length - 1].e) return t; }
    return dayFrom(1);
  }
  function nowCard() {
    const c = el('div', { className: 'mn-card mn-wide' }), hit = el('button', { className: 'mn-hit', type: 'button' });
    let title = '', sub = '', live = false, stats = [], day = null;
    const t = dayFrom(0), m = nowMin();
    const summary = (p, tl) => [['Working', String(crewOf(p).length)], ['Rotations', String(tl.spans.length)], ['Lunches', String(tl.lunches.length)]];
    if (madeFor(t)) {
      const p = fixPlan(state.plans[t]), tl = timeline(p), sps = tl.spans, i = sps.findIndex((sp) => sp.s <= m && m < sp.e);
      if (i >= 0) {
        const next = tl.lunches.find((b) => b.t + 30 > m), working = crewOf(p).filter((id) => here(p, id, m)).length;
        title = 'Now · ' + range(sps[i]); sub = 'This rotation ends at ' + clock(sps[i].e); live = true; day = t;
        stats = [[next && next.t <= m ? 'Lunch now' : 'Next lunch', next ? nameOf(next.id) + ' ' + hour(next.t) : 'None left'], ['Up next', sps[i + 1] ? range(sps[i + 1]) : 'Last one'], ['Here now', String(working)]];
      } else if (sps.length && m < sps[0].s) { title = 'Today'; sub = 'First in at ' + clock(sps[0].s); stats = summary(p, tl); day = t; }
    }
    if (!title) {
      const tm = dayFrom(1);
      if (madeFor(tm)) { const p = fixPlan(state.plans[tm]), tl = timeline(p); title = 'Tomorrow'; sub = 'First in at ' + clock(tl.spans[0].s); stats = summary(p, tl); day = tm; }
      else { title = 'No board yet'; sub = 'Tap Tomorrow to pick who works'; }
    }
    hit.setAttribute('aria-label', title + ', ' + sub);
    hit.onclick = () => { if (day) { date = day; view = null; go('board'); } else { date = dayFrom(1); view = null; go('shift'); } };
    const top = el('div', { className: 'wxc-top' }, icon('cup'), el('div', { className: 'mn-ct' }, el('b', { textContent: title }), el('small', { textContent: sub })));
    top.append(live ? el('span', { className: 'now-badge', textContent: 'LIVE' }) : icon('chev', 'mn-chev'));
    c.append(hit, top);
    if (stats.length) c.append(el('div', { className: 'wxc-grid' }, ...stats.map(([a, b]) => el('div', { className: 'wxc-s' }, el('small', { textContent: a }), el('b', { textContent: b })))));
    return c;
  }
  function tile(ic, label, value, fn) {
    const b = el('button', { className: 'sk-tile', type: 'button' });
    const h = el('span', { className: 'sk-h' }); h.innerHTML = svg(ic); h.append(label);
    b.append(h, el('span', { className: 'sk-v', textContent: value }));
    b.onclick = fn;
    return b;
  }
  function renderHome() {
    $('hi').textContent = greeting() + (S().lead ? ', ' + S().lead : '');
    $('today').textContent = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
    const tm = dayFrom(1), pt = fixPlan(state.plans[tm] || blank()), nT = crewOf(pt).length;
    const bd = boardDay(), made = madeFor(bd);
    const due = reviewDue(), last = Object.keys(state.plans).filter((d) => state.plans[d].review).sort().pop();
    const g = $('homeGrid');
    g.replaceChildren(
      homeCard({ icon: 'cal', title: 'Tomorrow', sub: shortDate(tm) + (nT ? ' · ' + nT + ' working' : ''), pillIcon: madeFor(tm) ? 'check' : 'plus',
        pill: madeFor(tm) ? 'Board ready' : nT ? 'Make the board' : 'Pick who works', onTap: () => { date = tm; view = null; go('shift'); } }),
      homeCard({ icon: 'board', title: 'Board', sub: made ? dayWord(bd) + ' · ' + spans(fixPlan(state.plans[bd])).length + ' rotations' : 'No board yet', pillIcon: 'image',
        pill: made ? 'Save pictures' : 'Not made yet', onTap: () => { date = bd; view = null; go('board'); } }),
      homeCard({ icon: 'team', title: 'Team', sub: 'Strengths & scores', pillIcon: 'star', pill: state.people.length ? state.people.length + ' people' : 'Add people', onTap: () => go('team') }),
      homeCard({ icon: 'chat', title: 'After shift', sub: due ? 'How did ' + (due === dayFrom(0) ? 'today' : dayWord(due).toLowerCase()) + ' go?' : last ? 'Last: ' + state.plans[last].review.overall.replace(/^./, (x) => x.toUpperCase()) + ' · ' + dayWord(last) : 'Questions after a shift',
        dot: due ? '#ff9f0a' : null, hot: !!due, pillIcon: due ? 'chat' : 'check', pill: due ? 'A few quick taps' : 'All caught up', onTap: () => go('after') }),
      nowCard(),
      el('div', { className: 'mn-sky' },
        tile('spark', 'Test shift', stash ? 'Exit test' : 'Try a made-up day', () => (stash ? endTest() : startTest())),
        tile('gear', 'Settings', 'Spots & lunch rules', () => go('settings'))));
  }

  /* ---------- shift setup: who works and when ---------- */
  function renderDays(id) {
    const mk = (d, label) => { const b = el('button', { type: 'button' }, label, el('small', { textContent: shortDate(d) })); b.setAttribute('aria-pressed', String(date === d)); b.onclick = () => { date = d; view = null; renderShift(); }; return b; };
    const box = $(id);
    box.replaceChildren(mk(dayFrom(0), 'Today'), mk(dayFrom(1), 'Tomorrow'));
    if (date !== dayFrom(0) && date !== dayFrom(1)) box.append(el('p', { className: 'note', textContent: 'Showing ' + longDate(date) + '. Pick Today or Tomorrow to go back.' }));
  }
  function renderWorking(p) {
    const box = $('working');
    if (!state.people.length) {
      const b = el('button', { className: 'primary', type: 'button', textContent: 'Add your people' });
      b.onclick = () => go('team');
      box.replaceChildren(el('div', { className: 'au-box' }, el('p', { className: 'note', textContent: 'Nobody on the team yet. Add them first, or try a test shift from the home screen.' }), b));
      return;
    }
    const people = state.people.slice().sort((a, b) => a.name.localeCompare(b.name));
    const chips = el('div', { className: 'chips' }, ...people.map((x) => chip(x.name, p.working.indexOf(x.id) >= 0, () => { toggle(plan().working, x.id); changed(); })));
    const every = crewOf(p).length === state.people.length;
    chips.append(chip(every ? 'Clear all' : 'Everyone', false, () => { const q = plan(); q.working = every ? [] : state.people.map((x) => x.id); changed(); }, 'small ghosty'));
    const n = crewOf(p).length, need = slots().length;
    box.replaceChildren(el('div', { className: 'au-box' }, chips, el('p', { className: 'count' }, el('b', { textContent: n + ' working' }), ' · ' + need + ' spots to fill' + (n && n < need ? ' (some will be open when nobody is free)' : ''))));
  }
  function renderTimes(p) {
    const box = $('times');
    const crew = crewOf(p).map(person).sort((a, b) => timeOf(p, a.id).s - timeOf(p, b.id).s || a.name.localeCompare(b.name));
    if (!crew.length) { box.replaceChildren(el('p', { className: 'note', textContent: 'Pick who is working first.' })); return; }
    let allS = p.start != null ? p.start : 360, allH = 8;
    const setAll = el('div', { className: 'setall' }, 'Everyone',
      timeSelect(allS, 'Everyone starts', (v) => { allS = v; }), hoursSelect(allH, 'Everyone works', (v) => { allH = v; }));
    const apply = el('button', { type: 'button', textContent: 'Set all' });
    apply.onclick = () => { const q = plan(); q.start = allS; crewOf(q).forEach((id) => { q.times[id] = { s: allS, h: allH }; }); changed(); };
    setAll.append(apply);
    const list = el('div', { className: 'au-box' }, ...crew.map((x) => {
      const t = timeOf(p, x.id);
      const name = el('span', { textContent: x.name }, el('small', { textContent: 'until ' + clock(t.e) + (t.h > 5 ? '' : ' · no lunch') }));
      return el('div', { className: 'trow' }, name,
        timeSelect(t.s, x.name + ' comes in', (v) => { const q = plan(); q.times[x.id] = Object.assign({}, q.times[x.id], { s: v, h: timeOf(q, x.id).h }); changed(); }),
        hoursSelect(t.h, x.name + ' hours', (v) => { const q = plan(); x.hrs = v; q.times[x.id] = Object.assign({}, q.times[x.id], { s: timeOf(q, x.id).s, h: v }); changed(); }));
    }));
    box.replaceChildren(setAll, list);
  }
  function renderMode(p) {
    const box = $('mode'), m = modeOf(p);
    box.replaceChildren(...[['safe', 'Safe'], ['training', 'Training']].map(([k, label]) => {
      const b = el('button', { type: 'button', textContent: label });
      b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(m === k));
      b.onclick = () => { const q = plan(); q.mode = k; S().mode = k; changed(); };
      return b;
    }));
    $('modeNote').textContent = m === 'training'
      ? 'Up to ' + S().learners + ' people try a spot they are still learning each rotation (never shots, milk or 3rd), and it says who is learning.'
      : 'Everyone goes where they are best. Nobody is learning today.';
    $('make').textContent = p.done && crewOf(p).length ? 'Open the board' : 'Make the board';
    $('make').disabled = !crewOf(p).length;
  }
  function renderSetup() {
    const p = peek();
    $('shiftTitle').textContent = date === dayFrom(0) ? "Today's shift" : date === dayFrom(1) ? "Tomorrow's shift" : 'Shift';
    $('shiftSub').textContent = longDate(date);
    renderDays('days'); renderWorking(p); renderTimes(p); renderMode(p);
  }

  /* ---------- the board ---------- */
  function nowIndex(sps) {
    if (date !== dayFrom(0)) return 0;
    const m = nowMin();
    return Math.max(0, sps.findIndex((sp) => m < sp.e));
  }
  function renderResult(p) {
    const box = $('result');
    box.replaceChildren();
    if (!p.done || !crewOf(p).length || !spans(p).length) {
      const b = el('button', { className: 'primary', type: 'button', textContent: crewOf(p).length ? 'Make the board' : 'Pick who works' });
      b.onclick = () => go('shift');
      box.append(el('div', { className: 'au-box empty' }, el('b', { textContent: 'No board for ' + dayWord(date).toLowerCase() + ' yet' }), el('p', { className: 'note', textContent: 'Pick who is working and when they come in, then make the board.' }), b));
      return;
    }
    const tl = timeline(p), n = tl.spans.length;
    const i = Math.min(view != null ? view : nowIndex(tl.spans), n - 1), sp = tl.spans[i], r = p.rounds[i] || emptyRound();
    const pics = el('button', { className: 'primary', type: 'button', textContent: 'Save the board picture' });
    pics.onclick = showPictures;
    const tabs = el('div', { className: 'rtabs' }, ...tl.spans.map((x, k) => chip(range(x), k === i, () => { view = k; renderShift(); })));
    box.append(pics, tabs, el('div', { className: 'rhead' }, el('b', { textContent: range(sp) }), el('span', { textContent: clock(sp.s) + ' to ' + clock(sp.e) })));
    problems(p, tl, i).forEach((t) => box.append(t.note ? el('p', { className: 'note', textContent: t.note }) : el('div', { className: 'alert', textContent: t })));
    const spots = el('div', { className: 'au-box' });
    const pool = crewOf(p).filter((id) => here(p, id, sp.s));
    tl.slots.slice().sort((a, b) => POS.indexOf(a.pos) - POS.indexOf(b.pos) || a.n - b.n).forEach((slot) => {
      const k = slot.key, pos = slot.pos, first = tl.segs[k].find((g) => g.r === i && g.s === sp.s), cur = (first && first.id) || '';
      const s = el('select');
      s.setAttribute('aria-label', pos[2] + (count(pos[0]) > 1 ? ' ' + (slot.n + 1) : ''));
      s.append(el('option', { value: '', textContent: cur ? '— let the board pick —' : '— open —' }));
      pool.map(person).sort((a, b) => rating(b, pos[3]) - rating(a, pos[3])).forEach((x) => s.append(el('option', { value: x.id, textContent: x.name + ' · ' + LEVEL[level(x, pos[3])] })));
      s.value = cur;
      s.className = cur ? 'l' + level(person(cur), pos[3]) : 'open';
      s.onchange = () => { // a manual change: swap if they were somewhere else, and keep it when the board is made again
        const id = s.value, x = plan().rounds[i];
        const from = Object.keys(x.assign).find((o) => o !== k && x.assign[o] === id);
        if (id && from) {
          const other = person(x.assign[k]);
          if (other && level(other, posOf(from)[3])) x.assign[from] = other.id; else delete x.assign[from];
          x.locks = x.locks.filter((l) => l !== from);
        }
        x.locks = x.locks.filter((l) => l !== k);
        for (const q in x.shadow) if (x.shadow[q] === id) delete x.shadow[q];
        delete x.practice[k];
        if (id) { x.assign[k] = id; x.locks.push(k); } else delete x.assign[k];
        view = i; save(); renderShift();
      };
      const label = el('label', { textContent: slot.n ? '' : pos[1] });
      if (cur && r.practice[k] === cur) label.append(el('small', { className: 'learn', textContent: 'learning' }));
      else if (cur && critical(pos[3]) && rating(person(cur), pos[3]) < S().minKey) label.append(el('small', { className: 'weak', textContent: 'not strong yet' }));
      spots.append(el('div', { className: 'pos' }, label, s));
      const later = tl.segs[k].filter((g) => g.r === i && g.s > sp.s).map((g) => (g.id ? 'then ' + nameOf(g.id) + ' at ' + clock(g.s) : 'open from ' + clock(g.s))).join(', ');
      if (later) spots.append(el('div', { className: 'then', textContent: later }));
    });
    box.append(spots);
    const { shadows, floats } = lineup(p, tl, i);
    const extra = [...floats.map((id) => [floatName(tl, sp, id), 'float']), ...shadows.map((x) => [nameOf(x.id), 'learning ' + x.slot.pos[1] + ' with ' + nameOf(x.with)])];
    if (extra.length) box.append(el('details', { className: 'card' }, el('summary', { textContent: 'Float and learning (' + extra.length + ')' }), ...extra.map(([a, b]) => el('div', { className: 'line' }, el('span', { textContent: a }), el('small', { textContent: b })))));
    // lunches, all day; each time can be changed
    const lunchBox = el('details', { className: 'card', open: true }, el('summary', { textContent: 'Lunches (' + tl.lunches.length + ')' }));
    if (!tl.lunches.length) lunchBox.append(el('p', { className: 'note', textContent: 'Nobody works over 5 hours, so no lunches.' }));
    tl.lunches.forEach((b) => {
      const w = lunchWindow(p, b.id), sel = el('select');
      sel.setAttribute('aria-label', 'Lunch for ' + nameOf(b.id));
      w.forEach((t) => sel.append(el('option', { value: t, textContent: clock(t) })));
      sel.value = String(b.t);
      sel.onchange = () => { const q = plan(); q.lunchSet[b.id] = Number(sel.value); view = i; fill(false); renderShift(); };
      lunchBox.append(el('div', { className: 'line' }, el('span', {}, nameOf(b.id), el('small', { textContent: b.slot ? '  from ' + b.slot.pos[1] : '  float' })), sel));
    });
    box.append(lunchBox);
    const h = p.lens[i] || S().rotate || 2;
    const len = el('button', { type: 'button', textContent: 'Make this rotation ' + (h === 2 ? 3 : 2) + ' h' });
    len.onclick = () => { const q = plan(); q.lens[i] = h === 2 ? 3 : 2; view = i; fill(false); renderShift(); };
    const again = el('button', { type: 'button', textContent: 'Shuffle again' });
    again.onclick = () => { fill(true); renderShift(); };
    box.append(el('div', { className: 'minis' }, len, again));
  }
  function renderBoard() {
    const p = peek();
    $('boardSub').textContent = longDate(date) + (p.done && crewOf(p).length ? ' · ' + crewOf(p).length + ' working · ' + (modeOf(p) === 'training' ? 'Training' : 'Safe') : '');
    renderDays('bdays'); renderResult(p);
  }

  /* ---------- after the shift ---------- */
  function renderReview() {
    const box = $('review');
    const d = reviewDue();
    if (!d) {
      rvDraft = null;
      box.replaceChildren(el('div', { className: 'au-box empty' }, el('b', { textContent: 'All caught up' }), el('p', { className: 'note', textContent: 'When a shift ends, a few questions show up here: how it went and which spots were slow. Never about people.' })));
      return;
    }
    const p = fixPlan(state.plans[d]), sps = spans(p);
    if (!rvDraft || rvDraft.date !== d) rvDraft = { date: d, overall: null, slow: [], when: [], short: [] };
    const rv = rvDraft;
    const one = (key, v) => { rv[key] = rv[key] === v ? null : v; renderReview(); };
    const many = (key, v, none) => { const l = rv[key]; if (v === none) rv[key] = l.indexOf(none) >= 0 ? [] : [none]; else { const k = l.indexOf(none); if (k >= 0) l.splice(k, 1); toggle(l, v); } renderReview(); };
    const card = el('div', { className: 'card rv' },
      el('h3', { textContent: 'How did ' + (d === dayFrom(0) ? 'today' : longDate(d)) + ' go?' }),
      el('p', { className: 'note', textContent: 'A few taps. It asks about spots, never about people.' }),
      el('p', { className: 'q', textContent: '1. Overall' }),
      el('div', { className: 'chips' }, ...[['smooth', 'Smooth'], ['okay', 'Okay'], ['rough', 'Rough']].map(([k, t]) => chip(t, rv.overall === k, () => one('overall', k)))),
      el('p', { className: 'q', textContent: '2. Which spots were slow?' }),
      el('div', { className: 'chips' }, ...REVIEW_SPOTS.map(([t]) => chip(t, rv.slow.indexOf(t) >= 0, () => many('slow', t, 'Nothing'))), chip('Nothing', rv.slow.indexOf('Nothing') >= 0, () => many('slow', 'Nothing', 'Nothing'))));
    if (rv.slow.length && rv.slow.indexOf('Nothing') < 0) {
      card.append(el('p', { className: 'q', textContent: '3. When was it slow?' }),
        el('div', { className: 'chips' }, ...sps.map((sp, i) => chip(range(sp), rv.when.indexOf(i) >= 0, () => many('when', i, 'all'))), chip('All day', rv.when.indexOf('all') >= 0, () => many('when', 'all', 'all'))));
    }
    card.append(el('p', { className: 'q', textContent: (rv.slow.length && rv.slow.indexOf('Nothing') < 0 ? '4' : '3') + '. Did a spot need more people?' }),
      el('div', { className: 'chips' }, ...REVIEW_SPOTS.map(([t]) => chip(t, rv.short.indexOf(t) >= 0, () => many('short', t, 'No'))), chip('No', rv.short.indexOf('No') >= 0, () => many('short', 'No', 'No'))));
    const done = el('button', { className: 'primary', type: 'button', textContent: 'Done' });
    done.disabled = !rv.overall || !rv.slow.length;
    done.onclick = () => {
      applyReview(d, { overall: rv.overall, slow: rv.slow.filter((x) => x !== 'Nothing'), when: rv.when, short: rv.short.filter((x) => x !== 'No') });
      rvDraft = null; save(); render();
      say('Thanks. ' + (stash ? 'Test shift: nothing was saved.' : 'The team profiles are updated.'));
    };
    const skip = el('button', { className: 'ghost', type: 'button', textContent: 'Skip this shift' });
    skip.onclick = () => { const q = fixPlan(state.plans[d]); q.reviewSkipped = true; countPlan(d); rvDraft = null; save(); render(); };
    card.append(done, skip);
    box.replaceChildren(card);
  }
  function renderHistory() {
    const days = Object.keys(state.plans).filter((d) => state.plans[d].review || state.plans[d].reviewSkipped).sort().reverse().slice(0, 14);
    if (!days.length) { $('history').replaceChildren(el('p', { className: 'note', textContent: 'Nothing yet. Your answers after each shift show up here.' })); return; }
    $('history').replaceChildren(el('div', { className: 'au-box hist' }, ...days.map((d) => {
      const rv = state.plans[d].review;
      const right = rv ? el('span', { className: 'pillo ' + rv.overall, textContent: rv.overall.replace(/^./, (x) => x.toUpperCase()) }) : el('small', { textContent: 'Skipped' });
      return el('div', { className: 'line' }, el('span', {}, el('b', { textContent: shortDate(d) }), el('small', { textContent: rv ? '  ' + (rv.slow.length ? 'Slow: ' + rv.slow.join(', ') : 'Nothing slow') : '' })), right);
    })));
  }

  /* ---------- settings ---------- */
  function sw(on, label, fn) { const b = el('button', { className: 'sw', type: 'button' }); b.setAttribute('role', 'switch'); b.setAttribute('aria-checked', String(!!on)); b.setAttribute('aria-label', label); b.onclick = fn; return b; }
  function setRow(title, sub, control) { return el('div', { className: 'set' }, el('div', {}, title, sub ? el('small', { textContent: sub }) : null), control); }
  function select(options, value, label, fn) { const s = el('select'); s.setAttribute('aria-label', label); options.forEach(([v, t]) => s.append(el('option', { value: v, textContent: t }))); s.value = String(value); s.onchange = () => fn(s.value); return s; }
  const lbl = (t) => el('p', { className: 'au-lbl', textContent: t });
  function renderSettings() {
    const st = S(), box = $('setBody');
    const after = () => { refill(); save(); renderShift(); };
    const nameIn = el('input', { value: st.lead || '', placeholder: 'Your name', maxLength: 30 });
    nameIn.setAttribute('aria-label', 'Your name');
    nameIn.onchange = () => { st.lead = nameIn.value.trim().slice(0, 30); save(); renderHome(); };
    const dateIn = el('input', { type: 'date', value: date });
    dateIn.setAttribute('aria-label', 'Another date');
    dateIn.onchange = () => { if (dateIn.value) { date = dateIn.value; view = null; go('shift'); } };
    const counts = el('div', { className: 'chips' }, ...POS.map((pos) => {
      const n = count(pos[0]);
      return chip(pos[1] + ' × ' + n, n > 0, () => { st.count[pos[0]] = (n + 1) % 5; after(); }, 'small');
    }));
    const keys = el('div', { className: 'chips' }, ...SKILLS.map(([k, name]) => chip(name, critical(k), () => { st.critical[k] = !critical(k); after(); }, 'small')));
    const out = el('button', { className: 'out', type: 'button', textContent: 'Log out' });
    out.onclick = () => { try { localStorage.removeItem(CODE_KEY); localStorage.removeItem(CACHE_KEY); } catch (e) {} ss('shift-pass', ''); code = ''; location.reload(); };
    box.replaceChildren(
      lbl('You'), el('div', { className: 'au-box' }, setRow('Name for the greeting', null, nameIn), setRow('Plan another date', null, dateIn)),
      lbl('Rotations'), el('div', { className: 'au-box' }, setRow('Rotate every', null, select([[2, '2 hours'], [3, '3 hours']], st.rotate, 'Rotate every', (v) => { st.rotate = Number(v); peek().lens = []; after(); }))),
      lbl('People per spot'), el('div', { className: 'au-box' }, el('p', { className: 'note', textContent: 'Tap to change (0 to 4). 0 takes a spot off the board.' }), counts),
      lbl('Lunch'), el('div', { className: 'au-box' },
        setRow('Lunch starts by', 'Over 5 hours gets 30 minutes, before the 5th hour is over', select([[240, '4 h in'], [270, '4½ h in']], st.lunchLatest, 'Lunch starts by', (v) => { st.lunchLatest = Number(v); after(); })),
        setRow('One out per team at a time', 'Only one at lunch from BnB, each Text team, Lane or Expo', sw(st.onePerGroup, 'One out per team', () => { st.onePerGroup = !st.onePerGroup; after(); })),
        setRow('Lunch from DR', 'Allow lunch straight from DR (not decided yet)', sw(st.lunchOk.dr, 'Lunch from DR', () => { st.lunchOk.dr = !st.lunchOk.dr; after(); }))),
      lbl('Key spots (only strong people)'), el('div', { className: 'au-box' }, keys,
        setRow('Strong means a score of at least', null, select([[50, '50'], [60, '60'], [70, '70']], st.minKey, 'Minimum score on key spots', (v) => { st.minKey = Number(v); after(); }))),
      lbl('Training'), el('div', { className: 'au-box' }, setRow('People learning per rotation', null, select([[1, '1'], [2, '2'], [3, '3']], st.learners, 'People learning', (v) => { st.learners = Number(v); after(); }))),
      out);
  }

  /* ---------- team ---------- */
  function renderTeam() {
    const cards = state.people.slice().sort((a, b) => a.name.localeCompare(b.name)).map((per) => {
      const f = profile(per);
      const tagEl = el('span', { className: 'tag', textContent: f.tag }), usual = el('span', { className: 'usual', textContent: f.usual }), title = el('b', { textContent: per.name });
      const name = el('input', { value: per.name });
      name.setAttribute('aria-label', 'Name');
      name.onchange = () => { per.name = name.value.trim().slice(0, 40) || per.name; name.value = title.textContent = per.name; save(); };
      const del = el('button', { type: 'button', textContent: 'Remove' });
      del.onclick = () => {
        if (del.dataset.sure) { state.people = state.people.filter((x) => x.id !== per.id); Object.values(state.plans).forEach((pl) => { pl.working = (pl.working || []).filter((i) => i !== per.id); }); save(); render(); }
        else { del.dataset.sure = 1; del.textContent = 'Tap again to remove'; setTimeout(() => { delete del.dataset.sure; del.textContent = 'Remove'; }, 3000); }
      };
      const prof = el('div', { className: 'prof' });
      const paintProfile = () => {
        const g = profile(per);
        tagEl.textContent = g.tag; usual.textContent = g.usual;
        const worked = SKILLS.filter(([k]) => per.stats[k] && per.stats[k].n).map(([k, n]) => n + ' ' + per.stats[k].n);
        prof.replaceChildren(
          el('p', {}, el('b', { textContent: 'Strong: ' }), g.best.length ? g.best.map((x) => x.n).join(', ') : 'nothing yet'),
          el('p', {}, el('b', { textContent: 'Still learning: ' }), g.weak.length ? g.weak.map((x) => x.n).join(', ') : 'nothing'),
          el('p', { className: 'note', textContent: worked.length ? 'Rotations worked: ' + worked.join(' · ') : 'No real shifts counted yet. Counting starts with the first real board.' }),
          ...g.rated.sort((a, b) => b.r - a.r).map((x) => { const bar = el('div', { className: 'bar' }, el('span', { textContent: x.n }), el('i'), el('b', { textContent: String(x.r) })); bar.querySelector('i').style.setProperty('--w', x.r + '%'); return bar; }));
      };
      const grid = el('div', { className: 'skills' }, ...SKILLS.map(([k, label]) => {
        const b = el('button', { className: 'sk', type: 'button' });
        const paint = () => { const l = level(per, k); b.dataset.l = l; b.replaceChildren(el('span', { textContent: label }), el('b', { textContent: LEVEL[l] })); };
        b.onclick = () => { per.sk[k] = (level(per, k) + 1) % 4; paint(); paintProfile(); save(); };
        paint();
        return b;
      }));
      paintProfile();
      const d = el('details', { className: 'card pcard', open: openCards.has(per.id) }, el('summary', {}, title, tagEl, usual), grid, prof, el('div', { className: 'prow' }, name, del));
      d.ontoggle = () => { if (d.open) openCards.add(per.id); else openCards.delete(per.id); };
      return d;
    });
    $('people').replaceChildren(...(cards.length ? [el('p', { className: 'note', textContent: cards.length + ' people. Tap a name to set their spots.' }), ...cards] : [el('p', { className: 'note', textContent: 'No one yet. Add names above. To see how it works first, go back and tap Test shift.' })]));
  }

  function renderShift() { renderSetup(); renderBoard(); renderHome(); }
  function render() {
    $('banner').hidden = !stash;
    document.documentElement.classList.toggle('testing', !!stash);
    renderHome(); renderSetup(); renderBoard(); renderReview(); renderHistory(); renderSettings(); renderTeam();
  }
  function addPeople() {
    const names = $('newName').value.split(',').map((s) => s.trim().slice(0, 40)).filter(Boolean);
    if (!names.length) return;
    names.forEach((n) => state.people.push({ id: newId(), name: n, sk: {}, adj: {}, stats: {} }));
    $('newName').value = '';
    save(); render();
    say(names.length + (names.length === 1 ? ' person' : ' people') + ' added. Tap each name to set their spots.');
  }

  /* ---------- login and start ---------- */
  function showLogin(msg) {
    $('app').hidden = true; $('login').hidden = false;
    $('lgMsg').textContent = msg || '';
    setTimeout(() => $('lgCode').focus(), 50);
  }
  function useDoc(doc, v) {
    const first = !loaded;
    state = norm(doc); version = v || 0; loaded = true;
    let counted = false;
    Object.keys(state.plans).filter((d) => d < dayFrom(0)).forEach((d) => { if (countPlan(d)) counted = true; }); // past shifts count
    if (first) date = boardDay();
    if (counted) save();
  }
  function showApp() { $('login').hidden = true; $('app').hidden = false; render(); }
  async function open() {
    let cached = null;
    try { cached = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null'); } catch (e) {}
    if (cached && cached.doc && !loaded) { useDoc(cached.doc, cached.version); pending = !!cached.pending; showApp(); }
    const r = await call('GET');
    if (r.status === 200) {
      if (loaded && !pending && r.data.version === version) return; // nothing new
      if (cached && cached.pending && cached.version === r.data.version) { pending = true; push(); return; }
      useDoc(r.data.doc, r.data.version); pending = false; cache(); showApp();
      return;
    }
    if (r.status === 401) { try { localStorage.removeItem(CODE_KEY); } catch (e) {} ss('shift-pass', ''); code = ''; showLogin('Enter your code.'); return; }
    if (r.status === 429 || r.status === 503) { showLogin(r.data.error); return; }
    if (cached && cached.doc) say('Offline: showing the last copy on this phone.');
    else showLogin('No connection. Try again in a moment.');
  }
  $('lgForm').onsubmit = async (e) => {
    e.preventDefault();
    const v = $('lgCode').value.trim();
    if (!v) return;
    $('lgBtn').disabled = true; $('lgMsg').textContent = '';
    code = v;
    const r = await call('GET');
    $('lgBtn').disabled = false;
    if (r.status === 200) {
      if (fromHome) ss('shift-pass', code); else { try { localStorage.setItem(CODE_KEY, code); } catch (x) {} }
      $('lgCode').value = '';
      useDoc(r.data.doc, r.data.version); pending = false; cache(); showApp();
      return;
    }
    code = '';
    $('lgMsg').textContent = r.status === 401 ? 'That code is not right.' : r.status ? (r.data.error || 'Could not open it.') : 'No connection. Try again.';
  };
  document.querySelectorAll('[data-back]').forEach((b) => { b.onclick = back; });
  if (fromHome) { // back to the HOME app it was opened from
    $('homeBack').hidden = false;
    $('homeBack').onclick = () => { ss('shift-from', ''); ss('shift-pass', ''); location.href = '/'; };
  }
  $('add').onclick = addPeople;
  $('newName').onkeydown = (e) => { if (e.key === 'Enter') addPeople(); };
  $('make').onclick = () => { const p = peek(); if (!crewOf(p).length) return; if (!p.done) fill(false); view = null; go('board'); };
  $('exitTest').onclick = endTest;
  $('picsClose').onclick = () => { $('pics').hidden = true; $('picsList').replaceChildren(); };
  document.addEventListener('visibilitychange', () => { if (!document.hidden && loaded) { if (pending) push(); else if (!stash) open(); } });
  window.addEventListener('online', () => { if (pending) push(); });
  setInterval(() => { if (loaded && page === 'home' && !document.hidden && !$('app').hidden) renderHome(); }, 30000); // the "right now" card
  if ('serviceWorker' in navigator) window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => {}); });

  if (code) open(); else showLogin('');
})();
