// Turns a line of Arabic text into single-line tracing strokes.
// Each word is rasterised on its own. Letter dots (nuqat) are found as round blobs and kept as circles,
// the rest is thinned to a one-pixel skeleton (Zhang–Suen). Single letter forms (ب, بـ, ـبـ, ـب) get their
// strokes from hand-written stroke-order hints (data/strokes.ts) routed along that skeleton, so start points,
// order and direction follow how the letter is taught. Anything else is walked automatically.

import { hintsFor, type Hint } from '../data/strokes';

export type Pt = [number, number];
export interface Dot { cx: number; cy: number; r: number }
export interface Stroke { pts: Pt[]; closed: boolean }
export interface Trace {
  fs: number;        // font size actually used (shrunk to fit the width)
  strokes: Stroke[]; // in writing order, each starting at its start point
  dots: Dot[];       // written after the strokes, right to left
  width: number;
  height: number;
  base: number;      // baseline y
  guided: boolean;   // every word came from stroke-order hints (order and direction can be trusted)
}

export const rowHeight = (size: number) => Math.round(size * 2.1);
export const rowBase = (size: number) => Math.round(size * 1.35);

const S = 2; // raster supersampling

const cache = new Map<string, Trace>();
const inflight = new Map<string, Promise<Trace>>();

export function cachedTrace(text: string, font: string, size: number, width: number): Trace | undefined {
  return cache.get(key(text, font, size, width));
}

function key(text: string, font: string, size: number, width: number) {
  return [text, font, size, Math.round(width)].join('|');
}

export function getTrace(text: string, font: string, size: number, width: number): Promise<Trace> {
  const k = key(text, font, size, width);
  const hit = cache.get(k);
  if (hit) return Promise.resolve(hit);
  let p = inflight.get(k);
  if (!p) {
    p = document.fonts
      .load(`${size}px ${font}`, text)
      .catch(() => [])
      .then(() => {
        try {
          const t = computeTrace(text, font, size, width);
          cache.set(k, t);
          return t;
        } finally {
          inflight.delete(k);
        }
      });
    inflight.set(k, p);
  }
  return p;
}

export const polyLength = (pts: Pt[]) => {
  let l = 0;
  for (let i = 1; i < pts.length; i++) l += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return l;
};

export function computeTrace(text: string, font: string, size: number, width: number): Trace {
  const height = rowHeight(size), base = rowBase(size);
  const o = document.createElement('canvas').getContext('2d')!;
  o.font = `${size * S}px ${font}`;
  const avail = Math.max(8, width * S - 8);
  const fs = size * Math.min(1, avail / (o.measureText(text).width || 1));
  o.font = `${fs * S}px ${font}`;

  // Words are laid out right to left. Text with Latin letters keeps the browser's own bidi layout.
  const parts = /[A-Za-z]/.test(text) ? [text] : text.split(/(\s+)/);
  const strokes: Stroke[] = [];
  const dots: Dot[] = [];
  let guided = true, any = false, offset = 0;
  for (const part of parts) {
    const start = offset;
    offset += part.length;
    if (!part.trim()) continue;
    any = true;
    const right = width * S - 4 - o.measureText(text.slice(0, start)).width; // this word's right edge (raster px)
    const g = traceWord(part, font, fs, height, base);
    const dx = right / S - g.right;
    for (const s of g.strokes) strokes.push({ closed: s.closed, pts: s.pts.map(([x, y]) => [x + dx, y] as Pt) });
    for (const d of g.dots) dots.push({ ...d, cx: d.cx + dx });
    guided &&= g.guided;
  }
  return { fs, strokes, dots, width, height, base, guided: any && guided };
}

export interface WordTrace {
  strokes: Stroke[];
  dots: Dot[];
  guided: boolean;
  right: number;       // x of the advance's right edge in word coordinates
  coverage: number;    // share of the skeleton the hinted strokes cover (1 when not guided)
  skeleton?: Pt[];     // debug: skeleton pixels
  box?: { x0: number; y0: number; x1: number; y1: number };
}

/** Rasterises one word and returns its strokes in word coordinates (x from the left of a padded box). */
export function traceWord(word: string, font: string, fs: number, height: number, base: number, debug = false): WordTrace {
  const c = document.createElement('canvas');
  const o = c.getContext('2d', { willReadFrequently: true })!;
  o.font = `${fs * S}px ${font}`;
  const adv = o.measureText(word).width;
  const pad = Math.ceil(fs * S * 0.7); // ink can reach past the advance (tails of ج ع ي …)
  const w = Math.ceil(adv + 2 * pad), hh = height * S;
  c.width = w;
  c.height = hh;
  o.font = `${fs * S}px ${font}`;
  o.direction = 'rtl';
  o.textAlign = 'right';
  o.fillStyle = '#000';
  o.fillText(word, adv + pad, base * S);
  const d = o.getImageData(0, 0, w, hh).data;
  const m = new Uint8Array(w * hh);
  for (let i = 0; i < m.length; i++) m[i] = d[i * 4 + 3] > 110 ? 1 : 0;

  const dots = findDots(m, w, fs);
  // Body box (dots removed), used to place the stroke hints.
  let x0 = 1e9, x1 = -1, y0 = 1e9, y1 = -1;
  for (let i = 0; i < m.length; i++)
    if (m[i]) {
      const x = i % w, y = (i / w) | 0;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
  thin(m, w, hh);

  const hint = hintsFor(word);
  let strokes: Stroke[] | null = null, coverage = 1;
  if (hint && x1 >= 0) {
    const r = route(m, w, hh, fs, { x0, y0, x1, y1 }, hint);
    if (r && r.coverage >= GUIDED_MIN) { strokes = r.strokes; coverage = r.coverage; }
    else if (r) coverage = r.coverage;
    else coverage = 0;
  }
  const guided = !!strokes;
  if (!strokes) strokes = autoStrokes(m, w, fs);

  dots.sort((p, q) => q.cx - p.cx || p.cy - q.cy);
  const out: WordTrace = { strokes, dots, guided, right: (adv + pad) / S, coverage };
  if (debug) {
    out.skeleton = [];
    for (let i = 0; i < m.length; i++) if (m[i]) out.skeleton.push([(i % w) / S, ((i / w) | 0) / S]);
    out.box = { x0: x0 / S, y0: y0 / S, x1: x1 / S, y1: y1 / S };
  }
  return out;
}

/** Small, compact, round-ish blobs become dots (and are erased from the mask). */
function findDots(m: Uint8Array, w: number, fs: number): Dot[] {
  const dots: Dot[] = [];
  const lab = new Int32Array(m.length);
  const lim = fs * S * 0.24;
  for (let st = 0, id = 1; st < m.length; st++) {
    if (!m[st] || lab[st]) continue;
    const comp = [st];
    lab[st] = id;
    let x0 = 1e9, x1 = -1, y0 = 1e9, y1 = -1;
    for (let q = 0; q < comp.length; q++) {
      const i = comp[q], x = i % w, y = (i / w) | 0;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (const n of [-w, 1, w, -1]) {
        const j = i + n;
        if (j >= 0 && j < m.length && m[j] && !lab[j]) { lab[j] = id; comp.push(j); }
      }
    }
    id++;
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    if (Math.max(bw, bh) < lim * 2.2 && Math.min(bw, bh) < lim) {
      // Distance transform inside the blob; its maxima are dot centres (handles the 2- and 3-dot letters).
      const W2 = bw + 2, H2 = bh + 2, D = new Float32Array(W2 * H2);
      for (const i of comp) D[(((i / w) | 0) - y0 + 1) * W2 + (i % w) - x0 + 1] = 1e9;
      const r2 = Math.SQRT2;
      for (let y = 1; y < H2 - 1; y++)
        for (let x = 1; x < W2 - 1; x++) {
          const k = y * W2 + x;
          if (D[k]) D[k] = Math.min(D[k], D[k - 1] + 1, D[k - W2] + 1, D[k - W2 - 1] + r2, D[k - W2 + 1] + r2);
        }
      for (let y = H2 - 2; y > 0; y--)
        for (let x = W2 - 2; x > 0; x--) {
          const k = y * W2 + x;
          if (D[k]) D[k] = Math.min(D[k], D[k + 1] + 1, D[k + W2] + 1, D[k + W2 + 1] + r2, D[k + W2 - 1] + r2);
        }
      let mx = 0;
      for (const v of D) if (v > mx) mx = v;
      const cand: [number, number, number][] = [];
      for (let y = 1; y < H2 - 1; y++)
        for (let x = 1; x < W2 - 1; x++) {
          const v = D[y * W2 + x];
          if (v >= mx * 0.7) cand.push([v, x, y]);
        }
      cand.sort((p, q) => q[0] - p[0]);
      const cen: [number, number, number][] = [];
      for (const [v, x, y] of cand)
        if (!cen.some((cc) => (cc[1] - x) ** 2 + (cc[2] - y) ** 2 < (mx * 1.5) ** 2)) cen.push([v, x, y]);
      const est = cen.reduce((s, cc) => s + Math.PI * cc[0] * cc[0], 0);
      if (cen.length <= 3 && est > comp.length * 0.6 && est < comp.length * 1.5) {
        for (const [v, x, y] of cen) dots.push({ cx: (x + x0 - 1) / S, cy: (y + y0 - 1) / S, r: v / S });
        for (const i of comp) m[i] = 0;
      }
    }
  }
  return dots;
}

function thin(a: Uint8Array, w: number, h: number) {
  let changed = true;
  const del: number[] = [];
  while (changed) {
    changed = false;
    for (let step = 0; step < 2; step++) {
      del.length = 0;
      for (let y = 1; y < h - 1; y++)
        for (let x = 1; x < w - 1; x++) {
          const i = y * w + x;
          if (!a[i]) continue;
          const p2 = a[i - w], p3 = a[i - w + 1], p4 = a[i + 1], p5 = a[i + w + 1];
          const p6 = a[i + w], p7 = a[i + w - 1], p8 = a[i - 1], p9 = a[i - w - 1];
          const B = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
          if (B < 2 || B > 6) continue;
          const A = +(!p2 && !!p3) + +(!p3 && !!p4) + +(!p4 && !!p5) + +(!p5 && !!p6) +
            +(!p6 && !!p7) + +(!p7 && !!p8) + +(!p8 && !!p9) + +(!p9 && !!p2);
          if (A !== 1) continue;
          if (step === 0 ? (p2 && p4 && p6) || (p4 && p6 && p8) : (p2 && p4 && p8) || (p2 && p6 && p8)) continue;
          del.push(i);
        }
      for (const i of del) a[i] = 0;
      if (del.length) changed = true;
    }
  }
}

/** Pixel chain → smoothed, halved polyline in output coordinates. */
function smooth(chain: number[], w: number): Pt[] {
  const pts: Pt[] = chain.map((i) => [(i % w) / S, ((i / w) | 0) / S]);
  const k = 3;
  const sm = pts.map((p, idx): Pt => {
    if (idx === 0 || idx === pts.length - 1) return p;
    let sx = 0, sy = 0, cnt = 0;
    for (let dd = -k; dd <= k; dd++) {
      const q = pts[Math.min(pts.length - 1, Math.max(0, idx + dd))];
      sx += q[0]; sy += q[1]; cnt++;
    }
    return [sx / cnt, sy / cnt];
  });
  const ds = sm.filter((_, idx) => idx % 2 === 0 || idx === sm.length - 1);
  if (ds.length < 2) ds.push([ds[0][0] + 0.01, ds[0][1]]);
  return ds;
}

/** Minimum share of the letter's skeleton the hinted strokes must cover to be trusted. */
const GUIDED_MIN = 0.9;

/** Routes each hinted stroke along the skeleton: waypoints snap to the nearest skeleton pixel, joined by shortest paths. */
function route(m: Uint8Array, w: number, h: number, fs: number, box: { x0: number; y0: number; x1: number; y1: number }, hint: Hint) {
  const sk: number[] = [];
  for (let i = 0; i < m.length; i++) if (m[i]) sk.push(i);
  if (!sk.length) return null;
  const N = [-w, 1, w, -1, -w - 1, -w + 1, w - 1, w + 1];
  const C = [1, 1, 1, 1, Math.SQRT2, Math.SQRT2, Math.SQRT2, Math.SQRT2];
  const bw = Math.max(1, box.x1 - box.x0), bh = Math.max(1, box.y1 - box.y0);
  // A waypoint far from any ink means the font draws this letter differently from the hint: give up.
  const far = (0.2 * Math.max(bw, bh)) ** 2;
  let misfit = false;
  const snap = ([u, v]: [number, number]) => {
    const tx = box.x0 + u * bw, ty = box.y0 + v * bh;
    let best = sk[0], bd = Infinity;
    for (const i of sk) {
      const d = (i % w - tx) ** 2 + (((i / w) | 0) - ty) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    if (bd > far) misfit = true;
    return best;
  };
  const dist = new Float64Array(m.length);
  const prev = new Int32Array(m.length);
  const path = (a: number, b: number): number[] | null => {
    if (a === b) return [a];
    dist.fill(Infinity);
    prev.fill(-1);
    dist[a] = 0;
    const heap = new Heap();
    heap.push(0, a);
    while (heap.size) {
      const [dv, i] = heap.pop();
      if (dv > dist[i]) continue;
      if (i === b) break;
      for (let k = 0; k < 8; k++) {
        const j = i + N[k];
        if (j < 0 || j >= m.length || !m[j]) continue;
        const nd = dv + C[k];
        if (nd < dist[j]) { dist[j] = nd; prev[j] = i; heap.push(nd, j); }
      }
    }
    if (!isFinite(dist[b])) return null;
    const out: number[] = [];
    for (let i = b; i !== -1; i = prev[i]) out.push(i);
    return out.reverse();
  };

  const strokes: Stroke[] = [];
  const used = new Uint8Array(m.length);
  for (const st of hint) {
    const ids = st.map(snap);
    if (misfit) return null;
    const chain: number[] = [ids[0]];
    for (let k = 1; k < ids.length; k++) {
      const p = path(ids[k - 1], ids[k]);
      if (!p) return null;
      chain.push(...p.slice(1));
    }
    for (const i of chain) used[i] = 1;
    const a = chain[0], b = chain[chain.length - 1];
    const closed = chain.length > 8 && Math.hypot(a % w - b % w, ((a / w) | 0) - ((b / w) | 0)) < fs * S * 0.04;
    strokes.push({ pts: smooth(chain, w), closed });
  }
  // How much of the letter the strokes cover (skeleton pixels near a routed pixel).
  const near = Math.max(2, Math.round(fs * S * 0.05));
  let hit = 0;
  for (const i of sk) {
    const x = i % w, y = (i / w) | 0;
    let ok = false;
    for (let dy = -near; dy <= near && !ok; dy++)
      for (let dx = -near; dx <= near && !ok; dx++) {
        const yy = y + dy, xx = x + dx;
        if (yy >= 0 && yy < h && xx >= 0 && xx < w && used[yy * w + xx]) ok = true;
      }
    if (ok) hit++;
  }
  return { strokes, coverage: hit / sk.length };
}

/** Fallback for words: walk the skeleton from its line ends, suggest a direction, order right to left. */
function autoStrokes(m: Uint8Array, w: number, fs: number): Stroke[] {
  const N = [-w, 1, w, -1, -w - 1, -w + 1, w - 1, w + 1];
  const px: number[] = [];
  for (let i = 0; i < m.length; i++) if (m[i]) px.push(i);
  const nb = (i: number) => N.reduce((s, n) => s + (m[i + n] || 0), 0);
  px.sort((p, q) => (nb(p) === 1 ? 0 : 1) - (nb(q) === 1 ? 0 : 1)); // start walks at line ends
  const seen = new Uint8Array(m.length);
  let raw: Stroke[] = [];
  for (const s of px) {
    if (seen[s]) continue;
    const chain: number[] = [];
    let i = s, prev = -1, closed = false;
    while (i >= 0) {
      seen[i] = 1;
      chain.push(i);
      let nx = -1;
      for (const n of N) { const j = i + n; if (m[j] && !seen[j]) { nx = j; break; } }
      if (nx < 0 && prev >= 0)
        for (const n of N) {
          const j = i + n;
          if (m[j] && j !== prev && seen[j] && chain.length > 3) {
            chain.push(j);
            if (j === s) closed = true;
            break;
          }
        }
      prev = i;
      i = nx;
    }
    raw.push({ pts: smooth(chain, w), closed });
  }
  // Drop tiny spurs that thinning leaves at stroke corners (keep at least the longest piece).
  const minLen = fs * 0.07;
  const longest = Math.max(0, ...raw.map((r) => polyLength(r.pts)));
  raw = raw.filter((r) => polyLength(r.pts) >= minLen || polyLength(r.pts) === longest);
  // Tall strokes start at the top, others at their right end (Arabic is written RTL).
  const strokes = raw.map(({ pts, closed }) => {
    const a = pts[0], b = pts[pts.length - 1];
    let ys = 1e9, ye = -1e9, xs = 1e9, xe = -1e9;
    for (const [x, y] of pts) { if (y < ys) ys = y; if (y > ye) ye = y; if (x < xs) xs = x; if (x > xe) xe = x; }
    const tall = ye - ys > (xe - xs) * 1.4;
    const flip = tall ? b[1] < a[1] : b[0] > a[0];
    return { pts: flip ? pts.slice().reverse() : pts, closed };
  });
  strokes.sort((p, q) => q.pts[0][0] - p.pts[0][0]);
  return strokes;
}

class Heap {
  private k: number[] = [];
  private v: number[] = [];
  get size() { return this.k.length; }
  push(key: number, val: number) {
    const { k, v } = this;
    let i = k.length;
    k.push(key); v.push(val);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= key) break;
      k[i] = k[p]; v[i] = v[p]; i = p;
    }
    k[i] = key; v[i] = val;
  }
  pop(): [number, number] {
    const { k, v } = this;
    const top: [number, number] = [k[0], v[0]];
    const lk = k.pop()!, lv = v.pop()!;
    if (k.length) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let s = i, sk = lk;
        if (l < k.length && k[l] < sk) { s = l; sk = k[l]; }
        if (r < k.length && k[r] < sk) { s = r; sk = k[r]; }
        if (s === i) break;
        k[i] = k[s]; v[i] = v[s]; i = s;
      }
      k[i] = lk; v[i] = lv;
    }
    return top;
  }
}

export const strokePath = (pts: Pt[]) => 'M' + pts.map((p) => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('L');

/** Arrow head near a stroke's start, pointing along its initial direction. */
export function startArrow(pts: Pt[], len: number): { x: number; y: number; angle: number } | null {
  if (pts.length < 2) return null;
  const [x0, y0] = pts[0];
  let i = 1;
  while (i < pts.length - 1 && Math.hypot(pts[i][0] - x0, pts[i][1] - y0) < len) i++;
  const [x1, y1] = pts[i];
  if (Math.hypot(x1 - x0, y1 - y0) < 1) return null;
  return { x: x1, y: y1, angle: Math.atan2(y1 - y0, x1 - x0) };
}

/** Point and heading at a given arc length along a polyline (for arrows and the demo pen). */
export function pointAt(pts: Pt[], at: number): { x: number; y: number; angle: number } {
  let acc = 0;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
    const seg = Math.hypot(x1 - x0, y1 - y0);
    if (acc + seg >= at && seg > 0) {
      const f = (at - acc) / seg;
      return { x: x0 + (x1 - x0) * f, y: y0 + (y1 - y0) * f, angle: Math.atan2(y1 - y0, x1 - x0) };
    }
    acc += seg;
  }
  const n = pts.length;
  const [xa, ya] = pts[Math.max(0, n - 2)], [xb, yb] = pts[n - 1];
  return { x: xb, y: yb, angle: Math.atan2(yb - ya, xb - xa) };
}
