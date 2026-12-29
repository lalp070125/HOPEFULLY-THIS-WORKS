'use strict';
/*
 * Shift Board: who works which spot, rotation by rotation, with lunches, for a drive-thru coffee shift.
 * The lead picks who is working and when they come in; the board fills every rotation from each person's
 * strengths (Hungarian algorithm), plans 30-minute lunches, and makes a picture to save to Photos.
 * Data lives on the server (/api/shift/state, its own code); names never go in the code or the repo.
 */
(() => {
  /* no pinch zoom: Safari ignores user-scalable=no, so block the gesture itself (as on HOME) */
  ['gesturestart', 'gesturechange', 'gestureend'].forEach((n) => document.addEventListener(n, (e) => e.preventDefault(), { passive: false }));
  document.addEventListener('touchmove', (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });

  /* ---------- the shop: spots, how many people each needs, and the rules ----------
     The rules live in the saved data (doc.config, changed on Luis's Developer page); these are the defaults. */
  const DEF_CONFIG = {
    /* spot types: key, name, the after-shift question it belongs to */
    skills: [['fs', 'Front Shots', 'Shots'], ['fm', 'Front Milk', 'Milk'], ['bs', 'Back Shots', 'Shots'], ['bm', 'Back Milk', 'Milk'], ['m3', '3rd Machine', '3rd Machine'], ['bnb', 'BnB', 'BnB'],
      ['text', 'Text', 'Text'], ['lane', 'Lane', 'Lane'], ['blend', 'Blender', 'Blender'], ['expo', 'Expo', 'Expo'], ['dr', 'Drink runner', 'Drink runner']].map(([k, name, review]) => ({ k, name, review })),
    /* spots on the board: key, name on the board, full name, spot type, usual number of people, team (one out to lunch at a time; blank = its own),
       optional seats (Luis, Dec 27: Blender's and DR's 2nd seat are filled only when people are left over, and never show as open) */
    spots: [['fs', 'FS', 'Front Shots', 'fs', 1, ''], ['fm', 'FM', 'Front Milk', 'fm', 1, ''], ['bs', 'BS', 'Back Shots', 'bs', 1, ''], ['bm', 'BM', 'Back Milk', 'bm', 1, ''],
      ['m3', '3rd', '3rd Machine', 'm3', 2, ''], ['bnb', 'BnB', 'BnB', 'bnb', 2, 'BnB'], ['t1', 'Text 1', 'Text 1', 'text', 3, 'Text 1'], ['t2', 'Text 2', 'Text 2', 'text', 3, 'Text 2'],
      ['l1', 'Lane 1', 'Lane 1', 'lane', 1, 'Lane'], ['l2', 'Lane 2', 'Lane 2', 'lane', 1, 'Lane'], ['bl', 'Blender', 'Blender', 'blend', 2, '', 1],
      ['e1', 'Expo 1', 'Expo 1', 'expo', 1, 'Expo'], ['e2', 'Expo 2', 'Expo 2', 'expo', 1, 'Expo'], ['dr', 'DR', 'Drink runner', 'dr', 2, 'DR', 1]].map(([key, board, name, skill, count, team, opt]) => ({ key, board, name, skill, count, team, opt: opt || 0 })),
    lunchOver: 5, // hours: longer shifts get a lunch
    lunchMin: 30, // minutes (30 or 60: the board works in half hours)
    base: [0, 45, 70, 90], // score out of 100 that No/OK/Good/Best start at
    wKey: 30, wOther: 10, // how much a score point counts on a key spot / any other spot
    weak: 8000, repeat: 600, again: 150, rest: 300, // points off: weak person on a key spot, same spot twice in a row, a spot done earlier today; points on: sat out last rotation
    adjMin: -30, adjMax: 15, // how far after-shift changes can move a score from its level's start
    review: { smooth: 1.5, okay: 0.5, rough: 0, slowKey: 3, slowOther: 2, learn: 1 }, // score change per 2 hours after each shift
    roles: { manager: '', lead: '' }, // who leads (Luis): the stand manager and the shift lead, person ids from the team (Developer > Who leads)
  };
  const LEVEL = ['No', 'OK', 'Good', 'Best'];
  const DEFAULTS = {
    count: {}, rotate: 2, lunchEarliest: 120, lunchLatest: 270, onePerGroup: true,
    shiftStart: 360, shiftHours: 8, // the shift: 6:00 AM, 8 hours (anyone without their own usual times)
    lunchOk: { bnb: true, text: true, lane: true, expo: true, dr: false }, // spots a lunch can start from (shared spots); never a key spot
    critical: { fs: true, fm: true, bs: true, bm: true, m3: true }, minKey: 60, mode: 'safe', learners: 2,
  };
  const M3 = 'm3', BLEND = 'blend', SHOTS = ['fs', 'bs']; // the spot types the Training rules for 3rd Machine and Blender use (Luis, Dec 25)
  const GROUPS0 = [['Shots', ['fs', 'bs']], ['Milk', ['fm', 'bm']], ['Machines', ['m3', 'blend']], ['Text & Lane', ['text', 'lane']], ['Expo, BnB & DR', ['expo', 'bnb', 'dr']]];
  /* the rules in use, rebuilt by applyConfig from the saved data */
  let CFG, SKILLS, SKILL_NAME, POS, BASE, REVIEW_SPOTS, GROUPS;

  const $ = (id) => document.getElementById(id);
  const el = (tag, props, ...kids) => { const n = Object.assign(document.createElement(tag), props || {}); n.append(...kids.filter((k) => k != null)); return n; };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const dayFrom = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return iso(d); };
  const clock = (m) => ((Math.floor(m / 60) + 11) % 12 + 1) + ':' + pad(m % 60) + (m % 1440 < 720 ? ' AM' : ' PM');
  const hour = (m) => ((Math.floor(m / 60) + 11) % 12 + 1) + (m % 60 ? ':' + pad(m % 60) : '');
  const range = (sp) => hour(sp.s) + '–' + hour(sp.e);
  const half = (h) => Math.floor(h) + ({ 0.25: '¼', 0.5: '½', 0.75: '¾' }[h % 1] || ''); // 7¾
  const hrsText = (h) => half(h) + (h === 1 ? ' hour' : ' hours');
  const longDate = (d) => new Date(d + 'T12:00').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  let rnd = Math.random;
  const clone = (v) => JSON.parse(JSON.stringify(v));

  /* check the saved rules and fill gaps with the defaults, so a bad value can never break the board */
  const STUDY_URL = /^https:\/\/[^\s<>"']+$/i;
  function mergeConfig(c) {
    c = c && typeof c === 'object' && !Array.isArray(c) ? c : {};
    const num = (v, d, lo, hi) => (typeof v === 'number' && isFinite(v) ? clamp(v, lo, hi) : d);
    const str = (v, d, n) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : d);
    const rid = (v) => (typeof v === 'string' ? v.slice(0, 40) : ''); // a person's id
    const seen = new Set();
    let skills = (Array.isArray(c.skills) && c.skills.length ? c.skills : DEF_CONFIG.skills).filter((x) => x && typeof x.k === 'string' && /^[a-z0-9_]{1,20}$/.test(x.k) && !seen.has(x.k) && seen.add(x.k))
      .map((x) => ({ k: x.k, name: str(x.name, x.k, 30), review: str(x.review, str(x.name, x.k, 30), 30) }));
    if (!skills.length) skills = clone(DEF_CONFIG.skills);
    skills.forEach((x) => { if (x.k === 'dr') { if (x.name === 'DR') x.name = 'Drink runner'; if (x.review === 'DR') x.review = 'Drink runner'; } }); // DR is the drink runner (Luis): its old default name, spelled out
    const known = new Set(skills.map((x) => x.k)), keys = new Set();
    let spots = (Array.isArray(c.spots) && c.spots.length ? c.spots : DEF_CONFIG.spots).filter((x) => x && typeof x.key === 'string' && /^[a-z0-9_]{1,20}$/.test(x.key) && known.has(x.skill) && !keys.has(x.key) && keys.add(x.key))
      .map((x) => ({ key: x.key, board: str(x.board, x.key, 14), name: str(x.name, str(x.board, x.key, 14), 30), skill: x.skill, count: Math.round(num(x.count, 1, 0, 6)), team: typeof x.team === 'string' ? x.team.trim().slice(0, 20) : '', opt: Math.round(num(x.opt, 0, 0, 5)) }));
    if (!spots.length) spots = skills.map((x) => ({ key: x.k, board: x.name.slice(0, 14), name: x.name, skill: x.k, count: 1, team: '' }));
    // Luis, Dec 27: 3rd Machine gets a second person and BnB one fewer (2 at most). Saved rules from before keep their other changes;
    // once the rules are saved with seats27, what Luis sets on the Developer page stays as he set it
    if (c.seats27 !== true) spots.forEach((x) => { if (x.key === 'm3' && x.count === 1) x.count = 2; if (x.key === 'bnb' && x.count === 3) x.count = 2; });
    if (c.seatsDr !== true) spots.forEach((x) => { if (x.key === 'dr' && x.count === 1) x.count = 2; }); // Luis, Dec 27: 2 drink runners
    if (c.seatsOpt !== true) spots.forEach((x) => { // and an optional 2nd Blender seat, with DR's 2nd seat optional too
      if (x.key === 'bl' && x.count === 1) x.count = 2;
      if ((x.key === 'bl' || x.key === 'dr') && x.count >= 2 && !x.opt) x.opt = 1;
    });
    spots.forEach((x) => { if (x.key === 'dr' && x.name === 'DR') x.name = 'Drink runner'; }); // the board and pictures still say DR
    const b = Array.isArray(c.base) ? c.base : DEF_CONFIG.base, base = [0, num(b[1], 45, 1, 100), num(b[2], 70, 1, 100), num(b[3], 90, 1, 100)];
    const rv = c.review && typeof c.review === 'object' ? c.review : {}, R = DEF_CONFIG.review;
    const adjMin = num(c.adjMin, DEF_CONFIG.adjMin, -100, 0), adjMax = num(c.adjMax, DEF_CONFIG.adjMax, 0, 100);
    return {
      seats27: true, seatsDr: true, seatsOpt: true, skills, spots, base, adjMin, adjMax,
      lunchOver: num(c.lunchOver, DEF_CONFIG.lunchOver, 3, 10), lunchMin: c.lunchMin === 60 ? 60 : 30,
      wKey: num(c.wKey, DEF_CONFIG.wKey, 0, 200), wOther: num(c.wOther, DEF_CONFIG.wOther, 0, 200),
      weak: num(c.weak, DEF_CONFIG.weak, 0, 50000), repeat: num(c.repeat, DEF_CONFIG.repeat, 0, 9000), again: num(c.again, DEF_CONFIG.again, 0, 9000), rest: num(c.rest, DEF_CONFIG.rest, 0, 9000),
      review: { smooth: num(rv.smooth, R.smooth, -10, 10), okay: num(rv.okay, R.okay, -10, 10), rough: num(rv.rough, R.rough, -10, 10), slowKey: num(rv.slowKey, R.slowKey, 0, 20), slowOther: num(rv.slowOther, R.slowOther, 0, 20), learn: num(rv.learn, R.learn, 0, 10) },
      // study pages (Luis asked): links to practice tests, set on the Developer page; they live only in the data, never in the repo (Brewista 101 is built in: shift-study.html)
      study: (Array.isArray(c.study) ? c.study : []).filter((x) => x && typeof x.url === 'string' && STUDY_URL.test(x.url.trim())).slice(0, 10)
        .map((x) => ({ title: str(x.title, 'Study page', 60), url: x.url.trim().slice(0, 500), note: str(x.note, '', 140) })),
      roles: { manager: rid(c.roles && c.roles.manager), lead: rid(c.roles && c.roles.lead) !== rid(c.roles && c.roles.manager) ? rid(c.roles && c.roles.lead) : '' },
    };
  }
  /* turn the rules into the lists the board uses */
  function applyConfig(c) {
    CFG = mergeConfig(c);
    SKILLS = CFG.skills.map((x) => [x.k, x.name]);
    SKILL_NAME = Object.fromEntries(SKILLS);
    /* key, name on the board, full name, spot type, usual number of people, lunch group (one out at a time), team name */
    POS = CFG.spots.map((x) => [x.key, x.board, x.name, x.skill, x.count, x.team ? 'team:' + x.team.toLowerCase() : x.key, x.team || x.board, x.opt || 0]);
    BASE = CFG.base;
    const rv = [];
    CFG.skills.forEach((x) => { const g = rv.find((r) => r[0] === x.review); if (g) g[1].push(x.k); else rv.push([x.review, [x.k]]); });
    REVIEW_SPOTS = rv;
    GROUPS = GROUPS0.map(([n, ks]) => [n, ks.filter((k) => SKILL_NAME[k])]).filter((g) => g[1].length);
    if (!GROUPS.length) GROUPS = [['All spots', SKILLS.map((x) => x[0])]];
    return CFG;
  }
  applyConfig(null);

  /* ---------- data ---------- */
  /* Test copy (Luis, Dec 28): at /shift-lab this file talks to /api/shift-lab (its own saved data) and keeps its own phone storage, so
     nothing here can touch the live board; at /shift it is the live board. See SHIFT-BOARD-MAP.md. */
  const LAB = /^\/shift-lab/.test(location.pathname), API = LAB ? '/api/shift-lab' : '/api/shift', KEY = (k) => (LAB ? 'lab-' + k : k);
  const CODE_KEY = KEY('shift-code'), CACHE_KEY = KEY('shift-cache');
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
    const okTime = (t) => Array.isArray(t) && t[0] >= 240 && t[0] <= 1260 && t[0] % 15 === 0 && t[1] >= 3 && t[1] <= 10 && t[1] * 4 % 1 === 0;
    s.settings.recentTimes = (Array.isArray(s.settings.recentTimes) ? s.settings.recentTimes : []).filter(okTime).slice(0, 6); // the time picker's Recent row
    s.settings.favTimes = (Array.isArray(s.settings.favTimes) ? s.settings.favTimes : []).filter(okTime).slice(0, 12); // and its Favorites
    if (Array.isArray(s.settings.leadTimes)) s.settings.leadTimes = s.settings.leadTimes.filter((t) => okTime(t) && t[1] <= MAX_H).slice(0, 12); // her own shift lead shifts (none set: LEAD_TIMES)
    else delete s.settings.leadTimes;
    s.settings.lunchOk = Object.assign({}, DEFAULTS.lunchOk, s.settings.lunchOk || {});
    s.settings.critical = Object.assign({}, DEFAULTS.critical, s.settings.critical || {});
    s.settings.count = s.settings.count || {};
    if (s.settings.seats27 !== true) { // the same change for People per spot in Settings (Dec 27): 3rd Machine 2, BnB 2 at most
      if (s.settings.count.m3 === 1) delete s.settings.count.m3;
      if (s.settings.count.bnb > 2) s.settings.count.bnb = 2;
      s.settings.seats27 = true;
    }
    if (s.settings.seatsDr !== true) { if (s.settings.count.dr === 1) delete s.settings.count.dr; s.settings.seatsDr = true; } // DR 1 → 2 (Dec 27)
    if (s.settings.seatsOpt !== true) { if (s.settings.count.bl === 1) delete s.settings.count.bl; s.settings.seatsOpt = true; } // Blender 1 → 2, the 2nd optional (Dec 27)
    s.people.forEach((p) => { p.sk = p.sk || {}; p.adj = p.adj || {}; p.stats = p.stats || {}; });
    s.config = applyConfig(s.config);
    Object.values(s.plans).forEach((p) => { if (p && p.done) freezeTimes(p, s.people, s.settings); });
    return s;
  }
  const S = () => state.settings;
  const person = (id) => state.people.find((x) => x.id === id);
  /* two people with the same name (typed the same on the Team page): the board tells them apart, "Ava" and "Ava (2)", until one
     gets a last initial; new names that are already used are refused */
  const sameName = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
  const nameOf = (id) => {
    const per = person(id);
    if (!per) return '?';
    const same = state.people.filter((x) => sameName(x.name, per.name));
    return same.length > 1 ? per.name + ' (' + (same.indexOf(per) + 1) + ')' : per.name;
  };
  /* someone Luis added for her with no levels picked yet (per.unset, Luis: "let her pick that on her own time"): a spot she has
     not picked counts as OK, so the board can place them (not strong, so key spots go to someone strong first) */
  const notPicked = (per, skill) => !!(per && per.unset && per.sk[skill] == null);
  const level = (per, skill) => (per ? (notPicked(per, skill) ? 1 : per.sk[skill] || 0) : 0);
  const toPick = (per) => (per && per.unset ? SKILLS.filter(([k]) => per.sk[k] == null).length : 0);
  const picked = (per) => { if (per.unset && !toPick(per)) delete per.unset; }; // every spot picked: an ordinary card
  const rating = (per, skill) => { const l = level(per, skill); return l ? Math.round(clamp(BASE[l] + ((per.adj && per.adj[skill]) || 0), 1, 100)) : 0; };
  const critical = (skill) => !!S().critical[skill];
  const lunchOk = (skill) => !!S().lunchOk[skill];
  const count = (k) => { const n = S().count[k]; return n != null ? n : (POS.find((x) => x[0] === k) || [])[4] || 0; };
  const posOf = (key) => POS.find((x) => x[0] === String(key).split('#')[0]) || null; // null: a spot that was taken off the board

  /* ---------- server ---------- */
  async function call(method, body, url) {
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctl && setTimeout(() => ctl.abort(), method === 'GET' ? 8000 : 15000); // bad WiFi: stop waiting, the phone's copy stays on screen
    try {
      const r = await fetch(url || API + '/state', { method, cache: 'no-store', signal: ctl ? ctl.signal : undefined, headers: Object.assign({ 'x-shift-code': code }, body ? { 'content-type': 'application/json' } : {}), body: body ? JSON.stringify(body) : undefined });
      let data = {};
      try { data = await r.json(); } catch (e) {}
      if (r.status === 502 || r.status === 504 || (r.status === 503 && !data.error)) throw new Error('down'); // the server is down (not our 503): same as no connection
      setOffline(false);
      return { status: r.status, data };
    } catch (e) { setOffline(true); return { status: 0, data: {} }; }
    finally { clearTimeout(timer); }
  }
  let saveTimer = null, pending = false, pushing = false, hold = false;
  /* offline (Luis asked: with no data or bad WiFi Shift Board must still open, never a black screen). The last copy is
     kept on this phone (cache()) and shown at once; the page itself comes from the service worker (sw.js, after 3 s at most).
     While no call gets through, a pill at the top of every page says so and when the copy is from (paintOffline). Changes
     made offline are kept on the phone (pending) and sent when it is back online; if the server has a newer copy by then,
     the two are merged part by part (mergeDocs: the team, the settings, each day's plan), so nothing she did is thrown away
     unless the same part also changed on another phone (then the newer one stays and she is told). */
  let offline = typeof navigator !== 'undefined' && navigator.onLine === false;
  let syncedAt = 0, baseDoc = null; // when this phone last had the server's copy, and that copy (JSON) for merging
  let role = 'lead'; // from the server: 'owner' is Luis (Developer page)
  function setAccess(d) { if (d && d.role) role = d.role === 'owner' ? 'owner' : 'lead'; paintAsk(); } // the role only adds Luis's Developer button: both see the same Shift Board
  function cache() { if (stash) return; try { localStorage.setItem(CACHE_KEY, JSON.stringify({ doc: state, version, pending, role, syncedAt, base: baseDoc })); } catch (e) {} paintOffline(); } // a test shift never reaches it
  /* the server came back with no Shift Board data at all (its volume was lost) but this phone has a copy with people: put it back */
  function putBackPhoneCopy(r, cached) {
    if (r.data.doc || !cached || !cached.doc || !Array.isArray(cached.doc.people) || !cached.doc.people.length) return false;
    useDoc(cached.doc, r.data.version); pending = true; cache(); showApp(); push();
    say('The server had no Shift Board data, so this phone put its copy back.');
    return true;
  }
  function save() {
    if (stash || hold) return; // test shift: never saved; hold: the Developer page saves everything at once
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
    const wasOff = offline, sent = JSON.stringify(state);
    const r = await call('PUT', { doc: state, base: version });
    pushing = false;
    if (r.status === 200) { version = r.data.version; baseDoc = sent; syncedAt = Date.now(); cache(); sendOpens(); if (wasOff) say('Back online. Your changes are saved.'); }
    else if (r.status === 409 && r.data.doc) takeServer(r.data.doc, r.data.version);
    else if (r.status === 401 || r.status === 503) { pending = true; cache(); showLogin(r.data.error || 'Enter your code again.'); }
    else { pending = true; cache(); if (!wasOff) say('Not saved yet: no connection. It is kept on this phone and saves when you are back online.', 4500); }
  }
  /* the server has a newer copy and this phone has changes it has not sent yet: keep both where they do not clash */
  /* the team, person by person (Luis asked, Dec 27: names she adds or changes must never be lost): someone added on either phone stays,
     someone changed on one phone takes that change, someone removed on one phone and untouched on the other goes; where both changed
     the same person, prefer decides ('theirs' = the other copy, 'mine' = this one) */
  function mergePeople(base, mine, theirs, prefer) {
    const J = (x) => JSON.stringify(x), byId = (list) => new Map((list || []).map((x) => [x.id, x]));
    const B = byId(base), M = byId(mine), out = [];
    let kept = 0, lost = 0;
    (theirs || []).forEach((t) => {
      const b = B.get(t.id), m = M.get(t.id);
      if (!m) { if (b && (J(t) === J(b) || prefer === 'mine')) { kept++; return; } out.push(t); return; } // removed here (and not changed there, or this copy wins): gone
      if (J(m) === J(t) || (b && J(m) === J(b))) { out.push(t); return; }
      if (b && J(t) === J(b)) { out.push(m); kept++; return; }
      if (prefer === 'mine') { out.push(m); kept++; } else { out.push(t); lost++; }
    });
    const T = byId(theirs);
    (mine || []).forEach((m) => { if (!T.has(m.id) && !B.has(m.id)) { out.push(m); kept++; } }); // added here
    return { people: out, kept, lost };
  }
  function mergeDocs(baseJ, mine, theirs) {
    let base = null;
    try { base = norm(JSON.parse(baseJ)); } catch (e) {}
    if (!base) return { doc: theirs, kept: 0, lost: 1 };
    const out = JSON.parse(JSON.stringify(theirs)), same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    let kept = 0, lost = 0;
    const part = (b, m, t, set) => { if (same(m, b)) return; if (same(t, b)) { set(m); kept++; } else if (!same(m, t)) lost++; };
    part(base.settings, mine.settings, theirs.settings, (v) => { out.settings = v; });
    if (!same(mine.people, base.people)) { const r = mergePeople(base.people, mine.people, theirs.people); out.people = r.people; kept += r.kept; lost += r.lost; } // a name she added stays (Luis asked, Dec 27)
    const fix = {};
    new Set(Object.keys(base.plans).concat(Object.keys(mine.plans), Object.keys(theirs.plans))).forEach((d) => {
      const b = base.plans[d], m = mine.plans[d], t = theirs.plans[d];
      if (m && t && !same(m, b) && !same(t, b) && !same(m, t)) { // both phones changed this day (two leads at once): person by person
        const r = mergePlan(b, m, t);
        out.plans[d] = r.plan; kept += r.kept; lost += r.lost;
        if (r.fix) fix[d] = r.fix;
        return;
      }
      part(b, m, t, (v) => { if (v === undefined) delete out.plans[d]; else out.plans[d] = v; });
    });
    return { doc: out, kept, lost, fix };
  }
  /* one day changed on both phones: who works, each person's time, picked lunches and spot changes are merged (where both changed
     the same thing the server's copy wins); the board comes from the phone that changed it (the server's if both did) and is then
     kept with keepFill, so the other phone's changes go on it the way out or late does */
  const BY_HAND = ['working', 'times', 'lunchSet', 'seats', 'myCuts'];
  function mergePlan(b, m, t) {
    const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
    b = fixPlan(clone(b || blank())); m = fixPlan(clone(m)); t = fixPlan(clone(t));
    const board = (q) => { const o = clone(q); BY_HAND.forEach((k) => { delete o[k]; }); return o; }, hand = (q) => BY_HAND.map((k) => q[k]);
    const src = same(board(t), board(b)) && !same(board(m), board(b)) ? m : t, out = clone(src);
    let kept = 0, lost = 0;
    const pick = (bv, mv, tv) => { // one value: whoever changed it; both changed it differently: the server's
      if (same(mv, bv)) return tv;
      if (same(tv, bv)) { kept++; return mv; }
      if (!same(mv, tv)) lost++;
      return tv;
    };
    out.working = t.working.concat(m.working.filter((id) => t.working.indexOf(id) < 0)).filter((id) => {
      const inB = b.working.indexOf(id) >= 0, inM = m.working.indexOf(id) >= 0, inT = t.working.indexOf(id) >= 0;
      if (inM !== inB && inT === inB) kept++;
      return inB ? inM && inT : inM || inT; // added on either phone: in; taken off on either: out
    });
    ['times', 'lunchSet'].forEach((k) => {
      out[k] = {};
      new Set(Object.keys(b[k]).concat(Object.keys(m[k]), Object.keys(t[k]))).forEach((id) => { const v = pick(b[k][id], m[k][id], t[k][id]); if (v !== undefined) out[k][id] = v; });
    });
    const seats = pick(b.seats, m.seats, t.seats);
    if (seats && seats.length) out.seats = seats; else delete out.seats;
    const mc = pick(b.myCuts, m.myCuts, t.myCuts);
    if (mc && mc.length) out.myCuts = mc; else delete out.myCuts;
    if (src === t && same(hand(m), hand(b)) && !same(board(m), board(b))) lost++; // a pick on her board, not a change to who works
    return { plan: out, kept, lost, fix: out.done && !same(hand(out), hand(src)) ? src : null };
  }
  function takeServer(doc, v) {
    const theirs = norm(doc), m = baseDoc ? mergeDocs(baseDoc, state, theirs) : { doc: theirs, kept: 0, lost: 1 };
    version = v; baseDoc = JSON.stringify(theirs); state = norm(m.doc); syncedAt = Date.now();
    Object.keys(m.fix || {}).forEach((d) => { // a day both phones changed: keep its board with both changes on it
      const d0 = date, v0 = view;
      date = d;
      try { keepFill(fixPlan(m.fix[d])); } finally { date = d0; view = v0; }
      if (lastChange && lastChange.date === d) lastChange = null; // its Undo would drop the other phone's change
    });
    pending = m.kept > 0; cache(); render();
    if (pending) push();
    say(m.kept ? (m.lost ? 'Saved. A few of your changes clashed with newer ones from another phone, so those show the newer ones.' : 'Saved, together with newer changes from another phone.') : 'It changed on another phone, so this shows the newest copy.', 4500);
  }
  /* the offline pill at the top of every page (home: in place of the name) */
  const PT = 'America/Tijuana';
  function whenShort(t) { // "3:42 PM" today, "Sat 3:42 PM" this week, else "Dec 5, 3:42 PM" (Pacific)
    const d = new Date(t), day = (x) => x.toLocaleDateString('en-US', { timeZone: PT });
    const time = d.toLocaleTimeString('en-US', { timeZone: PT, hour: 'numeric', minute: '2-digit' });
    if (day(d) === day(new Date())) return time;
    return d.toLocaleDateString('en-US', Date.now() - t < 6 * 864e5 ? { timeZone: PT, weekday: 'short' } : { timeZone: PT, month: 'short', day: 'numeric' }) + (Date.now() - t < 6 * 864e5 ? ' ' : ', ') + time;
  }
  function offPill() {
    const b = el('button', { className: 'off-pill', type: 'button' });
    b.hidden = true; b.innerHTML = svg('offline'); b.append(el('span'));
    b.onclick = explainOffline;
    return b;
  }
  function paintOffline() {
    const on = offline && loaded && !stash, wait = on && pending;
    document.documentElement.classList.toggle('offline', on);
    const t = wait ? 'Offline \u00b7 changes not sent yet' : 'Offline \u00b7 ' + (syncedAt ? 'copy from ' + whenShort(syncedAt) : 'saved copy');
    document.querySelectorAll('.off-pill').forEach((b) => {
      b.hidden = !on;
      if (!on) return;
      b.classList.toggle('wait', wait);
      b.lastChild.textContent = t;
      b.setAttribute('aria-label', t + '. Tap for details.');
    });
  }
  function setOffline(on) {
    if (offline === on) return;
    offline = on;
    paintOffline();
    if (page === 'study') renderStudy();
    if (!on && loaded && !stash) { say(pending ? 'Back online. Sending your changes\u2026' : 'Back online.'); if (pending && !pushing) setTimeout(push, 0); }
  }
  function retry() { if (!loaded || stash) return; if (pending) push(); else open(); }
  function explainOffline() {
    say(pending ? 'No connection. Your changes are kept on this phone and are sent as soon as it is back online.'
      : 'No connection. This is the copy saved on this phone' + (syncedAt ? ' at ' + whenShort(syncedAt) : '') + '. Trying again\u2026', 6000);
    retry();
  }
  let sayTimer = null;
  const say = (t, ms) => { // a small toast at the top that fades away
    const n = $('status');
    clearTimeout(sayTimer);
    if (!t) { n.classList.remove('on'); return; }
    n.textContent = t; n.classList.add('on');
    sayTimer = setTimeout(() => n.classList.remove('on'), ms || 2800);
  };

  /* ---------- the plan for one day ---------- */
  const blank = () => ({ working: [], times: {}, lens: [], rounds: [], lunch: {}, lunchSet: {}, done: false });
  function fixPlan(p) { ['times', 'lunch', 'lunchSet'].forEach((k) => { p[k] = p[k] || {}; }); p.lens = p.lens || []; p.rounds = p.rounds || []; p.working = p.working || []; return p; }
  const plan = () => fixPlan(state.plans[date] || (state.plans[date] = blank()));
  const peek = () => fixPlan(state.plans[date] || blank());
  const modeOf = (p) => p.mode || S().mode;
  const crewOf = (p) => p.working.filter(person);
  /* nobody works more than 8 hours a day (Luis: the shift lead gets the most hours, 30 to 35 a week, usually 6 a day, often 7 to 8;
     everyone else less). The shift lead's usual shifts are 5 AM to 12 PM, 12 to 6:30 PM and 3 or 4 PM to 10:30 PM (the time picker
     offers them). Hours and who works come from HotSchedules; she types them in. */
  const MAX_H = 8, LEAD_TIMES = [[300, 7], [720, 6.5], [900, 7.5], [960, 6.5]];
  /* the picker's day (Luis asked, Dec 25): every quarter hour from 4:45 AM to 11:30 PM */
  const DAY_FIRST = 285, DAY_LAST = 1410;
  /* when someone comes in and for how long: that day's time, else their usual time, else the day's "everyone", else the shift.
     Times can be any quarter hour (rs, re, rh: what she picked, shown everywhere); the board plans in half hours, so s, e and h
     are inside them: in at 6:15 is on the board from 6:30, out at 2:15 until 2:00. Half-hour times are the same either way. */
  function timeFor(p, id, per, st) {
    const t = (p.times && p.times[id]) || {};
    per = per || {};
    const rs = t.s != null ? t.s : per.start != null ? per.start : p.start != null ? p.start : st.shiftStart;
    const rh = Math.min(t.h || per.hrs || st.shiftHours, MAX_H), re = rs + rh * 60; // an older time over 8 h reads as 8 h
    const s = Math.ceil(rs / 30) * 30, e = Math.max(s, Math.floor(re / 30) * 30);
    return { s, h: (e - s) / 60, e, rs, rh, re };
  }
  const timeOf = (p, id) => timeFor(p, id, person(id), S());
  /* a board that is made keeps its times when the shift hours or someone's usual times change later */
  function freezeTimes(p, people, st) {
    (p.working || []).forEach((id) => {
      const per = people.find((x) => x.id === id);
      if (!per) return;
      const t = (p.times = p.times || {})[id] || {};
      if (t.s != null && t.h) return;
      const x = timeFor(p, id, per, st);
      p.times[id] = Object.assign({}, t, { s: x.rs, h: x.rh });
    });
  }
  const firstIn = (p) => Math.min(...crewOf(p).map((id) => timeOf(p, id).rs));
  const here = (p, id, t) => { const x = timeOf(p, id); return x.s <= t && t < x.e; };
  function spans(p) {
    const crew = crewOf(p);
    if (!crew.length) return [];
    const t0 = Math.min(...crew.map((id) => timeOf(p, id).s)), t1 = Math.max(...crew.map((id) => timeOf(p, id).e));
    if (p.cuts && p.cuts.length > 1) return onCuts(p.cuts, t0, t1); // a changed board keeps its rotation times
    if (p.myCuts && p.myCuts.length) { // rotation times she set for this day (Luis asked, Dec 27): exactly hers; if the day now starts
      // earlier or ends later, the first or last rotation is longer; a piece under an hour at either end joins its neighbour
      const b = [t0].concat(p.myCuts.filter((c) => c > t0 && c < t1), [t1]);
      if (b.length > 2 && b[1] - b[0] < 60) b.splice(1, 1);
      if (b.length > 2 && b[b.length - 1] - b[b.length - 2] < 60) b.splice(b.length - 2, 1);
      return b.slice(1).map((e, i) => ({ s: b[i], e }));
    }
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
  /* a board changed with keepFill keeps the rotation times it was made with (its cuts), even when the day now starts later,
     ends earlier or runs past them; a piece shorter than an hour at either end joins its neighbour, as in spans */
  function onCuts(cuts, t0, t1) {
    const pts = cuts.filter((c) => c > t0 && c < t1); // the first and last rotations stretch when the day does (no made-up pieces)
    const b = [t0].concat(pts, [t1]);
    if (b.length > 2 && b[1] - b[0] < 60) b.splice(1, 1);
    if (b.length > 2 && b[b.length - 1] - b[b.length - 2] < 60) b.splice(b.length - 2, 1);
    return b.slice(1).map((e, i) => ({ s: b[i], e }));
  }
  /* spot changes for one day (Luis asked, from the stress tests): a machine down from 9:30, Text 2 closed all day, one more on
     Lane 1 from 7 to 8 for the rush. p.seats: [{ k: spot key, n: people (0 = closed), s, e: minutes }], the newest wins; the rest
     of the day the spot has its usual number (Settings). A change on a made board goes through adjust, like out or late. */
  const seatsAt = (p, k, t) => { let n = count(k); ((p && p.seats) || []).forEach((x) => { if (x.k === k && x.s <= t && t < x.e) n = x.n; }); return n; };
  const openAt = (p, slot, t) => slot.n < seatsAt(p, slot.pos[0], t);
  /* one slot per person needed (with the day's spot changes, every seat it can have); every spot gets its first person before any gets a second */
  function slots(p) {
    const out = [];
    POS.forEach((pos, i) => {
      const most = Math.max(count(pos[0]), ...((p && p.seats) || []).filter((x) => x.k === pos[0]).map((x) => x.n));
      const usual = count(pos[0]), rush = ((p && p.seats) || []).some((x) => x.k === pos[0] && x.n > usual); // a rush makes every seat count
      for (let n = 0; n < most; n++) {
        const opt = !rush && n >= 1 && n < usual && n >= usual - (pos[7] || 0); // filled only when people are left over (Luis, Dec 27)
        out.push({ key: n ? pos[0] + '#' + (n + 1) : pos[0], pos, n, opt, rank: opt ? POS.length - i : (5 - n) * 20 + POS.length - i });
      }
    });
    return out;
  }
  /* lunch: over 5 hours gets 30 minutes (Developer page rules), starting 2 h after they come in at the earliest and before the 5th hour ends */
  function lunchWindow(p, id) {
    const T = timeOf(p, id), out = [];
    if (T.rh <= CFG.lunchOver) return out; // over 5 hours as she set it; the times are on the board's half hours
    for (let t = T.s + S().lunchEarliest; t <= Math.min(T.s + S().lunchLatest, T.e - CFG.lunchMin); t += 30) out.push(t);
    return out;
  }
  const spanOf = (sps, t) => sps.findIndex((sp) => sp.s <= t && t < sp.e);
  /* a lunch can be 1 hour: these look at every half hour of it (with 30 minutes they are the same as looking at its start) */
  const lunchHalves = (t) => { const out = []; for (let m = t; m < t + CFG.lunchMin; m += 30) out.push(m); return out; };
  const lunchInSpan = (t, sp) => t != null && t < sp.e && t + CFG.lunchMin > sp.s;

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
        if (!posOf(k)) continue;
        const skill = posOf(k)[3], id = r.assign[k];
        (done[id] = done[id] || new Set()).add(skill);
        if (i === upto - 1) prev[id] = skill;
        if (r.practice[k] === id) practiced.add(id);
      }
    });
    return { prev, done, practiced };
  }
  const STAY = 1e6, KEYFILL = 2e6, MOVEUP = 1.5e6; // keepFill: staying put beats any small gain; a key spot left empty beats staying put
  /* who leads then (Luis): the stand manager when he is in, else the shift lead (who is then a regular crew member). The lead runs
     the floor: places people, helps where drinks back up, refills, helps someone on a spot. So the board gives them a spot only
     when it would have nobody (never a 2nd or 3rd seat), and last; otherwise they are "lead, runs the floor". Nothing to set
     each day. Two shift leads in at once (the 12 to 6:30 one and the closer from 3 or 4): the one who came in first leads until
     they leave, then the other takes over. Nothing to set each day (Luis: who works and when comes from HotSchedules): the stand
     manager and the shift lead are picked once on the Developer page (config.roles), so she leads on any day, at any time, the stand
     manager is not in, and works a spot like anyone else while he is. A test day's list gives its own roles (person.role). */
  function roleOf(id) {
    const per = person(id);
    if (!per) return '';
    if (per.role) return per.role;
    return id === CFG.roles.manager ? 'Stand manager' : id === CFG.roles.lead ? 'Shift lead' : '';
  }
  function leadAt(p, t) {
    let shift = null, from = 0;
    for (const id of crewOf(p)) {
      const r = roleOf(id);
      if (!r || !here(p, id, t)) continue;
      if (r === 'Stand manager') return id;
      const s = timeOf(p, id).s;
      if (!shift || s < from) { shift = id; from = s; }
    }
    return shift;
  }
  function buildRound(p, i, lunch, keep) { // keep: this rotation as it was before a change (keepFill)
    const sp = spans(p)[i], old = keep || p.rounds[i] || emptyRound();
    const pool = crewOf(p).filter((id) => here(p, id, sp.s)), all = slots(p).filter((s) => openAt(p, s, sp.s)); // a seat that opens later in it is filled on the way (timeline)
    const { prev, done, practiced } = dayHistory(p, i);
    const last = i ? p.rounds[i - 1] : null;
    const benched = new Set(last ? pool.filter((id) => here(p, id, sp.s - 30) && Object.values(last.assign).indexOf(id) < 0) : []);
    const lunchHere = new Set(lunch ? Object.keys(lunch).filter((id) => lunchInSpan(lunch[id], sp)) : []);
    // keepFill: key spots that had someone before the change stay filled first (from someone free, else from a shared spot); a spot
    // whose person is gone and that nobody free (or, for a key spot, nobody on a shared spot) can take gets someone from a lower
    // spot, as the board does mid-rotation anyway; spots that were empty before stay as they were
    const wasOn = {};
    if (keep) all.forEach((s) => { const o = keep.assign[s.key]; if (o) wasOn[o] = s; });
    const keyHeld = new Set(keep ? all.filter((s) => (keep.assign[s.key] || (keep.had && keep.had[s.key])) && (!lunchOk(s.pos[3]) || (keep.hold || []).indexOf(s.key) >= 0)).map((s) => s.key) : []); // hold: a pick on the board also keeps its other first seats filled
    const fits = (id, s) => rating(person(id), s.pos[3]) > 0 && !(lunchHere.has(id) && !lunchOk(s.pos[3]));
    const moveUp = new Set(keep ? all.filter((s) => {
      const o = keep.assign[s.key];
      if (!o || pool.indexOf(o) >= 0 && !(lunchHere.has(o) && !lunchOk(s.pos[3]))) return false; // still has its person
      return !pool.some((id) => fits(id, s) && (!wasOn[id] || !lunchOk(s.pos[3]) && lunchOk(wasOn[id].pos[3])));
    }).map((s) => s.key) : []);
    const locked = {};
    (old.locks || []).forEach((k) => { if (pool.indexOf(old.assign[k]) >= 0 && all.some((s) => s.key === k)) locked[k] = old.assign[k]; });
    // the lead (if any) only fills a spot's first seat that would have nobody: off more than any 2nd or 3rd seat is worth, and the least important such spot
    const lead = leadAt(p, sp.s), leadOff = 1e7 + 10000 * all.reduce((m, s) => (s.n ? Math.max(m, s.rank) : m), 0) + 30000;
    const value = (id, slot) => {
      const per = person(id), skill = slot.pos[3], r = rating(per, skill);
      if (!r) return 0; // marked No: never there
      if (id === lead && slot.n) return 0; // the lead runs the floor rather than being an extra hand
      if (lunchHere.has(id) && !lunchOk(skill)) return 0; // lunch this rotation: on a shared spot first
      let v = 1e7 + slot.rank * 10000 + r * (critical(skill) ? CFG.wKey : CFG.wOther);
      if (critical(skill) && r < S().minKey) v -= CFG.weak; // a slow person only if nobody stronger is free
      if (prev[id] === skill) v -= CFG.repeat; else if (done[id] && done[id].has(skill)) v -= CFG.again;
      if (benched.has(id)) v += CFG.rest;
      if (id === lead) v -= leadOff + 200 * slot.rank;
      if (keep) {
        const from = wasOn[id];
        if (from === slot) v += STAY;
        if (keyHeld.has(slot.key)) v += KEYFILL;
        if (moveUp.has(slot.key) && from && from.rank < slot.rank) v += MOVEUP;
      }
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
    // Training rules (Luis, Dec 25): 3rd Machine is a learning spot only while someone strong on shots can help: someone strong
    // on Front or Back Shots that rotation, or the lead free on the floor and strong on shots. Blender is never learned alone:
    // a trainee pairs with someone strong there, and only when every other seat already has someone (see shadow below).
    const shotsHelp = (a) => {
      const on = new Set(Object.values(a)), strongShots = (id) => SHOTS.some((k) => rating(person(id), k) >= S().minKey);
      return all.some((s) => SHOTS.indexOf(s.pos[3]) >= 0 && a[s.key] && !(practice && practice[s.key]) && rating(person(a[s.key]), s.pos[3]) >= S().minKey)
        || !!(lead && pool.indexOf(lead) >= 0 && !on.has(lead) && !lunchHere.has(lead) && strongShots(lead));
    };
    // Training: a few people take a spot they are still learning (never a key spot but 3rd Machine, never Blender), only if no spot goes empty
    const want = keep ? 0 : modeOf(p) === 'training' ? S().learners : 0; // a change picks no new learners
    const fixed = Object.assign({}, locked), practice = {};
    if (want) {
      const target = covered(solve(locked)), usedSkill = new Set(), cands = [];
      pool.forEach((id) => {
        if (practiced.has(id) || id === lead) return; // the lead runs the floor, not a learner
        const per = person(id);
        all.forEach((s) => {
          const skill = s.pos[3], l = level(per, skill);
          if (!l || skill === BLEND || critical(skill) && skill !== M3 || lunchHere.has(id) && !lunchOk(skill)) return;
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
        const trial = solve(Object.assign({}, fixed, { [k]: c.id }));
        if (covered(trial) !== target) continue;
        if (c.s.pos[3] === M3 && !shotsHelp(trial)) continue; // nobody strong on shots to help: 3rd Machine stays with someone strong
        fixed[k] = c.id; practice[k] = c.id; usedSkill.add(c.s.pos[3]);
      }
    }
    let assign = solve(fixed);
    const m3k = Object.keys(practice).find((k) => posOf(k) && posOf(k)[3] === M3);
    if (m3k && !shotsHelp(assign)) { delete fixed[m3k]; delete practice[m3k]; assign = solve(fixed); } // the final board must still have the help
    if (lead && pool.indexOf(lead) >= 0 && Object.values(assign).indexOf(lead) < 0) { // the lead steps onto a key spot rather than someone not strong there yet
      const weak = all.filter((s) => !s.n && critical(s.pos[3]) && assign[s.key] && !fixed[s.key] && rating(person(assign[s.key]), s.pos[3]) < S().minKey && fits(lead, s) && rating(person(lead), s.pos[3]) >= S().minKey)
        .sort((a, b) => rating(person(assign[a.key]), a.pos[3]) - rating(person(assign[b.key]), b.pos[3]))[0];
      if (weak) assign = solve(Object.assign({}, fixed, { [weak.key]: lead }));
    }
    if (keep) { // a change: whoever still has the same spot keeps learning it, and whoever still has nothing keeps watching
      const kept = { practice: {}, shadow: {} }, busy = new Set(Object.values(assign));
      for (const k in keep.practice) if (assign[k] === keep.practice[k]) kept.practice[k] = assign[k];
      for (const k in keep.shadow) { const id = keep.shadow[k]; if (assign[k] && pool.indexOf(id) >= 0 && !busy.has(id)) kept.shadow[k] = id; }
      return { assign, practice: kept.practice, shadow: kept.shadow, locks: Object.keys(locked) };
    }
    // Training: people left over learn next to someone strong (key spots included: watching is safe); someone with no spot at
    // all yet (a new hire's first day) does this in Safe mode too, and is never put on a spot
    const shadow = {}, rookie = (id) => !SKILLS.some(([k]) => level(person(id), k));
    if (want || pool.some(rookie)) {
      const busy = new Set(Object.values(assign)), everySeat = all.every((s) => s.opt || assign[s.key]);
      // Blender in Training (Luis): two at Blender, one strong and one trainee, only when every other seat already has someone
      const pairOk = (s) => s.pos[3] !== BLEND || !want || everySeat;
      pool.filter((id) => !busy.has(id) && id !== lead && (want || rookie(id))).forEach((id) => {
        const spot = all.filter((s) => assign[s.key] && !shadow[s.key] && pairOk(s) && level(person(id), s.pos[3]) < 2 && rating(person(assign[s.key]), s.pos[3]) >= 70)
          .map((s) => ({ s, score: (critical(s.pos[3]) || want && s.pos[3] === BLEND ? 20 : 0) - ((person(id).stats[s.pos[3]] || {}).n || 0) * 2 - (done[id] && done[id].has(s.pos[3]) ? 50 : 0) + rnd() }))
          .sort((a, b) => b.score - a.score)[0];
        if (spot) shadow[spot.s.key] = id;
      });
    }
    return { assign, practice, shadow, locks: Object.keys(locked) };
  }

  /* ---------- the whole day: who holds each spot, hand-offs when people come and go, lunches ---------- */
  function timeline(p) {
    const crew = crewOf(p), sps = spans(p), all = slots(p), T = {}, lunch = p.lunch || {}, byKey = {};
    all.forEach((s) => { byKey[s.key] = s; });
    crew.forEach((id) => { T[id] = timeOf(p, id); });
    const segs = {};
    all.forEach((s) => { segs[s.key] = []; });
    const atLunch = (id, t) => lunch[id] != null && lunch[id] <= t && t < lunch[id] + CFG.lunchMin;
    const lunchIn = (id, sp) => lunchInSpan(lunch[id], sp);
    const byRank = all.slice().sort((a, b) => b.rank - a.rank);
    let now = {};
    sps.forEach((sp, r) => {
      const locks = (p.rounds[r] && p.rounds[r].locks) || [];
      // someone marked No for a spot (changed on their Team card after the board was made) is never put there, unless she picked them
      const can = (id, s) => level(person(id), s.pos[3]) || locks.indexOf(s.key) >= 0;
      for (let t = sp.s; t < sp.e; t += 30) {
        if (t === sp.s) {
          now = {};
          all.forEach((s) => { const own = p.rounds[r] && p.rounds[r].assign[s.key]; if (own && T[own] && here(p, own, t) && can(own, s) && openAt(p, s, t) && Object.values(now).indexOf(own) < 0) now[s.key] = own; });
        } else {
          for (const k in now) if (!here(p, now[k], t) || !openAt(p, byKey[k], t)) delete now[k]; // gone, or the spot closed (a machine down)
          // someone the rotation holds a spot for who comes in later (only on a board kept after a change) takes it when they arrive
          const own = p.rounds[r] && p.rounds[r].assign;
          if (own) all.forEach((s) => { const id = own[s.key]; if (id && !now[s.key] && T[id] && here(p, id, t) && !here(p, id, t - 30) && can(id, s) && openAt(p, s, t) && Object.values(now).indexOf(id) < 0) now[s.key] = id; });
        }
        const ld = leadAt(p, t); // the lead takes a spot last (they run the floor)
        byRank.forEach((s) => { // someone left or a spot is empty: the best free person takes it
          if (now[s.key] || !openAt(p, s, t)) return;
          const busy = new Set(Object.values(now));
          // lunch in this rotation: a shared spot until it is over (it starts from one), then any spot (real crew test: three people
          // back from lunch sat on BnB and Text while milk and shots had nobody)
          const ok = (id) => here(p, id, t) && level(person(id), s.pos[3]) && !atLunch(id, t) && !(lunchIn(id, sp) && lunch[id] + CFG.lunchMin > t && !lunchOk(s.pos[3])) && !(id === ld && s.n);
          const strong = (id) => !critical(s.pos[3]) || rating(person(id), s.pos[3]) >= S().minKey, leadOk = ld && !busy.has(ld) && ok(ld) && strong(ld);
          let next = crew.filter((id) => id !== ld && !busy.has(id) && ok(id)).sort((a, b) => rating(person(b), s.pos[3]) - rating(person(a), s.pos[3]) || T[b].e - T[a].e)[0];
          if (next && leadOk && !strong(next)) next = ld; // the lead before someone not strong there yet
          if (!next && t > sp.s) { // nobody free: an extra person moves over from a spot that matters less (an extra on BnB or Text)
            const from = byRank.slice().reverse().find((d) => d.rank < s.rank && now[d.key] && now[d.key] !== ld && locks.indexOf(d.key) < 0 && ok(now[d.key]) && (!leadOk || strong(now[d.key])))
              || (ld ? byRank.slice().reverse().find((d) => d.rank < s.rank && now[d.key] === ld && locks.indexOf(d.key) < 0 && ok(ld)) : null);
            if (from) { next = now[from.key]; delete now[from.key]; }
            else { // two moves (a crew of 3 at noon: BS empty, the one on BM marked No there): someone who can do this spot moves over
              // from a spot nearer the top, and someone from a spot that matters less takes theirs
              const okAt = (id, d) => here(p, id, t) && level(person(id), d.pos[3]) && !atLunch(id, t) && !(lunchIn(id, sp) && lunch[id] + CFG.lunchMin > t && !lunchOk(d.pos[3])) && !(id === ld && d.n);
              const strongAt = (id, d) => !leadOk || !critical(d.pos[3]) || rating(person(id), d.pos[3]) >= S().minKey;
              const free = (d) => now[d.key] && now[d.key] !== ld && locks.indexOf(d.key) < 0;
              for (const d of byRank.slice().reverse()) {
                if (d.rank <= s.rank || !free(d) || !ok(now[d.key]) || !strongAt(now[d.key], s)) continue;
                const e = byRank.slice().reverse().find((e) => e.rank < s.rank && free(e) && okAt(now[e.key], d) && strongAt(now[e.key], d));
                if (e) { next = now[d.key]; now[d.key] = now[e.key]; delete now[e.key]; break; }
              }
            }
          }
          if (!next && ld && !busy.has(ld) && ok(ld)) next = ld; // the lead last
          if (next) now[s.key] = next;
        });
        const mine = ld && t > sp.s ? Object.keys(now).find((k) => now[k] === ld && locks.indexOf(k) < 0) : null;
        if (mine) { // the lead hands their spot on as soon as someone can take it (someone free, else from a 3rd or 2nd seat) and runs the floor
          const s = byKey[mine], busy = new Set(Object.values(now));
          const ok = (id) => id !== ld && here(p, id, t) && level(person(id), s.pos[3]) && !atLunch(id, t) && !(lunchIn(id, sp) && lunch[id] + CFG.lunchMin > t && !lunchOk(s.pos[3]));
          if (s.n) delete now[mine]; // never an extra hand
          else { // someone free first (the strongest), else from the 2nd or 3rd seat that matters least; a key spot only to someone strong there
            const seatOf = {};
            for (const k in now) seatOf[now[k]] = byKey[k];
            const who = crew.filter((id) => ok(id) && (!critical(s.pos[3]) || rating(person(id), s.pos[3]) >= S().minKey) && (!busy.has(id) || seatOf[id].n && locks.indexOf(seatOf[id].key) < 0))
              .sort((a, b) => busy.has(a) - busy.has(b) || (seatOf[a] ? seatOf[a].rank : 0) - (seatOf[b] ? seatOf[b].rank : 0) || rating(person(b), s.pos[3]) - rating(person(a), s.pos[3]))[0];
            if (who) { if (busy.has(who)) delete now[seatOf[who].key]; now[mine] = who; }
          }
        }
        all.forEach((s) => {
          if (!openAt(p, s, t)) return; // closed then: no part on the board
          const list = segs[s.key], last = list[list.length - 1], id = now[s.key] || null;
          if (last && last.r === r && last.id === id && last.e === t) last.e = t + 30; else list.push({ id, s: t, e: t + 30, r });
        });
      }
    });
    const slotAt = (id, t) => all.find((s) => segs[s.key].some((g) => g.id === id && g.s <= t && t < g.e)) || null;
    const lunches = crew.filter((id) => lunch[id] != null).map((id) => ({ id, t: lunch[id], slot: slotAt(id, lunch[id]) }))
      .sort((a, b) => a.t - b.t || nameOf(a.id).localeCompare(nameOf(b.id)));
    const openIn = (pos, i) => all.some((s) => s.pos === pos && segs[s.key].some((g) => g.r === i)); // the spot has a seat open in rotation i
    return { T, spans: sps, slots: all, segs, lunches, slotAt, openIn };
  }

  /* lunch times: spread out, inside each person's window, where they are already on a shared spot if possible */
  function planLunches(p) {
    const tl = timeline(p), out = {}, load = {}, groupOut = {};
    const people = crewOf(p).map((id) => ({ id, w: lunchWindow(p, id) })).filter((x) => x.w.length)
      .sort((a, b) => a.w.length - b.w.length || a.w[a.w.length - 1] - b.w[b.w.length - 1]);
    const take = (id, t) => {
      out[id] = t;
      lunchHalves(t).forEach((m) => { const sl = tl.slotAt(id, m); load[m] = (load[m] || 0) + 1; if (sl) groupOut[m + '|' + sl.pos[5]] = 1; });
    };
    people.forEach(({ id, w }) => {
      const set = p.lunchSet[id];
      if (set != null && w.indexOf(set) >= 0) { take(id, set); return; }
      const mid = (w[0] + w[w.length - 1]) / 2;
      let best = null;
      w.forEach((t) => {
        let busy = 0, key = false, clash = false;
        lunchHalves(t).forEach((m) => {
          const sl = tl.slotAt(id, m), g = sl ? sl.pos[5] : null;
          busy = Math.max(busy, load[m] || 0);
          if (sl && !lunchOk(sl.pos[3])) key = true; // would have to move off a key spot
          if (g && S().onePerGroup && groupOut[m + '|' + g]) clash = true;
        });
        let score = busy * 4 + Math.abs(t - mid) / 60 + rnd() * 0.2;
        if (key) score += 6;
        if (clash) score += 10;
        if (!best || score < best.score) best = { t, score };
      });
      take(id, best.t);
    });
    return out;
  }
  function findClash(tl) {
    const seen = {};
    for (const b of tl.lunches) for (const m of lunchHalves(b.t)) {
      const sl = tl.slotAt(b.id, m);
      if (!sl || !lunchOk(sl.pos[3])) continue;
      const k = m + '|' + sl.pos[5];
      if (seen[k] && seen[k] !== b.id) return { x: b.id, t: b.t, m, g: sl.pos[5], other: seen[k] };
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
      const i = spanOf(tl.spans, c.m), sp = tl.spans[i]; // the rotation where the two are out together
      const outAt = (t, m) => lunchHalves(t).indexOf(m) >= 0;
      const groupAt = (id, m) => { const sl = tl.slotAt(id, m); return sl && sl.pos[5]; };
      const groupOut = (t2) => tl.lunches.some((b) => b.id !== c.x && lunchHalves(t2).some((m) => outAt(b.t, m) && groupAt(b.id, m) === c.g));
      // a new time for this lunch, all of it inside this rotation (the next one was planned without it)
      const alt = p.lunchSet[c.x] != null ? null : lunchWindow(p, c.x).filter((t2) => t2 !== c.t && lunchHalves(t2).every((m) => m >= sp.s && m < sp.e) && !groupOut(t2)).sort((a, b) => Math.abs(a - c.t) - Math.abs(b - c.t))[0];
      if (alt != null) { p.lunch[c.x] = alt; continue; }
      const r = p.rounds[i], kx = Object.keys(r.assign).find((k) => r.assign[k] === c.x && posOf(k));
      if (kx && r.locks.indexOf(kx) < 0) {
        const sx = posOf(kx), out = new Set(tl.lunches.filter((b) => outAt(b.t, c.m) && groupAt(b.id, c.m)).map((b) => groupAt(b.id, c.m)));
        const ky = Object.keys(r.assign).find((k) => {
          const y = r.assign[k], sy = posOf(k);
          return sy && y !== c.x && r.locks.indexOf(k) < 0 && lunchOk(sy[3]) && sy[5] !== c.g && !out.has(sy[5]) && level(person(c.x), sy[3]) && level(person(y), sx[3]) && !outAt(p.lunch[y], c.m);
        });
        if (ky) { const y = r.assign[ky]; r.assign[ky] = c.x; r.assign[kx] = y; continue; }
      }
      return; // cannot fix it: it shows as a warning
    }
  }
  /* still two out from one team (mostly with 1-hour lunches): move one of the two lunches anywhere in its window to where its team has nobody out */
  function spreadLunches(p) {
    let moved = false;
    for (let pass = 0; pass < 30; pass++) {
      const tl = timeline(p), c = findClash(tl);
      if (!c) break;
      const groupAt = (id, m) => { const sl = tl.slotAt(id, m); return sl && lunchOk(sl.pos[3]) ? sl.pos[5] : null; };
      const cost = (id, t2) => lunchHalves(t2).reduce((n, m) => {
        const g = groupAt(id, m);
        return n + (g ? tl.lunches.filter((b) => b.id !== id && lunchHalves(b.t).indexOf(m) >= 0 && groupAt(b.id, m) === g).length : 0.5);
      }, 0);
      const best = [c.x, c.other].filter((id) => p.lunchSet[id] == null)
        .flatMap((id) => lunchWindow(p, id).filter((t2) => t2 !== p.lunch[id]).map((t2) => ({ id, t2, n: cost(id, t2) })))
        .sort((a, b) => a.n - b.n || Math.abs(a.t2 - p.lunch[a.id]) - Math.abs(b.t2 - p.lunch[b.id]))[0];
      if (!best || best.n >= 1) break;
      p.lunch[best.id] = best.t2; moved = true;
    }
    return moved;
  }
  function fill(reshuffle) {
    const p = plan();
    if (!crewOf(p).length) return;
    if (reshuffle || !p.seed) p.seed = Math.floor(Math.random() * 1e9);
    delete p.cuts; delete p.kept; // a fresh board: its own rotation times
    if (lastChange && lastChange.date === date) lastChange = null;
    freezeTimes(p, state.people, S());
    const n = spans(p).length;
    rnd = mulberry(p.seed);
    p.lunch = {};
    for (let i = 0; i < n; i++) p.rounds[i] = buildRound(p, i, null); // a first draft
    p.rounds.length = n;
    p.lunch = planLunches(p); // lunches that fit the draft
    rnd = mulberry(p.seed + 1);
    for (let i = 0; i < n; i++) p.rounds[i] = buildRound(p, i, p.lunch); // and the real rotations, with the lunch rules
    fixLunchGroups(p);
    if (S().onePerGroup && findClash(timeline(p))) { // then plan the rotations again around the moved lunches, and keep the try with the fewest left
      const clashes = () => { const tl = timeline(p), seen = {}; let n2 = 0; tl.lunches.forEach((b) => lunchHalves(b.t).forEach((m) => { const sl = tl.slotAt(b.id, m); if (!sl || !lunchOk(sl.pos[3])) return; const k = m + '|' + sl.pos[5]; if (seen[k]) n2++; seen[k] = 1; })); return n2; };
      let best = { n: clashes(), rounds: clone(p.rounds), lunch: clone(p.lunch) };
      for (let tries = 0; tries < 3 && best.n && spreadLunches(p); tries++) {
        for (let i = 0; i < n; i++) p.rounds[i] = buildRound(p, i, p.lunch);
        fixLunchGroups(p);
        const now = clashes();
        if (now < best.n) best = { n: now, rounds: clone(p.rounds), lunch: clone(p.lunch) };
      }
      p.rounds = best.rounds; p.lunch = best.lunch;
    }
    p.done = true;
    rnd = Math.random;
    save();
  }
  const refill = () => { const p = peek(); if (p.done && crewOf(p).length) fill(false); else if (p.done) { p.done = false; p.rounds = []; p.lunch = {}; } };

  /* ---------- changes on a made board (Luis asked): someone is not coming, comes in later, leaves early, or an extra person
     comes. The board is not made again: the rotation times stay, rotations that are over stay as they were, everyone else keeps
     their spot and their lunch, and only what changed is filled: by someone free and trained, or, for a key spot, by moving
     someone over from a shared spot. A lunch that no longer fits is planned again. "Shuffle again" still makes a fresh board. */
  let lastChange = null; // the newest change, for the card with Undo (this visit only)
  const clashCount = (q) => { const tl = timeline(q), seen = {}; let n = 0; tl.lunches.forEach((b) => lunchHalves(b.t).forEach((m) => { const sl = tl.slotAt(b.id, m); if (!sl || !lunchOk(sl.pos[3])) return; const k = m + '|' + sl.pos[5]; if (seen[k]) n++; seen[k] = 1; })); return n; };
  function keepFill(before) {
    const p = plan();
    if (!crewOf(p).length) { p.done = false; p.rounds = []; p.lunch = {}; delete p.cuts; delete p.kept; return; }
    freezeTimes(p, state.people, S());
    const oldSp = spans(before);
    if (!p.cuts && oldSp.length) p.cuts = [oldSp[0].s].concat(oldSp.map((x) => x.e));
    const sps = spans(p), n = sps.length, now = date === dayFrom(0) ? nowMin() : -1;
    const keeps = sps.map((sp) => { // the rotation that had most of this one's time
      let best = -1, most = 0;
      oldSp.forEach((o, k) => { const m = Math.min(o.e, sp.e) - Math.max(o.s, sp.s); if (m > most) { most = m; best = k; } });
      return clone(best >= 0 && before.rounds[best] || emptyRound());
    });
    const tb = timeline(before);
    const heldAt = (i) => { // who stood on each spot when rotation i starts, as the board showed it (people filled in mid-rotation too)
      const k = clone(keeps[i]), a = {}, used = new Set(), t = sps[i].s;
      tb.slots.forEach((s) => { const g = tb.segs[s.key].find((x) => x.s <= t && t < x.e); if (g && g.id) { a[s.key] = g.id; used.add(g.id); } });
      for (const key in k.assign) if (!a[key] && !used.has(k.assign[key])) { a[key] = k.assign[key]; used.add(k.assign[key]); }
      k.had = k.assign; // what the plan had on each spot (a key spot it had someone on stays filled, even if the board showed it empty)
      k.assign = a;
      return k;
    };
    rnd = mulberry((p.seed || 1) + 7);
    const own = p.lunchSet, set = Object.assign({}, own), was = before.lunch || {};
    crewOf(p).forEach((id) => { if (set[id] == null && was[id] != null && lunchWindow(p, id).indexOf(was[id]) >= 0) set[id] = was[id]; }); // lunches that still fit stay
    p.lunchSet = set; // only for planning: lunches that stay count as picked
    p.rounds = keeps.map(clone);
    p.lunch = planLunches(p);
    crewOf(p).forEach((id) => { if (p.lunch[id] == null && was[id] != null && was[id] < now) p.lunch[id] = was[id]; }); // a lunch already had stays had
    const holdLate = (i, r) => { // people who come in during rotation i go back to the spot the board gave them when they came in
      const sp = sps[i], used = new Set(Object.values(r.assign));
      crewOf(p).forEach((id) => {
        const T = timeOf(p, id), sl = T.s > sp.s && T.s < sp.e && !used.has(id) ? tb.slotAt(id, T.s) : null;
        if (!sl || r.assign[sl.key] || !openAt(p, sl, T.s) || !level(person(id), sl.pos[3]) || (!lunchOk(sl.pos[3]) && lunchInSpan(p.lunch[id], sp))) return;
        r.assign[sl.key] = id; used.add(id);
      });
      return r;
    };
    for (let i = 0; i < n; i++) p.rounds[i] = sps[i].e <= now ? keeps[i] : holdLate(i, buildRound(p, i, p.lunch, heldAt(i)));
    p.rounds.length = n;
    if (clashCount(p) > clashCount(before)) fixLunchGroups(p); // only if this change put two of a team out together
    for (let i = 0; i < n; i++) if (sps[i].e <= now) p.rounds[i] = clone(keeps[i]); // rotations that are over stay as they were
    p.lunchSet = own;
    p.done = true; p.kept = true;
    rnd = Math.random;
    save();
  }
  /* what changed, for her to read: who (the reason), then each spot that has someone else now and each lunch that moved.
     Spots are compared as groups of people (two people trading BnB seats is no change); rotations that are over are left out */
  function diffBoards(before, after) {
    const tb = timeline(before), ta = timeline(after), now = date === dayFrom(0) ? nowMin() : -1, out = { who: [], spots: [], lunch: [] };
    const fmt = (ids) => ids.map(nameOf).join(' & ');
    const Tb = (id) => (crewOf(before).indexOf(id) >= 0 ? timeOf(before, id) : null), Ta = (id) => (crewOf(after).indexOf(id) >= 0 ? timeOf(after, id) : null);
    new Set(crewOf(before).concat(crewOf(after))).forEach((id) => {
      const b = Tb(id), a = Ta(id);
      if (b && !a) out.who.push(nameOf(id) + ' is not coming');
      else if (!b && a) out.who.push(nameOf(id) + ' added, ' + fromTo(a.rs, a.re));
      else if (a.rs !== b.rs && a.re !== b.re) out.who.push(nameOf(id) + ' now ' + fromTo(a.rs, a.re) + ' (was ' + fromTo(b.rs, b.re) + ')');
      else if (a.rs !== b.rs) out.who.push(nameOf(id) + (a.rs > b.rs ? ' comes in late, at ' : ' comes in at ') + clock(a.rs) + ' (was ' + clock(b.rs) + ')');
      else if (a.re !== b.re) out.who.push(nameOf(id) + (a.re < b.re ? ' leaves early, at ' : ' leaves at ') + clock(a.re) + ' (was ' + clock(b.re) + ')');
    });
    const at = (tl, pos, t) => tl.slots.filter((s) => s.pos === pos).map((s) => (tl.segs[s.key].find((g) => g.s <= t && t < g.e) || {}).id).filter(Boolean);
    const all = ta.spans.concat(tb.spans), t0 = Math.min(...all.map((x) => x.s)), t1 = Math.max(...all.map((x) => x.e));
    const closedAt = (tl, pos, t) => !tl.slots.some((s) => s.pos === pos && tl.segs[s.key].some((g) => g.s <= t && t < g.e)); // a spot change closed it
    POS.filter((pos) => ta.slots.concat(tb.slots).some((s) => s.pos === pos)).forEach((pos) => {
      let cur = null;
      for (let t = t0; t <= t1; t += 30) {
        let sig = null, add = [], gone = [];
        if (t < t1 && t >= now) {
          const A = at(ta, pos, t), B = at(tb, pos, t);
          add = A.filter((id) => B.indexOf(id) < 0); gone = B.filter((id) => A.indexOf(id) < 0);
          if (add.length || gone.length) sig = add.join() + '|' + gone.join() + '|' + (A.length ? 1 : 0) + (closedAt(ta, pos, t) ? '|x' : '');
        }
        if (cur && cur.sig === sig) { cur.e = t + 30; continue; }
        if (cur) out.spots.push(cur);
        cur = sig ? { sig, pos, s: t, e: t + 30, add, gone, none: !at(ta, pos, t).length, closed: closedAt(ta, pos, t) && !closedAt(tb, pos, t) } : null;
      }
    });
    out.spots = out.spots.sort((a, b) => a.s - b.s || POS.indexOf(a.pos) - POS.indexOf(b.pos)).map((c) => c.pos[1] + ' ' + fromTo(c.s, c.e) + ': ' +
      (c.add.length ? fmt(c.add) + (c.gone.length ? ' instead of ' + fmt(c.gone) : ' added') : (c.closed ? 'closed' : c.none ? 'nobody' : 'one fewer') + ' (was ' + fmt(c.gone) + ')'));
    crewOf(after).forEach((id) => {
      const a = after.lunch[id], b = (before.lunch || {})[id];
      if (a === b || a == null && b == null) return;
      out.lunch.push('Lunch: ' + nameOf(id) + (a == null ? ' none now' : ' at ' + clock(a)) + (b == null ? '' : ' (was ' + clock(b) + ')'));
    });
    return out;
  }
  /* a change to who works or when: on a made board, keep it (keepFill) and remember what changed; otherwise as before */
  function adjust(fn, why) {
    const p = plan();
    if (!p.done || !crewOf(p).length) { fn(p); changed(); return; }
    const before = clone(p);
    fn(p);
    keepFill(before);
    lastChange = Object.assign({ date, before }, diffBoards(before, peek()));
    if (!lastChange.who.length && why) lastChange.who = [why];
    renderShift();
    const n = lastChange.spots.length;
    say(peek().done ? 'Board kept: ' + (n ? n + (n === 1 ? ' change' : ' changes') + ', everyone else stays.' : 'nobody else moves.') : 'Nobody is working now, so the board is cleared.');
  }
  /* a Team change that touches boards already made (someone set to No for a spot, someone removed): each board from today on
     whose crew it touches is kept as with out or late (keepFill), so only that person's spots change. Returns how many changed. */
  function keepMade(touch) {
    const d0 = date, v0 = view, t = dayFrom(0);
    let n = 0;
    try {
      Object.keys(state.plans).filter((d) => d >= t && state.plans[d] && state.plans[d].done).sort().forEach((d) => {
        date = d;
        const p = plan(), before = clone(p);
        if (!touch(p)) return;
        keepFill(before);
        const c = diffBoards(before, peek());
        if (c.spots.length || c.lunch.length || !peek().done) n++;
        if (lastChange && lastChange.date === d) lastChange = null; // its Undo would bring back the old team
      });
    } finally { date = d0; view = v0; }
    return n;
  }
  function onSkill(id, k) { // how many boards made for today and later have this person on a spot of this type, from now on
    const t = dayFrom(0);
    return Object.keys(state.plans).filter((d) => d >= t && state.plans[d] && state.plans[d].done).filter((d) => {
      const p = fixPlan(state.plans[d]), tl = timeline(p), from = d === t ? nowMin() - 30 : -1;
      return tl.slots.some((s) => s.pos[3] === k && tl.segs[s.key].some((g) => g.id === id && g.e > from));
    }).length;
  }
  function undoChange() {
    if (!lastChange) return;
    state.plans[lastChange.date] = lastChange.before;
    lastChange = null;
    save(); renderShift(); say('Undone: the board is back as it was.');
  }

  function lineup(p, tl, i) {
    const sp = tl.spans[i], r = p.rounds[i] || emptyRound();
    const busyAt = (id, t) => tl.slots.some((s) => tl.segs[s.key].some((g) => g.id === id && g.s <= t && t < g.e));
    const shadows = tl.slots.filter((s) => { const id = r.shadow[s.key]; return id && r.assign[s.key] && here(p, id, sp.s) && !busyAt(id, sp.s); }).map((s) => ({ slot: s, id: r.shadow[s.key], with: r.assign[s.key] }));
    const learning = new Set(shadows.map((x) => x.id));
    // extras: here but not on a spot when they start this rotation (more people than spots); they may pick one up later
    const floats = crewOf(p).filter((id) => { const T = tl.T[id]; return T.s < sp.e && T.e > sp.s && !learning.has(id) && !busyAt(id, Math.max(sp.s, T.s)); });
    // someone whose spot closed partway through (a machine down) and who has no other spot is an extra from then on
    const from = new Map();
    crewOf(p).forEach((id) => {
      const T = tl.T[id];
      if (T.s >= sp.e || T.e <= sp.s || learning.has(id) || floats.indexOf(id) >= 0) return;
      for (let t = Math.max(sp.s, T.s) + 30; t < Math.min(sp.e, T.e); t += 30) if (!busyAt(id, t)) { from.set(id, t); break; }
    });
    floats.push(...from.keys());
    const leads = new Set(floats.filter((id) => leadAt(p, from.get(id) || Math.max(sp.s, tl.T[id].s)) === id)); // from: they took over partway
    return { shadows, floats, extras: extraSpots(tl, i, floats, from, leads) };
  }
  /* each extra gets a shared spot to help on (BnB, Text, Lane, Expo; never one marked No): the one they pick up later if it is
     shared, else the one with the fewest extras, then the one they are best at. Only words on the board: the plan does not change. */
  function extraSpots(tl, i, floats, from, leads) {
    const out = new Map(), load = {}, shared = POS.filter((pos) => tl.openIn(pos, i) && lunchOk(pos[3])); // open spots only (not a closed Text 2)
    floats.slice().sort((a, b) => tl.T[a].s - tl.T[b].s || nameOf(a).localeCompare(nameOf(b))).forEach((id) => {
      const per = person(id), t0 = (from && from.get(id)) || 0;
      let next = null; // the set spot they pick up later in this rotation
      tl.slots.forEach((s) => tl.segs[s.key].forEach((g) => { if (g.r === i && g.id === id && g.s > t0 && (!next || g.s < next.t)) next = { t: g.s, pos: s.pos }; }));
      if (leads && leads.has(id)) { out.set(id, { pos: null, label: 'lead, runs the floor', next, from: t0 || null }); return; }
      const can = shared.filter((pos) => level(per, pos[3]));
      const pos = (next && can.indexOf(next.pos) >= 0 ? next.pos : null)
        || can.slice().sort((a, b) => (load[a[0]] || 0) - (load[b[0]] || 0) || rating(per, b[3]) - rating(per, a[3]) || shared.indexOf(a) - shared.indexOf(b))[0]
        || POS.filter((x) => tl.openIn(x, i) && level(per, x[3])).sort((a, b) => rating(per, b[3]) - rating(per, a[3]))[0] || null;
      if (pos) load[pos[0]] = (load[pos[0]] || 0) + 1;
      out.set(id, { pos, label: pos ? 'extra on ' + pos[1] : 'help where needed', next, from: t0 || null });
    });
    return out;
  }
  const cap = (t) => t.replace(/^./, (c) => c.toUpperCase());
  /* "Ava* (in at 7, then Lane 1 at 9:30)" */
  const extraName = (tl, sp, id, x, starred) => {
    const more = (x && x.from ? ['from ' + hour(x.from)] : tl.T[id].s > sp.s ? ['in at ' + hour(tl.T[id].rs)] : []).concat(x && x.next ? ['then ' + x.next.pos[1] + ' at ' + hour(x.next.t)] : []);
    return nameOf(id) + (starred && starred.has(id) ? '*' : '') + (more.length ? ' (' + more.join(', ') + ')' : '');
  };
  /* the seats a crew this size is expected to fill (Luis asked: not every day has 20 people): at each half hour, one seat per
     person on the floor then (here, not at lunch, with a spot they can work), in the order the board fills them (top to bottom
     on the Developer page; first seats before second ones). Someone whose lunch in that rotation is still ahead only counts for a
     shared spot, as the board places them. A seat outside that is not counted as open. */
  function expected(p, tl) {
    const crew = crewOf(p), lunch = p.lunch || {}, memo = {};
    const order = tl.slots.slice().sort((a, b) => b.rank - a.rank);
    return (key, m) => {
      if (!memo[m]) {
        const sp = tl.spans.find((x) => x.s <= m && m < x.e), set = memo[m] = new Set();
        const all = crew.filter((id) => here(p, id, m) && !(lunch[id] != null && lunch[id] <= m && m < lunch[id] + CFG.lunchMin) && SKILLS.some(([k]) => level(person(id), k)));
        const ld = leadAt(p, m), lead = all.indexOf(ld) >= 0 ? ld : null, floor = lead ? all.filter((id) => id !== lead) : all;
        const ahead = (id) => sp && lunchInSpan(lunch[id], sp) && lunch[id] + CFG.lunchMin > m;
        let l = floor.filter(ahead).length, f = floor.length - l, g = lead ? 1 : 0; // the lead counts only for a spot's first seat nobody else has
        order.forEach((s) => {
          if (!openAt(p, s, m) || s.opt) return; // an optional seat is never counted as open
          if (!lunchOk(s.pos[3])) { if (f) { f--; set.add(s.key); } else if (g && !s.n && !ahead(lead)) { g = 0; set.add(s.key); } }
          else if (l) { l--; set.add(s.key); } else if (f) { f--; set.add(s.key); } else if (g && !s.n) { g = 0; set.add(s.key); }
        });
      }
      return memo[m].has(key);
    };
  }
  const wanted = (exp, key, g) => { for (let m = g.s; m < g.e; m += 30) if (exp(key, m)) return true; return false; }; // an empty part a crew this size should fill
  function problems(p, tl, i) {
    const out = [], sp = tl.spans[i], exp = expected(p, tl);
    const open = tl.slots.filter((s) => tl.segs[s.key].some((g) => g.r === i && !g.id && wanted(exp, s.key, g)));
    const names = (list) => [...new Set(list.map((s) => s.pos[1]))].join(', ');
    if (open.some((s) => !s.n)) out.push('Nobody on ' + names(open.filter((s) => !s.n)) + ' for part of this rotation: nobody trained is free then.');
    if (open.some((s) => s.n)) out.push({ note: 'Not enough people yet for every seat on ' + names(open.filter((s) => s.n)) + '.' });
    tl.slots.forEach((s) => {
      if (!critical(s.pos[3])) return;
      tl.segs[s.key].filter((g) => g.r === i && g.id).forEach((g) => { if (rating(person(g.id), s.pos[3]) < S().minKey && !(p.rounds[i] && p.rounds[i].practice[s.key] === g.id)) out.push(nameOf(g.id) + ' is on ' + s.pos[1] + ' but is not strong there yet: nobody stronger is free.'); });
    });
    const halvesHere = (b) => lunchHalves(b.t).filter((m) => m >= sp.s && m < sp.e).map((m) => ({ m, sl: tl.slotAt(b.id, m) }));
    tl.lunches.forEach((b) => {
      const bad = halvesHere(b).find((x) => x.sl && !lunchOk(x.sl.pos[3]));
      if (bad) out.push(nameOf(b.id) + ' has lunch at ' + hour(b.t) + ' but is on ' + bad.sl.pos[1] + '. Move them to a shared spot or change the lunch.');
    });
    if (S().onePerGroup) {
      const seen = {}, said = {};
      tl.lunches.forEach((b) => halvesHere(b).forEach(({ m, sl }) => {
        if (!sl || !lunchOk(sl.pos[3])) return;
        const k = m + '|' + sl.pos[5], o = seen[k];
        if (o && o !== b.id && !said[o + '|' + b.id]) { said[o + '|' + b.id] = 1; out.push(nameOf(o) + ' and ' + nameOf(b.id) + ' are both out from ' + sl.pos[6] + ' at ' + hour(m) + '.'); }
        seen[k] = b.id;
      }));
    }
    return out;
  }

  /* the coverage check (Luis asked): every spot with nobody on it for part of the day, all day at once, so a gap on another
     rotation's tab is never missed. Spots with more than one person (BnB, Text) only count their first person, and only the
     spots a crew this size is expected to fill count (expected): 6 people are not short for Lane 2. */
  function gaps(p, tl) {
    const out = [], exp = expected(p, tl);
    tl.slots.filter((s) => !s.n).forEach((s) => {
      const list = [];
      tl.segs[s.key].forEach((g) => {
        if (g.id) return;
        for (let m = g.s; m < g.e; m += 30) {
          if (!exp(s.key, m)) continue;
          const last = list[list.length - 1];
          if (last && last.e === m) last.e = m + 30; else list.push({ s: m, e: m + 30, r: g.r });
        }
      });
      if (list.length) out.push({ pos: s.pos, list });
    });
    return out;
  }
  const ampm = (m) => (m % 1440 < 720 ? ' AM' : ' PM');
  const fromTo = (s, e) => hour(s) + (ampm(s) === ampm(e) ? '' : ampm(s)) + '\u2013' + hour(e) + ampm(e); // "6–7 AM", "11:30 AM–1 PM"
  const gapText = (g) => g.pos[1] + ' ' + g.list.map((x) => fromTo(x.s, x.e)).join(', ');
  const gapsFor = (d) => (madeFor(d) ? gaps(fixPlan(state.plans[d]), timeline(fixPlan(state.plans[d]))) : []);
  /* who could take an open spot for one rotation: here all of it, trained for it, not on lunch from it, and not on a key spot
     (that would only open another): extras first, then someone on a 2nd or 3rd seat, then, for a key spot only, someone on the
     first seat of a shared spot (a shared spot is never filled by opening another); best first */
  function coverFor(p, tl, pos, r) {
    const sp = tl.spans[r], skill = pos[3];
    return crewOf(p).filter((id) => here(p, id, sp.s) && here(p, id, sp.e - 30) && level(person(id), skill) && !(!lunchOk(skill) && lunchInSpan(p.lunch[id], sp)))
      .map((id) => ({ id, sl: tl.slotAt(id, sp.s) }))
      .filter((c) => !c.sl || (lunchOk(c.sl.pos[3]) && c.sl.pos !== pos && (c.sl.n || !lunchOk(skill))))
      .sort((a, b) => (a.sl ? (a.sl.n ? 1 : 2) : 0) - (b.sl ? (b.sl.n ? 1 : 2) : 0) || rating(person(b.id), skill) - rating(person(a.id), skill))
      .slice(0, 2);
  }
  /* the "Someone out or late?" sheet: pick who, then not coming, coming in later or leaving early (or an extra person and
     their time); Done changes the board with adjust, so everyone else stays where they are */
  let ol = null; // { ids: [crew picked], kind: 'out' | 'late' | 'early', t } or { add: id, kind: 'add', s, h }
  function openOl() { delete finds.olWho; delete finds.olExtra; ol = { ids: [] }; renderOl(); $('ol').hidden = false; }
  function closeOl() { $('ol').hidden = true; ol = null; }
  const whoList = (xs) => (xs.length > 1 ? xs.slice(0, -1).join(', ') + ' or ' + xs[xs.length - 1] : xs.join(''));
  const whoText = (ids) => (ids.length > 3 ? ids.slice(0, 2).map(nameOf).join(', ') + ' and ' + (ids.length - 2) + ' more' : ids.length > 1 ? ids.slice(0, -1).map(nameOf).join(', ') + ' and ' + nameOf(ids[ids.length - 1]) : ids.map(nameOf).join(''));
  function renderOl() {
    if (!ol) return;
    const p = peek(), day = dayWord(date), kids = [], now = nowHalf(), ids = ol.ids || [];
    $('olTitle').textContent = 'Out or late \u00b7 ' + day;
    const crew = crewOf(p).slice().sort((a, b) => timeOf(p, a).rs - timeOf(p, b).rs || nameOf(a).localeCompare(nameOf(b)));
    // several at once (a slow day: five sent home together): one change, one card, one Undo
    const whoChips = el('div', { className: 'chips', id: 'olWho' }, ...crew.map((id) => { const T = timeOf(p, id); return nameChip(nameOf(id) + ' \u00b7 ' + hour(T.rs) + '\u2013' + hour(T.re), ids.indexOf(id) >= 0, () => { const x = ids.indexOf(id) >= 0 ? ids.filter((y) => y !== id) : ids.concat([id]); ol = { ids: x, kind: ol.kind === 'add' ? null : ol.kind }; renderOl(); }, '', nameOf(id)); }));
    kids.push(el('p', { className: 'au-lbl', textContent: 'Who? Pick one or more' }), findIn('olWho', whoChips, { multi: true }), whoChips);
    let note = 'Pick who it is.';
    if (ids.length) {
      const Ts = ids.map((id) => timeOf(p, id)), many = ids.length > 1, who = whoText(ids), T = Ts[0];
      const s0 = Math.max(...Ts.map((x) => x.rs)), e0 = Math.min(...Ts.map((x) => x.re)); // times that work for everyone picked
      kids.push(el('p', { className: 'au-lbl', textContent: many ? ids.length + ' people \u00b7 ' + who : who + ' \u00b7 ' + fromTo(T.rs, T.re) }),
        el('div', { className: 'ol-opts' }, ...[['out', 'Not coming'], ['late', 'Coming in later'], ['early', 'Leaving early']].map(([k, label]) => {
          const b = el('button', { className: 'ol-opt', type: 'button', textContent: label });
          b.setAttribute('aria-pressed', String(ol.kind === k));
          b.onclick = () => { ol.kind = k; ol.t = null; renderOl(); };
          return b;
        })));
      if (ol.kind === 'late' || ol.kind === 'early') {
        // any quarter hour (today: from the half hour it is now; someone sent home sick at 10:15 can leave at 10:00 or later);
        // the half hours are chips, every quarter hour is in "Other time"
        const qs = [], lo = Math.max(Math.ceil((s0 + 15) / 15) * 15, now), hi = ol.kind === 'late' ? e0 - 60 : e0 - 15;
        const onBoard = (a, b) => Math.floor(b / 30) * 30 - Math.ceil(a / 30) * 30; // minutes the board can use (it plans in half hours)
        for (let t = lo; t <= hi; t += 15) if (ol.kind === 'late' ? onBoard(t, e0) >= 60 : onBoard(s0, t) >= 30) qs.push(t);
        const ts = qs.filter((t) => t % 30 === 0);
        if (ol.t != null && qs.indexOf(ol.t) < 0) ol.t = null;
        const other = el('select', { className: 'ol-other' });
        other.setAttribute('aria-label', 'Other time');
        other.append(el('option', { value: '', textContent: 'Other time\u2026' }), ...qs.map((t) => el('option', { value: t, textContent: clock(t) })));
        other.value = ol.t != null && ts.indexOf(ol.t) < 0 ? String(ol.t) : '';
        other.onchange = () => { if (other.value !== '') { ol.t = Number(other.value); renderOl(); } };
        kids.push(el('p', { className: 'au-lbl', textContent: ol.kind === 'late' ? 'Comes in at' : 'Leaves at' }),
          qs.length ? el('div', { className: 'chips' }, ...ts.map((t) => chip((t === now ? 'Now, ' : '') + clock(t), ol.t === t, () => { ol.t = t; renderOl(); }, 'small')), other)
            : el('p', { className: 'note', textContent: many ? 'Their times are too different to change together: pick them one at a time.' : 'The shift is too short to change.' }));
      }
      const hrs = (s, e) => ' (' + half((e - s) / 60) + ' h' + ((e - s) / 60 > CFG.lunchOver ? '' : ', no lunch') + ')';
      note = !ol.kind ? 'What happened?'
        : ol.kind === 'out' ? who + (many ? ' come' : ' comes') + ' off the board. Everyone else stays where they are.'
          : ol.t == null ? 'Pick the time.'
            : ol.kind === 'late' ? who + (many ? ' come in at ' : ' comes in at ') + clock(ol.t) + (many ? '.' : ', still leaves at ' + clock(T.re) + hrs(ol.t, T.re) + '.') + ' Everyone else stays.'
              : who + (many ? ' leave at ' : ' leaves at ') + clock(ol.t) + (many ? '.' : ' instead of ' + clock(T.re) + hrs(T.rs, ol.t) + '.') + ' Everyone else stays.';
    }
    const others = state.people.filter((x) => p.working.indexOf(x.id) < 0).sort(byName);
    if (others.length) {
      const extraChips = el('div', { className: 'chips' }, ...others.map((x) => nameChip(nameOf(x.id), ol.add === x.id, () => { const T = timeFor(p, x.id, x, S()); ol = { ids: [], add: x.id, kind: 'add', s: T.rs, h: T.rh }; renderOl(); }, 'small')));
      kids.push(el('p', { className: 'au-lbl', textContent: 'Someone extra coming in?' }), findIn('olExtra', extraChips), extraChips);
      if (ol.kind === 'add') {
        const name = nameOf(ol.add);
        kids.push(el('div', { className: 'trow tp-row ol-time' }, el('span', { textContent: name + ' comes in' }),
          timeButton(ol.s, ol.h, name, name + ' \u00b7 ' + day, (s, h) => { if (ol) { ol.s = s; ol.h = h; renderOl(); } }, null, person(ol.add))));
        note = name + ' joins ' + span(ol.s, ol.h) + ', on empty spots first. Everyone else stays.';
      }
    }
    kids.push(el('p', { className: 'note ol-note', textContent: note }));
    $('olBody').replaceChildren(...kids);
    $('olDone').disabled = !(ol.kind === 'add' ? ol.add : ids.length && (ol.kind === 'out' || (ol.kind === 'late' || ol.kind === 'early') && ol.t != null));
  }
  function applyOl() {
    const o = ol;
    if (!o || !o.kind || (o.kind === 'add' ? !o.add : !o.ids.length || (o.kind === 'late' || o.kind === 'early') && o.t == null)) return;
    closeOl();
    view = null;
    adjust((q) => {
      if (o.kind === 'add') { if (q.working.indexOf(o.add) < 0) q.working.push(o.add); q.times[o.add] = { s: o.s, h: o.h }; return; }
      o.ids.forEach((id) => {
        const T = timeOf(q, id);
        if (o.kind === 'out') q.working = q.working.filter((x) => x !== id);
        else if (o.kind === 'late') q.times[id] = Object.assign({}, q.times[id], { s: o.t, h: (T.re - o.t) / 60 });
        else q.times[id] = Object.assign({}, q.times[id], { s: T.rs, h: (o.t - T.rs) / 60 });
      });
    });
    if (page !== 'board') go('board');
  }
  /* the card after a change on a made board: who changed, what moved, Undo */
  function changeCard() {
    const c = lastChange;
    if (!c || c.date !== date) return null;
    const lines = c.spots.concat(c.lunch), box = el('div', { className: 'chg', role: 'status' }, el('b', { textContent: c.who.join(' \u00b7 ') || 'Board changed' }));
    box.append(el('p', { className: 'chg-sub', textContent: lines.length ? 'Everyone else stays where they were. What changed:' : 'Nobody else moves.' }));
    const shown = c.all ? lines : lines.slice(0, 8);
    shown.forEach((t) => box.append(el('div', { className: 'chg-line', textContent: t })));
    if (shown.length < lines.length) {
      const more = el('button', { className: 'chg-more', type: 'button', textContent: 'Show all ' + lines.length });
      more.onclick = () => { c.all = true; renderShift(); };
      box.append(more);
    }
    const undo = el('button', { className: 'mini', type: 'button', textContent: 'Undo' }), ok = el('button', { className: 'mini', type: 'button', textContent: 'OK' });
    undo.onclick = undoChange; ok.onclick = () => { lastChange = null; renderShift(); };
    if (c.date >= dayFrom(0) && peek().done) { // pictures the crew already has are out of date now (a last-minute add after they were sent)
      const send = el('button', { className: 'pic-btn chg-send', type: 'button' });
      send.innerHTML = svg('send'); send.append('Send the new pictures');
      send.onclick = showPictures;
      box.append(send);
    }
    box.append(el('div', { className: 'chg-btns' }, undo, ok));
    return box;
  }
  /* a time that is probably a slip (6 PM picked for 6 AM): someone who overlaps the rest of the crew by less than an hour, with at
     least 3 people working. Offers the same time 12 hours the other way when that fits with everyone else. */
  function oddTimes(p) {
    const crew = crewOf(p);
    if (crew.length < 3) return [];
    const T = {};
    crew.forEach((id) => { T[id] = timeOf(p, id); });
    const overlap = (id, s, e) => { let n = 0; for (let m = s; m < e; m += 30) if (crew.some((o) => o !== id && T[o].s <= m && m < T[o].e)) n += 30; return n; };
    return crew.filter((id) => overlap(id, T[id].s, T[id].e) < 60).map((id) => {
      const s2 = T[id].rs >= 720 ? T[id].rs - 720 : T[id].rs + 720, ok = s2 >= 240 && s2 + T[id].rh * 60 <= 1500 && overlap(id, Math.ceil(s2 / 30) * 30, s2 + T[id].rh * 60) >= 60;
      return { id, T: T[id], fix: ok ? s2 : null };
    });
  }
  function oddBox(p) {
    const odd = oddTimes(p);
    if (!odd.length) return null;
    const box = el('div', { className: 'cov bad', role: 'status' }, el('b', { textContent: odd.length === 1 ? 'Check ' + nameOf(odd[0].id) + '\u2019s time' : 'Check these times' }));
    odd.forEach((x) => {
      const row = el('div', { className: 'cov-row' }, el('p', { className: 'cov-tip', textContent: nameOf(x.id) + ': ' + fromTo(x.T.rs, x.T.re) + '. Nobody else is working then' + (x.fix != null ? '. Did you mean ' + fromTo(x.fix, x.fix + x.T.rh * 60) + '?' : '.') }));
      if (x.fix != null) {
        const b = el('button', { className: 'mini cov-mv', type: 'button', textContent: 'Make it ' + fromTo(x.fix, x.fix + x.T.rh * 60) });
        b.onclick = () => adjust((q) => { q.times[x.id] = Object.assign({}, q.times[x.id], { s: x.fix, h: x.T.rh }); }, nameOf(x.id) + ' now ' + fromTo(x.fix, x.fix + x.T.rh * 60));
        row.append(b);
      }
      box.append(row);
    });
    return box;
  }
  /* the "Spot closed or rush?" sheet (Luis asked, from the stress tests): a spot closes (a machine down, Text 2 not used today),
     takes one more person for a while (the rush), or goes back to normal. On a made board it goes through adjust, like out or
     late: whoever is on a closed spot moves to an empty spot they are trained for (or helps as an extra), everyone else stays. */
  let sc = null; // { k, kind: 'closed' | 'more' | 'normal', s, e }
  const ALL_DAY = [0, 2880];
  const dayRange = (p) => { const sps = spans(p); return sps.length ? { s: sps[0].s, e: sps[sps.length - 1].e } : { s: S().shiftStart, e: S().shiftStart + S().shiftHours * 60 }; };
  const nowHalf = () => (date === dayFrom(0) ? Math.floor(nowMin() / 30) * 30 : -1);
  function seatText(x, p) { // "Blender closed from 9:30 AM", "Lane 1 one more 7–8 AM", "Text 2 closed all day"
    const D = dayRange(p), pos = posOf(x.k), n = count(x.k);
    const when = x.s <= D.s && x.e >= D.e ? 'all day' : x.s <= D.s ? 'until ' + clock(x.e) : x.e >= D.e ? 'from ' + clock(x.s) : fromTo(x.s, x.e);
    return (pos ? pos[1] : x.k) + (x.n === 0 ? ' closed ' : x.n === n ? ' back to normal ' : x.n > n ? (x.n - n === 1 ? ' one more ' : ' ' + (x.n - n) + ' more ') : ': ' + x.n + ' people ') + when;
  }
  /* ---------- rotation times (Luis asked, Dec 27: free control over the 10–12:30, 12:30–2:30 … rotations) ----------
     She sets where each rotation ends, on the board's half hours, at least 1 hour each; the first starts when the first person comes
     in and the last ends when the last one leaves. Splitting and joining rotations is one tap. Saved for that day (p.myCuts), and the
     board is made again with them, like Shuffle again. */
  let rt = null;
  function openRt() {
    const sps = spans(peek());
    if (!sps.length) return;
    rt = { t0: sps[0].s, t1: sps[sps.length - 1].e, cuts: sps.slice(1).map((x) => x.s) };
    renderRt(); $('rt').hidden = false;
  }
  function closeRt() { $('rt').hidden = true; rt = null; }
  /* every rotation's start and end can be picked (Luis, Dec 27), with AM/PM, on the board's half hours; rotations follow each other, so a
     start moves the rotation before it and an end the one after it. The first starts when the first person comes in and the last ends
     when the last one leaves. */
  function renderRt() {
    if (!rt) return;
    const b = [rt.t0].concat(rt.cuts, [rt.t1]), n = b.length - 1, kids = [el('p', { className: 'note small', textContent: 'First in to last out. For this day only.' })];
    const pick = (label, val, lo, hi, set) => {
      const sel = el('select');
      sel.setAttribute('aria-label', label);
      for (let t = lo; t <= hi; t += 30) sel.append(el('option', { value: t, textContent: clock(t) }));
      sel.value = String(val);
      sel.onchange = () => { set(Number(sel.value)); renderRt(); };
      return sel;
    };
    const rows = b.slice(1).map((e, k) => {
      const s0 = b[k], row = el('div', { className: 'rt-row' }, el('b', { textContent: 'Rotation ' + (k + 1) }));
      const from = k === 0 ? el('span', { className: 'rt-fix' }, clock(s0), el('small', { textContent: 'first in' }))
        : pick('Rotation ' + (k + 1) + ' starts at', s0, b[k - 1] + 60, e - 60, (v) => { rt.cuts[k - 1] = v; });
      const to = k === n - 1 ? el('span', { className: 'rt-fix' }, clock(e), el('small', { textContent: 'last out' }))
        : pick('Rotation ' + (k + 1) + ' ends at', e, s0 + 60, b[k + 2] - 60, (v) => { rt.cuts[k] = v; });
      row.append(el('span', { className: 'rt-to' }, from, el('span', { textContent: '\u2013' }), to));
      const tools = el('span', { className: 'rt-tools' });
      if (e - s0 >= 120) { const sp = el('button', { type: 'button', className: 'mini', textContent: 'Split' }); sp.onclick = () => { rt.cuts.splice(k, 0, s0 + Math.floor((e - s0) / 60) * 30); renderRt(); }; tools.append(sp); }
      if (n > 1) { const j = el('button', { type: 'button', className: 'mini', textContent: 'Remove' }); j.onclick = () => { rt.cuts.splice(k === n - 1 ? k - 1 : k, 1); renderRt(); }; tools.append(j); }
      row.append(tools);
      return row;
    });
    kids.push(el('div', { className: 'au-box' }, ...rows));
    $('rtTitle').textContent = 'Rotations \u00b7 ' + dayWord(date);
    $('rtBody').replaceChildren(...kids);
  }
  function applyRt() {
    if (!rt) return;
    const q = plan(), cuts = rt.cuts.slice().sort((a, b) => a - b);
    q.myCuts = cuts; delete q.cuts; q.lens = [];
    closeRt(); view = 0;
    if (q.done) fill(false); else save();
    renderShift();
    say('Rotation times saved.');
  }
  function openSc() { sc = {}; renderSc(); $('sc').hidden = false; }
  function closeSc() { $('sc').hidden = true; sc = null; }
  function renderSc() {
    if (!sc) return;
    const p = peek(), D = dayRange(p), now = nowHalf(), list = p.seats || [], kids = [];
    $('scTitle').textContent = 'Spots \u00b7 ' + dayWord(date);
    if (list.length) kids.push(el('p', { className: 'au-lbl', textContent: 'Changes so far' }), el('div', { className: 'au-box sc-list' }, ...list.map((x) => el('div', { className: 'line' }, el('span', { textContent: seatText(x, p) })))));
    const spots = POS.filter((pos) => count(pos[0]) || list.some((x) => x.k === pos[0]));
    kids.push(el('p', { className: 'au-lbl', textContent: 'Which spot?' }), el('div', { className: 'chips' }, ...spots.map((pos) => chip(pos[1], sc.k === pos[0], () => { sc = { k: pos[0] }; renderSc(); }, 'small'))));
    let note = 'Pick the spot.';
    const started = now >= D.s, first = started ? now : D.s;
    if (sc.k) {
      const pos = posOf(sc.k), n = count(sc.k), has = list.some((x) => x.k === sc.k);
      const opts = [['closed', 'Closed (a machine down, or not used)'], ['more', 'One more person for a while (the rush)']].concat(has ? [['normal', 'Back to normal']] : []);
      kids.push(el('div', { className: 'ol-opts' }, ...opts.map(([k, label]) => {
        const b = el('button', { className: 'ol-opt', type: 'button', textContent: label });
        b.setAttribute('aria-pressed', String(sc.kind === k));
        b.onclick = () => { sc.kind = k; if (k === 'more') { sc.s = first; sc.e = first + 60; } else if (started) { sc.s = first; sc.e = ALL_DAY[1]; } else { sc.s = ALL_DAY[0]; sc.e = ALL_DAY[1]; } renderSc(); };
        return b;
      })));
      if (sc.kind) {
        const allDay = sc.s === ALL_DAY[0] && sc.e === ALL_DAY[1], froms = [], untils = [];
        for (let t = first; t < D.e; t += 30) froms.push(t);
        for (let t = Math.max(sc.s, first) + 30; t < D.e; t += 30) untils.push(t);
        kids.push(el('p', { className: 'au-lbl', textContent: 'From' }), el('div', { className: 'chips' },
          ...(started || sc.kind === 'more' ? [] : [chip('All day', allDay, () => { sc.s = ALL_DAY[0]; sc.e = ALL_DAY[1]; renderSc(); }, 'small')]),
          ...froms.map((t) => chip((started && t === first ? 'Now, ' : '') + clock(t), !allDay && sc.s === t, () => { sc.s = t; if (sc.e <= t || sc.e === ALL_DAY[1] && sc.kind === 'more') sc.e = sc.kind === 'more' ? t + 60 : ALL_DAY[1]; renderSc(); }, 'small'))));
        if (!allDay) kids.push(el('p', { className: 'au-lbl', textContent: 'Until' }), el('div', { className: 'chips' },
          chip('The end', sc.e === ALL_DAY[1], () => { sc.e = ALL_DAY[1]; renderSc(); }, 'small'),
          ...untils.map((t) => chip(clock(t), sc.e === t, () => { sc.e = t; renderSc(); }, 'small'))));
        const when = allDay ? 'all day' : sc.e === ALL_DAY[1] ? 'from ' + clock(sc.s) : fromTo(sc.s, sc.e);
        note = sc.kind === 'closed' ? pos[1] + ' closes ' + when + '. Whoever is on it moves to an empty spot or helps as an extra. Everyone else stays.'
          : sc.kind === 'more' ? 'One more on ' + pos[1] + ' ' + when + ', from someone free or an extra. Everyone else stays.'
            : pos[1] + ' goes back to ' + n + (n === 1 ? ' person ' : ' people ') + when + '.';
      } else note = 'What changes?';
    }
    kids.push(el('p', { className: 'note ol-note', textContent: note }), el('p', { className: 'note small', textContent: 'For this day only.' }));
    $('scBody').replaceChildren(...kids);
    $('scDone').disabled = !(sc.k && sc.kind && sc.s != null);
  }
  function applySc() {
    const o = sc;
    if (!o || !o.k || !o.kind || o.s == null) return;
    closeSc();
    view = null;
    const p = peek(), x = { k: o.k, n: o.kind === 'closed' ? 0 : o.kind === 'more' ? seatsAt(p, o.k, o.s) + 1 : count(o.k), s: o.s, e: o.e };
    adjust((q) => {
      // a newer change for the same spot replaces the ones it covers; back to normal for the whole day clears them
      q.seats = o.kind === 'normal' && x.s <= dayRange(q).s && x.e >= dayRange(q).e ? (q.seats || []).filter((y) => y.k !== x.k)
        : (q.seats || []).filter((y) => !(y.k === x.k && y.s >= x.s && y.e <= x.e)).concat([x]);
      if (!q.seats.length) delete q.seats;
    }, seatText(x, p));
    if (page !== 'board' && peek().done) go('board');
  }
  function scButton() {
    const b = el('button', { className: 'pic-btn', type: 'button' });
    b.innerHTML = svg('tool'); b.append('Spot closed or rush?');
    b.onclick = openSc;
    return b;
  }
  function seatNote(p) { // the day's spot changes, under the buttons
    return p.seats && p.seats.length ? el('p', { className: 'note sc-note', textContent: 'Spot changes: ' + p.seats.map((x) => seatText(x, p)).join(' \u00b7 ') + '.' }) : null;
  }
  function olButton() {
    const b = el('button', { className: 'pic-btn', type: 'button' });
    b.innerHTML = svg('clock'); b.append('Someone out or late?');
    b.onclick = openOl;
    return b;
  }
  function coverageBox(p, tl, jump) {
    const g = gaps(p, tl);
    if (!g.length) { // a small crew leaves the last spots empty on purpose: say so, not "every spot"
      const short = tl.slots.some((s) => !s.n && tl.segs[s.key].some((x) => !x.id));
      const ok = el('p', { className: 'cov ok' }); ok.innerHTML = svg('check'); ok.append(short ? 'Every spot this crew can cover has someone all day' : 'Every spot has someone all day'); return ok;
    }
    const box = el('div', { className: 'cov bad', role: 'status' }, el('b', { textContent: g.length === 1 ? '1 spot has nobody for part of the day' : g.length + ' spots have nobody for part of the day' }));
    // a key spot nobody working that day is trained for (nobody for shots): said first, so it is not lost among the other gaps
    const none = g.filter((x) => critical(x.pos[3]) && !crewOf(p).some((id) => level(person(id), x.pos[3]))).map((x) => x.pos[1]);
    if (none.length) box.append(el('p', { className: 'cov-key', textContent: 'Nobody working ' + (date === dayFrom(0) ? 'today' : date === dayFrom(1) ? 'tomorrow' : 'that day') + ' is trained for ' + whoList(none) + '. Add someone who is, or it stays open.' }));
    g.slice(0, 6).forEach((x) => {
      const go = el('button', { className: 'cov-go', type: 'button' }, el('span', {}, el('b', { textContent: x.pos[1] }), ' ' + x.list.map((y) => fromTo(y.s, y.e)).join(', ')));
      if (jump) { go.insertAdjacentHTML('beforeend', svg('chev')); go.onclick = () => jump(x.list[0].r); } else go.disabled = true;
      const row = el('div', { className: 'cov-row' }, go);
      const y = x.list[0], sp = tl.spans[y.r], c = jump && sp && sp.s === y.s ? coverFor(p, tl, x.pos, y.r) : [];
      if (c.length) { // who is here and trained for it (Luis asked): one tap puts the first one there for that rotation
        const mv = el('button', { className: 'mini cov-mv', type: 'button', textContent: 'Move ' + nameOf(c[0].id) });
        mv.onclick = () => { pickFor(y.r, x.pos[0], c[0].id); say(nameOf(c[0].id) + ' is on ' + x.pos[1] + ' for ' + range(sp) + ' now.'); };
        row.append(el('div', { className: 'cov-sug' }, el('small', { textContent: 'Could cover ' + range(sp) + ': ' + c.map((z) => nameOf(z.id) + ' (' + (z.sl ? 'on ' + z.sl.pos[1] : 'extra') + ')').join(', ') }), mv));
      }
      box.append(row);
    });
    if (g.length > 6) box.append(el('p', { className: 'cov-more', textContent: 'and ' + (g.length - 6) + ' more' }));
    box.append(el('p', { className: 'cov-tip', textContent: jump ? 'Tap one to pick someone. Left open, the picture says OPEN.' : 'Left open, the picture says OPEN.' }));
    return box;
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
    const R = CFG.review, base = { smooth: R.smooth, okay: R.okay, rough: R.rough }[rv.overall] || 0;
    tl.slots.forEach((s) => tl.segs[s.key].forEach((g) => {
      const per = g.id && person(g.id);
      if (!per) return;
      const skill = s.pos[3], w = (g.e - g.s) / 120;
      const isSlow = slow.has(skill) && (allDay || rv.when.indexOf(g.r) >= 0);
      let change = isSlow ? -(critical(skill) ? R.slowKey : R.slowOther) * w : base * w;
      if (!isSlow && p.rounds[g.r] && p.rounds[g.r].practice[s.key] === g.id) change += R.learn * w; // learning and it went fine
      per.adj[skill] = Math.round(clamp((per.adj[skill] || 0) + change, CFG.adjMin, CFG.adjMax) * 10) / 10;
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
    const rated = SKILLS.filter(([k]) => level(per, k) && !notPicked(per, k)).map(([k, n]) => ({ k, n, r: rating(per, k), st: per.stats[k] || {} }));
    const best = rated.filter((x) => x.r >= 70).sort((a, b) => b.r - a.r);
    let tag = 'Learning';
    if (best.length) {
      if (rated.filter((x) => x.r >= 70).length >= 7) tag = 'All-rounder';
      else tag = GROUPS.map(([n, ks]) => [n, ks.reduce((t, k) => t + rating(per, k), 0) / ks.length]).sort((a, b) => b[1] - a[1])[0][0];
    }
    if (per.role) tag = per.role; // a test day's stand manager or shift lead
    const n = toPick(per);
    if (n) return { tag: 'Pick levels', rated, best, weak: rated.filter((x) => x.r < 55), usual: n === SKILLS.length ? 'No levels picked yet' : n + (n === 1 ? ' spot' : ' spots') + ' still to pick', unset: n };
    return { tag, rated, best, weak: rated.filter((x) => x.r < 55), usual: best.length ? 'Best at: ' + best.slice(0, 3).map((x) => x.n).join(', ') : 'No strong spot yet' };
  }

  /* ---------- test shift: made-up people (or a crew pasted on Luis's Developer page), nothing saved ---------- */
  /* Luis: not everyone is an all-rounder in real life. A test day gives each name the same made-up mix every time: most are
     strong at one or two groups of spots and OK elsewhere (now and then No on a key spot), about 1 in 5 is Good nearly everywhere,
     and about 1 in 5 is newer (Good at one group, OK or No elsewhere). */
  function mixedSkills(name) {
    let h = 7;
    for (const ch of String(name).toLowerCase()) h = (Math.imul(h, 31) + ch.charCodeAt(0)) >>> 0;
    const r = mulberry(h), sk = {}, n = GROUPS.length;
    const g1 = Math.floor(r() * n), g2 = n > 1 ? (g1 + 1 + Math.floor(r() * (n - 1))) % n : g1;
    const kind = r(), vet = kind < 0.2, newer = kind >= 0.8, inG = (g, k) => GROUPS[g][1].indexOf(k) >= 0;
    SKILLS.forEach(([k]) => {
      const x = r();
      if (inG(g1, k)) sk[k] = newer ? 2 : 3;
      else if (vet) sk[k] = x < 0.15 ? 1 : 2;
      else if (newer) sk[k] = critical(k) && x < 0.4 ? 0 : 1;
      else if (inG(g2, k)) sk[k] = 2;
      else if (critical(k)) sk[k] = x < 0.15 ? 0 : x < 0.8 ? 1 : 2;
      else sk[k] = x < 0.75 ? 1 : 2;
    });
    return sk;
  }
  function startTest(crew) {
    if (!stash) stash = { state, date, view };
    if (crew) { // a test day: a steady mix of levels for each name (the stand manager and shift lead Best everywhere), the times as pasted
      state = norm({ settings: clone(stash.state.settings), config: clone(stash.state.config), plans: {}, people: crew.people.map((c, i) => {
        const sk = c.role ? {} : mixedSkills(c.name);
        if (c.role) SKILLS.forEach(([k]) => { sk[k] = 3; });
        return Object.assign({ id: 'test' + i, name: c.name, sk, adj: {}, stats: {} }, c.role ? { role: c.role } : {});
      }) });
      date = crew.date || dayFrom(1); view = null;
      const p = plan();
      p.working = state.people.map((x) => x.id);
      crew.people.forEach((c, i) => { p.times['test' + i] = { s: c.s, h: c.h }; });
      p.seed = 1214; fill(false); // the same board each time it opens; Shuffle again still works
      stack.length = 0; dev = null; // Back goes home, never to the Developer page with the real team
      swapTo('board');
      return;
    }
    const names = 'Ava Ben Cam Dani Eli Finn Gia Hugo Ivy Jax Kira Luca Mila Nico Opal Paz Quinn Remy Sage Tess Uma Vic Wes Zoe'.split(' ');
    const r = mulberry(7);
    state = norm({ settings: clone(stash.state.settings), config: clone(stash.state.config), plans: {}, people: names.map((name, i) => {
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
    state = stash.state; applyConfig(state.config); date = stash.date; view = stash.view; stash = null; rvDraft = null;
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
  /* short names for the board picture: first names, and a last initial where two people working that day share one ("Ava L", "Ava C") */
  function shortNames(p) {
    const ids = crewOf(p), n = {}, out = new Map(), seen = {};
    ids.forEach((id) => { const f = nameOf(id).split(' ')[0].toLowerCase(); n[f] = (n[f] || 0) + 1; });
    ids.forEach((id) => {
      const full = nameOf(id), w = full.split(' ');
      out.set(id, n[w[0].toLowerCase()] < 2 ? w[0] : w.length > 1 && /^[a-z]/i.test(w[1]) ? w[0] + ' ' + w[1][0].toUpperCase() : full);
    });
    out.forEach((x) => { seen[x] = (seen[x] || 0) + 1; });
    out.forEach((x, id) => { if (seen[x] > 1) out.set(id, nameOf(id)); });
    return (id) => out.get(id) || nameOf(id);
  }
  /* one rotation of the board picture: each spot's lines, then the lead, extras, people learning and lunches. A time most people
     come in or leave at during the rotation goes once at the top ("in at 5:15"), not on every line. */
  function boardColumn(p, tl, i, exp, sn) {
    const sp = tl.spans[i], r = p.rounds[i] || emptyRound(), T = tl.T, ids = crewOf(p);
    const mode = (list) => { const c = {}; list.forEach((t) => { c[t] = (c[t] || 0) + 1; }); const k = Object.keys(c).sort((x, y) => c[y] - c[x] || x - y)[0]; return k != null && c[k] >= 2 ? +k : null; };
    const inT = mode(ids.filter((id) => T[id].s > sp.s && T[id].s < sp.e).map((id) => T[id].rs));
    const outT = mode(ids.filter((id) => T[id].e > sp.s && T[id].e < sp.e).map((id) => T[id].re));
    const sub = (t) => ({ t, st: 'sub' });
    const startNote = (id, t) => { const at = id && T[id].s === t ? T[id].rs : t; return id && T[id].s === t && at === inT ? null : at; }; // null: the shared time
    const endNote = (id, t) => { const at = id && T[id].e === t ? T[id].re : t; return id && T[id].e === t && at === outT ? null : at; };
    const notes = (line, id, a, b) => { // "from 6", "until 1:45", "7–8" (none for the shared time)
      const x = a > sp.s ? startNote(id, a) : null, z = b < sp.e ? endNote(id, b) : null;
      if (x != null && z != null) line.push(sub(hour(x) + '–' + hour(z))); else if (x != null) line.push(sub('from ' + hour(x))); else if (z != null) line.push(sub('until ' + hour(z)));
    };
    const spots = new Map();
    POS.forEach((pos) => {
      const seats = tl.slots.filter((s) => s.pos === pos);
      if (!seats.length) return;
      let open = false;
      const lines = [];
      if (seats.length > 1) { // a spot with more seats (BnB, Text): who is on it and when, whichever seat (a move from one seat to the next is no change)
        const per = new Map(), opens = [];
        seats.forEach((s) => tl.segs[s.key].filter((g) => g.r === i).forEach((g) => {
          open = true;
          if (!g.id) { if (wanted(exp, s.key, g)) opens.push(g); return; }
          if (!per.has(g.id)) per.set(g.id, { list: [], learn: false });
          const x = per.get(g.id); x.list.push({ s: g.s, e: g.e }); if (r.practice[s.key] === g.id) x.learn = true;
        }));
        const items = [];
        per.forEach((x, id) => {
          x.list.sort((a, b) => a.s - b.s).reduce((m, v) => { const last = m[m.length - 1]; if (last && v.s <= last.e) last.e = Math.max(last.e, v.e); else m.push(Object.assign({}, v)); return m; }, [])
            .forEach((v, k) => items.push({ id, s: v.s, e: v.e, learn: x.learn && !k }));
        });
        items.sort((a, b) => a.s - b.s).forEach((x) => { const line = [{ t: sn(x.id), st: 'name' }]; if (x.learn) line.push(sub('learning')); notes(line, x.id, x.s, x.e); lines.push(line); });
        opens.forEach((g) => { const line = [{ t: 'OPEN', st: 'open' }]; notes(line, null, g.s, g.e); lines.push(line); });
      } else seats.forEach((s) => {
        const segs = tl.segs[s.key].filter((g) => g.r === i);
        if (!segs.length) return; // this seat is closed all through this rotation
        open = true;
        const parts = segs.filter((g) => g.id || wanted(exp, s.key, g)); // OPEN only where a crew this size should have someone
        parts.forEach((g, n) => {
          const line = [Object.assign(g.id ? { t: sn(g.id), st: 'name' } : { t: 'OPEN', st: 'open' }, n ? { arrow: true, brk: true } : {})]; // "Ava → Ben": on one row when it fits
          if (g.id && !n && r.practice[s.key] === g.id) line.push(sub('learning'));
          const a = n ? (() => { // a change partway: its time, unless someone comes in or leaves then at the shared time
            const prev = parts[n - 1].id, comes = g.id && T[g.id].s === g.s, goes = prev && T[prev].e === g.s;
            const at = comes ? T[g.id].rs : goes ? T[prev].re : g.s;
            return (comes && at === inT) || (goes && at === outT) ? null : at;
          })() : g.s > sp.s ? startNote(g.id, g.s) : null;
          if (n) {
            const z = n === parts.length - 1 && g.e < sp.e ? endNote(g.id, g.e) : null;
            if (a != null) line.push(sub(hour(a)));
            if (z != null) line.push(sub('until ' + hour(z)));
          } else notes(line, g.id, g.s, n === parts.length - 1 ? g.e : sp.e);
          if (n) lines[lines.length - 1].push(...line); else lines.push(line);
        });
      });
      if (!open) lines.push([{ t: 'Closed', st: 'closed' }]);
      if (lines.length) spots.set(pos, lines);
    });
    const { shadows, floats, extras } = lineup(p, tl, i), lead = [], extra = [];
    floats.forEach((id) => {
      const x = extras.get(id), line = [{ t: sn(id), st: 'name' }];
      if (x.pos === null && x.label !== 'lead, runs the floor') line.push(sub('anywhere'));
      if (x.pos) line.push(sub(x.pos[1]));
      const a = x.from || (T[id].s > sp.s ? startNote(id, T[id].s) : null);
      if (a != null) line.push(sub('from ' + hour(a)));
      if (x.next) line.push(sub('until ' + hour(x.next.t)));
      (x.label === 'lead, runs the floor' ? lead : extra).push(line);
    });
    const learn = shadows.map((x) => [{ t: sn(x.id), st: 'name' }, sub(x.slot.pos[1])]);
    const lunch = [], byT = new Map(); // grouped by time: "9:30 Ava, Quinn"
    tl.lunches.filter((b) => b.t >= sp.s && b.t < sp.e).forEach((b) => { if (!byT.has(b.t)) byT.set(b.t, []); byT.get(b.t).push(sn(b.id)); });
    byT.forEach((names, t) => lunch.push([{ t: hour(t) + ' ', st: 'ltime' }].concat(names.map((n, k) => ({ t: (k ? ', ' : '') + n, st: 'name', brk: k > 0 })))));
    const head = [inT != null ? 'in at ' + hour(inT) : '', outT != null ? 'out at ' + hour(outT) : ''].filter(Boolean);
    return { sp, spots, lead, extra, learn, lunch, notes: head };
  }
  /* the board picture (Luis: the old one was one long column, shrunk to nothing on a phone): a grid of spots by rotation, at most
     three rotations side by side, then the next three below, so the whole day fits an iPhone screen across. Only spots someone
     works (or a crew this size should fill: OPEN in red) get a row; lunches have their own coloured row. Up to four rotations
     side by side; five or more go in two bands (5: three, then two). */
  function drawBoard(p, tl, list) {
    const exp = expected(p, tl), sn = shortNames(p), cols = list.map((i) => boardColumn(p, tl, i, exp, sn));
    const nb = Math.ceil(cols.length / 4), bands = [];
    for (let k = 0, at = 0; k < nb; k++) { const n = Math.ceil((cols.length - at) / (nb - k)); bands.push(cols.slice(at, at + n)); at += n; }
    const W = 1080, M = 28, PAD = 14, LUNCH_BG = '#fcefd9', LUNCH_INK = '#a0520c', LINE = '#e3ded2', ZEBRA = '#f2eee5';
    let big = 36; // names: 36px, 32px when four rotations share the width
    const ST = { name: [0, 700, DARK], arrow: [0, 700, INK], open: [0, 800, '#b23a1e'], closed: [-6, 500, GREY], sub: [-10, 500, GREY], ltime: [0, 800, LUNCH_INK] };
    const setSt = (g, st) => { font(g, big + ST[st][0], ST[st][1]); g.fillStyle = ST[st][2]; };
    const piece = (g, seg, first) => { // one piece of a row: its text (with the gap before it), an arrow before a change, and its width
      let a = '', aw = 0, t = seg.t;
      if (seg.arrow) { a = (first ? '' : '  ') + '\u2192 '; setSt(g, 'arrow'); aw = g.measureText(a).width; }
      else if (seg.st === 'sub' && !first) t = '  ' + t;
      if (seg.brk && first) t = t.replace(/^,\s*/, '');
      setSt(g, seg.st);
      return { t, st: seg.st, a, aw, w: aw + g.measureText(t).width };
    };
    const layout = (g, lines, w) => { // lines of pieces → rows that fit the cell: a note, a change or another lunch name goes on the next row when needed
      const rows = [];
      lines.forEach((line) => {
        let cur = { segs: [], w: 0, big: false };
        line.forEach((seg) => {
          let pc = piece(g, seg, !cur.segs.length);
          if ((seg.st === 'sub' || seg.brk) && cur.segs.length && cur.w + pc.w > w) {
            const ind = seg.brk && !seg.arrow && line[0].st === 'ltime' ? piece(g, line[0], true).w : 0; // lunch names line up after the time
            rows.push(cur); cur = { segs: [], w: ind, big: false, indent: ind }; pc = piece(g, seg, true);
          }
          cur.segs.push(pc); cur.w += pc.w;
          if (seg.st !== 'sub') cur.big = true;
        });
        if (cur.segs.length) rows.push(cur);
      });
      return rows.map((x) => Object.assign(x, { h: x.big ? big + 10 : big - 2 }));
    };
    const drawRows = (g, rows, x, y, w) => {
      rows.forEach((row) => {
        let cx = x + (row.indent || 0);
        const base = y + (row.big ? big - 1 : big - 10);
        row.segs.forEach((seg) => {
          const room = x + w - cx;
          if (room <= 20) return;
          if (seg.a) { setSt(g, 'arrow'); g.fillText(seg.a, cx, base); }
          setSt(g, seg.st); g.fillText(seg.t, cx + seg.aw, base, Math.max(10, room - seg.aw));
          cx += Math.min(seg.w, room);
        });
        y += row.h;
      });
    };
    return canvasFor((g, dry) => {
      if (!dry) { g.fillStyle = '#fbfaf7'; g.fillRect(0, 0, W, 1e5); }
      g.textAlign = 'left';
      if (!dry) {
        let x = M;
        if (stash) { g.fillStyle = INK; font(g, 40, 800); g.fillText('TEST · ', x, 66); x += g.measureText('TEST · ').width; }
        g.fillStyle = DARK; font(g, 40, 800); g.fillText(longDate(date), x, 66);
        g.textAlign = 'right'; g.fillStyle = GREY; font(g, 28, 500); g.fillText(crewOf(p).length + ' working', W - M, 66); g.textAlign = 'left';
      }
      let y = 96;
      bands.forEach((band, bi) => {
        if (bi) y += 34;
        // rows: every spot someone has in these rotations, then the lead, extras, learning and lunch
        const rowDefs = POS.filter((pos) => band.some((c) => c.spots.has(pos))).map((pos) => ({ label: pos[1], get: (c) => c.spots.get(pos) || [] }))
          .concat([['Lead', 'lead'], ['Extra', 'extra'], ['Learning', 'learn'], ['Lunch', 'lunch']].filter(([, k]) => band.some((c) => c[k].length)).map(([label, k]) => ({ label, get: (c) => c[k], kind: k })));
        font(g, 32, 800);
        const LW = Math.max(110, ...rowDefs.map((d) => g.measureText(d.label).width)) + 2 * PAD, CW = (W - 2 * M - LW) / band.length;
        big = CW < 260 ? 32 : 36;
        // header: the rotation's time, and the shared in/out times under it
        const heads = band.map((c) => { font(g, 26, 500); const one = c.notes.join(' · '); return one && g.measureText(one).width <= CW - 2 * PAD ? [one] : c.notes; });
        const HH = 66 + Math.max(0, ...heads.map((h) => h.length)) * 32 + 12;
        if (!dry) band.forEach((c, k) => {
          const cx = M + LW + k * CW + CW / 2;
          g.textAlign = 'center'; g.fillStyle = INK; font(g, 50, 800); g.fillText(range(c.sp), cx, y + 56, CW - 2 * PAD);
          g.fillStyle = GREY; font(g, 26, 500); heads[k].forEach((t, j) => g.fillText(t, cx, y + 92 + j * 32, CW - 2 * PAD));
          g.textAlign = 'left';
        });
        y += HH;
        if (!dry) { g.fillStyle = INK; g.fillRect(M, y, W - 2 * M, 4); }
        y += 4;
        const top = y;
        rowDefs.forEach((d, ri) => {
          const cells = band.map((c) => layout(g, d.get(c), CW - 2 * PAD)), h = Math.max(big + 10, ...cells.map((rs) => rs.reduce((t, x) => t + x.h, 0))) + 2 * 10;
          if (!dry) {
            if (d.kind === 'lunch') { g.fillStyle = LUNCH_BG; g.fillRect(M, y, W - 2 * M, h); }
            else if (!d.kind && ri % 2) { g.fillStyle = ZEBRA; g.fillRect(M, y, W - 2 * M, h); }
            if (d.kind && (ri === 0 || !rowDefs[ri - 1].kind)) { g.fillStyle = LINE; g.fillRect(M, y, W - 2 * M, 3); }
            g.fillStyle = d.kind === 'lunch' ? LUNCH_INK : d.kind ? DARK : INK; font(g, 32, 800); g.fillText(d.label, M + PAD, y + 10 + big - 1, LW - 2 * PAD);
            cells.forEach((rs, k) => drawRows(g, rs, M + LW + k * CW + PAD, y + 10, CW - 2 * PAD));
          }
          y += h;
        });
        if (!dry) { g.fillStyle = LINE; band.forEach((c, k) => g.fillRect(M + LW + k * CW - 1, top - HH - 4 + 20, 2, y - top + HH + 4 - 20)); g.fillRect(M, y, W - 2 * M, 3); }
        y += 3;
      });
      return y + 36;
    });
  }
  /* what each person needs to hear when they walk in */
  function dayOf(p, tl, id) {
    const T = tl.T[id], steps = [];
    tl.spans.forEach((sp, i) => {
      if (T.e <= sp.s || T.s >= sp.e) return;
      const r = p.rounds[i] || emptyRound();
      const mine = tl.slots.flatMap((s) => tl.segs[s.key].filter((g) => g.r === i && g.id === id).map((g) => ({ t: g.s, e: g.e, what: s.pos[1] }))).sort((a, b) => a.t - b.t);
      const extra = () => { const x = lineup(p, tl, i).extras.get(id); return x ? x.label : 'help where needed'; };
      if (!mine.length) {
        const k = Object.keys(r.shadow).find((q) => r.shadow[q] === id && r.assign[q] && posOf(q));
        mine.push({ t: Math.max(sp.s, T.s), what: k ? 'learn ' + posOf(k)[1] : extra() });
      } else {
        if (mine[0].t > Math.max(sp.s, T.s)) mine.unshift({ t: Math.max(sp.s, T.s), what: extra() });
        const end = Math.max(...mine.map((m) => m.e || 0)); // their spot closed partway (a machine down): an extra from then
        if (end < Math.min(sp.e, T.e)) mine.push({ t: end, what: extra() });
      }
      mine.forEach((m) => { if (!steps.length || steps[steps.length - 1].what !== m.what) steps.push(m); });
    });
    const lunch = tl.lunches.find((b) => b.id === id);
    return { T, first: cap(steps.length ? steps[0].what : 'help where needed'), then: steps.slice(1).map((m) => hour(m.t) + ': ' + m.what), lunch };
  }
  function drawArrivals(p, tl) {
    const days = crewOf(p).map((id) => Object.assign({ id }, dayOf(p, tl, id))).sort((a, b) => a.T.rs - b.T.rs || nameOf(a.id).localeCompare(nameOf(b.id)));
    const times = [...new Set(days.map((d) => d.T.rs))];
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
        days.filter((d) => d.T.rs === t).forEach((d) => {
          y += 58;
          if (!dry) { g.fillStyle = DARK; font(g, 46, 800); g.fillText(nameOf(d.id), 50, y, 430); g.fillStyle = INK; g.fillText(d.first, 500, y, 530); }
          font(g, 32, 500);
          const parts = d.then.concat(d.lunch ? ['lunch ' + hour(d.lunch.t)] : [], ['out at ' + hour(d.T.re)]);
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
  /* Send to the crew (Luis asked): the whole-day board and "Who goes where" in one go, through the iPhone share sheet
     (Messages, the crew group chat). The files are made when the page opens, so a tap shares at once (iOS allows it only right after a tap). */
  function sendToCrew(day, who) {
    const b = el('button', { className: 'primary send-crew', type: 'button' });
    b.innerHTML = svg('send'); b.append(el('span', { textContent: 'Send to the crew' }));
    b.disabled = true;
    let files = null;
    const base = (stash ? 'test-' : '') + 'board-' + date;
    Promise.all([day, who].map((c) => new Promise((res) => c.toBlob(res, 'image/png')))).then((blobs) => {
      if (blobs.some((x) => !x)) { b.lastChild.textContent = 'Could not make the pictures'; return; }
      files = [new File([blobs[0]], base + '-day.png', { type: 'image/png' }), new File([blobs[1]], base + '-who-goes-where.png', { type: 'image/png' })];
      b.disabled = false;
    });
    b.onclick = async () => {
      if (!files) return;
      if (navigator.canShare && navigator.canShare({ files })) {
        try { await navigator.share({ files, title: (stash ? 'Test \u00b7 ' : '') + 'Board \u00b7 ' + longDate(date) }); b.lastChild.textContent = 'Sent \u00b7 send again'; }
        catch (e) { if (!e || e.name !== 'AbortError') say('Could not send them. Save the pictures below instead.'); }
        return;
      }
      files.forEach((f) => { const a = el('a', { href: URL.createObjectURL(f), download: f.name }); document.body.appendChild(a); a.click(); a.remove(); });
      say('This browser cannot send pictures, so both were downloaded.');
    };
    return el('div', { className: 'send-box' }, b, el('p', { className: 'note', textContent: 'Both pictures at once: pick the crew chat. Or save each one below.' }));
  }
  function showPictures() {
    const p = peek();
    if (!p.done || !crewOf(p).length) return;
    const tl = timeline(p), all = tl.spans.map((x, i) => i);
    const pics = [['Whole day', drawBoard(p, tl, all)], ...tl.spans.map((sp, i) => [range(sp), drawBoard(p, tl, [i])]), ['Who goes where (by person)', drawArrivals(p, tl)]];
    const g = gaps(p, tl), head = [];
    if (g.length) { // the coverage check, before she saves or sends it
      const fix = el('button', { className: 'mini', type: 'button', textContent: 'Fix it first' });
      fix.onclick = () => { $('pics').hidden = true; $('picsList').replaceChildren(); view = g[0].list[0].r; if (page !== 'board') go('board'); else renderShift(); };
      head.push(el('div', { className: 'cov bad pics-cov' }, el('b', { textContent: 'Heads up: ' + (g.length === 1 ? '1 spot has' : g.length + ' spots have') + ' nobody for part of the day' }),
        el('p', { className: 'cov-tip', textContent: g.slice(0, 4).map(gapText).join(' \u00b7 ') + (g.length > 4 ? ' and ' + (g.length - 4) + ' more' : '') + '. The pictures say OPEN there.' }), fix));
    }
    head.push(sendToCrew(pics[0][1], pics[pics.length - 1][1]));
    $('picsList').replaceChildren(...head, ...pics.map(([label, c], n) => {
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
    ask: '<path d="M5 5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-7l-5 4v-4H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z"/><path d="M9.8 9.2a2.3 2.3 0 1 1 3.2 2.1c-.6.3-1 .8-1 1.4v.2"/><path d="M12 15.3v.01"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    image: '<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><circle cx="9" cy="10" r="1.6"/><path d="M20.5 16l-5-5-8 8"/>',
    star: '<path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/>',
    cup: '<path d="M5 9h11v5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5z"/><path d="M16 10h1.5a2.5 2.5 0 0 1 0 5H16"/><path d="M8 3.5v2.5M11.5 3.5v2.5"/>',
    spark: '<path d="M12 3.5l1.9 5.1 5.1 1.9-5.1 1.9L12 17.5l-1.9-5.1L5 10.5l5.1-1.9z"/><path d="M18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8"/>',
    chev: '<path d="M9 5l7 7-7 7"/>',
    power: '<path d="M12 3.5v8"/><path d="M7 6.6a7 7 0 1 0 10 0"/>',
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    book: '<path d="M4.5 5.5A2 2 0 0 1 6.5 3.5H19v15H6.5a2 2 0 0 0-2 2z"/><path d="M4.5 20.5v-15M8.5 7.5h6.5M8.5 11h4.5"/>',
    ext: '<path d="M14 4.5h5.5V10M19.5 4.5L11 13M18 14v4.5a1 1 0 0 1-1 1H5.5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1H10"/>',
    code: '<path d="M8.5 7.5L4 12l4.5 4.5M15.5 7.5L20 12l-4.5 4.5M13.4 5l-2.8 14"/>',
    offline: '<path d="M3 9a14 14 0 0 1 4.3-2.7M10.4 5.1A14 14 0 0 1 21 9"/><path d="M6 12.6a9 9 0 0 1 3-1.8M14.2 10.5A9 9 0 0 1 18 12.6"/><path d="M9 16.1a4.4 4.4 0 0 1 6 0"/><path d="M12 19.6v.01"/><path d="M4 4l16 16"/>',
    send: '<path d="M20.5 3.5L10 14"/><path d="M20.5 3.5l-6.6 17-3.9-6.5-6.5-3.9z"/>',
    copy: '<rect x="8.5" y="8.5" width="11.5" height="11.5" rx="2.5"/><path d="M15.5 8.5V6.5A2.5 2.5 0 0 0 13 4H6.5A2.5 2.5 0 0 0 4 6.5V13a2.5 2.5 0 0 0 2.5 2.5h2"/>',
    search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L20.5 20.5"/>',
    tool: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.3-3.3a5.5 5.5 0 0 1-7.3 7.3l-6.4 6.4a2 2 0 0 1-2.8-2.8l6.4-6.4a5.5 5.5 0 0 1 7.3-7.3z"/>',
  };
  const svg = (k) => '<svg viewBox="0 0 24 24">' + ICO[k] + '</svg>';
  function icon(k, cls) { const n = el('span', { className: cls || 'lv-ic' }); n.innerHTML = svg(k); return n; }
  const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
  const shortDate = (d) => new Date(d + 'T12:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  const dayWord = (d) => (d === dayFrom(0) ? 'Today' : d === dayFrom(1) ? 'Tomorrow' : d === dayFrom(-1) ? 'Yesterday' : shortDate(d));
  const madeFor = (d) => { const p = state.plans[d]; return !!(p && p.done && crewOf(fixPlan(p)).length); };

  /* pages: like the HOME app, forward pushes in from the right and back pops */
  const PAGES = { home: 'v-home', shift: 'v-shift', board: 'v-board', team: 'v-team', after: 'v-after', settings: 'v-settings', dev: 'v-dev', copy: 'v-copy', study: 'v-study', brew: 'v-brew', light: 'v-light' };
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
    if (page === 'dev') renderDev();
    if (page === 'copy') renderCopy();
    if (page === 'light') renderLight();
    paintDevBar();
  }
  function go(to) { if (to === page) { render(); return; } stack.push(page); navTo(() => { page = to; showPage(); }, 'fwd'); }
  function back() {
    if (page === 'dev' && dev && dev.changes.length) { say('Tap Save or Discard first.'); return; }
    if (page === 'copy') cp = null;
    const to = stack.pop() || 'home'; navTo(() => { page = to; showPage(); }, 'back');
  }
  function swapTo(to) { // forward to a page without coming back to this one
    while (stack.length && stack[stack.length - 1] === to) stack.pop();
    navTo(() => { page = to; showPage(); }, 'fwd');
  }

  function chip(text, on, fn, cls) { const b = el('button', { className: 'chip' + (cls ? ' ' + cls : ''), type: 'button', textContent: text }); b.setAttribute('aria-pressed', String(!!on)); b.onclick = fn; return b; }

  /* Name search (Luis, Dec 28: "a little icon that let her click on it to search with the keyboard their names like a search bar"):
     a magnifier chip at the start of a list of names; a tap opens a search field that hides every name that doesn't match. The
     words stay through redraws; after she picks someone in a list where she picks several, the field empties and keeps the
     keyboard up for the next name. Lists: who works (Tomorrow page), Out or late, Copy a past day, the Team page. */
  const finds = {}; // list key -> { open, q, again }
  const plain = (t) => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  function nameChip(text, on, fn, cls, name) { const b = chip(text, on, fn, cls); b.dataset.name = plain(name || text); return b; }
  function findIn(key, list, opt) {
    const o = opt || {}, st = finds[key] || (finds[key] = { open: false, q: '' });
    const items = () => [...list.children].filter((c) => c.dataset && c.dataset.name != null);
    const others = () => [...list.children].filter((c) => c.dataset && c.dataset.name == null && !c.classList.contains('find-chip'));
    const none = el('p', { className: 'note find-none', hidden: true });
    const paint = () => {
      const q = plain(st.q), all = items();
      let n = 0;
      all.forEach((c) => { const hit = !q || c.dataset.name.split(/\s+/).some((w) => w.startsWith(q)) || c.dataset.name.includes(q); c.hidden = !hit; if (hit) n++; });
      others().forEach((c) => { c.hidden = !!q; });
      none.hidden = !q || n > 0; none.textContent = 'No one called \u201c' + st.q.trim() + '\u201d.';
      if (o.count) o.count(q ? n : null, all.length);
    };
    const field = el('input', { type: 'search', className: 'find-in', value: st.q, placeholder: o.hint || 'Search names', autocomplete: 'off' });
    field.setAttribute('aria-label', o.hint || 'Search names'); field.setAttribute('enterkeyhint', 'search');
    field.setAttribute('autocorrect', 'off'); field.setAttribute('autocapitalize', 'off'); field.spellcheck = false;
    field.oninput = () => { st.q = field.value; paint(); };
    field.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); const hit = items().filter((c) => !c.hidden); if (hit.length === 1) hit[0].click(); else field.blur(); } };
    const close = el('button', { className: 'find-x', type: 'button', textContent: 'Done' });
    close.onclick = () => { st.open = false; st.q = ''; bar.hidden = true; open.hidden = false; paint(); };
    const bar = el('div', { className: 'find', hidden: !st.open }, icon('search', 'find-ic'), field, close);
    const open = el('button', { className: 'chip small find-chip', type: 'button', hidden: st.open });
    open.innerHTML = svg('search'); open.setAttribute('aria-label', o.hint || 'Search names');
    open.onclick = () => { st.open = true; bar.hidden = false; open.hidden = true; field.focus(); };
    list.prepend(open);
    // a pick from a searched list: empty the field; keep the keyboard up where she picks several
    items().forEach((c) => { const f = c.onclick; c.onclick = (e) => { if (st.q) { st.q = ''; st.again = !!o.multi; } return f && f.call(c, e); }; });
    paint();
    if (st.open && st.again) { st.again = false; setTimeout(() => field.focus(), 0); field.focus(); }
    return el('div', { className: 'find-wrap' }, bar, none);
  }
  function toggle(list, v) { const i = list.indexOf(v); if (i < 0) list.push(v); else list.splice(i, 1); }
  /* ---------- time picker (Luis asked): one sheet for every shift time ----------
     Used for the shift's hours (Settings), each person's usual time (Team card, Developer), each person and "Everyone" on the
     Tomorrow page, an extra person (Out or late) and Copy a past day. From and To are free, any quarter hour, 3 to 8 hours.
     Quick picks (the last ones picked, the team's usual times, the shift's hours) and Favorites are one tap; any of them, or the
     time picked above, can be starred. Kept in settings as [start minute, hours], so both phones see the same ones. */
  const span = (s, h) => clock(s) + ' – ' + clock(s + h * 60);
  const sameTime = (a, b) => a[0] === b[0] && a[1] === b[1];
  const okPick = (t) => t[0] >= 240 && t[0] <= 1260 && t[0] % 15 === 0 && t[1] >= 3 && t[1] <= MAX_H && t[1] * 4 % 1 === 0;
  let tp = null; // the open picker: { title, s, h, apply, clear: { label, fn, on } }
  /* the shift lead's shifts at the top of her picker: the defaults until she edits them (Luis asked, Dec 25: the defaults are not
     right and can change), kept in settings so both phones see the same ones */
  const leadTimes = () => (S().leadTimes || LEAD_TIMES);
  const maxLen = (s) => Math.min(MAX_H, Math.floor((DAY_LAST - s) / 15) / 4); // a shift ends by 11:30 PM
  /* a new start keeps the length she picked, as before v152 (Luis, Dec 27: "basically the same way"), shortened only to end by 11:30 PM */
  const keepLen = (s) => { tp.s = s; tp.h = Math.max(3, Math.min(tp.h, maxLen(s))); };
  function timeButton(s, h, label, title, apply, clear, per) { // per: whose time it is (the shift lead gets her usual shifts first)
    const b = el('button', { className: 'tbtn', type: 'button', textContent: span(s, h) });
    b.setAttribute('aria-label', label + ', ' + span(s, h) + '. Tap to change.');
    b.onclick = () => { tp = { title, s, h: Math.min(h, MAX_H), apply, clear, lead: !!(per && roleOf(per.id) === 'Shift lead'), edit: false }; renderPicker(); $('tp').hidden = false; };
    return b;
  }
  function closePicker() { $('tp').hidden = true; tp = null; }
  function useTime(s, h) { // apply it, keep it at the front of Recent, close
    if (!tp) return;
    const st = S(), t = [s, h], apply = tp.apply;
    st.recentTimes = [t].concat(st.recentTimes.filter((x) => !sameTime(x, t))).slice(0, 6);
    closePicker();
    apply(s, h);
  }
  function starTime(t) { // star or unstar a time (up to 12, in time order)
    const st = S(), on = st.favTimes.some((x) => sameTime(x, t));
    if (!on && st.favTimes.length >= 12) { say('12 favorites is the most. Unstar one first.'); return; }
    st.favTimes = on ? st.favTimes.filter((x) => !sameTime(x, t)) : st.favTimes.concat([t]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    save(); renderPicker();
  }
  /* the team's usual times: what people worked most on boards of the last 4 weeks, then the shift's hours */
  function usualTimes() {
    const n = new Map(), from = addDays(dayFrom(0), -28);
    Object.keys(state.plans).filter((d) => d >= from).forEach((d) => {
      const p = fixPlan(state.plans[d]);
      crewOf(p).forEach((id) => { const T = timeOf(p, id), k = T.rs + '|' + T.rh; n.set(k, (n.get(k) || 0) + 1); });
    });
    const st = S(), out = [...n.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k.split('|').map(Number));
    return out.concat([[st.shiftStart, st.shiftHours]]).filter(okPick);
  }
  function renderPicker() {
    if (!tp) return;
    const st = S(), cur = [tp.s, tp.h], isFav = (t) => st.favTimes.some((x) => sameTime(x, t)), fav = isFav(cur);
    $('tpTitle').textContent = tp.title;
    const from = el('select');
    from.setAttribute('aria-label', 'From');
    const froms = [];
    for (let m = DAY_FIRST; m <= DAY_LAST - 180; m += 15) froms.push(m);
    if (froms.indexOf(tp.s) < 0) froms.push(tp.s); // an older time outside the day still shows as it is
    froms.sort((a, b) => a - b).forEach((m) => from.append(el('option', { value: m, textContent: clock(m) })));
    from.value = String(tp.s);
    from.onchange = () => { keepLen(Number(from.value)); renderPicker(); }; // the length stays, so To moves with it (as before v152: Luis, Dec 27)
    const to = el('select');
    to.setAttribute('aria-label', 'To');
    const fillTo = () => { // To's list follows From (3 to 8 h, ending by 11:30 PM)
      const lens = [];
      for (let n = 3; n <= Math.max(3, maxLen(tp.s)); n += 0.25) lens.push(n);
      if (lens.indexOf(tp.h) < 0) lens.push(tp.h);
      to.replaceChildren(...lens.sort((a, b) => a - b).map((n) => el('option', { value: n, textContent: clock(tp.s + n * 60) + ' (' + half(n) + ' h)' })));
      to.value = String(tp.h);
    };
    fillTo();
    to.onchange = () => { tp.h = Number(to.value); renderPicker(); };
    const star = el('button', { className: 'tp-star' + (fav ? ' on' : ''), type: 'button', textContent: fav ? '★ Favorite' : '☆ Add to favorites' });
    star.setAttribute('aria-pressed', String(fav));
    star.onclick = () => starTime(cur);
    // one time: tap it to use it, tap its star to keep it (or take it off) Favorites
    const pick = (t) => {
      const on = isFav(t), b = el('button', { className: 'chip', type: 'button', textContent: span(t[0], t[1]) });
      b.setAttribute('aria-pressed', String(sameTime(t, cur)));
      b.onclick = () => useTime(t[0], t[1]);
      const sb = el('button', { className: 'tp-st' + (on ? ' on' : ''), type: 'button', textContent: on ? '★' : '☆' });
      sb.setAttribute('aria-label', (on ? 'Take ' : 'Add ') + span(t[0], t[1]) + (on ? ' off favorites' : ' to favorites'));
      sb.onclick = () => starTime(t);
      return el('span', { className: 'tp-pair' }, b, sb);
    };
    const fits = (t) => t[1] <= MAX_H, favs = st.favTimes.filter(fits), quick = [];
    st.recentTimes.concat(usualTimes()).forEach((t) => { if (fits(t) && !isFav(t) && !(tp.lead && leadTimes().some((x) => sameTime(x, t))) && !quick.some((x) => sameTime(x, t)) && quick.length < 8) quick.push(t); });
    const e = tp.s + tp.h * 60, off = tp.s % 30 || e % 30; // the board plans in half hours
    const kids = [el('div', { className: 'tp-ft' }, field('From', from), field('To', to)), dayBar(from, fillTo),
      el('div', { className: 'tp-len' }, el('span', { textContent: half(tp.h) + ' hours' }), star)];
    if (off) kids.push(el('p', { className: 'note small tp-grid', textContent: 'On the board ' + fromTo(Math.ceil(tp.s / 30) * 30, Math.floor(e / 30) * 30) + ': it plans in half hours.' }));
    if (tp.clear) {
      const c = el('button', { className: 'chip tp-clear', type: 'button', textContent: tp.clear.label });
      c.setAttribute('aria-pressed', String(!!tp.clear.on));
      c.onclick = () => { const fn = tp.clear.fn; closePicker(); fn(); };
      kids.push(el('div', { className: 'chips tp-clr' }, c));
    }
    if (tp.lead) kids.push(...leadSection(cur, pick));
    kids.push(el('p', { className: 'au-lbl' }, 'Favorites'),
      favs.length ? el('div', { className: 'chips' }, ...favs.map(pick)) : el('p', { className: 'note', textContent: 'Tap ☆ on any time to keep it here.' }),
      el('p', { className: 'au-lbl' }, 'Quick picks'),
      quick.length ? el('div', { className: 'chips' }, ...quick.map(pick)) : el('p', { className: 'note', textContent: 'Times you pick show up here.' }));
    $('tpBody').replaceChildren(...kids);
  }

  /* the shift as a bar (Luis asked, Dec 27): drag the left handle for when it starts and the right one for when it ends, any
     quarter hour from 4:45 AM to 11:30 PM, 3 to 8 hours. Moving the start keeps the length, like From. While a handle moves only the
     bar, its line and From and To change (a full redraw would drop the drag); letting go redraws the picker. */
  function dayBar(from, fillTo) {
    const lo = DAY_FIRST, hi = DAY_LAST, pct = (m) => (clamp(m, lo, hi) - lo) / (hi - lo) * 100;
    const a = el('input', { type: 'range', className: 'db-in', min: lo, max: hi - 180, step: 15 });
    const b = el('input', { type: 'range', className: 'db-in', min: lo + 180, max: hi, step: 15 });
    a.setAttribute('aria-label', 'Starts'); b.setAttribute('aria-label', 'Ends');
    const fill = el('div', { className: 'db-fill' }), line = el('div', { className: 'db-lbl' });
    const ticks = el('div', { className: 'db-ticks' }, ...[360, 720, 1080].map((m) => { const t = el('span', { textContent: clock(m).replace(':00', '') }); t.style.left = pct(m) + '%'; return t; }));
    const paint = () => {
      const e = tp.s + tp.h * 60;
      fill.style.left = pct(tp.s) + '%'; fill.style.width = (pct(e) - pct(tp.s)) + '%';
      line.textContent = span(tp.s, tp.h) + ' \u00b7 ' + half(tp.h) + ' h';
      a.value = String(clamp(tp.s, lo, hi - 180)); b.value = String(clamp(e, lo + 180, hi));
      from.value = String(tp.s); fillTo();
    };
    a.oninput = () => { keepLen(Number(a.value)); paint(); };
    b.oninput = () => { const e = clamp(Number(b.value), tp.s + 180, Math.min(tp.s + MAX_H * 60, hi)); tp.h = (e - tp.s) / 60; paint(); };
    a.onchange = b.onchange = () => renderPicker();
    paint();
    return el('div', { className: 'db-wrap' }, line, el('div', { className: 'db' }, el('div', { className: 'db-track' }, fill), a, b), ticks);
  }
  /* "Shift lead shifts" with Edit: take one off, add the time picked above, or go back to the usual ones */
  function leadSection(cur, pick) {
    const st = S(), list = leadTimes(), head = el('p', { className: 'au-lbl tp-lh' }, 'Shift lead shifts');
    const edit = el('button', { className: 'tp-edit', type: 'button', textContent: tp.edit ? 'Done' : 'Edit' });
    edit.onclick = () => { tp.edit = !tp.edit; renderPicker(); };
    head.append(edit);
    if (!tp.edit) return [head, list.length ? el('div', { className: 'chips' }, ...list.map(pick)) : el('p', { className: 'note', textContent: 'Tap Edit to add your shifts.' })];
    const keep = (next) => { st.leadTimes = next.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]); save(); renderPicker(); };
    const rows = list.map((t) => {
      const x = el('button', { className: 'tp-x', type: 'button', textContent: '\u2715' });
      x.setAttribute('aria-label', 'Take ' + span(t[0], t[1]) + ' off');
      x.onclick = () => keep(list.filter((y) => !sameTime(y, t)));
      return el('span', { className: 'tp-pair' }, el('span', { className: 'chip tp-plain', textContent: span(t[0], t[1]) }), x);
    });
    const has = list.some((t) => sameTime(t, cur)), full = list.length >= 12;
    const add = el('button', { className: 'chip tp-add', type: 'button', textContent: has ? span(cur[0], cur[1]) + ' is on the list' : full ? '12 shifts is the most' : '+ Add ' + span(cur[0], cur[1]) });
    add.disabled = has || full;
    add.onclick = () => keep(list.concat([cur.slice()]));
    const out = [head, el('div', { className: 'chips' }, ...rows), el('div', { className: 'chips' }, add), el('p', { className: 'note small', textContent: 'Pick a time in From and To above, then add it.' })];
    if (st.leadTimes) {
      const back = el('button', { className: 'chip ghosty', type: 'button', textContent: 'Back to the usual shifts' });
      back.onclick = () => { delete st.leadTimes; save(); renderPicker(); };
      out.push(el('div', { className: 'chips' }, back));
    }
    return out;
  }
  /* a person's usual time (none = the shift's hours): used for any day where nobody set their time yet */
  function usualButton(per, st, fn) {
    const own = per.start != null || !!per.hrs, s = per.start != null ? per.start : st.shiftStart, h = per.hrs || st.shiftHours;
    return timeButton(s, h, per.name + ' usually works', per.name + ' usually works', (s2, h2) => { per.start = s2; per.hrs = h2; fn(); },
      { label: 'The shift’s hours, ' + span(st.shiftStart, st.shiftHours), on: !own, fn: () => { delete per.start; delete per.hrs; fn(); } }, per);
  }
  const usualNote = (per) => (per.start != null || per.hrs ? 'Their own' : 'The shift’s hours');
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
        const next = tl.lunches.find((b) => b.t + CFG.lunchMin > m), working = crewOf(p).filter((id) => here(p, id, m)).length;
        title = 'Now · ' + range(sps[i]); sub = 'This rotation ends at ' + clock(sps[i].e); live = true; day = t;
        stats = [[next && next.t <= m ? 'Lunch now' : 'Next lunch', next ? nameOf(next.id) + ' ' + hour(next.t) : 'None left'], ['Up next', sps[i + 1] ? range(sps[i + 1]) : 'Last one'], ['Here now', String(working)]];
      } else if (sps.length && m < sps[0].s) { title = 'Today'; sub = 'First in at ' + clock(firstIn(p)); stats = summary(p, tl); day = t; }
    }
    if (!title) {
      const tm = dayFrom(1);
      if (madeFor(tm)) { const p = fixPlan(state.plans[tm]), tl = timeline(p); title = 'Tomorrow'; sub = 'First in at ' + clock(firstIn(p)); stats = summary(p, tl); day = tm; }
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
  function tileOne(ic, label, fn) { // one line: icon and name, three to a row
    const b = el('button', { className: 'sk-tile sk-one', type: 'button' });
    b.innerHTML = svg(ic); b.append(el('span', { textContent: label }));
    b.onclick = fn;
    return b;
  }
  function tile(ic, label, value, fn) {
    const b = el('button', { className: 'sk-tile', type: 'button' });
    const h = el('span', { className: 'sk-h' }); h.innerHTML = svg(ic); h.append(label);
    b.append(h, el('span', { className: 'sk-v', textContent: value }));
    b.onclick = fn;
    return b;
  }
  /* the greeting stays on one line: with a name it can be too wide, and a second line pushes the home page past the screen
     (then it scrolls and its top row slides under the status bar). A long name makes it smaller, down to 24 px, then "…" */
  let hiFit = '';
  function fitHi() {
    const h = $('hi'), w = h.clientWidth, key = w + '|' + innerHeight + '|' + h.textContent;
    if (!w || key === hiFit) return; // hidden, or nothing changed (also stops the ResizeObserver from looping)
    hiFit = key; h.style.fontSize = '';
    let fs = parseFloat(getComputedStyle(h).fontSize);
    while (h.scrollWidth > w && fs > 24) { fs -= 1; h.style.fontSize = fs + 'px'; }
  }
  if (typeof ResizeObserver === 'function') new ResizeObserver(fitHi).observe($('hi')); // also when the home page comes back on screen
  function renderHome() {
    $('hi').textContent = stash ? 'Test shift' : greeting() + (S().lead ? ', ' + S().lead : ''); // a test shift says so here, in place of the banner
    $('hi').classList.toggle('mn-test', !!stash);
    fitHi();
    $('today').textContent = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
    const tm = dayFrom(1), pt = fixPlan(state.plans[tm] || blank()), nT = crewOf(pt).length;
    const bd = boardDay(), made = madeFor(bd);
    const due = reviewDue(), last = Object.keys(state.plans).filter((d) => state.plans[d].review).sort().pop();
    const gT = gapsFor(tm).length, gB = bd === tm ? 0 : gapsFor(bd).length; // the coverage check: one orange pill, not two for the same day
    const openText = (n) => n + (n === 1 ? ' spot' : ' spots') + ' open';
    const g = $('homeGrid');
    g.replaceChildren(
      homeCard({ icon: 'cal', title: 'Tomorrow', sub: (nT ? shortDate(tm).replace(/^\w+, /, '') + ' · ' + nT + ' working' : shortDate(tm)), // one line, even with 24 working
        pillIcon: madeFor(tm) ? (gT ? 'board' : 'check') : 'plus', hot: !!gT,
        pill: madeFor(tm) ? (gT ? openText(gT) : 'Board ready') : nT ? 'Make the board' : 'Pick who works', onTap: () => { date = tm; view = null; go(gT ? 'board' : 'shift'); } }),
      homeCard({ icon: 'board', title: 'Board', sub: made ? dayWord(bd) + ' · ' + spans(fixPlan(state.plans[bd])).length + ' rotations' : 'No board yet', pillIcon: 'image', hot: !!gB,
        pill: made ? (gB ? openText(gB) : 'Save pictures') : 'Not made yet', onTap: () => { date = bd; view = null; go('board'); } }),
      homeCard({ icon: 'team', title: 'Team', sub: 'Strengths & scores', pillIcon: 'star', pill: state.people.length ? state.people.length + ' people' : 'Add people', onTap: () => go('team') }),
      homeCard({ icon: 'chat', title: 'After shift', sub: due ? 'How did ' + (due === dayFrom(0) ? 'today' : dayWord(due).toLowerCase()) + ' go?' : last ? 'Last: ' + state.plans[last].review.overall.replace(/^./, (x) => x.toUpperCase()) + ' · ' + dayWord(last) : 'Questions after a shift',
        dot: due ? '#ff9f0a' : null, hot: !!due, pillIcon: due ? 'chat' : 'check', pill: due ? 'A few quick taps' : 'All caught up', onTap: () => go('after') }),
      nowCard(),
      lightCard(),
      el('div', { className: 'mn-sky three' }, // the same for Luis and the lead (Luis asked); his Developer is the button at the top right
        tileOne('spark', stash ? 'Exit test' : 'Test shift', () => (stash ? endTest() : startTest())),
        tileOne('gear', 'Settings', () => go('settings')),
        tileOne('book', 'Study', () => go('study'))));
  }


  /* ---------- her light (Luis asked, Dec 22): one Off button for her Briturn wall plug. The plug can only turn the
     light off, so there is no On. The Briturn login is typed on the Light page and kept on the server only (briturn.js). */
  let plug = null, plugBusy = false, plugMsg = '', plugAsked = false;
  async function plugCall(path, body) {
    const r = await call(body ? 'POST' : 'GET', body, API + '/plug' + path);
    if (r.data && typeof r.data.signedIn === 'boolean') plug = r.data;
    return r;
  }
  function loadPlug() { if (plugAsked) return; plugAsked = true; plugCall('').then(() => { if (page === 'home') renderHome(); if (page === 'light') renderLight(); }); }
  async function plugOff() {
    if (plugBusy) return;
    plugBusy = true; plugMsg = ''; paintPlug();
    const r = await plugCall('/off', {});
    plugBusy = false;
    if (r.status === 200) { plugMsg = ''; say('Light off'); }
    else plugMsg = r.status ? (r.data.error || 'That did not work. Try again.') : 'No connection. Try again.';
    paintPlug();
  }
  function paintPlug() { if (page === 'home') renderHome(); if (page === 'light') renderLight(); }
  function lightCard() {
    loadPlug();
    const c = el('div', { className: 'mn-card mn-wide lt-card' });
    const hit = el('button', { className: 'mn-hit', type: 'button' });
    hit.setAttribute('aria-label', 'Light settings');
    hit.onclick = () => go('light');
    const on = plug && plug.signedIn;
    const sub = !plug ? 'Briturn plug' : !on ? 'Sign in to Briturn' : plug.plugName || (plug.devices.length > 1 ? 'Pick your plug' : 'Your plug');
    const top = el('div', { className: 'wxc-top' }, icon('power'), el('div', { className: 'mn-ct' }, el('b', { textContent: 'Light' }), el('small', { textContent: sub })), icon('chev', 'mn-chev'));
    const btn = el('button', { className: 'lt-off', type: 'button', textContent: !on ? 'Sign in' : plugBusy ? 'Turning off…' : 'Off', disabled: plugBusy });
    btn.onclick = (e) => { e.stopPropagation(); if (on && plug.plug) plugOff(); else go('light'); };
    c.append(hit, top, btn);
    if (plugMsg) c.append(el('p', { className: 'lt-err', textContent: plugMsg }));
    return c;
  }
  function renderLight() {
    const box = $('lightBody');
    if (!box) return;
    loadPlug();
    const kids = [];
    if (!plug) { box.replaceChildren(el('p', { className: 'note', textContent: 'Loading…' })); return; }
    if (!plug.signedIn) {
      const em = el('input', { type: 'email', placeholder: 'Briturn email', autocomplete: 'username', autocapitalize: 'off', spellcheck: false });
      const pw = el('input', { type: 'password', placeholder: 'Briturn password', autocomplete: 'current-password' });
      em.setAttribute('aria-label', 'Briturn email'); pw.setAttribute('aria-label', 'Briturn password');
      const go1 = el('button', { className: 'primary', type: 'submit', textContent: plugBusy ? 'Signing in…' : 'Sign in', disabled: plugBusy });
      const f = el('form', { className: 'lt-form' }, em, pw, go1);
      f.onsubmit = async (e) => {
        e.preventDefault();
        if (plugBusy) return;
        plugBusy = true; plugMsg = ''; go1.disabled = true; go1.textContent = 'Signing in…';
        const r = await plugCall('/login', { email: em.value, password: pw.value });
        plugBusy = false; pw.value = '';
        plugMsg = r.status === 200 ? '' : r.status ? (r.data.error || 'Sign in did not work.') : 'No connection. Try again.';
        renderLight(); if (r.status === 200) say('Signed in');
      };
      kids.push(el('p', { className: 'au-lbl', textContent: 'Sign in' }), el('p', { className: 'note', textContent: 'Use the email and password from the Briturn app. They stay on the server and are never shown again.' }), f);
    } else {
      const btn = el('button', { className: 'lt-off big', type: 'button', textContent: plugBusy ? 'Turning off…' : 'Off', disabled: plugBusy || !plug.plug });
      btn.onclick = plugOff;
      kids.push(btn);
      if (plug.lastOff) kids.push(el('p', { className: 'note', textContent: 'Last turned off ' + new Date(plug.lastOff).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' }) }));
      if (plug.devices.length > 1 || !plug.plug) {
        kids.push(el('p', { className: 'au-lbl', textContent: 'Which plug' }));
        if (!plug.devices.length) kids.push(el('p', { className: 'note', textContent: 'No plugs found on this account yet.' }));
        const row = el('div', { className: 'lt-plugs' });
        plug.devices.forEach((d) => row.append(chip(d.name + (d.online ? '' : ' (offline)'), d.mac === plug.plug, async () => { await plugCall('/pick', { mac: d.mac }); renderLight(); })));
        kids.push(row);
      }
      const ref = el('button', { className: 'chip', type: 'button', textContent: 'Find plugs again' });
      ref.onclick = async () => { const r = await plugCall('/refresh', {}); plugMsg = r.status === 200 ? '' : (r.data.error || 'No connection. Try again.'); renderLight(); };
      const out = el('button', { className: 'chip', type: 'button', textContent: 'Sign out' });
      out.onclick = async () => { await plugCall('/logout', {}); plugMsg = ''; renderLight(); };
      kids.push(el('p', { className: 'au-lbl', textContent: 'Account' }), el('p', { className: 'note', textContent: 'Signed in as ' + plug.email }), el('div', { className: 'lt-plugs' }, ref, out));
    }
    if (plugMsg) kids.push(el('p', { className: 'lt-err', role: 'alert', textContent: plugMsg }));
    box.replaceChildren(...kids);
  }

  /* ---------- study (Luis asked): practice tests and study sheets for the crew, the same for Luis and the lead.
     Each opens in the browser on top of Shift Board; the links come from the Developer page (config.study) */
  function renderStudy() {
    const box = $('studyBody');
    if (!box) return;
    const list = (CFG.study || []).filter((x) => STUDY_URL.test(x.url));
    // built in (Luis asked): Brewista 101, the Scoops Test and the exam open inside Shift Board and work offline (shift-study.html)
    const brew = el('button', { className: 'study-card', type: 'button' }), arrow = el('span', { className: 'study-go' });
    arrow.innerHTML = svg('chev');
    brew.append(icon('book'), el('span', { className: 'study-t' }, el('b', { textContent: 'Brewista 101 & Scoops Test' }), el('small', { textContent: 'The key, the Scoops Test and a 100-question exam. Works offline.' })), arrow);
    brew.onclick = openBrew;
    const kids = [brew];
    if (offline && list.length) kids.push(el('p', { className: 'cov bad study-off', textContent: 'No connection: the pages below need the internet.' }));
    list.forEach((x) => {
      let host = '';
      try { host = new URL(x.url).hostname.replace(/^www\./, ''); } catch (e) {}
      const a = el('a', { className: 'study-card', href: x.url, target: '_blank', rel: 'noopener noreferrer' });
      const go = el('span', { className: 'study-go' }); go.innerHTML = svg('ext');
      a.append(icon('book'), el('span', { className: 'study-t' }, el('b', { textContent: x.title }), x.note ? el('small', { textContent: x.note }) : null, el('small', { className: 'study-h', textContent: host })), go);
      kids.push(a);
    });
    if (list.length) kids.push(el('p', { className: 'note small', textContent: 'Tap Done to come back.' }));
    box.replaceChildren(...kids);
  }
  function openBrew() { // made once per visit and kept, so an exam in progress is still there after Back
    const box = $('brewBox');
    if (!box.firstChild) box.append(el('iframe', { className: 'brew-frame', src: '/shift-study.html', title: 'Brewista 101 and Scoops Test' }));
    go('brew');
  }

  /* ---------- shift setup: who works and when ---------- */
  function renderDays(id) {
    const mk = (d, label) => { const b = el('button', { type: 'button' }, label, el('small', { textContent: shortDate(d) })); b.setAttribute('aria-pressed', String(date === d)); b.onclick = () => { date = d; view = null; renderShift(); }; return b; };
    const box = $(id);
    box.replaceChildren(mk(dayFrom(0), 'Today'), mk(dayFrom(1), 'Tomorrow'));
    if (date !== dayFrom(0) && date !== dayFrom(1)) box.append(el('p', { className: 'note', textContent: 'Showing ' + longDate(date) + '.' }));
  }
  function renderWorking(p) {
    const box = $('working');
    const copyBtn = () => { const b = el('button', { className: 'pic-btn', type: 'button' }); b.innerHTML = svg('copy'); b.append('Copy a past day'); b.onclick = openCopy; return b; };
    if (!state.people.length) {
      const b = el('button', { className: 'primary', type: 'button', textContent: 'Add your people' });
      b.onclick = () => go('team');
      box.replaceChildren(el('div', { className: 'au-box' }, el('p', { className: 'note', textContent: 'Nobody on the team yet. Add them first, or try a test shift from the home screen.' }), b));
      return;
    }
    const people = state.people.slice().sort((a, b) => a.name.localeCompare(b.name));
    const chips = el('div', { className: 'chips' }, ...people.map((x) => nameChip(nameOf(x.id), p.working.indexOf(x.id) >= 0, () => adjust((q) => toggle(q.working, x.id))))); // a made board is kept
    const every = crewOf(p).length === state.people.length;
    if (!every) chips.append(chip('Everyone', false, () => { const q = plan(); q.working = state.people.map((x) => x.id); changed(); }, 'small ghosty'));
    const find = findIn('working', chips, { multi: true });
    // how many spots this crew covers (Luis asked: not every day has 20 people); the board fills them top to bottom
    const sp0 = spans(p)[0], firsts = slots(p).filter((s) => !s.n && openAt(p, s, sp0 ? sp0.s : S().shiftStart)).length, n = crewOf(p).length;
    const cover = !n ? '' : n < firsts ? ' · enough for ' + n + ' of ' + firsts + ' spots' : ' · enough for every spot';
    const fresh = crewOf(p).map(person).filter((x) => toPick(x)).sort(byName), names = fresh.slice(0, 2).map((x) => nameOf(x.id)).join(', ') + (fresh.length > 2 ? ' and ' + (fresh.length - 2) + ' more' : '');
    const pick = fresh.length ? el('button', { className: 'mini', type: 'button', textContent: 'Pick levels' }) : null;
    if (pick) pick.onclick = () => go('team');
    const leads = leadLine(p);
    box.replaceChildren(el('div', { className: 'au-box' }, find, chips, el('p', { className: 'count' }, el('b', { textContent: n + ' working' }), cover),
      ...(leads ? [el('p', { className: 'note lead-line', textContent: leads })] : []),
      ...(fresh.length ? [el('p', { className: 'note pick-note', textContent: 'No levels picked yet for ' + names + ': they count as OK on every spot.' }), pick] : []), copyBtn(),
      ...(dayUsed(p) ? [clearBtn()] : [])));
  }
  /* Clear this day (Luis asked, Dec 25: start over in one go instead of taking people off one by one): who works, their times, the
     board, lunches, picks and spot changes for this day go; the team and settings stay. Tap twice, like Remove. */
  const dayUsed = (p) => crewOf(p).length || p.done || Object.keys(p.times).length || (p.seats && p.seats.length) || p.start != null || p.mode;
  function clearBtn() {
    const b = el('button', { className: 'mini danger clear-day', type: 'button', textContent: 'Clear this day' });
    b.setAttribute('aria-label', 'Clear this day: who works, times and the board');
    const dw = dayWord(date);
    sure(b, 'Tap again to clear ' + (/^(Today|Tomorrow|Yesterday)$/.test(dw) ? dw.toLowerCase() : dw), () => {
      state.plans[date] = blank(); // an empty day, saved like any change (both phones get it)
      if (lastChange && lastChange.date === date) lastChange = null;
      view = null; save(); renderShift();
      say(dayWord(date) + ' is cleared.');
    });
    return b;
  }
  /* who leads that day, worked out from who is in (leadAt): "Leads: Ava" or "Leads: Ben 6–2:30, Ava 2:30–6:30" */
  function leadLine(p) {
    const crew = crewOf(p);
    if (!crew.some((id) => roleOf(id))) return '';
    const from = Math.min(...crew.map((id) => timeOf(p, id).s)), to = Math.max(...crew.map((id) => timeOf(p, id).e)), parts = [];
    for (let t = from; t < to; t += 30) {
      const id = leadAt(p, t), last = parts[parts.length - 1];
      if (last && last.id === id && last.e === t) last.e = t + 30; else if (id) parts.push({ id, s: t, e: t + 30 });
    }
    if (!parts.length) return '';
    if (parts.length === 1 && parts[0].s === from && parts[0].e === to) return 'Leads: ' + nameOf(parts[0].id);
    return 'Leads: ' + parts.slice(0, 4).map((x) => nameOf(x.id) + ' ' + range(x)).join(', ') + (parts.length > 4 ? ', …' : '');
  }
  function renderTimes(p) {
    const box = $('times');
    const crew = crewOf(p).map(person).sort((a, b) => timeOf(p, a.id).rs - timeOf(p, b.id).rs || a.name.localeCompare(b.name));
    if (!crew.length) { box.replaceChildren(el('p', { className: 'note', textContent: 'Pick who is working first.' })); return; }
    const ts = crew.map((x) => timeOf(p, x.id)), same = ts.every((t) => t.rs === ts[0].rs && t.rh === ts[0].rh); // all the same: show that time
    const allS = same ? ts[0].rs : p.start != null ? p.start : S().shiftStart, allH = same ? ts[0].rh : S().shiftHours, day = dayWord(date);
    const setAll = el('div', { className: 'setall' }, el('span', { textContent: 'Everyone' }),
      timeButton(allS, allH, 'Everyone', 'Everyone \u00b7 ' + day, (s, h) => { const q = plan(); q.start = s; crewOf(q).forEach((id) => { q.times[id] = { s, h }; }); changed(); }));
    const list = el('div', { className: 'au-box' }, ...crew.map((x) => {
      const t = timeOf(p, x.id);
      const name = el('span', { textContent: nameOf(x.id) }, el('small', { textContent: half(t.rh) + ' h' + (t.rh > CFG.lunchOver ? '' : ' · no lunch') }));
      return el('div', { className: 'trow tp-row' }, name,
        timeButton(t.rs, t.rh, nameOf(x.id), nameOf(x.id) + ' \u00b7 ' + day, (s, h) => adjust((q) => { q.times[x.id] = Object.assign({}, q.times[x.id], { s, h }); }), null, x));
    }));
    const st = S();
    box.replaceChildren(...[oddBox(p), el('p', { className: 'note small', textContent: 'For this day only.' }), setAll, list].filter(Boolean));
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
      ? 'Up to ' + S().learners + ' people learn a spot each rotation, never ' + whoList(SKILLS.filter(([k]) => critical(k) && k !== M3).map(([, n]) => n)) + '. 3rd Machine only while someone strong on shots can help. Blender only as a pair with someone strong, when every other spot has someone.'
      : 'Everyone goes where they are best.' + (crewOf(p).some((id) => !SKILLS.some(([k]) => level(person(id), k))) ? ' Someone with no spots yet watches someone strong.' : '');
    $('make').textContent = p.done && crewOf(p).length ? 'Open the board' : 'Make the board';
    $('make').disabled = !crewOf(p).length;
    $('shiftCov').replaceChildren(...(p.done && crewOf(p).length && spans(p).length ? [changeCard(), coverageBox(p, timeline(p), (k) => { view = k; go('board'); }), olButton(), scButton(), seatNote(p)]
      : crewOf(p).length ? [scButton(), seatNote(p)] : []).filter(Boolean)); // a spot can be closed for the day before the board is made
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
  /* a manual pick for one spot in one rotation: swap if they were somewhere else, and keep it when the board is made again */
  function applyPick(q, i, k, id) {
    const x = q.rounds[i], seats = slots(q), sp = spans(q)[i];
    const open = (key) => { const sl = seats.find((z) => z.key === key); return !!sl && (!sp || openAt(q, sl, sp.s)); };
    for (const o in x.assign) if (!open(o)) { delete x.assign[o]; x.locks = x.locks.filter((l) => l !== o); } // a seat the day no longer has (People per spot changed)
    const from = Object.keys(x.assign).find((o) => o !== k && x.assign[o] === id), other = person(x.assign[k]);
    if (id && from) {
      if (other && posOf(from) && level(other, posOf(from)[3])) x.assign[from] = other.id; else delete x.assign[from];
      x.locks = x.locks.filter((l) => l !== from);
    }
    // the one who had the spot trades places (Luis, Dec 27: picking someone must not take the other off the board): if they can't
    // work the picked person's spot, or the picked person had none, they go to an empty seat they can work, the most needed first
    if (id && other && other.id !== id && Object.values(x.assign).indexOf(other.id) < 0) {
      const sl = seats.filter((z) => z.key !== k && !x.assign[z.key] && open(z.key) && level(other, z.pos[3])).sort((a, b) => b.rank - a.rank)[0];
      if (sl) x.assign[sl.key] = other.id;
    }
    x.locks = x.locks.filter((l) => l !== k);
    for (const z in x.shadow) if (x.shadow[z] === id) delete x.shadow[z];
    delete x.practice[k];
    if (id) { x.assign[k] = id; x.locks.push(k); } else delete x.assign[k];
  }
  function pickFor(i, k, id) { applyPick(plan(), i, k, id); view = i; save(); renderShift(); }

  /* ---------- a pick that does not work as is (Luis asked) ----------
     When her pick leaves a spot with nobody, puts someone on a spot marked No, sends someone to lunch from a key spot or two of a
     team to lunch together, the board says why and which other moves make it work (the fewest: keepFill's buildRound, with the spots
     that had someone held); OK does them all. If nothing can make it work, it says so. Otherwise the pick is done at once, as before. */
  function issuesAt(q, i) { // what is wrong when rotation i starts
    const tl = timeline(q), sp = tl.spans[i], r = q.rounds[i] || emptyRound(), out = [];
    if (!sp) return out;
    const exp = expected(q, tl);
    tl.slots.filter((s) => !s.n).forEach((s) => { const g = tl.segs[s.key].find((x) => x.s === sp.s); if (g && !g.id && exp(s.key, sp.s)) out.push({ k: 'empty|' + s.pos[0], text: s.pos[1] + ' would have nobody.' }); });
    for (const key in r.assign) {
      const pos = posOf(key), id = r.assign[key];
      if (pos && person(id) && !level(person(id), pos[3])) out.push({ k: 'no|' + id + '|' + pos[0], no: true, id, text: nameOf(id) + ' is marked No for ' + pos[1] + '.' });
    }
    tl.lunches.forEach((b) => {
      const m = lunchHalves(b.t).find((x) => x >= sp.s && x < sp.e && tl.slotAt(b.id, x) && !lunchOk(tl.slotAt(b.id, x).pos[3]));
      if (m != null) out.push({ k: 'lunch|' + b.id, lunch: true, id: b.id, text: nameOf(b.id) + ' has lunch at ' + clock(b.t) + ', and nobody can go to lunch from ' + tl.slotAt(b.id, m).pos[1] + '.' });
    });
    const c = findClash(tl);
    if (c && c.m >= sp.s && c.m < sp.e) out.push({ k: 'clash|' + c.g, text: nameOf(c.x) + ' and ' + nameOf(c.other) + ' would be at lunch from the same team at ' + clock(c.m) + '.' });
    return out;
  }
  function whereAt(q, i) { // who is on which spot when rotation i starts
    const tl = timeline(q), sp = tl.spans[i], out = {};
    tl.slots.forEach((s) => { const g = tl.segs[s.key].find((x) => x.s === sp.s); if (g && g.id) out[g.id] = s.pos[1]; });
    return out;
  }
  function movesIn(a, b, i, skip) { // "Ben: FM → FS" for everyone else who moves
    const A = whereAt(a, i), B = whereAt(b, i), t = spans(b)[i].s;
    return crewOf(b).filter((id) => id !== skip && here(b, id, t)).map((id) => [id, A[id] || 'extra', B[id] || 'extra'])
      .filter(([, x, y]) => x !== y).map(([id, x, y]) => nameOf(id) + ': ' + x + ' \u2192 ' + y);
  }
  let fx = null; // the open sheet: { i, k, id, before, plain, fix, why, left, moves }
  function tryPick(i, k, id) {
    const p = plan();
    if (!id || (p.rounds[i] && p.rounds[i].assign[k] === id)) { pickFor(i, k, id); return; }
    const before = clone(p), plain = clone(p);
    applyPick(plain, i, k, id);
    const was = issuesAt(before, i), isNew = (x) => !was.some((y) => y.k === x.k);
    const why = issuesAt(plain, i).filter(isNew);
    if (!why.length) { state.plans[date] = plain; view = i; save(); renderShift(); return; }
    // what makes it work: their lunch moved out of this rotation (if it is the problem and fits), then the fewest moves
    const redo = (q, j) => { // rotation j again with the fewest moves; a key spot that had someone gets someone again
      const keep = clone(q.rounds[j]);
      keep.had = before.rounds[j] ? before.rounds[j].assign : {};
      keep.hold = slots(q).filter((sl) => !sl.n).map((sl) => sl.key); // every spot's first seat that had someone gets someone again
      rnd = mulberry((q.seed || 1) + 17 + j);
      q.rounds[j] = buildRound(q, j, q.lunch, keep);
      rnd = Math.random;
    };
    let fix = clone(plain);
    if (why.some((x) => x.lunch && x.id === id)) {
      const sps = spans(fix), sp = sps[i], cur = fix.lunch[id], bad0 = {};
      const keyLunch = (q) => { const tl = timeline(q); return lunchHalves(q.lunch[id]).some((m) => { const sl = tl.slotAt(id, m); return sl && !lunchOk(sl.pos[3]); }); };
      const worse = (q, j) => { bad0[j] = bad0[j] || issuesAt(before, j); return issuesAt(q, j).some((x) => !bad0[j].some((y) => y.k === x.k)); };
      lunchWindow(fix, id).filter((t) => !lunchHalves(t).some((m) => m >= sp.s && m < sp.e)).sort((a, b) => Math.abs(a - cur) - Math.abs(b - cur)).some((t) => {
        const q = clone(fix);
        q.lunch[id] = t; q.lunchSet[id] = t;
        // the rotation the lunch moves into: they go to a spot lunch can start from, with the fewest moves there too
        const js = [...new Set(lunchHalves(t).map((m) => spanOf(sps, m)))].filter((j) => j >= 0 && j !== i);
        if (keyLunch(q)) js.forEach((j) => redo(q, j));
        if (keyLunch(q) || clashCount(q) > clashCount(fix) || js.some((j) => worse(q, j))) return false;
        fix = q;
        return true;
      });
    }
    redo(fix, i);
    if (issuesAt(fix, i).some((x) => /^clash/.test(x.k) && isNew(x))) { const q = clone(fix); fixLunchGroups(q); if (clashCount(q) < clashCount(fix)) fix = q; } // two of a team out together: move a lunch or swap
    const left = issuesAt(fix, i).filter(isNew), sps = spans(fix);
    const lunches = crewOf(fix).filter((x) => fix.lunch[x] !== before.lunch[x] && fix.lunch[x] != null && before.lunch[x] != null).map((x) => nameOf(x) + '\u2019s lunch: ' + clock(before.lunch[x]) + ' \u2192 ' + clock(fix.lunch[x]));
    const moves = movesIn(before, fix, i, id).concat(lunches, ...sps.map((sp, j) => (j === i ? [] : movesIn(before, fix, j, null).map((m) => m + ' (' + range(sp) + ')'))));
    fx = { i, k, id, before, plain, fix, why, left, moves };
    renderFx(); $('fx').hidden = false;
  }
  function closeFx() { $('fx').hidden = true; fx = null; renderShift(); } // the spot's list shows what it had again
  function renderFx() {
    if (!fx) return;
    const f = fx, name = nameOf(f.id), pos = posOf(f.k), ok = !f.left.length, kids = [];
    $('fxTitle').textContent = name + ' to ' + pos[1];
    const lines = (xs) => el('div', { className: 'fx-list' }, ...xs.map((t) => el('div', { className: 'fx-line', textContent: t })));
    if (ok) {
      kids.push(el('p', { className: 'fx-head', textContent: 'Just that doesn\u2019t work:' }), lines(f.why.map((x) => x.text)),
        el('p', { className: 'fx-head', textContent: 'To make it work, also:' }), lines(f.moves));
      const go = el('button', { className: 'primary', type: 'button', textContent: 'OK, do it' });
      go.onclick = () => applyFx('fix');
      kids.push(go);
    } else {
      kids.push(el('p', { className: 'fx-head', textContent: 'This can\u2019t work:' }), lines(f.left.map((x) => x.text)));
      if (f.left.some((x) => x.no)) kids.push(el('p', { className: 'note', textContent: 'Change it on ' + nameOf(f.left.find((x) => x.no).id) + '\u2019s Team card first.' }));
    }
    if (!f.why.some((x) => x.no)) { // she can still move just that person and leave the rest as it is
      const only = el('button', { className: 'pic-btn', type: 'button', textContent: ok ? 'Only move ' + name : 'Move ' + name + ' anyway' });
      only.onclick = () => applyFx('plain');
      kids.push(only);
    }
    $('fxBody').replaceChildren(...kids);
  }
  function applyFx(which) {
    const f = fx;
    if (!f) return;
    $('fx').hidden = true; fx = null;
    state.plans[date] = which === 'fix' ? f.fix : f.plain;
    view = f.i;
    lastChange = Object.assign({ date, before: f.before }, diffBoards(f.before, peek()));
    lastChange.who = [nameOf(f.id) + ' on ' + posOf(f.k)[1] + ', ' + range(spans(peek())[f.i])];
    save(); renderShift();
  }
  /* "Fill the rest automatically" (Luis asked): her picks in this rotation stay, everyone else is placed again around them */
  function fillRest(i) {
    const p = plan(), before = clone(p);
    rnd = mulberry((p.seed || 1) + 13 + i);
    p.rounds[i] = buildRound(p, i, p.lunch);
    rnd = Math.random;
    if (clashCount(p) > clashCount(before)) fixLunchGroups(p);
    const was = issuesAt(before, i);
    view = i;
    if (issuesAt(p, i).some((x) => !was.some((y) => y.k === x.k))) { state.plans[date] = before; renderShift(); say('Nothing changed: filling it again would make it worse.'); return; }
    const d = diffBoards(before, peek());
    if (!d.spots.length && !d.lunch.length) { state.plans[date] = before; renderShift(); say('Already filled: nothing to change.'); return; }
    lastChange = Object.assign({ date, before }, d);
    lastChange.who = ['Filled the rest of ' + range(spans(p)[i])];
    save(); renderShift();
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
    const pics = el('button', { className: 'primary', type: 'button', textContent: 'Send or save the pictures' });
    pics.onclick = showPictures;
    const tabs = el('div', { className: 'rtabs' }, ...tl.spans.map((x, k) => chip(range(x), k === i, () => { view = k; renderShift(); })), chip('Edit times', false, openRt, 'ghosty rt-edit'));
    const jump = (k) => { view = k; renderShift(); const h = $('result').querySelector('.rhead'); if (h) h.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
    box.append(...[changeCard(), oddBox(p), coverageBox(p, tl, jump), pics, olButton(), scButton(), seatNote(p)].filter(Boolean), tabs, el('div', { className: 'rhead' }, el('b', { textContent: range(sp) }), el('span', { textContent: clock(sp.s) + ' to ' + clock(sp.e) })));
    problems(p, tl, i).forEach((t) => box.append(t.note ? el('p', { className: 'note', textContent: t.note }) : el('div', { className: 'alert', textContent: t })));
    const spots = el('div', { className: 'au-box' });
    const pool = crewOf(p).filter((id) => here(p, id, sp.s)), exp = expected(p, tl);
    tl.slots.slice().sort((a, b) => POS.indexOf(a.pos) - POS.indexOf(b.pos) || a.n - b.n).forEach((slot) => {
      const k = slot.key, pos = slot.pos, first = tl.segs[k].find((g) => g.r === i && g.s === sp.s), cur = (first && first.id) || '';
      if (!first) { // a spot change: closed at the start of this rotation, or one more that starts later in it
        const parts = tl.segs[k].filter((g) => g.r === i);
        if (parts.length) spots.append(el('div', { className: 'then' + (slot.n ? '' : ' then-first') }, (slot.n ? 'One more on ' + pos[1] : pos[1]) + ' ' + fromTo(parts[0].s, parts[parts.length - 1].e) + ': ' + parts.map((g) => (g.id ? nameOf(g.id) : 'nobody free') + (g.s > parts[0].s ? ' at ' + hour(g.s) : '')).join(' \u2192 ')));
        else if (!slot.n) spots.append(el('div', { className: 'pos closed' }, el('label', { textContent: pos[1] }), el('span', { textContent: 'Closed' })));
        return;
      }
      const s = el('select');
      s.setAttribute('aria-label', pos[2] + (count(pos[0]) > 1 ? ' ' + (slot.n + 1) : ''));
      s.append(el('option', { value: '', textContent: cur ? '— let the board pick —' : '— open —' }));
      pool.map(person).sort((a, b) => rating(b, pos[3]) - rating(a, pos[3])).forEach((x) => s.append(el('option', { value: x.id, textContent: nameOf(x.id) + ' · ' + (notPicked(x, pos[3]) ? 'not picked' : LEVEL[level(x, pos[3])]) })));
      s.value = cur;
      s.className = cur ? 'l' + level(person(cur), pos[3]) : exp(k, sp.s) ? 'open' : 'open-ok'; // grey when nobody here could fill it yet
      s.onchange = () => tryPick(i, k, s.value);
      const label = el('label', { textContent: slot.n ? '' : pos[1] });
      if (slot.opt && !cur) label.append(el('small', { className: 'opt', textContent: 'if extra people' }));
      if (cur && r.practice[k] === cur) label.append(el('small', { className: 'learn', textContent: 'learning' }));
      else if (cur && critical(pos[3]) && rating(person(cur), pos[3]) < S().minKey) label.append(el('small', { className: 'weak', textContent: 'not strong yet' }));
      spots.append(el('div', { className: 'pos' }, label, s));
      const mine = tl.segs[k].filter((g) => g.r === i), shut = mine[mine.length - 1].e < sp.e ? mine[mine.length - 1].e : null; // closes partway (a machine down)
      const later = mine.filter((g) => g.s > sp.s).map((g) => (g.id ? 'then ' + nameOf(g.id) + ' at ' + clock(g.s) : 'open from ' + clock(g.s))).concat(shut ? ['closed from ' + clock(shut)] : []).join(', ');
      if (later) spots.append(el('div', { className: 'then', textContent: later }));
    });
    box.append(spots);
    // her picks stay; the rest of this rotation is placed again (shown when she picked someone or a spot is open, until it is over)
    const nowM = date === dayFrom(0) ? nowMin() : -1;
    if (sp.e > nowM && ((r.locks || []).length || tl.slots.some((sl) => exp(sl.key, sp.s) && tl.segs[sl.key].some((g) => g.r === i && g.s === sp.s && !g.id)))) {
      const fr = el('button', { className: 'pic-btn fill-rest', type: 'button' });
      fr.innerHTML = svg('spark'); fr.append('Fill the rest automatically');
      fr.onclick = () => fillRest(i);
      box.append(fr);
    }
    const { shadows, floats, extras } = lineup(p, tl, i);
    const extra = [...floats.map((id) => { const x = extras.get(id); return [nameOf(id) + (x.from ? ' (from ' + hour(x.from) + ')' : tl.T[id].s > sp.s ? ' (in at ' + hour(tl.T[id].rs) + ')' : ''), x.label + (x.next ? ', then ' + x.next.pos[1] + ' at ' + hour(x.next.t) : '')]; }),
      ...shadows.map((x) => [nameOf(x.id), 'learning ' + x.slot.pos[1] + ' with ' + nameOf(x.with)])];
    if (extra.length) box.append(el('details', { className: 'card' }, el('summary', { textContent: (floats.length && shadows.length ? 'Extras and learning' : floats.length ? 'Extras' : 'Learning') + ' (' + extra.length + ')' }), ...extra.map(([a, b]) => el('div', { className: 'line' }, el('span', { textContent: a }), el('small', { textContent: b })))));
    // lunches, all day; each time can be changed
    const lunchBox = el('details', { className: 'card', open: true }, el('summary', { textContent: 'Lunches (' + tl.lunches.length + ')' }));
    const noLunch = crewOf(p).filter((id) => timeOf(p, id).rh <= CFG.lunchOver).map(nameOf).sort();
    lunchBox.append(el('p', { className: 'note small', textContent: 'Tap a time to change a lunch. The others are planned around it.' }));
    if (!tl.lunches.length) lunchBox.append(el('p', { className: 'note', textContent: 'Nobody works over ' + hrsText(CFG.lunchOver) + ', so no lunches.' }));
    tl.lunches.forEach((b) => {
      const w = lunchWindow(p, b.id), sel = el('select');
      sel.setAttribute('aria-label', 'Lunch for ' + nameOf(b.id));
      w.forEach((t) => sel.append(el('option', { value: t, textContent: clock(t) })));
      sel.value = String(b.t);
      sel.onchange = () => {
        const q = plan(), t = Number(sel.value);
        view = i;
        if (q.kept) { adjust((r) => { r.lunchSet[b.id] = t; }, nameOf(b.id) + '\u2019s lunch now at ' + clock(t)); return; } // a changed board stays as it is
        q.lunchSet[b.id] = t; fill(false); renderShift();
      };
      const ex = b.slot ? null : lineup(p, tl, Math.max(0, spanOf(tl.spans, b.t))).extras.get(b.id);
      lunchBox.append(el('div', { className: 'line' }, el('span', {}, nameOf(b.id), el('small', { textContent: b.slot ? '  from ' + b.slot.pos[1] : '  ' + (ex ? ex.label : 'extra') })), sel));
    });
    if (noLunch.length) lunchBox.append(el('p', { className: 'note small', textContent: 'No lunch (' + hrsText(CFG.lunchOver) + ' or less): ' + noLunch.join(', ') + '.' }));
    box.append(lunchBox);
    const len = el('button', { type: 'button', textContent: 'Rotation times' });
    len.onclick = openRt;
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
      box.replaceChildren(el('div', { className: 'au-box empty' }, el('b', { textContent: 'All caught up' }), el('p', { className: 'note', textContent: 'After each shift, a few quick questions show up here.' })));
      return;
    }
    const p = fixPlan(state.plans[d]), sps = spans(p);
    if (!rvDraft || rvDraft.date !== d) rvDraft = { date: d, overall: null, slow: [], when: [], short: [] };
    const rv = rvDraft;
    const one = (key, v) => { rv[key] = rv[key] === v ? null : v; renderReview(); };
    const many = (key, v, none) => { const l = rv[key]; if (v === none) rv[key] = l.indexOf(none) >= 0 ? [] : [none]; else { const k = l.indexOf(none); if (k >= 0) l.splice(k, 1); toggle(l, v); } renderReview(); };
    const card = el('div', { className: 'card rv' },
      el('h3', { textContent: 'How did ' + (d === dayFrom(0) ? 'today' : longDate(d)) + ' go?' }),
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
    if (!days.length) { $('history').replaceChildren(el('p', { className: 'note', textContent: 'Nothing yet.' })); return; }
    $('history').replaceChildren(el('div', { className: 'au-box hist' }, ...days.map((d) => {
      const rv = state.plans[d].review;
      const right = rv ? el('span', { className: 'pillo ' + rv.overall, textContent: rv.overall.replace(/^./, (x) => x.toUpperCase()) }) : el('small', { textContent: 'Skipped' });
      return el('div', { className: 'line' }, el('span', {}, el('b', { textContent: shortDate(d) }), el('small', { textContent: rv ? '  ' + (rv.slow.length ? 'Slow: ' + rv.slow.join(', ') : 'Nothing slow') : '' })), right);
    })));
  }

  /* ---------- settings ---------- */
  function sw(on, label, fn) { const b = el('button', { className: 'sw', type: 'button' }); b.setAttribute('role', 'switch'); b.setAttribute('aria-checked', String(!!on)); b.setAttribute('aria-label', label); b.onclick = fn; return b; }
  function setRow(title, sub, control) { return el('div', { className: 'set' }, el('div', {}, title, sub ? el('small', { textContent: sub }) : null), control); }
  function select(options, value, label, fn) {
    const s = el('select'); s.setAttribute('aria-label', label);
    if (!options.some(([v]) => String(v) === String(value))) options = options.concat([[value, String(value)]]); // a value set somewhere else still shows
    options.forEach(([v, t]) => s.append(el('option', { value: v, textContent: t }))); s.value = String(value); s.onchange = () => fn(s.value); return s;
  }
  const ROTATE_OPTS = [1.5, 2, 2.5, 3, 4].map((h) => [h, hrsText(h)]);
  const LATEST_OPTS = [180, 210, 240, 270, 300, 330].map((m) => [m, half(m / 60) + ' h in']);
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
      lbl('Shift hours'), el('div', { className: 'au-box' },
        setRow('From \u2013 to', half(st.shiftHours) + ' hours', timeButton(st.shiftStart, st.shiftHours, 'Shift hours', 'Shift hours', (s, h) => { st.shiftStart = s; st.shiftHours = h; save(); renderShift(); renderSettings(); })),
        el('p', { className: 'note', textContent: 'For anyone without their own time on their Team card.' })),
      lbl('You'), el('div', { className: 'au-box' }, setRow('Name for the greeting', null, nameIn), setRow('Plan another date', null, dateIn)),
      lbl('Rotations'), el('div', { className: 'au-box' }, setRow('Rotate every', null, select(ROTATE_OPTS, st.rotate, 'Rotate every', (v) => { st.rotate = Number(v); peek().lens = []; delete peek().myCuts; after(); }))),
      lbl('People per spot'), el('div', { className: 'au-box' }, el('p', { className: 'note', textContent: 'Every day. Tap to change; 0 takes a spot off the board. For one day, use Spot closed or rush?' }), counts),
      lbl('Lunch'), el('div', { className: 'au-box' },
        setRow('Lunch starts by', 'Over ' + hrsText(CFG.lunchOver) + ' gets ' + CFG.lunchMin + ' minutes', select(LATEST_OPTS.filter(([m]) => m >= st.lunchEarliest), st.lunchLatest, 'Lunch starts by', (v) => { st.lunchLatest = Number(v); after(); })),
        setRow('One out per team at a time', 'Only one at lunch from BnB, each Text team, Lane or Expo', sw(st.onePerGroup, 'One out per team', () => { st.onePerGroup = !st.onePerGroup; after(); })),
        SKILL_NAME.dr ? setRow('Lunch from DR', 'Allow lunch straight from DR, the drink runner', sw(st.lunchOk.dr, 'Lunch from DR', () => { st.lunchOk.dr = !st.lunchOk.dr; after(); })) : null),
      lbl('Key spots (only strong people)'), el('div', { className: 'au-box' }, keys,
        setRow('Strong means a score of at least', null, select([[50, '50'], [60, '60'], [70, '70']], st.minKey, 'Minimum score on key spots', (v) => { st.minKey = Number(v); after(); }))),
      lbl('Training'), el('div', { className: 'au-box' }, setRow('People learning per rotation', null, select([[1, '1'], [2, '2'], [3, '3']], st.learners, 'People learning', (v) => { st.learners = Number(v); after(); }))),
      out);
  }

  /* ---------- team ---------- */
  function renderTeam() {
    const cards = state.people.slice().sort((a, b) => a.name.localeCompare(b.name)).map((per) => {
      const f = profile(per);
      const tagEl = el('span', { className: 'tag' + (f.unset ? ' pick' : ''), textContent: f.tag }), usual = el('span', { className: 'usual', textContent: f.usual }), title = el('b', { textContent: nameOf(per.id) });
      const name = el('input', { value: per.name });
      name.setAttribute('aria-label', 'Name');
      name.oninput = () => { // saved while she types, so a closed app never loses it (Luis asked, Dec 27)
        const v = name.value.trim().slice(0, 40);
        if (!v || state.people.some((x) => x !== per && sameName(x.name, v))) return;
        per.name = v; title.textContent = nameOf(per.id); save();
      };
      name.onchange = () => {
        const v = name.value.trim().slice(0, 40);
        if (v && state.people.some((x) => x !== per && sameName(x.name, v))) { name.value = per.name; say('There is already a ' + v + '. Add a last initial, like ' + v + ' R.', 4500); return; }
        per.name = v || per.name; name.value = per.name; title.textContent = nameOf(per.id); save(); render();
      };
      const del = el('button', { type: 'button', textContent: 'Remove' });
      del.onclick = () => {
        if (del.dataset.sure) {
          // boards made for today and later keep everyone else where they are (as when someone is not coming)
          const n = keepMade((q) => { if (q.working.indexOf(per.id) < 0) return false; q.working = q.working.filter((i) => i !== per.id); return true; });
          state.people = state.people.filter((x) => x.id !== per.id); Object.values(state.plans).forEach((pl) => { pl.working = (pl.working || []).filter((i) => i !== per.id); });
          save(); render();
          say(per.name + ' removed.' + (n ? ' ' + (n === 1 ? 'A board already made keeps' : n + ' boards already made keep') + ' everyone else where they were.' : ''));
        }
        else { del.dataset.sure = 1; del.textContent = 'Tap again to remove'; setTimeout(() => { delete del.dataset.sure; del.textContent = 'Remove'; }, 3000); }
      };
      const prof = el('div', { className: 'prof' }), pickNote = el('p', { className: 'note', textContent: 'Tap each ? to pick a level. Until then it counts as OK.' });
      const paintProfile = () => {
        const g = profile(per);
        tagEl.textContent = g.tag; usual.textContent = g.usual; tagEl.classList.toggle('pick', !!g.unset); pickNote.hidden = !g.unset;
        const worked = SKILLS.filter(([k]) => per.stats[k] && per.stats[k].n).map(([k, n]) => n + ' ' + per.stats[k].n);
        prof.replaceChildren(
          el('p', {}, el('b', { textContent: 'Strong: ' }), g.best.length ? g.best.map((x) => x.n).join(', ') : 'nothing yet'),
          el('p', {}, el('b', { textContent: 'Still learning: ' }), g.weak.length ? g.weak.map((x) => x.n).join(', ') : 'nothing'),
          el('p', { className: 'note', textContent: worked.length ? 'Rotations worked: ' + worked.join(' · ') : 'No shifts counted yet.' }),
          ...g.rated.sort((a, b) => b.r - a.r).map((x) => { const bar = el('div', { className: 'bar' }, el('span', { textContent: x.n }), el('i'), el('b', { textContent: String(x.r) })); bar.querySelector('i').style.setProperty('--w', x.r + '%'); return bar; }));
      };
      const grid = el('div', { className: 'skills' }, ...SKILLS.map(([k, label]) => {
        const b = el('button', { className: 'sk', type: 'button' });
        const paint = () => { const u = notPicked(per, k), l = level(per, k); b.dataset.l = u ? 'u' : l; b.replaceChildren(el('span', { textContent: label }), el('b', { textContent: u ? '?' : LEVEL[l] })); };
        b.onclick = () => {
          const l = notPicked(per, k) ? 1 : (level(per, k) + 1) % 4, n = l ? 0 : onSkill(per.id, k); // boards already made that have them on this spot type
          per.sk[k] = l; picked(per); paint(); paintProfile();
          // set to No: those boards take them off it; everyone else stays where they are
          if (n) keepMade((q) => crewOf(q).indexOf(per.id) >= 0);
          save();
          if (n) { renderShift(); say(per.name + ' is off ' + label + ' on ' + (n === 1 ? 'a board' : n + ' boards') + ' already made; everyone else stays.'); }
        };
        paint();
        return b;
      }));
      paintProfile();
      const times = el('div', { className: 'trow tp-row ptimes' }, el('span', { textContent: 'Usually works' }, el('small', { textContent: usualNote(per) })),
        usualButton(per, S(), () => { save(); renderShift(); renderTeam(); }));
      const d = el('details', { className: 'card pcard', open: openCards.has(per.id) }, el('summary', {}, title, tagEl, usual), pickNote, grid, times, prof, el('div', { className: 'prow' }, name, del));
      d.ontoggle = () => { if (d.open) openCards.add(per.id); else openCards.delete(per.id); };
      d.dataset.name = plain(nameOf(per.id));
      return d;
    });
    if (!cards.length) { $('people').replaceChildren(el('p', { className: 'note', textContent: 'No one yet. Add names above, or try Test shift on the home page.' })); return; }
    const count = el('p', { className: 'note', textContent: cards.length + ' people' }), list = el('div', { className: 'team-list' }, ...cards);
    const find = findIn('team', list, { hint: 'Search the team', count: (n, all) => { count.textContent = n == null ? all + ' people' : n + ' of ' + all + ' people'; } });
    $('people').replaceChildren(count, find, list);
  }

  /* ---------- Developer page: Luis only (the server answers the lead's code with 401 on /api/shift/dev/*) ----------
     Every stored value as a labelled form. Edits wait in a draft until Save; the server keeps a copy before each save, for undo. */
  let dev = null;
  const devOpen = new Set(['testday', 'team']), devPeopleOpen = new Set();
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const newDraft = () => ({ d: clone({ people: state.people, settings: state.settings, config: state.config }), d0: clone(state.people), changes: [], hist: dev ? dev.hist : null, histErr: '', opens: dev ? dev.opens : null, opensErr: '' });
  function openDev() {
    if (role !== 'owner') return;
    if (stash) { say('Exit the test shift first.'); return; }
    if (!dev || !dev.changes.length) dev = newDraft();
    go('dev'); loadHist(); loadOpens();
  }
  async function loadOpens() {
    const r = await call('GET', null, API + '/dev/opens');
    if (!dev) return;
    if (r.status === 200) { dev.opens = Array.isArray(r.data.items) ? r.data.items : []; dev.opensWeek = r.data.week; }
    dev.opensErr = r.status === 200 ? '' : r.status ? (r.data.error || 'Could not load when Shift Board was opened.') : 'Offline: the opens show when you are back online.';
    if (page === 'dev') redo('opens');
  }
  async function loadHist() {
    const r = await call('GET', null, API + '/dev/history');
    if (!dev) return;
    dev.hist = r.status === 200 ? r.data.items : dev.hist || [];
    if (r.status === 200) dev.backups = r.data.backups || null;
    dev.histErr = r.status === 200 ? '' : r.status ? (r.data.error || 'Could not load the change history.') : 'Offline: the change history shows when you are back online.';
    if (page === 'dev') { redo('hist'); redo('data'); }
  }
  const mark = (what) => { if (dev.changes.indexOf(what) < 0) dev.changes.push(what); paintDevBar(); };
  function paintDevBar() {
    const n = dev && page === 'dev' ? dev.changes.length : 0;
    $('devBar').hidden = !n;
    document.documentElement.classList.toggle('dev-dirty', !!n);
    if (n) $('devBarText').textContent = n + (n === 1 ? ' change: ' : ' changes: ') + dev.changes.join(', ');
  }
  function numIn(value, lo, hi, step, label, fn) {
    const n = el('input', { type: 'number', value: String(value), min: String(lo), max: String(hi), step: String(step || 1) });
    n.inputMode = step && step % 1 ? 'decimal' : 'numeric';
    n.setAttribute('aria-label', label);
    n.onchange = () => { let v = Number(n.value); if (n.value === '' || !isFinite(v)) v = Number(n.dataset.last || value); v = Math.round(clamp(v, lo, hi) / (step || 1)) * (step || 1); v = Math.round(v * 100) / 100; n.value = String(v); n.dataset.last = v; fn(v); };
    return n;
  }
  function textIn(value, max, label, fn, ph) {
    const t = el('input', { value: value || '', maxLength: max, placeholder: ph || '' });
    t.setAttribute('aria-label', label);
    t.onchange = () => { const v = t.value.trim().slice(0, max); if (!v && !ph) { t.value = value; return; } value = v; t.value = v; fn(v); };
    return t;
  }
  const field = (cap, input, cls) => el('label', { className: 'fld' + (cls ? ' ' + cls : '') }, el('small', { textContent: cap }), input);
  const mini = (text, label, fn, cls) => { const b = el('button', { className: 'mini' + (cls ? ' ' + cls : ''), type: 'button', textContent: text }); b.setAttribute('aria-label', label); b.onclick = fn; return b; };
  function sure(b, text, fn) { // tap twice for anything that removes
    b.onclick = () => {
      if (b.dataset.sure) { fn(); return; }
      const was = b.textContent; b.dataset.sure = 1; b.textContent = text;
      setTimeout(() => { delete b.dataset.sure; b.textContent = was; }, 3000);
    };
    return b;
  }
  const byName = (a, b) => a.name.localeCompare(b.name);
  const scoreRange = (C, l) => [Math.max(1, Math.round(C.base[l] + C.adjMin)), Math.min(100, Math.round(C.base[l] + C.adjMax))];

  const DEV_SECS = [
    ['opens', 'Last opened', () => (!dev.opens ? 'When the shift lead opened Shift Board' : dev.opens.length ? 'Shift lead: ' + openWhen(Date.parse(dev.opens[0].at)) : 'Not opened with her code yet'), devOpens],
    ['testday', 'Test day', 'Paste a real crew and try it; nothing is saved', devTestDay],
    ['team', 'Team & scores', 'People, their level and score on each spot', devTeam],
    ['roles', 'Who leads', 'The stand manager and the shift lead', devRoles],
    ['spots', 'Spots on the board', 'Names, order, people per spot, lunch teams', devSpots],
    ['types', 'Spot types: key & shared', 'Where only strong people go, where lunch can start', devTypes],
    ['lunch', 'Lunch rules', 'Who gets one, how long, when it can start', devLunch],
    ['rot', 'Rotations & training', 'Rotation length and learners', devRot],
    ['weights', 'How the board picks', 'Level scores and how much each thing counts', devWeights],
    ['review', 'After-shift score changes', 'How much scores move after each shift', devReview],
    ['study', 'Study pages', 'Practice tests the lead opens from Study', devStudy],
    ['hist', 'Change history & undo', 'A copy is kept before every save', devHist],
    ['data', 'Stored data', 'What is saved, and its raw values', devData],
  ];
  function devSection(id) {
    const [, title, sub, fn] = DEV_SECS.find((x) => x[0] === id);
    const d = el('details', { className: 'card dvsec', open: devOpen.has(id) }, el('summary', {}, title, el('small', { textContent: typeof sub === 'function' ? sub() : sub })), ...fn());
    d.dataset.sec = id;
    d.ontoggle = () => { if (d.open) devOpen.add(id); else devOpen.delete(id); };
    return d;
  }
  function redo(id) { const old = document.querySelector('#devBody [data-sec="' + id + '"]'); if (old) old.replaceWith(devSection(id)); }
  function renderDev() {
    if (!dev) { $('devBody').replaceChildren(); return; }
    $('devBody').replaceChildren(el('p', { className: 'note', textContent: 'Only you can open this page; the shift lead\'s code cannot. Changes wait here until you tap Save. Each save keeps a copy first, so you can undo it. Boards from tomorrow on are made again with the new rules; today\'s board stays as it is.' }),
      ...DEV_SECS.map(([id]) => devSection(id)));
    paintDevBar();
  }

  function devTeam() {
    const D = dev.d, C = D.config;
    const add = el('input', { placeholder: 'New name', maxLength: 40 });
    add.setAttribute('aria-label', 'New name');
    const addB = el('button', { type: 'button', textContent: 'Add' });
    addB.onclick = () => {
      const n = add.value.trim().slice(0, 40);
      if (!n) return;
      const per = { id: newId(), name: n, sk: {}, adj: {}, stats: {} };
      D.people.push(per); devPeopleOpen.add(per.id); mark('Added ' + n); redo('team');
    };
    const ranges = [1, 2, 3].map((l) => LEVEL[l] + ' ' + scoreRange(C, l).join('–')).join(' · ');
    return [el('p', { className: 'note', textContent: 'Each spot has a level and a score out of 100 that the board uses. The score starts at the level\'s number and moves after each shift. Allowed now: ' + ranges + '.' }),
      el('div', { className: 'row' }, add, addB),
      ...(D.people.length ? D.people.slice().sort(byName).map(devPerson) : [el('p', { className: 'note', textContent: 'No one on the team yet.' })])];
  }
  function devPerson(per) {
    const D = dev.d, C = D.config;
    per.sk = per.sk || {}; per.adj = per.adj || {}; per.stats = per.stats || {};
    const score = (k) => { const l = per.sk[k] || 0; return l ? Math.round(clamp(C.base[l] + (per.adj[k] || 0), 1, 100)) : 0; };
    const title = el('b', { textContent: per.name }), info = el('small');
    const paintInfo = () => {
      const on = C.skills.filter((x) => per.sk[x.k]), left = per.unset ? C.skills.filter((x) => per.sk[x.k] == null).length : 0;
      const top = on.slice().sort((a, b) => score(b.k) - score(a.k))[0];
      info.textContent = (on.length ? on.length + ' spots · best ' + top.name + ' ' + score(top.k) : 'No spots yet') + (left ? ' · ' + left + ' not picked' : '');
    };
    const paints = [];
    const rows = C.skills.map((x) => {
      const row = el('div', { className: 'dv-skr' });
      const unpicked = per.unset && per.sk[x.k] == null; // added with no levels: "Not picked" (counts as OK) until a level is chosen
      const lv = select((unpicked ? [['u', 'Not picked']] : []).concat(LEVEL.map((t, i) => [i, t])), unpicked ? 'u' : per.sk[x.k] || 0, per.name + ', ' + x.name + ' level', (v) => {
        if (v === 'u') { delete per.sk[x.k]; per.unset = true; } else per.sk[x.k] = Number(v);
        if (per.unset && C.skills.every((y) => per.sk[y.k] != null)) delete per.unset;
        paint(); paintInfo(); mark(per.name + '\'s levels');
      });
      const sc = numIn(score(x.k) || '', 1, 100, 1, per.name + ', ' + x.name + ' score', (v) => {
        const l = per.sk[x.k] || 0;
        if (!l) return;
        const [lo, hi] = scoreRange(C, l);
        if (v < lo || v > hi) say(LEVEL[l] + ' can be ' + lo + ' to ' + hi + '. More: change the level.');
        per.adj[x.k] = Math.round((clamp(v, lo, hi) - C.base[l]) * 10) / 10;
        paint(); paintInfo(); mark(per.name + '\'s scores');
      });
      const st = per.stats[x.k], worked = st && st.n ? el('i', { textContent: st.n + ' rot.' }) : null;
      const paint = () => { const l = per.sk[x.k] || 0; row.dataset.l = l; sc.disabled = !l; sc.value = l ? String(score(x.k)) : ''; sc.placeholder = l ? '' : '–'; lv.className = 'lv' + l; };
      paints.push(paint);
      row.append(el('span', {}, x.name, worked), lv, sc);
      paint();
      return row;
    });
    const name = textIn(per.name, 40, 'Name', (v) => { per.name = v; title.textContent = v; mark('Names'); });
    const usualT = el('div', { className: 'trow tp-row' }, el('span', { textContent: 'Usually works' }, el('small', { textContent: usualNote(per) })),
      usualButton(per, D.settings, () => { mark(per.name + '\'s hours'); redo('team'); }));
    const reset = mini('Reset scores', 'Reset ' + per.name + '\'s scores to the level starts', null);
    sure(reset, 'Tap again to reset', () => { per.adj = {}; paints.forEach((f) => f()); paintInfo(); mark(per.name + '\'s scores'); reset.textContent = 'Reset scores'; delete reset.dataset.sure; });
    const del = mini('Remove', 'Remove ' + per.name, null, 'danger');
    sure(del, 'Tap again to remove', () => { D.people = D.people.filter((x) => x.id !== per.id); mark('Removed ' + per.name); redo('team'); });
    paintInfo();
    const d = el('details', { className: 'dv-person', open: devPeopleOpen.has(per.id) },
      el('summary', {}, title, info),
      field('Name', name),
      usualT,
      el('div', { className: 'dv-skh' }, el('span', { textContent: 'Spot' }), el('span', { textContent: 'Level' }), el('span', { textContent: 'Score' })),
      ...rows,
      el('div', { className: 'dv-acts' }, reset, del));
    d.ontoggle = () => { if (d.open) devPeopleOpen.add(per.id); else devPeopleOpen.delete(per.id); };
    return d;
  }

  function devSpots() {
    const D = dev.d, C = D.config, st = D.settings;
    const types = C.skills.map((x) => [x.k, x.name]);
    const list = C.spots.map((sp, i) => {
      const cnt = st.count[sp.key] != null ? st.count[sp.key] : sp.count;
      const move = (to) => { const a = C.spots; [a[i], a[to]] = [a[to], a[i]]; mark('Spot order'); redo('spots'); };
      const up = mini('↑', 'Move ' + sp.board + ' up', () => move(i - 1)); up.disabled = i === 0;
      const down = mini('↓', 'Move ' + sp.board + ' down', () => move(i + 1)); down.disabled = i === C.spots.length - 1;
      const del = mini('Remove', 'Remove ' + sp.board, null, 'danger');
      sure(del, 'Sure?', () => { C.spots.splice(i, 1); delete st.count[sp.key]; mark('Removed ' + sp.board); redo('spots'); });
      return el('div', { className: 'dv-spot' },
        el('div', { className: 'dv-two' },
          field('On the board', textIn(sp.board, 14, 'Name on the board', (v) => { sp.board = v; mark('Spot names'); })),
          field('Full name', textIn(sp.name, 30, 'Full name', (v) => { sp.name = v; mark('Spot names'); }))),
        el('div', { className: 'dv-two' },
          field('Spot type', select(types, sp.skill, sp.board + ' type', (v) => { sp.skill = v; mark('Spot types'); })),
          field('People', select([0, 1, 2, 3, 4, 5, 6].map((n) => [n, n === 0 ? 'Off the board' : String(n)]), cnt, sp.board + ' people', (v) => { st.count[sp.key] = Number(v); mark('People per spot'); }))),
        el('div', { className: 'dv-two' },
          field('Of those, optional', select([0, 1, 2, 3, 4, 5].map((n) => [n, n === 0 ? 'None' : String(n)]), sp.opt || 0, sp.board + ' optional seats', (v) => { sp.opt = Number(v); mark('Optional seats'); }))),
        el('div', { className: 'dv-three' },
          field('Lunch team', textIn(sp.team, 20, sp.board + ' lunch team', (v) => { sp.team = v; mark('Lunch teams'); }, 'None')),
          up, down, del));
    });
    const add = el('button', { className: 'dv-add', type: 'button', textContent: '+ Add a spot' });
    add.onclick = () => {
      let k = 1;
      while (C.spots.some((x) => x.key === 's' + k)) k++;
      C.spots.push({ key: 's' + k, board: 'New ' + k, name: 'New spot ' + k, skill: C.skills[0].k, count: 1, team: '' });
      mark('Added a spot'); redo('spots');
    };
    return [el('p', { className: 'note', textContent: 'Top to bottom is the order spots get filled when people are short. People: how many work it at once (0 takes it off the board). Lunch team: spots with the same team name send one person to lunch at a time; leave it empty for none.' }), ...list, add];
  }

  function devTypes() {
    const D = dev.d, C = D.config, st = D.settings;
    const rows = C.skills.map((x) => {
      const used = C.spots.filter((sp) => sp.skill === x.k).length;
      const del = used ? null : mini('Remove', 'Remove ' + x.name, null, 'danger');
      if (del) sure(del, 'Sure?', () => { C.skills = C.skills.filter((y) => y.k !== x.k); delete st.critical[x.k]; delete st.lunchOk[x.k]; mark('Removed ' + x.name); redo('types'); redo('team'); redo('spots'); });
      const keySw = sw(st.critical[x.k], x.name + ': key spot', () => { st.critical[x.k] = !st.critical[x.k]; keySw.setAttribute('aria-checked', String(!!st.critical[x.k])); mark('Key spots'); });
      const lunchSw = sw(st.lunchOk[x.k], x.name + ': lunch can start here', () => { st.lunchOk[x.k] = !st.lunchOk[x.k]; lunchSw.setAttribute('aria-checked', String(!!st.lunchOk[x.k])); mark('Shared spots'); });
      return el('div', { className: 'dv-type' },
        el('div', { className: 'dv-two' },
          field('Name', textIn(x.name, 30, 'Spot type name', (v) => { x.name = v; mark('Spot type names'); redo('team'); })),
          field('After-shift question', textIn(x.review, 30, x.name + ' after-shift question', (v) => { x.review = v; mark('After-shift questions'); }))),
        el('div', { className: 'dv-sws' }, el('span', {}, 'Key', el('small', { textContent: 'strong only' })), keySw, el('span', {}, 'Shared', el('small', { textContent: 'lunch from here' })), lunchSw),
        el('div', { className: 'dv-acts' }, el('small', { className: 'used', textContent: used ? 'On ' + used + ' spot' + (used > 1 ? 's' : '') + ' on the board' : 'Not on the board' }), del));
    });
    const add = el('input', { placeholder: 'New spot type, e.g. Window', maxLength: 30 });
    add.setAttribute('aria-label', 'New spot type');
    const addB = el('button', { type: 'button', textContent: 'Add' });
    addB.onclick = () => {
      const n = add.value.trim().slice(0, 30);
      if (!n) return;
      let k = n.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 14) || 'type';
      if (C.skills.some((y) => y.k === k)) { let i = 2; while (C.skills.some((y) => y.k === k + i)) i++; k = k + i; }
      C.skills.push({ k, name: n, review: n });
      mark('Added ' + n); redo('types'); redo('team'); redo('spots');
    };
    return [el('p', { className: 'note', textContent: 'Key: only people with a strong score go there, and nobody learns there in Training mode (3rd Machine only while someone strong on shots can help). Shared: a lunch can start from this spot (keep it off for spots that cannot be left, like shots and milk). Questions with the same name are asked together after the shift.' }),
      ...rows, el('div', { className: 'row' }, add, addB),
      el('div', { className: 'au-box flat' }, setRow('Strong means a score of at least', 'On key spots', select([40, 45, 50, 55, 60, 65, 70, 75, 80].map((n) => [n, String(n)]), st.minKey, 'Strong score', (v) => { st.minKey = Number(v); mark('Strong score'); })))];
  }

  function devLunch() {
    const D = dev.d, C = D.config, st = D.settings;
    const latest = select(LATEST_OPTS.concat([[360, '6 h in']]), st.lunchLatest, 'Latest lunch start', (v) => { st.lunchLatest = Math.max(Number(v), st.lunchEarliest); latest.value = String(st.lunchLatest); mark('Lunch times'); });
    return [el('div', { className: 'au-box flat' },
      setRow('Lunch for shifts over', 'Shorter shifts get no lunch', select(Array.from({ length: 11 }, (_, i) => [3 + i / 2, hrsText(3 + i / 2)]), C.lunchOver, 'Lunch for shifts over', (v) => { C.lunchOver = Number(v); mark('Lunch cutoff'); })),
      setRow('Lunch length', C.lunchMin > 30 ? 'With a big crew, two from one team may be out together: the board warns you' : 'The board works in half hours', select([[30, '30 minutes'], [60, '1 hour']], C.lunchMin, 'Lunch length', (v) => { C.lunchMin = Number(v); mark('Lunch length'); redo('lunch'); })),
      setRow('Earliest start', 'After they come in', select([60, 90, 120, 150, 180].map((m) => [m, half(m / 60) + ' h in']), st.lunchEarliest, 'Earliest lunch start', (v) => { st.lunchEarliest = Number(v); if (st.lunchLatest < st.lunchEarliest) { st.lunchLatest = st.lunchEarliest; latest.value = String(st.lunchLatest); } mark('Lunch times'); })),
      setRow('Latest start', 'After they come in', latest),
      setRow('One out per team at a time', 'Uses the lunch team of each spot', sw(st.onePerGroup, 'One out per team', function () { st.onePerGroup = !st.onePerGroup; this.setAttribute('aria-checked', String(st.onePerGroup)); mark('One out per team'); })))];
  }

  function devRot() {
    const st = dev.d.settings;
    return [el('div', { className: 'au-box flat' },
      setRow('Rotate every', 'A day\'s last rotation takes any time left under an hour', select(ROTATE_OPTS, st.rotate, 'Rotate every', (v) => { st.rotate = Number(v); mark('Rotation length'); })),
      setRow('Usual mode', 'For a new day', select([['safe', 'Safe'], ['training', 'Training']], st.mode, 'Usual mode', (v) => { st.mode = v; mark('Usual mode'); })),
      setRow('People learning per rotation', 'Training mode', select([1, 2, 3, 4].map((n) => [n, String(n)]), st.learners, 'People learning', (v) => { st.learners = Number(v); mark('Learners'); })))];
  }

  function devWeights() {
    const C = dev.d.config;
    const n = (key, lo, hi, label, what) => numIn(C[key], lo, hi, 1, label, (v) => { C[key] = v; mark(what); });
    const reset = el('button', { className: 'dv-add', type: 'button', textContent: 'Back to the original numbers' });
    reset.onclick = () => { ['wKey', 'wOther', 'weak', 'repeat', 'again', 'rest'].forEach((k) => { C[k] = DEF_CONFIG[k]; }); C.base = DEF_CONFIG.base.slice(); mark('Score weights'); redo('weights'); redo('team'); };
    return [
      el('p', { className: 'au-lbl', textContent: 'Score each level starts at' }),
      el('div', { className: 'au-box flat' }, ...[1, 2, 3].map((l) => setRow(LEVEL[l], null, numIn(C.base[l], 1, 100, 1, LEVEL[l] + ' starts at', (v) => { C.base[l] = v; mark('Level scores'); redo('team'); })))),
      el('p', { className: 'au-lbl', textContent: 'Points the board uses' }),
      el('p', { className: 'note', textContent: 'Filling every spot always comes first. Then each person on a spot is worth their score × the weight: a score of 80 on a key spot is 80 × ' + C.wKey + ' = ' + (80 * C.wKey).toLocaleString() + ' points. The board picks the plan with the most points, after the changes below.' }),
      el('div', { className: 'au-box flat' },
        setRow('Weight on key spots', 'Higher: the strongest person goes there more surely', n('wKey', 0, 200, 'Weight on key spots', 'Score weights')),
        setRow('Weight on other spots', null, n('wOther', 0, 200, 'Weight on other spots', 'Score weights')),
        setRow('Weak person on a key spot', 'Points off when the score is under the strong score', n('weak', 0, 50000, 'Weak person on a key spot', 'Score weights')),
        setRow('Same spot twice in a row', 'Points off: keeps people moving', n('repeat', 0, 9000, 'Same spot twice in a row', 'Variety')),
        setRow('A spot done earlier today', 'Points off', n('again', 0, 9000, 'A spot done earlier today', 'Variety')),
        setRow('Sat out last rotation', 'Points on: they get a spot next', n('rest', 0, 9000, 'Sat out last rotation', 'Variety'))),
      reset];
  }

  function devReview() {
    const C = dev.d.config, R = C.review;
    const n = (key, lo, hi, label) => numIn(R[key], lo, hi, 0.5, label, (v) => { R[key] = v; mark('After-shift changes'); });
    const reset = el('button', { className: 'dv-add', type: 'button', textContent: 'Back to the original numbers' });
    reset.onclick = () => { C.review = clone(DEF_CONFIG.review); C.adjMin = DEF_CONFIG.adjMin; C.adjMax = DEF_CONFIG.adjMax; mark('After-shift changes'); redo('review'); redo('team'); };
    return [
      el('p', { className: 'note', textContent: 'Score points per 2 hours on a spot, after the shift\'s questions are answered.' }),
      el('div', { className: 'au-box flat' },
        setRow('Smooth shift', null, n('smooth', -10, 10, 'Smooth shift')),
        setRow('Okay shift', null, n('okay', -10, 10, 'Okay shift')),
        setRow('Rough shift', null, n('rough', -10, 10, 'Rough shift')),
        setRow('Slow key spot', 'Points off', n('slowKey', 0, 20, 'Slow key spot')),
        setRow('Slow other spot', 'Points off', n('slowOther', 0, 20, 'Slow other spot')),
        setRow('Learning, and it went fine', 'Extra points', n('learn', 0, 10, 'Learning went fine'))),
      el('p', { className: 'au-lbl', textContent: 'How far a score can move from its level start' }),
      el('div', { className: 'au-box flat' },
        setRow('Lowest', null, numIn(C.adjMin, -100, 0, 1, 'Lowest change', (v) => { C.adjMin = v; mark('Score limits'); redo('team'); })),
        setRow('Highest', null, numIn(C.adjMax, 0, 100, 1, 'Highest change', (v) => { C.adjMax = v; mark('Score limits'); redo('team'); }))),
      reset];
  }

  /* study pages: a title and a link each (https only); kept in the rules, so only this page changes them */
  /* Who leads (Luis): picked once; the board works out each half hour who leads from who is working (leadAt). Not on Team cards. */
  function devRoles() {
    const C = dev.d.config, R = C.roles = Object.assign({ manager: '', lead: '' }, C.roles || {});
    const people = dev.d.people.slice().sort((a, b) => a.name.localeCompare(b.name));
    const row = (k, label) => {
      const s = el('select');
      s.append(el('option', { value: '', textContent: 'Nobody' }), ...people.map((x) => el('option', { value: x.id, textContent: x.name })));
      s.value = people.some((x) => x.id === R[k]) ? R[k] : '';
      s.onchange = () => { R[k] = s.value; const o = k === 'manager' ? 'lead' : 'manager'; if (s.value && R[o] === s.value) R[o] = ''; mark('Who leads'); redo('roles'); };
      return field(label, s, 'dv-role');
    };
    return [el('p', { className: 'note', textContent: 'Pick them once. Who works and when still comes from HotSchedules, and the board works out who leads every half hour from who is in: the stand manager while he is in, else the shift lead. So on a day without the stand manager she leads all day; while he is in she works a spot like anyone else. The lead runs the floor and only takes a spot nobody else can. No role shows on the Team cards. Nobody works more than 8 hours a day.' }),
      row('manager', 'Stand manager'), row('lead', 'Shift lead (uses Shift Board)')];
  }
  function devStudy() {
    const C = dev.d.config;
    C.study = Array.isArray(C.study) ? C.study : [];
    const rows = C.study.map((x, i) => {
      const t = el('input', { value: x.title || '', placeholder: 'Title', maxLength: 60 }), u = el('input', { value: x.url || '', placeholder: 'https://…', maxLength: 500, type: 'url' });
      const n = el('input', { value: x.note || '', placeholder: 'What is in it (optional)', maxLength: 140 });
      t.setAttribute('aria-label', 'Study page ' + (i + 1) + ' title'); u.setAttribute('aria-label', 'Study page ' + (i + 1) + ' link'); n.setAttribute('aria-label', 'Study page ' + (i + 1) + ' note');
      u.autocapitalize = 'off'; u.spellcheck = false;
      const bad = el('small', { className: 'dv-bad', textContent: 'Paste a link that starts with https://' });
      const paint = () => { bad.hidden = !u.value.trim() || STUDY_URL.test(u.value.trim()); };
      t.onchange = () => { x.title = t.value.trim().slice(0, 60); mark('Study pages'); };
      u.onchange = () => { x.url = u.value.trim().slice(0, 500); paint(); mark('Study pages'); };
      n.onchange = () => { x.note = n.value.trim().slice(0, 140); mark('Study pages'); };
      const rm = el('button', { className: 'mini', type: 'button', textContent: 'Remove' });
      rm.onclick = () => { C.study.splice(i, 1); mark('Study pages'); redo('study'); };
      paint();
      return el('div', { className: 'dv-study' }, t, u, bad, n, rm);
    });
    const add = el('button', { className: 'dv-add', type: 'button', textContent: 'Add a study page' });
    add.onclick = () => { if (C.study.length >= 10) { say('Up to 10 study pages.'); return; } C.study.push({ title: '', url: '', note: '' }); redo('study'); };
    return [el('p', { className: 'note', textContent: 'Brewista 101 & Scoops Test is built in (first under Study, works offline). Add other practice tests and study sheets here as links (a Claude artifact link works); both of you see them under it. Links are saved with your data, never in the code, so a private sheet stays off GitHub. A link that does not start with https:// is left out.' }),
      ...rows, add];
  }
  /* Test day: Luis pastes a real crew (one person a line with their times, and a date line if he likes). It stays on this
     phone only (localStorage, never the server or the repo) and opens as a test shift, so the lead's board never changes. */
  const TESTDAY_KEY = KEY('shift-testday'), MONTHS = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
  function parseCrew(text) {
    const out = { date: null, people: [], bad: [] };
    const ap = (x) => (x ? x[0].toLowerCase() : '');
    const at = (h, m, a, guess) => { // minutes after midnight; no AM/PM: 4 to 11 is morning, 12 to 3 afternoon
      h = Number(h); m = Number(m || 0);
      if (h > 12 || m > 59) return null;
      const pm = a ? a === 'p' : guess && (h === 12 || h < 4);
      return (h % 12 + (pm ? 12 : 0)) * 60 + m;
    };
    String(text || '').split(/\r?\n/).forEach((raw, i) => {
      let line = raw.replace(/[\u2013\u2014]/g, '-').replace(/\s+/g, ' ').trim();
      const no = 'Line ' + (i + 1) + ': ';
      if (!line) return;
      let m = line.match(/^(?:[a-z]+,? )?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? (\d{1,2})(?:,? (\d{4}))?$/i);
      const iso8 = line.match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (m || iso8) {
        const mo = iso8 ? Number(iso8[2]) : MONTHS.indexOf(m[1].toLowerCase()) + 1, d = Number(iso8 ? iso8[3] : m[2]);
        let y = Number(iso8 ? iso8[1] : m[3] || dayFrom(0).slice(0, 4));
        const mk = () => y + '-' + pad(mo) + '-' + pad(d);
        if (!iso8 && !m[3] && mk() < dayFrom(-180)) y += 1; // "Jan 3" in December is next year
        if (d < 1 || d > 31 || mo < 1 || mo > 12) out.bad.push(no + 'that date does not look right');
        else out.date = mk();
        return;
      }
      let role = '';
      const rm = line.match(/[\s,(-]+(stand manager|store manager|manager|shift lead|lead)\)?$/i); // a role at the end: Best on every spot
      if (rm) { role = /manager/i.test(rm[1]) ? 'Stand manager' : 'Shift lead'; line = line.slice(0, rm.index); }
      m = line.match(/^(.+?)[\s,:]+(\d{1,2})(?::(\d{2}))?\s*(?:([ap])\.?m?\.?)?\s*(?:-|to)\s*(\d{1,2})(?::(\d{2}))?\s*(?:([ap])\.?m?\.?)?$/i);
      if (!m) { out.bad.push(no + 'add the times, like 5:15 AM - 10:00 AM'); return; }
      const name = m[1].trim().slice(0, 40);
      let a = at(m[2], m[3], ap(m[4]), true), b = at(m[5], m[6], ap(m[7]), false);
      if (a == null || b == null) { out.bad.push(no + 'a time does not look right'); return; }
      if (!m[7]) while (b <= a) b += 720; // "5:15 - 10" ends at 10 AM, "6 - 2:30" at 2:30 PM
      if (b <= a) { out.bad.push(no + 'it ends before it starts'); return; }
      a = Math.round(a / 15) * 15;
      const h = Math.round((b - a) / 15) / 4;
      if (h < 3 || h > MAX_H) { out.bad.push(no + 'a shift is 3 to 8 hours'); return; }
      if (out.people.length >= 40) { out.bad.push(no + 'up to 40 people'); return; }
      out.people.push({ name, s: a, h, role });
    });
    return out;
  }
  /* the names in a pasted crew, times or not (for Add to the team): each line up to its first time, without a role at the end */
  function crewNames(text) {
    const out = [];
    String(text || '').split(/\r?\n/).forEach((raw) => {
      const line = raw.replace(/[\u2013\u2014]/g, '-').replace(/\s+/g, ' ').trim();
      if (!line || parseCrew(line).date) return; // a date line
      const n = line.replace(/[\s,(-]+(stand manager|store manager|manager|shift lead|lead)\)?$/i, '').replace(/[\s,:]*\d.*$/, '').trim().slice(0, 40);
      if (n && !out.some((x) => sameName(x, n))) out.push(n);
    });
    return out;
  }
  function devTestDay() {
    let saved = '';
    try { saved = localStorage.getItem(TESTDAY_KEY) || ''; } catch (e) {}
    const box = el('textarea', { className: 'dv-crew', rows: 8, placeholder: 'Mon Dec 14\nAva Lopez 5:15 AM - 10:00 AM\nBen Cruz 6:00 AM - 2:30 PM' });
    box.value = saved; box.spellcheck = false; box.autocapitalize = 'words';
    box.setAttribute('aria-label', 'The crew for the test day');
    const info = el('p', { className: 'note' }), bad = el('p', { className: 'dv-bad' });
    const start = el('button', { className: 'primary', type: 'button', textContent: 'Open test day' });
    const clear = el('button', { className: 'mini', type: 'button', textContent: 'Clear' });
    const addAll = el('button', { className: 'mini', type: 'button', textContent: 'Add to the team' });
    const paint = () => {
      const c = parseCrew(box.value), d = c.date || dayFrom(1);
      addAll.disabled = !crewNames(box.value).length;
      if (c.people.length) {
        const from = Math.min(...c.people.map((x) => x.s)), to = Math.max(...c.people.map((x) => x.s + x.h * 60));
        info.textContent = c.people.length + (c.people.length === 1 ? ' person' : ' people') + ' \u00b7 ' + longDate(d) + ' \u00b7 ' + clock(from) + ' to ' + clock(to) +
          c.people.filter((x) => x.role).map((x) => ' \u00b7 ' + x.role + ': ' + x.name).join('');
      } else info.textContent = 'One person a line with their times. A line like "Mon Dec 14" sets the day; without one it is tomorrow.';
      bad.textContent = c.bad.slice(0, 4).join('\n') + (c.bad.length > 4 ? '\n\u2026and ' + (c.bad.length - 4) + ' more' : '');
      bad.hidden = !c.bad.length;
      start.disabled = !c.people.length;
    };
    box.oninput = () => { try { localStorage.setItem(TESTDAY_KEY, box.value); } catch (e) {} paint(); };
    clear.onclick = () => { box.value = ''; box.oninput(); };
    // Luis: put these names on her real Team, levels left for her to pick ("let her pick that on her own time"). Into this page's
    // draft, so Save keeps a copy first and Undo can take it back; names already on the team are left as they are.
    addAll.onclick = () => {
      const D = dev.d, add = [], had = [];
      crewNames(box.value).forEach((n) => { if (D.people.concat(add).some((x) => sameName(x.name, n))) had.push(n); else add.push({ id: newId(), name: n, sk: {}, adj: {}, stats: {}, unset: true }); });
      if (add.length) { D.people.push(...add); mark('Added ' + add.length + (add.length === 1 ? ' person' : ' people') + ' (levels not picked)'); redo('team'); }
      say((add.length ? add.length + (add.length === 1 ? ' person' : ' people') + ' added with no levels picked. Tap Save to keep them.' : 'Nobody new to add.') +
        (had.length ? ' Already on the team: ' + had.slice(0, 4).join(', ') + (had.length > 4 ? ' and ' + (had.length - 4) + ' more' : '') + '.' : ''), 6000);
    };
    start.onclick = () => {
      const c = parseCrew(box.value);
      if (!c.people.length) return;
      if (dev && dev.changes.length) { say('Save or discard your changes first.'); return; }
      startTest(c);
      say('Test day: ' + c.people.length + ' people. Nothing is saved.', 4500);
    };
    paint();
    return [el('p', { className: 'note', textContent: 'Opens as a test shift: each person gets a made-up mix of levels (the same every time), nothing is saved, and the lead never sees it. End a line with "stand manager" or "shift lead": that person is Best on every spot and leads (the stand manager when he is in), running the floor. A shift is 3 to 8 hours. With two shift leads in, the one who came in first leads until they leave. The list stays on this phone only.' }),
      box, info, bad, el('div', { className: 'row' }, start, clear),
      el('p', { className: 'note', textContent: 'Add to the team puts these names on her real Team (not the test day) with no levels picked: she picks them, and until then a spot counts as OK. Names already there are skipped. Then tap Save.' }),
      el('div', { className: 'row' }, addAll)];
  }
  /* "Today 3:42 PM", "Yesterday 9:05 PM", "Sat 3:42 PM" this week, else "Dec 5, 3:42 PM" (Pacific) */
  function openWhen(t) {
    const day = (x) => new Date(x).toLocaleDateString('en-CA', { timeZone: PT }), time = new Date(t).toLocaleTimeString('en-US', { timeZone: PT, hour: 'numeric', minute: '2-digit' });
    if (day(t) === day(Date.now())) return 'Today ' + time;
    if (day(t) === day(Date.now() - 864e5)) return 'Yesterday ' + time;
    return new Date(t).toLocaleDateString('en-US', Date.now() - t < 6 * 864e5 ? { timeZone: PT, weekday: 'short' } : { timeZone: PT, month: 'short', day: 'numeric' }) + (Date.now() - t < 6 * 864e5 ? ' ' : ', ') + time;
  }
  function agoText(t) {
    const m = Math.max(0, Math.round((Date.now() - t) / 60000));
    if (m < 1) return 'Just now';
    if (m < 60) return m + ' min ago';
    if (m < 48 * 60) return Math.round(m / 60) + ' h ago';
    return Math.round(m / 1440) + ' days ago';
  }
  function devOpens() {
    const out = [], note = (t) => el('p', { className: 'note', textContent: t });
    if (dev.opensErr) out.push(note(dev.opensErr));
    if (!dev.opens) { out.push(note('Loading…')); return out; }
    const about = note('A line each time the shift lead\'s code opens Shift Board, or comes back to it after 10 minutes away. App is the Home Screen app. Your own opens are not counted. The last 200 are kept on the server (shift-opens.json, never on GitHub). Nothing about this shows on her pages.');
    if (!dev.opens.length) { out.push(note('Her code has not opened Shift Board since this log started.'), about); return out; }
    const last = Date.parse(dev.opens[0].at), week = dev.opensWeek != null ? dev.opensWeek : dev.opens.filter((o) => Date.now() - Date.parse(o.at) < 7 * 864e5).length;
    out.push(el('div', { className: 'au-box flat' },
      setRow('Last opened', agoText(last), el('b', { textContent: openWhen(last) })),
      setRow('Last 7 days', null, el('b', { textContent: week + (week === 1 ? ' open' : ' opens') }))),
    el('p', { className: 'au-lbl', textContent: 'Recent opens' }),
    el('div', { className: 'au-box flat hist opens' }, ...dev.opens.slice(0, 30).map((o) => el('div', { className: 'line' },
      el('b', { textContent: openWhen(Date.parse(o.at)) }), el('small', { textContent: (o.how === 'app' ? 'App' : 'Browser') + ' · ' + o.device })))),
    about);
    return out;
  }
  function devHist() {
    const out = [];
    if (dev.histErr) out.push(el('p', { className: 'note', textContent: dev.histErr }));
    if (!dev.hist) { out.push(el('p', { className: 'note', textContent: 'Loading…' })); return out; }
    if (!dev.hist.length) { out.push(el('p', { className: 'note', textContent: 'No saved changes yet. Each Save on this page shows up here, newest first, and can be undone.' })); return out; }
    const undo = el('button', { className: 'primary', type: 'button', textContent: 'Undo: ' + dev.hist[0].label });
    if (dev.changes.length) { undo.disabled = true; out.push(el('p', { className: 'note', textContent: 'Save or discard your changes first, then you can undo.' })); }
    undo.onclick = devUndo;
    const when = (t) => new Date(t).toLocaleString('en-US', { timeZone: PT, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    out.push(el('div', { className: 'au-box flat hist' }, ...dev.hist.map((h, i) => el('div', { className: 'line' }, el('span', {}, el('b', { textContent: h.label }), el('small', { textContent: '  ' + when(h.at) })), el('small', { textContent: i ? '' : 'newest' })))),
      undo, el('p', { className: 'note', textContent: 'Undo puts the team, scores, spots and rules back the way they were before that save. Boards and plans stay. The last 15 saves are kept.' }));
    return out;
  }

  function devData() {
    const days = Object.keys(state.plans).sort(), text = JSON.stringify(state);
    const reviews = days.filter((d) => state.plans[d].review).length, made = days.filter((d) => state.plans[d].done).length;
    const raw = (title, obj) => el('details', { className: 'dv-raw' }, el('summary', { textContent: title }), el('pre', { textContent: JSON.stringify(obj, null, 1) }));
    return [el('div', { className: 'au-box flat' },
      setRow('Saved version', null, el('b', { textContent: String(version) })),
      setRow('Size', 'Up to 2,000 KB', el('b', { textContent: Math.ceil(text.length / 1024) + ' KB' })),
      setRow('People', null, el('b', { textContent: String(state.people.length) })),
      setRow('Days with a plan', days.length ? shortDate(days[0]) + ' to ' + shortDate(days[days.length - 1]) : null, el('b', { textContent: String(days.length) })),
      setRow('Boards made', null, el('b', { textContent: String(made) })),
      setRow('After-shift answers', null, el('b', { textContent: String(reviews) })),
      setRow('Copies kept for undo', null, el('b', { textContent: dev.hist ? String(dev.hist.length) : '…' }))),
    ...safetyCopies(),
    raw('Raw settings', state.settings), raw('Raw rules', state.config), raw('Raw team', state.people),
    el('p', { className: 'note', textContent: 'Saved on the server in shift.json (never on GitHub). The raw values show what is saved now, not unsaved edits.' })];
  }
  /* the server's safety copies (shiftstore.js): the last saves and one a day, used by itself if shift.json breaks */
  function safetyCopies() {
    const b = dev.backups;
    if (!b) return [];
    const when = (t) => new Date(t).toLocaleString('en-US', { timeZone: 'America/Tijuana', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    const out = [el('p', { className: 'au-lbl', textContent: 'Safety copies' }), el('div', { className: 'au-box flat' },
      setRow('Last saves', b.newest ? 'Newest ' + when(b.newest) : 'Starts with the next save', el('b', { textContent: b.saves + ' of ' + b.savesKept })),
      setRow('One a day', b.oldestDay ? 'Since ' + shortDate(b.oldestDay) : 'Starts tomorrow', el('b', { textContent: b.days + ' of ' + b.daysKept })))];
    if (b.recovered) out.push(el('p', { className: 'note', textContent: 'On ' + when(b.recovered.at) + ' shift.json was ' + b.recovered.why + ', so Shift Board loaded the newest good copy' + (b.recovered.savedAt ? ' (saved ' + when(b.recovered.savedAt) + ')' : '') + ' by itself.' }));
    out.push(el('p', { className: 'note', textContent: 'If shift.json is ever missing or broken, the newest good copy loads by itself. These copies are on the same Railway volume as the data, so they do not help if the whole volume is lost.' }));
    return out;
  }

  /* boards from tomorrow on are made again with the rules in use; today's stays as it is */
  function remakeFuture() {
    const keep = date, keepView = view, t = dayFrom(0);
    hold = true;
    try { Object.keys(state.plans).filter((d) => d > t && state.plans[d].done).forEach((d) => { date = d; refill(); }); }
    finally { hold = false; date = keep; view = keepView; }
  }
  async function devSave() {
    if (!dev || !dev.changes.length || $('devSave').disabled) return;
    const label = dev.changes.join(', ').slice(0, 140), before = state;
    const doc = clone(state);
    doc.people = clone(mergePeople(dev.d0 || dev.d.people, dev.d.people, state.people, 'mine').people); doc.settings = Object.assign(clone(dev.d.settings), { recentTimes: state.settings.recentTimes, favTimes: state.settings.favTimes, leadTimes: state.settings.leadTimes }); doc.config = clone(dev.d.config);
    state = norm(doc);
    remakeFuture();
    $('devSave').disabled = true;
    while (pushing) await wait(150);
    clearTimeout(saveTimer);
    const hadPending = pending;
    pending = false;
    const r = await call('PUT', { doc: state, base: version, label }, API + '/dev/state');
    $('devSave').disabled = false;
    if (r.status === 200) {
      version = r.data.version; cache();
      dev = newDraft(); dev.hist = null;
      render(); renderDev(); loadHist();
      say('Saved. You can undo it under Change history.');
      return;
    }
    state = before; applyConfig(state.config); pending = hadPending;
    if (pending) saveTimer = setTimeout(push, 600);
    if (r.status === 409 && r.data.doc) { version = r.data.version; state = norm(r.data.doc); pending = false; cache(); render(); say('It changed on another phone. Your edits are still here: check them and tap Save again.'); return; } // Save again merges the team with the newer copy (mergePeople)
    say(r.data.error || (r.status ? 'Not saved.' : 'Not saved: no connection. Try again.'));
  }
  async function devUndo() {
    if (!dev || dev.changes.length) return;
    while (pushing) await wait(150);
    if (pending) { clearTimeout(saveTimer); await push(); }
    const r = await call('POST', { base: version }, API + '/dev/undo');
    if (r.status === 200 && r.data.doc) {
      state = norm(r.data.doc); version = r.data.version;
      remakeFuture(); cache();
      if (Object.keys(state.plans).some((d) => d > dayFrom(0) && state.plans[d].done)) save(); // the boards made again
      dev = newDraft(); dev.hist = null;
      render(); renderDev(); loadHist();
      say('Undone: ' + r.data.label);
      return;
    }
    if (r.status === 409 && r.data.doc) { version = r.data.version; state = norm(r.data.doc); cache(); dev = newDraft(); render(); renderDev(); say('It changed on another phone. This is the newest copy: try Undo again.'); return; }
    say(r.data.error || 'No connection. Try again.');
  }

  /* ---------- copy a past day: who worked an earlier day and when, as a draft; nothing changes until Save ----------
     Opens from the Tomorrow page for the day shown there. The source day starts as the same weekday a week before. */
  let cp = null;
  const addDays = (d, n) => { const x = new Date(d + 'T12:00'); x.setDate(x.getDate() + n); return iso(x); };
  const dayName = (d) => { const w = dayWord(d); return w === shortDate(d) ? w : w.toLowerCase() + ', ' + shortDate(d); }; // "tomorrow, Mon, Dec 14" or "Mon, Dec 7"
  const crewOn = (d) => (state.plans[d] ? crewOf(fixPlan(state.plans[d])) : []);
  const pastDays = (target) => Object.keys(state.plans).filter((d) => d < target && crewOn(d).length).sort().reverse(); // newest first
  function copyFrom(d) { // that day's people with that day's times (removed people are left out and counted)
    const p = state.plans[d] ? fixPlan(state.plans[d]) : null;
    const rows = p ? crewOf(p).map((id) => { const t = timeOf(p, id); return { id, s: t.rs, h: t.rh }; }) : [];
    return { from: d, rows, gone: p ? p.working.length - rows.length : 0 };
  }
  function openCopy() {
    delete finds.copy;
    cp = Object.assign({ target: date }, copyFrom(addDays(date, -7)));
    go('copy');
  }
  function renderCopy() {
    const box = $('cpBody');
    if (!cp) { box.replaceChildren(); return; }
    $('cpSub').textContent = 'Into ' + dayName(cp.target);
    const week = addDays(cp.target, -7), past = pastDays(cp.target);
    const choices = [...new Set([week, cp.from].concat(past.slice(0, 6)))].sort().reverse().slice(0, 6);
    if (choices.indexOf(cp.from) < 0) choices[choices.length - 1] = cp.from;
    const out = [el('p', { className: 'au-lbl', textContent: 'Copy from' }), el('div', { className: 'days cp-days' }, ...choices.map((d) => {
      const n = crewOn(d).length;
      const byDay = d !== week && dayWord(d) === shortDate(d); // the button names the weekday itself
      const b = el('button', { type: 'button' }, d === week ? 'A week ago' : byDay ? new Date(d + 'T12:00').toLocaleDateString('en-US', { weekday: 'long' }) : dayWord(d),
        el('small', { textContent: (byDay ? new Date(d + 'T12:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : shortDate(d)) + ' \u00b7 ' + (n ? n + ' working' : 'nobody') }));
      b.setAttribute('aria-pressed', String(cp.from === d));
      b.onclick = () => { if (cp.from !== d) { Object.assign(cp, copyFrom(d)); renderCopy(); } };
      return b;
    }))];
    const other = el('input', { type: 'date', value: cp.from, max: addDays(cp.target, -1) });
    other.setAttribute('aria-label', 'Another day to copy');
    other.onchange = () => { const v = other.value; if (/^\d{4}-\d{2}-\d{2}$/.test(v) && v < cp.target) { Object.assign(cp, copyFrom(v)); renderCopy(); } };
    out.push(el('div', { className: 'au-box' }, setRow('Another day', null, other)));
    if (!cp.rows.length) {
      out.push(el('div', { className: 'au-box empty' }, el('b', { textContent: 'Nobody was picked for ' + dayName(cp.from) }),
        el('p', { className: 'note', textContent: past.length ? 'Pick another day above.' : 'There are no earlier days with people picked yet. Pick who works on the Tomorrow page instead.' })));
      box.replaceChildren(...out);
      return;
    }
    // who works: the same chips as the Tomorrow page; someone added here starts at their usual times
    const ids = cp.rows.map((r) => r.id);
    const chips = el('div', { className: 'chips' }, ...state.people.slice().sort(byName).map((x) => nameChip(nameOf(x.id), ids.indexOf(x.id) >= 0, () => {
      const i = cp.rows.findIndex((r) => r.id === x.id);
      if (i >= 0) cp.rows.splice(i, 1);
      else { const t = timeFor(blank(), x.id, x, S()); cp.rows.push({ id: x.id, s: t.rs, h: t.rh }); }
      renderCopy();
    })));
    const lead = el('p', { className: 'note', textContent: 'From ' + dayName(cp.from) + '. Nothing changes until you tap Save.' });
    const cpFind = findIn('copy', chips, { multi: true });
    out.push(el('p', { className: 'au-lbl', textContent: 'Who is working' }), el('div', { className: 'au-box' }, lead, cpFind, chips,
      el('p', { className: 'count' }, el('b', { textContent: cp.rows.length + ' working' }), cp.gone ? ' \u00b7 ' + cp.gone + (cp.gone === 1 ? ' person' : ' people') + ' from that day ' + (cp.gone === 1 ? 'is' : 'are') + ' no longer on the team' : '')));
    const rows = cp.rows.slice().sort((a, b) => a.s - b.s || nameOf(a.id).localeCompare(nameOf(b.id)));
    out.push(el('p', { className: 'au-lbl', textContent: 'When they come in' }), el('div', { className: 'au-box' }, ...rows.map((r) => {
      return el('div', { className: 'trow tp-row' }, el('span', { textContent: nameOf(r.id) }, el('small', { textContent: half(r.h) + ' h' + (r.h > CFG.lunchOver ? '' : ' \u00b7 no lunch') })),
        timeButton(r.s, r.h, nameOf(r.id), nameOf(r.id) + ' \u00b7 ' + dayWord(cp.target), (s, h) => { r.s = s; r.h = h; renderCopy(); }, null, person(r.id)));
    })));
    const now = crewOn(cp.target).length, made = madeFor(cp.target), word = dayWord(cp.target) === shortDate(cp.target) ? shortDate(cp.target) : dayWord(cp.target).toLowerCase();
    if (now || made) out.push(el('p', { className: 'note', textContent: (now ? 'Saving replaces the ' + now + (now === 1 ? ' person' : ' people') + ' picked for ' + word + ' now.' : '') + (made ? (now ? ' ' : '') + 'The board for ' + word + ' is made already, so it will be made again.' : '') }));
    const saveBtn = el('button', { className: 'primary', type: 'button', textContent: 'Save: ' + cp.rows.length + ' working ' + word });
    saveBtn.onclick = saveCopy;
    const cancel = el('button', { className: 'ghost', type: 'button', textContent: 'Cancel' });
    cancel.onclick = back;
    out.push(saveBtn, cancel);
    box.replaceChildren(...out);
  }
  function saveCopy() {
    if (!cp || !cp.rows.length) return;
    const n = cp.rows.length, from = cp.from;
    date = cp.target; view = null;
    const q = plan();
    q.working = cp.rows.map((r) => r.id);
    cp.rows.forEach((r) => { q.times[r.id] = { s: r.s, h: r.h }; });
    refill(); save();
    cp = null;
    say(n + (n === 1 ? ' person' : ' people') + ' copied from ' + dayName(from) + '.');
    back();
  }

  function renderShift() { renderSetup(); renderBoard(); renderHome(); }
  function render() {
    $('banner').hidden = !stash;
    document.documentElement.classList.toggle('testing', !!stash);
    renderHome(); renderSetup(); renderBoard(); renderReview(); renderHistory(); renderSettings(); renderTeam(); renderStudy();
  }
  function addPeople() {
    const typed = $('newName').value.split(',').map((s) => s.trim().slice(0, 40)).filter(Boolean), names = [], dup = [];
    typed.forEach((n) => { const had = state.people.concat(names.map((x) => ({ name: x }))).find((x) => sameName(x.name, n)); if (had) dup.push(had.name); else names.push(n); });
    if (!names.length && !dup.length) return;
    names.forEach((n) => state.people.push({ id: newId(), name: n, sk: {}, adj: {}, stats: {} }));
    $('newName').value = dup.join(', ');
    if (names.length) { save(); render(); }
    say((names.length ? names.length + (names.length === 1 ? ' person' : ' people') + ' added. Tap each name to set their spots.' : '') +
      (dup.length ? (names.length ? ' ' : '') + 'Already on the team: ' + dup.join(', ') + '. For a second person with that name, add a last initial, like ' + dup[0] + ' R.' : ''), dup.length ? 5000 : undefined);
  }

  /* ---------- Ask Luis: the lead types a fix request or question; Luis reads it in his HOME app and marks it done ----------
     Only the lead's code shows the button (top right of every page). The server keeps the requests in their own
     file (safe saving like shift.json); this side only ever sees what was sent from Shift Board and whether it is done. */
  const ASK_DRAFT = KEY('shift-ask-draft');
  let asks = null, asking = false, askFrom = '';
  const when = (iso) => new Date(iso).toLocaleString('en-US', { timeZone: 'America/Tijuana', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  function askWhere() { // which page she was on, so Luis knows what she means
    const names = { home: 'Home', shift: 'Shift', board: 'Board', team: 'Team', after: 'After shift', settings: 'Settings', copy: 'Copy a past day', study: 'Study', brew: 'Study · Brewista 101' };
    let w = names[page] || 'Shift Board';
    if (page === 'shift' || page === 'board') { const dw = dayWord(date); w += ' · ' + dw + (dw === shortDate(date) ? '' : ', ' + shortDate(date)); }
    return (stash ? 'Test shift · ' : '') + w;
  }
  function askButton(cls) {
    const b = el('button', { className: 'ask-btn' + (cls ? ' ' + cls : ''), type: 'button' });
    b.setAttribute('aria-label', 'Ask Luis: a fix or a question');
    b.innerHTML = svg('ask');
    b.onclick = openAsk;
    return b;
  }
  /* Luis's Shift Board is hers plus the Developer button, nothing else (Luis asked): the role shows or hides only that */
  function paintAsk() { const d = $('devBtn'); if (d) { d.hidden = role !== 'owner'; d.parentNode.classList.toggle('dev', role === 'owner'); } }
  function paintSend() { const b = $('askSend'); b.disabled = asking || !$('askText').value.trim(); b.textContent = asking ? 'Sending\u2026' : 'Send to Luis'; }
  function renderAsks(msg) {
    const box = $('askList');
    if (!asks) { box.replaceChildren(el('p', { className: 'note', textContent: msg || 'Loading\u2026' })); return; }
    if (!asks.length) { box.replaceChildren(el('p', { className: 'note', textContent: 'Nothing sent yet.' })); return; }
    box.replaceChildren(el('div', { className: 'card ask-list' }, ...asks.map((x) => el('div', { className: 'ask-row' + (x.done ? ' done' : '') },
      el('p', { className: 'ask-t', textContent: x.text }),
      el('small', {}, when(x.at) + ' \u00b7 ', el('b', { textContent: x.done ? 'Done' : 'Waiting' }))))));
  }
  async function openAsk() {
    askFrom = askWhere();
    $('askWhere').textContent = 'Luis will see it came from: ' + askFrom;
    if (!$('askText').value) { try { $('askText').value = localStorage.getItem(ASK_DRAFT) || ''; } catch (e) {} }
    paintSend(); renderAsks();
    $('ask').hidden = false;
    $('askText').focus();
    const r = await call('GET', null, API + '/requests');
    if (r.status === 200 && Array.isArray(r.data.items)) { asks = r.data.items; renderAsks(); }
    else if (r.status === 401 || r.status === 503) { closeAsk(); showLogin(r.data.error || 'Enter your code again.'); }
    else if (!asks) renderAsks(r.status ? 'Could not load what you sent.' : 'No connection: what you sent shows here when you are back online.');
  }
  function closeAsk() { $('askText').blur(); $('ask').hidden = true; }
  async function sendAsk() {
    const t = $('askText').value.trim();
    if (!t || asking) return;
    asking = true; paintSend();
    const r = await call('POST', { text: t, where: askFrom }, API + '/requests');
    asking = false;
    if (r.status === 200) {
      $('askText').value = ''; $('askText').blur();
      try { localStorage.removeItem(ASK_DRAFT); } catch (e) {}
      if (Array.isArray(r.data.items)) asks = r.data.items;
      renderAsks(); paintSend();
      say('Sent to Luis.');
      return;
    }
    paintSend();
    if (r.status === 401 || r.status === 503) { closeAsk(); showLogin(r.data.error || 'Enter your code again.'); return; }
    say(r.status ? (r.data.error || 'Not sent. Try again.') : 'Not sent: no connection. Your words are kept here; try again.');
  }
  /* Back buttons first (Luis, Dec 27: they stopped working when the phone showed a saved copy of the page from before an update and
     the newer script stopped on a sheet that page did not have yet). Wired before anything else, and any sheet a newer version
     added is built here when the page lacks it. */
  document.querySelectorAll('[data-back]').forEach((b) => { b.onclick = back; });
  if (fromHome) { // back to the HOME app it was opened from
    $('homeBack').hidden = false;
    $('homeBack').onclick = () => { ss('shift-from', ''); ss('shift-pass', ''); location.href = '/'; };
  }
  if (!$('rt')) { // rotation times (v153)
    const top = el('div', { className: 'tp-top' }, el('button', { id: 'rtCancel', type: 'button', textContent: 'Cancel' }), el('b', { id: 'rtTitle', textContent: 'Rotations' }), el('button', { id: 'rtDone', className: 'tp-done', type: 'button', textContent: 'Done' }));
    const sheet = el('div', { className: 'tp-sheet' }, top, el('div', { id: 'rtBody' }));
    sheet.setAttribute('role', 'dialog'); sheet.setAttribute('aria-modal', 'true');
    document.body.append(el('div', { id: 'rt', className: 'tp', hidden: true }, sheet));
  }
  document.querySelectorAll('.view.sub .au-top').forEach((t) => { if (!t.closest('#v-dev')) t.append(askButton()); });
  document.querySelector('#v-home .home-top').append(askButton('home-ask')); // in the top row, under the status bar
  { // Luis's Developer button: just left of Ask, so everything else on his home page is where it is on hers (Luis asked)
    const d = el('button', { className: 'ask-btn dev-btn', id: 'devBtn', type: 'button', hidden: true });
    d.setAttribute('aria-label', 'Developer: data and rules');
    d.innerHTML = svg('code');
    d.onclick = openDev;
    document.querySelector('#v-home .home-top').append(d);
  }
  document.querySelectorAll('.view .au-top, #v-home .home-top').forEach((t) => t.append(offPill())); // shown only while offline
  $('askClose').onclick = closeAsk;
  ['ask', 'pics'].forEach((id) => { const e = $(id); e.addEventListener('scroll', () => e.classList.toggle('scrolled', e.scrollTop > 4), { passive: true }); }); // frosted top bar once scrolled
  $('tpCancel').onclick = closePicker;
  $('fxCancel').onclick = closeFx;
  $('fx').onclick = (e) => { if (e.target === $('fx')) closeFx(); };
  $('scCancel').onclick = closeSc;
  $('rtCancel').onclick = closeRt;
  $('rtDone').onclick = applyRt;
  $('rt').onclick = (e) => { if (e.target === $('rt')) closeRt(); };
  $('scDone').onclick = applySc;
  $('sc').onclick = (e) => { if (e.target === $('sc')) closeSc(); };
  $('olCancel').onclick = closeOl;
  $('olDone').onclick = applyOl;
  $('ol').onclick = (e) => { if (e.target === $('ol')) closeOl(); };
  $('tpDone').onclick = () => { if (tp) useTime(tp.s, tp.h); };
  $('tp').onclick = (e) => { if (e.target === $('tp')) closePicker(); };
  $('askSend').onclick = sendAsk;
  $('askText').oninput = () => { try { localStorage.setItem(ASK_DRAFT, $('askText').value); } catch (e) {} paintSend(); };

  /* ---------- "last opened" log (Luis asked) ----------
     A visit starts when Shift Board opens, or comes back on screen after 10 minutes away (SEEN_KEY: the last moment it was
     on screen). Each one is queued on the phone and sent after the next call that gets through, so an open with no
     connection still counts. Sent the same way for both codes: the server keeps only the lead's opens (shiftopens.js)
     and only the Developer page shows them, so nothing here changes what either of them sees. */
  const OPENS_Q = KEY('shift-opens-q'), SEEN_KEY = KEY('shift-seen'), AWAY_MS = 10 * 60e3;
  const seen = () => { try { localStorage.setItem(SEEN_KEY, String(Date.now())); } catch (e) {} };
  const opensQueue = () => { try { const q = JSON.parse(localStorage.getItem(OPENS_Q) || '[]'); return Array.isArray(q) ? q : []; } catch (e) { return []; } };
  function deviceKind() {
    const ua = navigator.userAgent || '';
    if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'iPad';
    if (/iPhone|iPod/.test(ua)) return 'iPhone';
    if (/Android/.test(ua)) return 'Android';
    if (/Macintosh/.test(ua)) return 'Mac';
    if (/Windows/.test(ua)) return 'Windows';
    return 'Other';
  }
  function visitStart() {
    let last = 0;
    try { last = Number(localStorage.getItem(SEEN_KEY)) || 0; } catch (e) {}
    seen();
    if (Math.abs(Date.now() - last) < AWAY_MS) return; // back within 10 minutes: the same visit (abs: a phone clock set back)
    const app = !!(navigator.standalone || (window.matchMedia && matchMedia('(display-mode: standalone)').matches));
    const q = opensQueue().concat({ at: Date.now(), how: app ? 'app' : 'browser', device: deviceKind() }).slice(-10);
    try { localStorage.setItem(OPENS_Q, JSON.stringify(q)); } catch (e) {}
  }
  let sendingOpens = false;
  async function sendOpens() { // only right after a call with this code got through, so a stale code never adds a wrong try
    const q = opensQueue();
    if (!q.length || !code || sendingOpens) return;
    sendingOpens = true;
    try {
      const r = await fetch(API + '/opened', { method: 'POST', cache: 'no-store', headers: { 'x-shift-code': code, 'content-type': 'application/json' }, body: JSON.stringify({ opens: q }) });
      if (r.ok || r.status === 400) { const sent = new Set(q.map((o) => o && o.at)); try { localStorage.setItem(OPENS_Q, JSON.stringify(opensQueue().filter((o) => !sent.has(o && o.at)))); } catch (e) {} }
    } catch (e) { /* kept on the phone; sent next time */ }
    sendingOpens = false;
  }

  /* ---------- login and start ---------- */
  function showLogin(msg) {
    $('app').hidden = true; $('login').hidden = false;
    $('lgMsg').textContent = msg || '';
    setTimeout(() => $('lgCode').focus(), 50);
  }
  function useDoc(doc, v, base) { // base: the server's copy behind it, when it comes from this phone's cache
    const first = !loaded;
    state = norm(doc); version = v || 0; loaded = true;
    baseDoc = base !== undefined ? base : JSON.stringify(state);
    let counted = false;
    Object.keys(state.plans).filter((d) => d < dayFrom(0)).forEach((d) => { if (countPlan(d)) counted = true; }); // past shifts count
    if (first) date = boardDay();
    if (counted) save();
  }
  function showApp() { $('login').hidden = true; $('app').hidden = false; render(); paintOffline(); }
  async function open() {
    let cached = null;
    try { cached = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null'); } catch (e) {}
    if (cached && cached.doc && !loaded) { setAccess({ role: cached.role }); syncedAt = cached.syncedAt || 0; useDoc(cached.doc, cached.version, cached.base || null); pending = pending || !!cached.pending; showApp(); }
    const wasOff = offline;
    const r = await call('GET');
    if (r.status === 200) {
      const was = role;
      setAccess(r.data); sendOpens();
      if (window.whatsNew && !stash) window.whatsNew({ only: /shift board/i, key: KEY('seen-version-shift') }); // "You're on the new version", once per update, the same for both codes (Luis asked, Dec 27)
      if (putBackPhoneCopy(r, cached)) return;
      if (pushing) return; // a save is on its way; it brings the newest copy back
      if (loaded && !pending && r.data.version === version) { syncedAt = Date.now(); cache(); if (was !== role) renderHome(); return; } // nothing new
      if (loaded && pending) { // changes made on this phone (offline) that the server does not have yet
        if (r.data.version === version) push(); else if (r.data.doc) takeServer(r.data.doc, r.data.version);
        return;
      }
      useDoc(r.data.doc, r.data.version); pending = false; syncedAt = Date.now(); cache(); showApp();
      return;
    }
    if (r.status === 401) { try { localStorage.removeItem(CODE_KEY); } catch (e) {} ss('shift-pass', ''); code = ''; showLogin('Enter your code.'); return; }
    if (r.status === 429 || r.status === 503) { showLogin(r.data.error); return; }
    if (cached && cached.doc) { if (!wasOff) say('Offline: showing the copy saved on this phone' + (syncedAt ? ' at ' + whenShort(syncedAt) : '') + '.', 4500); }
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
      setAccess(r.data); sendOpens();
      if (fromHome) ss('shift-pass', code); else { try { localStorage.setItem(CODE_KEY, code); } catch (x) {} }
      $('lgCode').value = '';
      let cached = null;
      try { cached = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null'); } catch (x) {}
      if (putBackPhoneCopy(r, cached)) return;
      useDoc(r.data.doc, r.data.version); pending = false; syncedAt = Date.now(); cache(); showApp();
      return;
    }
    code = '';
    $('lgMsg').textContent = r.status === 401 ? 'That code is not right.' : r.status ? (r.data.error || 'Could not open it.') : 'No connection. Try again.';
  };
  $('add').onclick = addPeople;
  $('devSave').onclick = devSave;
  $('devDiscard').onclick = () => { if (!dev) return; dev = newDraft(); renderDev(); say('Changes discarded.'); };
  $('newName').onkeydown = (e) => { if (e.key === 'Enter') addPeople(); };
  $('make').onclick = () => { const p = peek(); if (!crewOf(p).length) return; if (!p.done) fill(false); view = null; go('board'); };
  $('exitTest').onclick = endTest;
  $('picsClose').onclick = () => { $('pics').hidden = true; $('picsList').replaceChildren(); };
  document.addEventListener('visibilitychange', () => { if (document.hidden) seen(); else visitStart(); }); // before the one below, which sends it
  setInterval(() => { if (!document.hidden) seen(); }, 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && loaded) { if (pending) push(); else if (!stash) open(); } });
  document.addEventListener('visibilitychange', () => { if (document.hidden && pending && loaded && !stash) { clearTimeout(saveTimer); push(); } }); // send now, before iOS pauses the app
  window.addEventListener('online', retry);
  window.addEventListener('offline', () => setOffline(true));
  setInterval(() => { if (offline && !document.hidden) retry(); }, 20000); // keep trying while offline
  setInterval(() => { if (loaded && page === 'home' && !document.hidden && !$('app').hidden) renderHome(); }, 30000); // the "right now" card
  if ('serviceWorker' in navigator) window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => {}); });
  /* a Home Screen app resumes the old page: when it comes back on screen after an update, reload it (as HOME does),
     but never in a test shift or with unsaved Developer or Copy a past day changes (the board itself is kept on the phone) */
  let pageVersion = null;
  const serverVersion = () => fetch('/sw.js', { cache: 'no-store' }).then((r) => (r.ok ? r.text() : '')).then((t) => { const m = /usage-v(\d+)/.exec(t); return m ? m[1] : null; }).catch(() => null);
  serverVersion().then((v) => { pageVersion = v; });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    serverVersion().then((v) => {
      if (!v) return;
      if (!pageVersion) { pageVersion = v; return; }
      if (v === pageVersion || stash || cp || (dev && dev.changes.length) || pushing) return;
      if (Date.now() - Number(ss('update-reload') || 0) < 60000) return; // never loop
      ss('update-reload', String(Date.now()));
      location.reload();
    });
  });

  if (LAB) { document.title = 'Shift Board · Test copy'; document.body.append(el('div', { className: 'lab-pill', textContent: 'Test copy · own data' })); }
  visitStart();
  if (code) open(); else showLogin('');
})();
