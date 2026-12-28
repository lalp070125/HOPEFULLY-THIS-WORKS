#!/usr/bin/env node
'use strict';
/*
 * Moves Shift Board code between the test copy and the live board. Only code moves: the live data (shift.json) and the test
 * copy's data (shift-lab.json) are never touched.
 *   node tools/promote-lab.js            test copy -> live (shift-lab.js/.css/.html -> shift.js/.css/.html). Only when Luis says to switch.
 *   node tools/promote-lab.js --from-live live -> test copy (start a new change from what she has now)
 *   add --dry to only say what would change
 * shift-lab.js works at both addresses (it checks the page address), so the same script is copied; the page file only swaps
 * its title, its two file names and the Home Screen manifest line.
 */
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..'), args = new Set(process.argv.slice(2)), dry = args.has('--dry'), fromLive = args.has('--from-live');
const rd = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const MANIFEST = '<link rel="manifest" href="/shift.webmanifest">';
function toLive(html) {
  return html.replace('<title>Shift Board · Test copy</title>', '<title>Shift Board</title>')
    .replace('/shift-lab.css', '/shift.css').replace('/shift-lab.js', '/shift.js')
    .replace(/(<link rel="apple-touch-icon")/, (m) => (html.includes(MANIFEST) ? m : MANIFEST + '\n' + m));
}
function toLab(html) {
  return html.replace('<title>Shift Board</title>', '<title>Shift Board · Test copy</title>')
    .replace(MANIFEST + '\n', '').replace('/shift.css', '/shift-lab.css').replace('/shift.js', '/shift-lab.js');
}
const jobs = fromLive
  ? [['shift.js', 'shift-lab.js', (s) => s], ['shift.css', 'shift-lab.css', (s) => s], ['shift.html', 'shift-lab.html', toLab]]
  : [['shift-lab.js', 'shift.js', (s) => s], ['shift-lab.css', 'shift.css', (s) => s], ['shift-lab.html', 'shift.html', toLive]];
if (!rd(jobs[0][0]).includes('const LAB = ')) { console.log(jobs[0][0] + ' has no test-copy switch (const LAB); stopped so the copy keeps its own data.'); process.exit(1); }
if (fromLive && !rd('shift.css').includes('.lab-pill')) jobs[1][2] = (s) => s + '\n' + rd('shift-lab.css').slice(rd('shift-lab.css').indexOf('/* test copy marker'));
jobs.forEach(([from, to, fn]) => {
  const out = fn(rd(from)), now = rd(to);
  console.log((out === now ? 'same     ' : dry ? 'would copy ' : 'copied   ') + from + ' -> ' + to);
  if (!dry && out !== now) fs.writeFileSync(path.join(ROOT, to), out);
});
if (!dry) console.log('Next: node --check ' + jobs[0][1] + ', node tools/shift-map.js --check (and --lab), bump CACHE in sw.js, add changes.json, push.');
