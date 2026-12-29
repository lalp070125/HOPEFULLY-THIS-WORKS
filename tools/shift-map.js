#!/usr/bin/env node
'use strict';
/*
 * Shift Board map: node tools/shift-map.js [--write] [--check] [--lab]
 *   (no flag)  print each segment with its line ranges
 *   --write    rebuild SHIFT-BOARD-MAP.md and docs/shift-map.json from tools/shift-segments.js and today's code, and save the
 *              button inventory as the new baseline (tools/shift-inventory.json)
 *   --check    exit 1 if a mapped function, element id, server anchor or any button of the baseline inventory is missing
 *   --lab      read the test copy (shift-lab.js, shift-lab.html) instead of the live board
 * Run --check on both before every Shift Board push; run --write after a change is done, so the map has the new lines.
 */
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..'), args = new Set(process.argv.slice(2)), LAB = args.has('--lab');
const JS = LAB ? 'shift-lab.js' : 'shift.js', HTML = LAB ? 'shift-lab.html' : 'shift.html', CSS = LAB ? 'shift-lab.css' : 'shift.css';
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const { layers, segments } = require('./shift-segments');
const src = read(JS), lines = src.split('\n'), html = read(HTML);

/* top-level functions of the page script (two-space indent inside its one big function), each with its first and last line */
const decl = /^ {2}(?:async )?function ([A-Za-z0-9_$]+)\s*\(|^ {2}(?:const|let) ([A-Za-z0-9_$]+) = (?:async )?(?:\([^)]*\)|[A-Za-z0-9_$]+) =>/;
function parse(lines) {
  const starts = [];
  lines.forEach((l, i) => { const m = decl.exec(l); if (m) starts.push({ name: m[1] || m[2], line: i + 1 }); });
  const topLevel = lines.map((l, i) => (/^ {2}\S/.test(l) && !/^ {2}[})\]]/.test(l) ? i + 1 : 0)).filter(Boolean); // every statement start at that indent
  const fns = {};
  starts.forEach((s) => {
    const next = topLevel.find((n) => n > s.line) || lines.length + 1;
    let end = next - 1;
    while (end > s.line && (/^\s*$/.test(lines[end - 1]) || /^ {2}\/[*/]|^ {5}/.test(lines[end - 1]) && !/[;})]\s*$/.test(lines[end - 1]))) end--;
    fns[s.name] = { start: s.line, end };
  });
  return { starts, fns };
}
const { starts, fns } = parse(lines);
/* a segment marked lab: true is in the test copy only (not yet on her board): the live check skips it, and the map shows its lines in shift-lab.js */
const labSrc = read('shift-lab.js'), labFns = parse(labSrc.split('\n')).fns;
const lineOf = (text, body) => { const i = body.indexOf(text); return i < 0 ? 0 : body.slice(0, i).split('\n').length; };
const owner = (n) => { let best = null; starts.forEach((s) => { if (s.line <= n && fns[s.name].end >= n) best = s.name; }); return best; };

/* every button, chip, mini button and pick list the page makes, with where it is made */
function inventory() {
  const out = [];
  const lit = (t) => { const m = /^\s*'((?:[^'\\]|\\.)*)'/.exec(t); return m ? m[1] : null; };
  lines.forEach((l, i) => {
    const n = i + 1;
    let m;
    const re = /el\('button', \{([^}]*)\}|\b(?:chip|nameChip)\(([^)]{1,120})|\bmini\(([^)]{1,120})|el\('select'/g;
    while ((m = re.exec(l))) {
      let label = null, kind = 'button';
      if (m[1] != null) {
        const t = /textContent: ('(?:[^'\\]|\\.)*'|[^,}]+)/.exec(m[1]); label = t ? (lit(t[1]) || t[1].trim()) : null;
        if (!label) { // icon buttons get their words a line or two later: aria-label, title or an append('...')
          const v = (/(?:const|let) (\w+) = el\('button'/.exec(l) || [])[1];
          const near = [l].concat(lines.slice(i + 1, i + 8).filter((x) => !v || x.includes(v + '.') || x.includes(v + ','))).join('\n');
          const a = /setAttribute\('aria-label', ('(?:[^'\\]|\\.)*'|[^)]+)\)|title: '([^']+)'|append\('([^']+)'\)|append\(el\('(?:b|span)', \{ textContent: '([^']+)'/.exec(near);
          label = a ? (a[1] ? lit(a[1]) || a[1].trim() : a[2] || a[3] || a[4]) : '(icon)';
        }
      }
      else if (m[2] != null) { kind = 'chip'; label = lit(m[2]) || m[2].split(',')[0].trim(); }
      else if (m[3] != null) { kind = 'mini'; label = lit(m[3]) || m[3].split(',')[0].trim(); }
      else { kind = 'list'; const a = /setAttribute\('aria-label', ('(?:[^'\\]|\\.)*'|[^)]+)\)/.exec((lines[i + 1] || '') + (lines[i + 2] || '')); label = a ? (lit(a[1]) || a[1].trim()) : '(pick list)'; }
      if (/^function|^\(\w*\) =>/.test(label)) continue; // a definition, not a use
      out.push({ kind, label: String(label).slice(0, 70), fn: owner(n) || '(start-up)', line: n });
    }
  });
  const hre = /<button([^>]*)>([\s\S]*?)<\/button>/g; let h;
  while ((h = hre.exec(html))) {
    const id = (/id="([^"]+)"/.exec(h[1]) || [])[1] || '', aria = (/aria-label="([^"]+)"/.exec(h[1]) || [])[1] || '';
    const text = h[2].replace(/<[^>]+>/g, '').trim(), before = html.slice(0, h.index);
    const ids = before.match(/<(?:section|div)[^>]*id="([^"]+)"[^>]*class="[^"]*(?:view|tp|sheet)[^"]*"|<(?:section|div)[^>]*class="[^"]*(?:view|tp|sheet)[^"]*"[^>]*id="([^"]+)"/g) || [];
    const where = ids.length ? (/id="([^"]+)"/.exec(ids[ids.length - 1]) || [])[1] : '';
    out.push({ kind: 'page button', label: ((text || aria || id) + (id ? ' · #' + id : where ? ' · in #' + where : '')).replace(/\s+/g, ' ').slice(0, 70), id, fn: '(page html)', line: lineOf(h[0], html) });
  }
  return out;
}
const inv = inventory();
const segOf = {};
segments.forEach((s) => (s.fns || []).forEach((f) => { segOf[f] = s.id; }));
const idSeg = {};
segments.forEach((s) => (s.ids || []).forEach((x) => { idSeg[x] = s.id; }));
inv.forEach((x) => { x.seg = segOf[x.fn] || (x.id && idSeg[x.id]) || (x.kind === 'page button' ? (/^Back/.test(x.label) ? 'S02' : 'S01') : x.fn === '(start-up)' ? 'S02' : 'S04'); });
if (args.has('--inv')) { process.stdout.write(JSON.stringify(inv)); process.exit(0); }

/* check every anchor */
const problems = [];
segments.filter((s) => LAB || !s.lab).forEach((s) => {
  (s.fns || []).forEach((f) => { if (!fns[f]) problems.push(s.id + ' ' + s.name + ': function ' + f + ' is missing in ' + JS); });
  (s.ids || []).forEach((x) => { if (!html.includes('id="' + x + '"') && !src.includes("id: '" + x + "'")) problems.push(s.id + ' ' + s.name + ': element #' + x + ' is missing'); });
  (s.text || []).forEach((t) => { if (!src.includes(t)) problems.push(s.id + ' ' + s.name + ': "' + t + '" is missing in ' + JS); });
  (s.server || []).forEach(([f, t]) => { if (!read(f).includes(t)) problems.push(s.id + ' ' + s.name + ': "' + t + '" is missing in ' + f); });
});
const BASE = path.join(__dirname, 'shift-inventory.json');
if (args.has('--check')) {
  const base = fs.existsSync(BASE) ? JSON.parse(fs.readFileSync(BASE, 'utf8')) : [];
  const key = (x) => x.kind + '|' + x.label + '|' + x.fn;
  const have = {}; inv.forEach((x) => { have[key(x)] = (have[key(x)] || 0) + 1; });
  base.filter((x) => LAB || !x.lab).forEach((x) => { if (have[key(x)]) { have[key(x)]--; return; } problems.push('Button gone: ' + x.kind + ' "' + x.label + '" (was in ' + x.fn + ', segment ' + x.seg + ')'); });
  const added = inv.filter((x) => !base.some((b) => key(b) === key(x)));
  if (added.length) console.log('New since the baseline (fine, then run --write): ' + added.map((x) => '"' + x.label + '"').join(', '));
  if (problems.length) { console.log('MAP CHECK FAILED (' + JS + '):\n- ' + problems.join('\n- ')); process.exit(1); }
  console.log('Map check OK (' + JS + '): ' + segments.length + ' segments, ' + Object.keys(fns).length + ' functions, ' + inv.length + ' buttons and lists.');
  process.exit(0);
}
if (problems.length) console.log('Warning:\n- ' + problems.join('\n- '));

const rngIn = (F, file, f) => (F[f] ? file + ':' + F[f].start + (F[f].end > F[f].start ? '-' + F[f].end : '') : '(missing)');
const rng = (f, s) => (s && s.lab && !LAB ? rngIn(labFns, 'shift-lab.js', f) : rngIn(fns, JS, f));
const anchor = (f, t) => f + ':' + lineOf(t, read(f));
const data = {
  made: new Date().toISOString(), file: JS,
  layers: layers.map((L) => Object.assign({}, L, { segments: segments.filter((s) => s.layer === L.id).map((s) => ({
    id: s.id, name: s.name + (s.lab ? ' (test copy only)' : ''), what: s.what, lab: !!s.lab,
    code: (s.fns || []).map((f) => ({ fn: f, at: rng(f, s) })).concat((s.server || []).map(([f, t]) => ({ fn: t, at: anchor(f, t) })), (s.text || []).map((t) => ({ fn: t, at: s.lab && !LAB ? 'shift-lab.js:' + lineOf(t, labSrc) : JS + ':' + lineOf(t, src) }))),
    ids: s.ids || [], files: s.files || [], buttons: inv.filter((x) => x.seg === s.id).map((x) => ({ kind: x.kind, label: x.label, at: (x.kind === 'page button' ? HTML : JS) + ':' + x.line })),
  })) })),
};
if (!args.has('--write')) { data.layers.forEach((L) => { console.log(L.id + ' ' + L.name); L.segments.forEach((s) => console.log('  ' + s.id + ' ' + s.name + ': ' + s.code.map((c) => c.fn + ' ' + c.at).join(', '))); }); process.exit(0); }

const md = [];
md.push('# Shift Board map', '');
md.push('The source of truth for Shift Board\'s code (Luis asked, Dec 28: change only the layer and segment a request is about, never remake things). Built by `node tools/shift-map.js --write` from `tools/shift-segments.js`; line numbers are from ' + JS + ' when it was built (' + new Date().toLocaleString('en-US', { timeZone: 'America/Tijuana' }) + ' Pacific).', '');
md.push('## How to change Shift Board', '');
md.push('1. Find the segment below that the request is about. Change only the functions, ids and files that segment lists.', '2. Make the change in the **test copy first** (`shift-lab.js`, `shift-lab.css`, `shift-lab.html`, page `/shift-lab`, data `shift-lab.json`). The live board (`shift.js`, `/shift`, `shift.json`) stays as it is until Luis says to switch.', '3. Run `node tools/shift-map.js --check --lab` (and without `--lab` for the live files). It fails if any mapped function, element or button of the inventory has gone missing.', '4. When Luis says to switch: `node tools/promote-lab.js` copies the test copy over the live files (the page script works on both addresses), then check again and push.', '5. Run `node tools/shift-map.js --write` so the line numbers and the inventory are current, and commit the map with the change.', '');
md.push('## Test copy', '', '- Page: `/shift-lab` (same server, same codes). An orange "Test copy · own data" pill shows at the bottom.', '- Data: `shift-lab.json`, `shift-lab-history.json`, `shift-lab-backups/`, `shift-lab-requests.json`, `shift-lab-opens.json`. It was copied once from the live data when the test copy first started; it never reads or writes the live files after that.', '- Phone storage: every key starts with `lab-`, so the live board\'s copy on the phone is never touched. No plug: the Light Off button does nothing there.', '- Server: `/api/shift-lab/*` runs the same routes as `/api/shift/*` (routes/shift.js) on the test copy\'s stores.', '');
md.push('## Layers', '');
data.layers.forEach((L) => md.push('- **' + L.id + ' ' + L.name + '**: ' + L.what));
md.push('');
data.layers.forEach((L) => {
  md.push('## ' + L.id + ' ' + L.name, '', L.what, '');
  L.segments.forEach((s) => {
    md.push('### ' + s.id + ' ' + s.name, '', s.what, '');
    if (s.code.length) md.push('| Code | Where |', '| --- | --- |', ...s.code.map((c) => '| `' + c.fn + '` | ' + c.at + ' |'), '');
    if (s.ids.length) md.push('Elements: ' + s.ids.map((x) => '`#' + x + '`').join(', '), '');
    if (s.files.length) md.push('Files: ' + s.files.map((x) => '`' + x + '`').join(', '), '');
    if (s.buttons.length) md.push('Buttons and lists: ' + s.buttons.map((b) => b.label.replace(/\|/g, '/') + ' (' + b.at.split(':').pop() + ')').join('; '), '');
  });
});
md.push('## Full inventory of buttons and pick lists', '', inv.length + ' in all. `--check` fails if one of these disappears.', '', '| # | Kind | Label | Made in | Segment | Line |', '| --- | --- | --- | --- | --- | --- |');
inv.forEach((x, i) => md.push('| ' + (i + 1) + ' | ' + x.kind + ' | ' + x.label.replace(/\|/g, '/') + ' | `' + x.fn + '` | ' + x.seg + ' | ' + (x.kind === 'page button' ? HTML : JS) + ':' + x.line + ' |'));
md.push('');
fs.writeFileSync(path.join(ROOT, 'SHIFT-BOARD-MAP.md'), md.join('\n'));
fs.mkdirSync(path.join(ROOT, 'docs'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'docs', 'shift-map.json'), JSON.stringify(data, null, 1));
const base = inv.map((x) => ({ kind: x.kind, label: x.label, fn: x.fn, seg: x.seg }));
if (!LAB) { // buttons only the test copy has so far: kept in the baseline too, so the lab check guards them; the live check skips them
  const left = {}; base.forEach((x) => { const k = x.kind + '|' + x.label + '|' + x.fn; left[k] = (left[k] || 0) + 1; });
  JSON.parse(require('child_process').execFileSync(process.execPath, [__filename, '--inv', '--lab'], { encoding: 'utf8' })).forEach((x) => {
    const k = x.kind + '|' + x.label + '|' + x.fn; if (left[k]) { left[k]--; return; } base.push({ kind: x.kind, label: x.label, fn: x.fn, seg: x.seg, lab: true });
  });
}
fs.writeFileSync(BASE, JSON.stringify(base, null, 1));
console.log('Wrote SHIFT-BOARD-MAP.md, docs/shift-map.json and tools/shift-inventory.json: ' + segments.length + ' segments, ' + inv.length + ' buttons and lists.');
