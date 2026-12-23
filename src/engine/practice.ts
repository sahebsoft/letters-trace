// Scoring for finger tracing. Pure functions over trace coordinates (CSS px), so they can be tested off-screen.
//
// Guided mode (single letter forms with stroke-order hints): strokes must be written in order, each from its start
// and in its direction. A user stroke is matched against the current target stroke sequentially (a monotonic
// "progress" index along it), so going backwards, starting elsewhere or wandering off the line is caught and
// explained instead of silently counted. Lifting the finger mid-stroke is fine: the next touch continues from
// the progress point.
//
// Free mode (words, custom text, fonts the hints don't fit): any order and direction, but every stroke has to
// stay on the letter, and the letter has to be covered.
//
// Accuracy is how close the ink stayed to the centre line: each ink sample scores 1 within half the tolerance,
// falling to 0 at 1.25× the tolerance. The final percentage is the mean over all accepted ink, reduced a little
// for every rejected attempt.

import type { Dot, Pt, Trace } from './trace';

export type Strictness = 'easy' | 'normal' | 'strict';
export const STRICT_MULT: Record<Strictness, number> = { easy: 1.45, normal: 1, strict: 0.72 };

export type Reason = 'start' | 'direction' | 'offline' | 'short' | 'dotsLast' | 'dotsMissed';

export interface Path { pts: Pt[]; cum: number[]; len: number }

export interface Params { fs: number; tol: number; step: number }

export function params(fs: number, strict: Strictness): Params {
  return { fs, tol: Math.max(9, fs * 0.095 * STRICT_MULT[strict]), step: Math.max(1.5, fs * 0.02) };
}

export function resample(pts: Pt[], step: number): Pt[] {
  if (!pts.length) return [];
  const out: Pt[] = [pts[0]];
  let carry = 0;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
    const seg = Math.hypot(x1 - x0, y1 - y0);
    if (!seg) continue;
    let d = step - carry;
    while (d <= seg) {
      out.push([x0 + ((x1 - x0) * d) / seg, y0 + ((y1 - y0) * d) / seg]);
      d += step;
    }
    carry = seg - (d - step);
  }
  const last = pts[pts.length - 1], tail = out[out.length - 1];
  if (Math.hypot(last[0] - tail[0], last[1] - tail[1]) > step * 0.3) out.push(last);
  return out;
}

export function makePath(pts: Pt[], step: number): Path {
  const r = resample(pts, step);
  const cum = [0];
  for (let i = 1; i < r.length; i++) cum.push(cum[i - 1] + Math.hypot(r[i][0] - r[i - 1][0], r[i][1] - r[i - 1][1]));
  return { pts: r, cum, len: cum[cum.length - 1] ?? 0 };
}

const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const inkLen = (u: Pt[]) => u.reduce((a, p, i) => (i ? a + dist(p, u[i - 1]) : 0), 0);

/** 1 within half the tolerance, linear down to 0 at 1.25× tolerance. */
export const quality = (d: number, tol: number) => (d <= tol * 0.5 ? 1 : Math.max(0, 1 - (d - tol * 0.5) / (tol * 0.75)));

export type StrokeResult =
  | { ok: true; to: number; done: boolean; q: number[] }
  | { ok: false; reason: Reason; q: number[] };

/**
 * Matches one user stroke against target stroke `t`, continuing from sample index `from`.
 * Accepts when it starts at the progress point, follows the stroke forwards and stays on it.
 */
export function followStroke(t: Path, from: number, ink: Pt[], P: Params): StrokeResult {
  const { tol, step, fs } = P;
  const u = resample(ink, step);
  const n = t.pts.length;
  const startTol = Math.max(tol * 1.7, fs * 0.13);
  const endIdx = Math.max(0, n - 1 - Math.ceil((tol * 0.9) / step));
  if (!u.length) return { ok: false, reason: 'short', q: [] };

  if (dist(u[0], t.pts[from]) > startTol) {
    // Drawn from the far end towards the start: say so instead of "start at the dot".
    if (from === 0 && n > 3 && dist(u[0], t.pts[n - 1]) <= startTol && dist(u[u.length - 1], t.pts[0]) <= startTol * 1.5)
      return { ok: false, reason: 'direction', q: [] };
    return { ok: false, reason: 'start', q: [] };
  }

  const win = Math.ceil((tol * 2.5) / step) + 2;
  let idx = from, off = 0, offRun = 0, maxOffRun = 0, back = 0, considered = 0, overshoot = 0;
  const q: number[] = [];
  for (const p of u) {
    if (idx >= endIdx) {
      // Past the end: a little run-on is fine, a long one is not part of this stroke.
      overshoot += step;
      if (overshoot < fs * 0.3) continue;
    }
    let bj = idx, bd = Infinity;
    for (let j = Math.max(0, idx - 2); j <= Math.min(n - 1, idx + win); j++) {
      const d = dist(p, t.pts[j]);
      if (d < bd) { bd = d; bj = j; }
    }
    considered++;
    q.push(quality(bd, tol));
    if (bd <= tol * 1.25) {
      if (bj > idx) idx = bj;
      offRun = 0;
    } else {
      off++;
      offRun += step;
      maxOffRun = Math.max(maxOffRun, offRun);
      // Is it on the stroke, but behind the progress point? That's going the wrong way.
      for (let j = Math.max(0, from - win * 3); j < idx - 2; j++) if (dist(p, t.pts[j]) <= tol) { back++; break; }
    }
  }
  if (considered && back >= Math.max(3, considered * 0.25)) return { ok: false, reason: 'direction', q };
  if (considered && (off / considered > 0.22 || maxOffRun > Math.max(fs * 0.3, tol * 3))) return { ok: false, reason: 'offline', q };
  const advanced = t.cum[idx] - t.cum[from];
  const remaining = t.len - t.cum[from];
  if (advanced < Math.min(fs * 0.12, remaining * 0.6)) return { ok: false, reason: inkLen(ink) < fs * 0.1 ? 'short' : 'direction', q };
  return { ok: true, to: idx, done: idx >= endIdx, q };
}

/** Which not-yet-done dot a tap hits (index into dots), or -1. */
export function hitDot(dots: Dot[], done: boolean[], ink: Pt[], P: Params): number {
  const c = ink.reduce<Pt>((a, p) => [a[0] + p[0] / ink.length, a[1] + p[1] / ink.length], [0, 0]);
  let best = -1, bd = Infinity;
  dots.forEach((d, i) => {
    if (done[i]) return;
    const r = dist(c, [d.cx, d.cy]);
    if (r <= d.r + P.tol * 1.1 && r < bd) { bd = r; best = i; }
  });
  return best;
}

export const isTap = (ink: Pt[], P: Params) => {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [x, y] of ink) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  return Math.max(x1 - x0, y1 - y0) < Math.max(P.fs * 0.14, P.tol * 1.4);
};

/** Free mode: precision of one stroke against the whole letter, and which target samples it covers. */
export function freeStroke(targets: Path[], ink: Pt[], P: Params) {
  const u = resample(ink, P.step);
  const q: number[] = [];
  const covered: [number, number][] = [];
  for (const p of u) {
    let bd = Infinity;
    targets.forEach((t, si) =>
      t.pts.forEach((s, j) => {
        const d = dist(p, s);
        if (d < bd) bd = d;
        if (d <= P.tol) covered.push([si, j]);
      }),
    );
    q.push(quality(bd, P.tol));
  }
  const precision = q.length ? q.reduce((a, b) => a + b, 0) / q.length : 0;
  return { ok: precision >= 0.6, precision, q, covered };
}

export function score(q: number[], rejects: number) {
  const mean = q.length ? q.reduce((a, b) => a + b, 0) / q.length : 0;
  const acc = mean * Math.max(0.6, 1 - 0.07 * rejects);
  return { acc, stars: acc >= 0.85 ? 3 : acc >= 0.65 ? 2 : 1 };
}

/** Everything the board needs, derived from a trace. */
export function targetsOf(trace: Trace, P: Params): Path[] {
  return trace.strokes.map((s) => makePath(s.pts, P.step));
}

// From memory: nothing but the start point is shown, so the ink is judged by its shape, not by its exact place.
// Both curves are resampled evenly, the ink is moved and scaled onto the target (never rotated: a leaning letter
// is a mistake), and the two are matched in order, which makes the direction of writing count as well.

const SHAPE_N = 48;

function evenly(pts: Pt[], n: number): Pt[] {
  const len = inkLen(pts);
  if (!len) return Array.from({ length: n }, () => pts[0]);
  const out: Pt[] = [];
  let i = 1, at = 0;
  for (let k = 0; k < n; k++) {
    const want = (len * k) / (n - 1);
    while (i < pts.length - 1 && at + dist(pts[i], pts[i - 1]) < want) at += dist(pts[i], pts[i - 1]), i++;
    const seg = dist(pts[i], pts[i - 1]) || 1, f = Math.min(1, Math.max(0, (want - at) / seg));
    out.push([pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * f, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * f]);
  }
  return out;
}

const centred = (p: Pt[]): Pt[] => {
  const c = p.reduce<Pt>((a, [x, y]) => [a[0] + x / p.length, a[1] + y / p.length], [0, 0]);
  return p.map(([x, y]) => [x - c[0], y - c[1]]);
};

/** Mean distance between two equally sampled curves, letting each run a little ahead of the other. */
function curveDist(a: Pt[], b: Pt[]): { mean: number; per: number[] } {
  const n = a.length, band = Math.ceil(n * 0.15);
  const D = Array.from({ length: n }, () => new Float64Array(n).fill(Infinity));
  for (let i = 0; i < n; i++)
    for (let j = Math.max(0, i - band); j <= Math.min(n - 1, i + band); j++) {
      const prev = i || j ? Math.min(i ? D[i - 1][j] : Infinity, j ? D[i][j - 1] : Infinity, i && j ? D[i - 1][j - 1] : Infinity) : 0;
      D[i][j] = prev + dist(a[i], b[j]);
    }
  const per = new Array<number>(n).fill(Infinity);
  let i = n - 1, j = n - 1, steps = 0;
  for (;;) {
    per[i] = Math.min(per[i], dist(a[i], b[j]));
    steps++;
    if (!i && !j) break;
    const d = i && j ? D[i - 1][j - 1] : Infinity, u = i ? D[i - 1][j] : Infinity, l = j ? D[i][j - 1] : Infinity;
    if (d <= u && d <= l) i--, j--;
    else if (u <= l) i--;
    else j--;
  }
  return { mean: D[n - 1][n - 1] / steps, per };
}

const span = (p: Pt[]) => {
  const xs = p.map((q) => q[0]), ys = p.map((q) => q[1]);
  return Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
};

/** How far the ink's shape is from the target's, as a share of the target's size (0 = identical).
 *  `minSize` keeps tiny strokes (the sign inside ك) from being judged by the normal shake of a hand. */
export function shapeError(target: Pt[], ink: Pt[], minSize = 0): { err: number; per: number[]; scale: number } {
  const a = centred(evenly(target, SHAPE_N)), b = centred(evenly(ink, SHAPE_N));
  let ab = 0, bb = 0;
  for (let i = 0; i < SHAPE_N; i++) { ab += a[i][0] * b[i][0] + a[i][1] * b[i][1]; bb += b[i][0] ** 2 + b[i][1] ** 2; }
  const scale = Math.min(2, Math.max(0.55, bb ? ab / bb : 1));
  const { mean, per } = curveDist(a, b.map(([x, y]) => [x * scale, y * scale]));
  const s = Math.max(span(target), minSize) || 1;
  return { err: mean / s, per: per.map((d) => d / s), scale };
}

/** Largest shape error that still counts as the right stroke. Careful children land around 0.03, sloppy ones 0.08. */
export const SHAPE_MAX: Record<Strictness, number> = { easy: 0.11, normal: 0.09, strict: 0.07 };

/** Judges one whole stroke written from memory. It must begin near the start dot and be written in one go. */
export function memoryStroke(t: Path, ink: Pt[], fs: number, strict: Strictness): StrokeResult {
  if (inkLen(ink) < Math.max(fs * 0.08, t.len * 0.4)) return { ok: false, reason: 'short', q: [] };
  const max = SHAPE_MAX[strict];
  const near = dist(ink[0], t.pts[0]) <= fs * 0.3;
  const { err, per } = shapeError(t.pts, ink, fs * 0.35);
  if (near && err <= max) {
    // Full marks up to a third of the limit, then down to about 40% at the limit.
    const q = per.map((e) => Math.max(0, 1 - Math.max(0, e - max / 3) / (max * 1.1)));
    return { ok: true, to: t.pts.length - 1, done: true, q };
  }
  if (shapeError(t.pts, [...ink].reverse(), fs * 0.35).err <= max) return { ok: false, reason: 'direction', q: [] };
  return { ok: false, reason: near ? 'offline' : 'start', q: [] };
}
