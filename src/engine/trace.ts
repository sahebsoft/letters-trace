// Turns a line of Arabic text into single-line tracing strokes.
// The text is rasterised, letter dots (nuqat) are detected as round blobs and kept as circles,
// the rest is thinned to a one-pixel skeleton (Zhang–Suen) and walked into polylines.

export type Pt = [number, number];
export interface Dot { cx: number; cy: number; r: number }
export interface Stroke { pts: Pt[]; closed: boolean }
export interface Trace {
  fs: number;        // font size actually used (shrunk to fit the width)
  strokes: Stroke[]; // ordered right-to-left, each starting at its suggested start point
  dots: Dot[];
  width: number;
  height: number;
  base: number;      // baseline y
}

export const rowHeight = (size: number) => Math.round(size * 2.1);
export const rowBase = (size: number) => Math.round(size * 1.35);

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
        const t = computeTrace(text, font, size, width);
        cache.set(k, t);
        inflight.delete(k);
        return t;
      });
    inflight.set(k, p);
  }
  return p;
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

export const polyLength = (pts: Pt[]) => {
  let l = 0;
  for (let i = 1; i < pts.length; i++) l += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return l;
};

export function computeTrace(text: string, font: string, size: number, width: number): Trace {
  const S = 2;
  const height = rowHeight(size), base = rowBase(size);
  const w = Math.max(8, Math.round(width * S)), hh = height * S;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = hh;
  const o = c.getContext('2d', { willReadFrequently: true })!;
  o.font = `${size * S}px ${font}`;
  const tw = o.measureText(text).width || 1;
  const fs = size * Math.min(1, (w - 8) / tw);
  o.font = `${fs * S}px ${font}`;
  o.direction = 'rtl';
  o.textAlign = 'right';
  o.fillStyle = '#000';
  o.fillText(text, w - 4, base * S);

  const d = o.getImageData(0, 0, w, hh).data;
  const m = new Uint8Array(w * hh);
  for (let i = 0; i < m.length; i++) m[i] = d[i * 4 + 3] > 110 ? 1 : 0;

  // 1) Letter dots: small, compact, round-ish components become circles instead of skeleton scribbles.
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

  // 2) Skeleton → polylines.
  thin(m, w, hh);
  const N = [-w, 1, w, -1, -w - 1, -w + 1, w - 1, w + 1];
  const px: number[] = [];
  for (let i = 0; i < m.length; i++) if (m[i]) px.push(i);
  const nb = (i: number) => N.reduce((s, n) => s + m[i + n], 0);
  px.sort((p, q) => (nb(p) === 1 ? 0 : 1) - (nb(q) === 1 ? 0 : 1)); // start walks at line ends
  const seen = new Uint8Array(m.length);
  let raw: { pts: Pt[]; closed: boolean }[] = [];
  for (const s of px) {
    if (seen[s]) continue;
    const pts: Pt[] = [];
    let i = s, prev = -1, closed = false;
    while (i >= 0) {
      seen[i] = 1;
      pts.push([(i % w) / S, ((i / w) | 0) / S]);
      let nx = -1;
      for (const n of N) { const j = i + n; if (m[j] && !seen[j]) { nx = j; break; } }
      if (nx < 0 && prev >= 0)
        for (const n of N) {
          const j = i + n;
          if (m[j] && j !== prev && seen[j] && pts.length > 3) {
            pts.push([(j % w) / S, ((j / w) | 0) / S]);
            if (j === s) closed = true;
            break;
          }
        }
      prev = i;
      i = nx;
    }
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
    raw.push({ pts: ds, closed });
  }

  // 3) Drop tiny spurs that thinning leaves at stroke corners (keep at least the longest piece).
  const minLen = fs * 0.07;
  const longest = Math.max(0, ...raw.map((r) => polyLength(r.pts)));
  raw = raw.filter((r) => polyLength(r.pts) >= minLen || polyLength(r.pts) === longest);

  // 4) Suggested direction: tall strokes start at the top, others at their right end (Arabic is written RTL).
  const strokes: Stroke[] = raw.map(({ pts, closed }) => {
    const a = pts[0], b = pts[pts.length - 1];
    let ys = 1e9, ye = -1e9, xs = 1e9, xe = -1e9;
    for (const [x, y] of pts) { if (y < ys) ys = y; if (y > ye) ye = y; if (x < xs) xs = x; if (x > xe) xe = x; }
    const tall = ye - ys > (xe - xs) * 1.4;
    const flip = tall ? b[1] < a[1] : b[0] > a[0];
    return { pts: flip ? pts.slice().reverse() : pts, closed };
  });
  strokes.sort((p, q) => q.pts[0][0] - p.pts[0][0]);

  return { fs, strokes, dots, width, height, base };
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
