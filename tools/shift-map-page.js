#!/usr/bin/env node
'use strict';
/* Builds docs/shift-map.html, the picture of the Shift Board map, from docs/shift-map.json (run tools/shift-map.js --write first). */
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..');
const m = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs', 'shift-map.json'), 'utf8'));
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const HUE = { L1: '#1240e0', L2: '#0f8a6a', L3: '#6a3fd1', L4: '#20262e', L5: '#c2410c', L6: '#ff7a1a', L7: '#7a8699' };

/* the layer diagram, laid out here so the page needs no script to draw it: a wide one, and a narrow one for phones */
function layers(W, narrow) {
  const LEFT = narrow ? 14 : 210, GAP = 8, CH = 30, PADY = 14, TOP = narrow ? 34 : 0;
  let y = 10;
  const bands = m.layers.map((L) => {
    let x = LEFT, row = 0;
    const chips = L.segments.map((s) => {
      const label = s.id + ' ' + s.name, w = Math.min(W - LEFT - 12, 20 + label.length * 7.1);
      if (x + w > W - 12) { x = LEFT; row++; }
      const c = { s, x, row, w };
      x += w + GAP;
      return c;
    });
    const rows = row + 1, h = Math.max(narrow ? 0 : 76, TOP + PADY * 2 + rows * CH + (rows - 1) * GAP);
    const b = { L, y, h, chips };
    y += h + 10;
    return b;
  });
  const out = [`<svg viewBox="0 0 ${W} ${y}" class="${narrow ? 'narrow' : 'wide'}" role="img" aria-label="Shift Board in seven layers, from the page she sees at the top to the server at the bottom, with every tool as its own segment">`];
  bands.forEach((b) => {
    const c = HUE[b.L.id], words = b.L.name.replace(/ \(.*\)$/, ''), sub = (/\((.*)\)$/.exec(b.L.name) || [])[1] || '';
    out.push(`<rect x="0" y="${b.y}" width="${W}" height="${b.h}" rx="10" fill="${c}" fill-opacity=".09" stroke="${c}" stroke-opacity=".5"/>`);
    out.push(`<rect x="0" y="${b.y}" width="8" height="${b.h}" rx="4" fill="${c}"/>`);
    if (narrow) out.push(`<text x="16" y="${b.y + 24}"><tspan class="lid" fill="${c}">${b.L.id}</tspan><tspan class="lname" dx="8">${esc(words)}</tspan>${sub ? `<tspan class="lsub" dx="6">${esc(sub)}</tspan>` : ''}</text>`);
    else {
      out.push(`<text x="22" y="${b.y + 26}" class="lid" fill="${c}">${b.L.id}</text><text x="22" y="${b.y + 46}" class="lname">${esc(words)}</text>`);
      if (sub) out.push(`<text x="22" y="${b.y + 63}" class="lsub">${esc(sub)}</text>`);
    }
    b.chips.forEach((ch) => {
      const cy = b.y + TOP + PADY + ch.row * (CH + GAP) - (narrow ? 6 : 0);
      out.push(`<a href="#${ch.s.id}"><rect x="${ch.x}" y="${cy}" width="${ch.w}" height="${CH}" rx="7" class="chip" stroke="${c}"/><text x="${ch.x + 9}" y="${cy + 20}" class="ct"><tspan fill="${c}" font-weight="700">${ch.s.id}</tspan> ${esc(ch.s.name)}</text></a>`);
    });
  });
  out.push('</svg>');
  return out.join('');
}
const svg = [layers(1000, false), layers(440, true)];

/* how one tap travels through the layers */
const flow = [['Her tap', 'L1', 'a button on a page'], ['Tool', 'L6', 'its own segment'], ['Engine', 'L5', 'places people, lunches'], ['Data', 'L2', 'one saved document'], ['Saving', 'L3', 'phone copy, then server'], ['Server', 'L4', 'shift.json on the volume']];
const fw = 1000, step = fw / flow.length;
const flowSvg = [`<svg viewBox="0 0 ${fw} 120" class="wide" role="img" aria-label="A tap goes from the page to its tool, the engine, the data, the saving layer and the server"><defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="currentColor"/></marker></defs>`];
flow.forEach(([t, l, s], i) => {
  const x = i * step + 6, w = step - 34;
  flowSvg.push(`<rect x="${x}" y="20" width="${w}" height="70" rx="10" fill="${HUE[l]}" fill-opacity=".12" stroke="${HUE[l]}"/><text x="${x + 12}" y="46" class="ft" fill="${HUE[l]}">${l}</text><text x="${x + 12}" y="66" class="fn">${t}</text><text x="${x + 12}" y="82" class="fs">${s}</text>`);
  if (i < flow.length - 1) flowSvg.push(`<line x1="${x + w + 2}" y1="55" x2="${x + step - 4}" y2="55" stroke="currentColor" stroke-width="2" marker-end="url(#ar)"/>`);
});
flowSvg.push('</svg>');
const flowN = [`<svg viewBox="0 0 440 ${flow.length * 74 + 6}" class="narrow" role="img" aria-label="A tap goes from the page to its tool, the engine, the data, the saving layer and the server"><defs><marker id="arn" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="currentColor"/></marker></defs>`];
flow.forEach(([t, l, sub], i) => {
  const y0 = i * 74 + 4;
  flowN.push(`<rect x="4" y="${y0}" width="432" height="52" rx="10" fill="${HUE[l]}" fill-opacity=".12" stroke="${HUE[l]}"/><text x="18" y="${y0 + 32}"><tspan class="ft" fill="${HUE[l]}">${l}</tspan><tspan class="fn" dx="10">${t}</tspan><tspan class="fs" dx="10">${sub}</tspan></text>`);
  if (i < flow.length - 1) flowN.push(`<line x1="220" y1="${y0 + 54}" x2="220" y2="${y0 + 72}" stroke="currentColor" stroke-width="2" marker-end="url(#arn)"/>`);
});
flowN.push('</svg>');

/* live board and test copy side by side */
const twin = `<svg viewBox="0 0 1000 250" class="wide" role="img" aria-label="The live board and the test copy run on the same server with separate files and separate saved data; promote-lab copies only the code from the test copy to the live board">
<defs><marker id="ar2" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="currentColor"/></marker></defs>
<rect x="10" y="10" width="400" height="230" rx="12" fill="#0f8a6a" fill-opacity=".1" stroke="#0f8a6a"/>
<text x="30" y="40" class="fn">Live board (hers)</text><text x="30" y="70" class="fs">page /shift</text><text x="30" y="92" class="fs">shift.js · shift.css · shift.html</text><text x="30" y="114" class="fs">API /api/shift/*</text><text x="30" y="136" class="fs">data shift.json (+ history, requests, opens)</text><text x="30" y="158" class="fs">phone keys shift-*</text><text x="30" y="200" class="ft" fill="#0f8a6a">Never touched by a test</text>
<rect x="590" y="10" width="400" height="230" rx="12" fill="#ff7a1a" fill-opacity=".12" stroke="#ff7a1a"/>
<text x="610" y="40" class="fn">Test copy</text><text x="610" y="70" class="fs">page /shift-lab</text><text x="610" y="92" class="fs">shift-lab.js · shift-lab.css · shift-lab.html</text><text x="610" y="114" class="fs">API /api/shift-lab/* (same routes)</text><text x="610" y="136" class="fs">data shift-lab.json (+ its own copies)</text><text x="610" y="158" class="fs">phone keys lab-*</text><text x="610" y="200" class="ft" fill="#c2410c">Changes go here first</text>
<line x1="590" y1="95" x2="414" y2="95" stroke="currentColor" stroke-width="2" marker-end="url(#ar2)"/><text x="500" y="82" text-anchor="middle" class="fs">code only, when Luis says</text><text x="500" y="118" text-anchor="middle" class="ft">promote-lab.js</text>
<line x1="414" y1="160" x2="586" y2="160" stroke="currentColor" stroke-width="2" stroke-dasharray="5 4" marker-end="url(#ar2)"/><text x="500" y="150" text-anchor="middle" class="fs">her data, copied once</text><text x="500" y="180" text-anchor="middle" class="fs">at the first start</text></svg>`;

const box = (y0, c, title, lines, foot, fc) => `<rect x="4" y="${y0}" width="432" height="200" rx="12" fill="${c}" fill-opacity=".1" stroke="${c}"/><text x="20" y="${y0 + 28}" class="fn">${title}</text>` + lines.map((t, i) => `<text x="20" y="${y0 + 54 + i * 21}" class="fs">${t}</text>`).join('') + `<text x="20" y="${y0 + 184}" class="ft" fill="${fc}">${foot}</text>`;
const twinN = `<svg viewBox="0 0 440 540" class="narrow" role="img" aria-label="The test copy has its own files and data; promote-lab copies only the code to the live board"><defs><marker id="ar3" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="currentColor"/></marker></defs>`
  + box(4, '#ff7a1a', 'Test copy', ['page /shift-lab', 'shift-lab.js · .css · .html', 'API /api/shift-lab/* (same routes)', 'data shift-lab.json (+ its own copies)', 'phone keys lab-*'], 'Changes go here first', '#c2410c')
  + `<line x1="220" y1="208" x2="220" y2="330" stroke="currentColor" stroke-width="2" marker-end="url(#ar3)"/><text x="232" y="252" class="ft">promote-lab.js</text><text x="232" y="274" class="fs">code only,</text><text x="232" y="294" class="fs">when Luis says</text>`
  + box(336, '#0f8a6a', 'Live board (hers)', ['page /shift', 'shift.js · shift.css · shift.html', 'API /api/shift/*', 'data shift.json (+ history, requests, opens)', 'phone keys shift-*'], 'Never touched by a test', '#0f8a6a') + '</svg>';
const card = (s, L) => {
  const rows = s.code.map((c) => `<tr><td class="name"><code>${esc(c.fn)}</code></td><td>${esc(c.at)}</td></tr>`).join('');
  const btns = s.buttons.map((b) => `<li>${esc(b.label)} <span>${esc(b.at.split(':').pop())}</span></li>`).join('');
  return `<article id="${s.id}" style="--c:${HUE[L.id]}"><h3><b>${s.id}</b> ${esc(s.name)}</h3><p>${esc(s.what)}</p>
${rows ? `<div class="scroll"><table><thead><tr><th>Code</th><th>Where</th></tr></thead><tbody>${rows}</tbody></table></div>` : ''}
${s.ids.length ? `<p class="meta">Elements: ${s.ids.map((x) => '<code>#' + esc(x) + '</code>').join(' ')}</p>` : ''}
${s.files.length ? `<p class="meta">Files: ${s.files.map((x) => '<code>' + esc(x) + '</code>').join(' ')}</p>` : ''}
${btns ? `<details><summary>${s.buttons.length} button${s.buttons.length > 1 ? 's' : ''} and lists</summary><ul class="btns">${btns}</ul></details>` : ''}</article>`;
};
const nSeg = m.layers.reduce((a, L) => a + L.segments.length, 0), nBtn = m.layers.reduce((a, L) => a + L.segments.reduce((b, s) => b + s.buttons.length, 0), 0);
const nFn = m.layers.reduce((a, L) => a + L.segments.reduce((b, s) => b + s.code.length, 0), 0);
const made = new Date(m.made).toLocaleString('en-US', { timeZone: 'America/Tijuana', dateStyle: 'medium', timeStyle: 'short' });

const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Shift Board map</title>
<meta name="claude:search" content="A map of a shift-planning web app's code, split into seven layers from the page to the server, with each tool as its own segment. Tap a segment in the layer diagram to see the functions, file lines and buttons it covers. Blue engineering datasheet look with coloured layer bands. Also called an architecture map or code index.">
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600&family=Space+Grotesk:wght@500;700&display=swap" rel="stylesheet">
<style>
:root{color-scheme:light dark;--bg:light-dark(#ffffff,#0a0d18);--ink:light-dark(#0b0f1a,#e8ecf6);--mute:light-dark(#4a5468,#9aa6bd);--zone:light-dark(#eef2ff,#121a33);--line:light-dark(#d6ddf0,#243052);--blue:#1240e0}
:root[data-theme=light]{color-scheme:light}:root[data-theme=dark]{color-scheme:dark}
*{box-sizing:border-box;min-width:0}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 Inter,system-ui,sans-serif;overflow-x:clip}
pre,.scroll{overflow-x:auto}code{overflow-wrap:anywhere;font-size:13px}html{scroll-padding-top:72px;scroll-behavior:smooth}
@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}}
header{background:var(--blue);color:#fff;padding:28px 16px 30px}
.wrap{max-width:1240px;margin:0 auto;padding:0 16px}
header .wrap{padding:0}
h1{font:700 clamp(32px,6vw,52px)/1.05 'Space Grotesk',sans-serif;margin:0 0 10px}
header p{margin:0;max-width:62ch;color:#dfe6ff}
.figs{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin-top:22px;max-width:640px}
.figs div{background:rgba(255,255,255,.12);border-radius:10px;padding:10px 12px}.figs b{display:block;font:700 28px/1 'Space Grotesk',sans-serif}.figs span{font-size:13px;color:#dfe6ff}
h2{font:700 28px/1.1 'Space Grotesk',sans-serif;margin:40px 0 8px}
h2+p{color:var(--mute);margin:0 0 16px;max-width:70ch}
figure{margin:0;background:var(--zone);border-radius:14px;padding:14px}
figure svg{display:block;width:100%;height:auto;color:var(--ink)}svg.narrow{display:none}@media(max-width:640px){svg.wide{display:none}svg.narrow{display:block}}
figcaption{font-size:14px;color:var(--mute);margin-top:10px}
.lid{font:700 15px 'Space Grotesk',sans-serif}.lname{font:600 14px Inter,sans-serif;fill:currentColor}.lsub{font:13px Inter,sans-serif;fill:currentColor;opacity:.7}
.chip{fill:var(--bg);stroke-width:1.2}a:hover .chip,a:focus .chip{stroke-width:2.5}.ct{font:12.5px Inter,sans-serif;fill:currentColor}
.ft{font:700 14px 'Space Grotesk',sans-serif}.fn{font:600 15px Inter,sans-serif;fill:currentColor}.fs{font:13px Inter,sans-serif;fill:currentColor;opacity:.8}
.rules{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr));gap:12px;padding:0;list-style:none;counter-reset:r}
.rules li{background:var(--zone);border-radius:12px;padding:14px 16px;counter-increment:r}.rules li::before{content:counter(r);display:block;font:700 22px 'Space Grotesk',sans-serif;color:var(--blue)}
nav.scroll{display:flex;gap:8px;padding:10px 0;white-space:nowrap}nav a{flex:none;padding:8px 12px;border-radius:999px;background:var(--zone);color:var(--ink);text-decoration:none;font-size:14px;min-height:44px;display:inline-flex;align-items:center}
@media(min-width:900px){nav.scroll{position:sticky;top:0;background:var(--bg);z-index:2}}
.layer{border-top:6px solid var(--c);margin-top:34px;padding-top:6px}.layer h2{margin-top:10px;color:var(--c)}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,360px),1fr));gap:14px;align-items:start}
article{border:1px solid var(--line);border-left:5px solid var(--c);border-radius:12px;padding:14px 16px;background:var(--bg)}
article:target{outline:3px solid var(--c);outline-offset:2px}
h3{font:600 17px/1.3 'Space Grotesk',sans-serif;margin:0 0 4px}h3 b{color:var(--c)}article>p{margin:0 0 10px;color:var(--mute);font-size:15px}
table{border-collapse:collapse;width:100%;font-size:13px}th,td{text-align:left;padding:4px 8px 4px 0;border-bottom:1px solid var(--line);vertical-align:top}th{font-weight:600;color:var(--mute)}td:last-child{white-space:nowrap}
.meta{font-size:13px;margin:8px 0 0}details{margin-top:8px;font-size:14px}summary{cursor:pointer;min-height:32px;color:var(--blue);font-weight:600}
.btns{margin:6px 0 0;padding-left:18px}.btns span{color:var(--mute);font-size:12px}
footer{margin:48px 0 40px;color:var(--mute);font-size:14px}
@media(max-width:600px){.figs{grid-template-columns:repeat(2,minmax(0,1fr))}table{font-size:13px}.scroll .name{position:sticky;inset-inline-start:0;background:var(--bg)}}
</style></head><body>
<header><div class="wrap"><h1>Shift Board, mapped in 7 layers</h1>
<p>Every tool she uses is its own segment, tied to the exact code behind it. A change touches only the segment it is about, and it is tried on the test copy before her board.</p>
<div class="figs"><div><b>7</b><span>layers</span></div><div><b>${nSeg}</b><span>segments</span></div><div><b>${nFn}</b><span>pieces of code</span></div><div><b>${nBtn}</b><span>buttons and lists</span></div></div></div></header>
<main class="wrap">
<h2>The layers</h2><p>Top is what she sees, bottom is the server. Tap a segment to see its code.</p>
<figure>${svg.join('')}<figcaption>Each band is a layer; each box is one segment. L6 holds one box per tool on her board.</figcaption></figure>
<h2>How one tap travels</h2><p>Picking someone for a spot, for example, starts on the page and ends in the saved file.</p>
<figure>${flowSvg.join('')}${flowN.join('')}<figcaption>A tool never reaches past its own segment except through the engine and the saving layer.</figcaption></figure>
<h2>Her board and the test copy</h2><p>Same server, separate files and separate saved data.</p>
<figure>${twin}${twinN}<figcaption>Changes are made and tried at /shift-lab. Only code is copied to her board, and only when Luis says so. Her data was copied once into the test copy when it first started.</figcaption></figure>
<h2>How a change is made</h2>
<ol class="rules"><li>Find the segment the request is about. Only its functions, elements and files change.</li><li>Make it on the test copy first. Her board and data stay as they are.</li><li>Run the map check. It fails if any mapped piece or any of the ${nBtn} buttons went missing.</li><li>When Luis says to switch, promote-lab copies the code to her board, then the map is rebuilt.</li></ol>
<nav class="scroll" aria-label="Layers">${m.layers.map((L) => `<a href="#${L.id}">${L.id} ${esc(L.name.replace(/ \(.*\)$/, ''))}</a>`).join('')}</nav>
${m.layers.map((L) => `<section class="layer" id="${L.id}" style="--c:${HUE[L.id]}"><h2>${L.id} ${esc(L.name)}</h2><p>${esc(L.what)}</p><div class="grid">${L.segments.map((s) => card(s, L)).join('')}</div></section>`).join('\n')}
<footer>Built from SHIFT-BOARD-MAP.md and docs/shift-map.json in the repo (${esc(m.file)}, ${esc(made)} Pacific). Line numbers move as the code changes; the map is rebuilt with each change.</footer>
</main></body></html>`;
fs.writeFileSync(path.join(ROOT, 'docs', 'shift-map.html'), html);
console.log('Wrote docs/shift-map.html (' + html.length + ' bytes)');
