'use strict';
/*
 * The main color of a JPEG (an album cover) with no image library. A baseline JPEG stores each 8x8 block's
 * average as its first ("DC") value, so we decode only those, turn them into colors, and pick the most
 * common vivid hue. Progressive or unusual JPEGs return null; the caller then picks a fallback color.
 */

function buildHuffman(counts, symbols) {
  const maxcode = new Int32Array(17).fill(-1), valptr = new Int32Array(17), mincode = new Int32Array(17);
  let code = 0, k = 0;
  for (let l = 1; l <= 16; l++) {
    const n = counts[l - 1];
    valptr[l] = k; mincode[l] = code;
    code += n; k += n;
    maxcode[l] = n ? code - 1 : -1;
    code <<= 1;
  }
  return { maxcode, valptr, mincode, symbols };
}

class Bits {
  constructor(buf, pos) { this.buf = buf; this.pos = pos; this.acc = 0; this.n = 0; }
  bit() {
    if (this.n === 0) {
      if (this.pos >= this.buf.length) return 0;
      const b = this.buf[this.pos];
      if (b === 0xFF) {
        if (this.buf[this.pos + 1] === 0x00) this.pos += 2;
        else return 0; // a marker: no more data in this interval
      } else this.pos++;
      this.acc = b; this.n = 8;
    }
    this.n--;
    return (this.acc >> this.n) & 1;
  }
  bits(k) { let v = 0; for (let i = 0; i < k; i++) v = (v << 1) | this.bit(); return v; }
  restart() { // skip to just after the next RSTn marker
    this.n = 0;
    while (this.pos < this.buf.length - 1) {
      if (this.buf[this.pos] === 0xFF && this.buf[this.pos + 1] >= 0xD0 && this.buf[this.pos + 1] <= 0xD7) { this.pos += 2; return; }
      this.pos++;
    }
  }
}

function decodeHuff(bits, t) {
  if (!t) return -1;
  let code = 0;
  for (let l = 1; l <= 16; l++) {
    code = (code << 1) | bits.bit();
    if (t.maxcode[l] >= 0 && code <= t.maxcode[l]) return t.symbols[t.valptr[l] + code - t.mincode[l]];
  }
  return -1;
}
function extend(v, t) { return v < (1 << (t - 1)) ? v - (1 << t) + 1 : v; }

function decodeScan(buf, start, frame, scomps, qt, ri) {
  const hmax = Math.max.apply(null, frame.comps.map((c) => c.h)), vmax = Math.max.apply(null, frame.comps.map((c) => c.v));
  const single = scomps.length === 1;
  let mcusX, mcusY;
  if (single) {
    const c = scomps[0].c;
    mcusX = Math.ceil(Math.ceil(frame.width * c.h / hmax) / 8); mcusY = Math.ceil(Math.ceil(frame.height * c.v / vmax) / 8);
  } else { mcusX = Math.ceil(frame.width / (8 * hmax)); mcusY = Math.ceil(frame.height / (8 * vmax)); }
  if (!(mcusX > 0 && mcusY > 0) || mcusX * mcusY > 40000) return null;
  const grids = scomps.map((s) => {
    const w = single ? mcusX : mcusX * s.c.h, h = single ? mcusY : mcusY * s.c.v;
    return { w, h, data: new Float32Array(w * h) };
  });
  const bits = new Bits(buf, start);
  const pred = scomps.map(() => 0);
  const total = mcusX * mcusY;
  for (let m = 0; m < total; m++) {
    if (ri && m > 0 && m % ri === 0) { bits.restart(); pred.fill(0); }
    const mx = m % mcusX, my = Math.floor(m / mcusX);
    for (let ci = 0; ci < scomps.length; ci++) {
      const s = scomps[ci], hh = single ? 1 : s.c.h, vv = single ? 1 : s.c.v;
      for (let v = 0; v < vv; v++) {
        for (let h = 0; h < hh; h++) {
          const t = decodeHuff(bits, s.dc);
          if (t < 0 || t > 11) return null;
          pred[ci] += t ? extend(bits.bits(t), t) : 0;
          for (let k = 1; k < 64;) { // skip the detail (AC) values
            const rs = decodeHuff(bits, s.ac);
            if (rs < 0) return null;
            const r = rs >> 4, sz = rs & 15;
            if (sz === 0) { if (r === 15) { k += 16; continue; } break; }
            k += r; bits.bits(sz); k++;
          }
          const g = grids[ci], bx = mx * hh + h, by = my * vv + v;
          if (bx < g.w && by < g.h) g.data[by * g.w + bx] = pred[ci] * (qt[s.c.tq] || 1) / 8 + 128;
        }
      }
    }
  }
  return { grids, comps: scomps.map((s) => s.c), frame };
}

/* Each block's average color, as [r, g, b] */
function blockColors(buf) {
  if (!buf || buf.length < 4 || buf[0] !== 0xFF || buf[1] !== 0xD8) return null;
  const qt = {}, dcT = {}, acT = {};
  let frame = null, ri = 0, pos = 2;
  while (pos < buf.length - 3) {
    if (buf[pos] !== 0xFF) { pos++; continue; }
    const marker = buf[pos + 1];
    if (marker === 0xFF) { pos++; continue; }
    pos += 2;
    if (marker === 0xD8 || marker === 0x01 || (marker >= 0xD0 && marker <= 0xD7)) continue;
    if (marker === 0xD9) break;
    const len = buf.readUInt16BE(pos), seg = pos + 2, end = pos + len;
    if (end > buf.length) return null;
    if (marker === 0xDB) {
      let p = seg;
      while (p < end) { const pq = buf[p] >> 4, tq = buf[p] & 15; p++; qt[tq] = pq ? buf.readUInt16BE(p) : buf[p]; p += pq ? 128 : 64; }
    } else if (marker === 0xC0 || marker === 0xC1) {
      const n = buf[seg + 5], comps = [];
      for (let i = 0; i < n; i++) { const b = seg + 6 + i * 3; comps.push({ id: buf[b], h: buf[b + 1] >> 4, v: buf[b + 1] & 15, tq: buf[b + 2] }); }
      frame = { height: buf.readUInt16BE(seg + 1), width: buf.readUInt16BE(seg + 3), comps };
    } else if (marker >= 0xC2 && marker <= 0xCF && marker !== 0xC4 && marker !== 0xC8 && marker !== 0xCC) {
      return null; // progressive, lossless or arithmetic coded
    } else if (marker === 0xC4) {
      let p = seg;
      while (p < end) {
        const tc = buf[p] >> 4, th = buf[p] & 15; p++;
        const counts = buf.subarray(p, p + 16); p += 16;
        let n = 0; for (let i = 0; i < 16; i++) n += counts[i];
        (tc === 0 ? dcT : acT)[th] = buildHuffman(counts, buf.subarray(p, p + n)); p += n;
      }
    } else if (marker === 0xDD) {
      ri = buf.readUInt16BE(seg);
    } else if (marker === 0xDA) {
      if (!frame) return null;
      const ns = buf[seg], sc = [];
      for (let i = 0; i < ns; i++) {
        const id = buf[seg + 1 + i * 2], t = buf[seg + 2 + i * 2], c = frame.comps.find((x) => x.id === id);
        if (!c) return null;
        sc.push({ c, dc: dcT[t >> 4], ac: acT[t & 15] });
      }
      if (ns !== frame.comps.length || (ns !== 1 && ns !== 3)) return null; // one scan with every component
      const d = decodeScan(buf, end, frame, sc, qt, ri);
      if (!d) return null;
      return toRgb(d);
    }
    pos = end;
  }
  return null;
}

function toRgb(d) {
  const clamp = (x) => Math.max(0, Math.min(255, x));
  const out = [];
  const Y = d.grids[0];
  // only blocks inside the picture (the last row/column can be padding)
  const yw = Math.min(Y.w, Math.ceil(d.frame.width * d.comps[0].h / Math.max.apply(null, d.comps.map((c) => c.h)) / 8));
  const yh = Math.min(Y.h, Math.ceil(d.frame.height * d.comps[0].v / Math.max.apply(null, d.comps.map((c) => c.v)) / 8));
  if (d.grids.length === 1) { for (let by = 0; by < yh; by++) for (let bx = 0; bx < yw; bx++) { const y = clamp(Y.data[by * Y.w + bx]); out.push([y, y, y]); } return out; }
  const Cb = d.grids[1], Cr = d.grids[2], c0 = d.comps[0], c1 = d.comps[1], c2 = d.comps[2];
  for (let by = 0; by < yh; by++) {
    for (let bx = 0; bx < yw; bx++) {
      const y = Y.data[by * Y.w + bx];
      const cb = Cb.data[Math.min(Cb.h - 1, Math.floor(by * c1.v / c0.v)) * Cb.w + Math.min(Cb.w - 1, Math.floor(bx * c1.h / c0.h))] - 128;
      const cr = Cr.data[Math.min(Cr.h - 1, Math.floor(by * c2.v / c0.v)) * Cr.w + Math.min(Cr.w - 1, Math.floor(bx * c2.h / c0.h))] - 128;
      out.push([clamp(y + 1.402 * cr), clamp(y - 0.344136 * cb - 0.714136 * cr), clamp(y + 1.772 * cb)]);
    }
  }
  return out;
}

function hsv(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s: mx ? d / mx : 0, v: mx / 255 };
}
function fromHsv(h, s, v) {
  const c = v * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = v - c;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return { r: Math.round((r + m) * 255), g: Math.round((g + m) * 255), b: Math.round((b + m) * 255) };
}

/* The cover's most common vivid hue, made bright and saturated for a bulb. null for grey covers. */
function dominantColor(samples) {
  if (!samples || !samples.length) return null;
  const BINS = 24, w = new Array(BINS).fill(0), sx = new Array(BINS).fill(0), sy = new Array(BINS).fill(0), ss = new Array(BINS).fill(0);
  for (const [r, g, b] of samples) {
    const c = hsv(r, g, b);
    if (c.s < 0.22 || c.v < 0.12) continue;
    const wt = c.s * c.s * (0.35 + c.v);
    const i = Math.floor(c.h / (360 / BINS)) % BINS;
    w[i] += wt; ss[i] += c.s * wt;
    sx[i] += Math.cos(c.h * Math.PI / 180) * wt; sy[i] += Math.sin(c.h * Math.PI / 180) * wt;
  }
  let best = -1, bestScore = 0;
  for (let i = 0; i < BINS; i++) {
    const sc = w[i] + 0.5 * (w[(i + BINS - 1) % BINS] + w[(i + 1) % BINS]);
    if (sc > bestScore) { bestScore = sc; best = i; }
  }
  if (best < 0 || bestScore < 0.04 * samples.length) return null;
  let x = 0, y = 0, W = 0, S = 0;
  for (const j of [best - 1, best, best + 1]) { const k = (j + BINS) % BINS; x += sx[k]; y += sy[k]; W += w[k]; S += ss[k]; }
  const hue = (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
  return fromHsv(hue, Math.min(1, Math.max(0.75, (S / W) * 1.15)), 1);
}

function coverColor(buf) {
  const samples = blockColors(buf);
  if (!samples) return { color: null, reason: 'unsupported' };
  const c = dominantColor(samples);
  return c ? { color: c } : { color: null, reason: 'grey' };
}

/* A steady color for a cover we cannot read: from its name, so the same album always gets the same color */
function hashColor(s) {
  let h = 2166136261;
  for (let i = 0; i < String(s).length; i++) { h ^= String(s).charCodeAt(i); h = Math.imul(h, 16777619); }
  return fromHsv(((h >>> 0) % 360), 0.85, 1);
}

module.exports = { coverColor, blockColors, dominantColor, hashColor, fromHsv, hsv };
