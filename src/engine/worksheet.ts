import type { FontId } from './fonts';
import { fontFamily } from './fonts';
import { cachedTrace, polyLength, rowBase, startArrow, type Pt, type Trace } from './trace';

// A worksheet has deliberately few settings: every combination must still print a sheet a child can trace.
// Line weights, dash lengths and spacing follow from the letter size instead of being user settings.

export type Guides = 'four' | 'base';
export type Paper = 'a4' | 'letter';
export type SizeKey = 's' | 'm' | 'l';

export interface Sheet {
  id: string;
  name: string;
  updated: number;
  text: string;      // the user's text; long lines wrap onto more rows
  font: FontId;      // one of SHEET_FONTS
  size: SizeKey;
  reps: number;      // trace rows per line, 1–4 (the first is the darkest; each one after fades a little)
  blanks: number;    // empty practice rows per line, 0–2
  starts: boolean;   // start dot + direction arrow on the first trace row
  ink: string;       // one of INKS
  guides: Guides;
  paper: Paper;
  title: string;
  nameLine: boolean;
}

/** Fonts whose letters trace cleanly (the others draw letters too differently for the stroke data). */
export const SHEET_FONTS: FontId[] = ['naskh', 'amiri', 'plex'];
export const INKS = ['#3b362e', '#2f5d8a', '#b4532a'];
export const SIZES: Record<SizeKey, number> = { s: 56, m: 74, l: 100 };
export const LIMITS = { reps: [1, 4], blanks: [0, 2], rows: 60, chars: 800 } as const;

export const newSheet = (over: Partial<Sheet> = {}): Sheet => ({
  id: Math.random().toString(36).slice(2, 10),
  name: '',
  updated: Date.now(),
  text: 'ا ب ت ث ج\nسَلام\nبِسْمِ اللهِ',
  font: 'naskh',
  size: 'm',
  reps: 2,
  blanks: 1,
  starts: true,
  ink: INKS[0],
  guides: 'four',
  paper: 'a4',
  title: 'تَتَبَّعْ واكْتُبْ',
  nameLine: true,
  ...over,
});

const clamp = (v: unknown, [lo, hi]: readonly [number, number], dflt: number) =>
  typeof v === 'number' && isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : dflt;

/** Turns anything stored (older versions had free sliders and more options) into a valid sheet. */
export function normalizeSheet(raw: unknown): Sheet {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const d = newSheet();
  const oldSize = typeof r.size === 'number' ? r.size : null;
  const size: SizeKey = r.size === 's' || r.size === 'm' || r.size === 'l' ? r.size
    : oldSize === null ? d.size : oldSize < 68 ? 's' : oldSize < 92 ? 'm' : 'l';
  return {
    id: typeof r.id === 'string' && r.id ? r.id : d.id,
    name: typeof r.name === 'string' ? r.name : '',
    updated: typeof r.updated === 'number' ? r.updated : d.updated,
    text: typeof r.text === 'string' ? r.text.slice(0, LIMITS.chars) : d.text,
    font: SHEET_FONTS.includes(r.font as FontId) ? (r.font as FontId) : d.font,
    size,
    reps: clamp(r.reps, LIMITS.reps, d.reps),
    blanks: clamp(r.blanks, LIMITS.blanks, d.blanks),
    starts: typeof r.starts === 'boolean' ? r.starts : d.starts,
    ink: INKS.includes(r.ink as string) ? (r.ink as string) : d.ink,
    guides: r.guides === 'base' || r.guides === 'none' ? 'base' : 'four',
    paper: r.paper === 'letter' ? 'letter' : 'a4',
    title: typeof r.title === 'string' ? r.title.slice(0, 80) : d.title,
    nameLine: typeof r.nameLine === 'boolean' ? r.nameLine : d.nameLine,
  };
}

export const PAPER: Record<Paper, { w: number; h: number; pt: [number, number] }> = {
  a4: { w: 794, h: 1123, pt: [595.28, 841.89] },
  letter: { w: 816, h: 1056, pt: [612, 792] },
};
export const MARGIN_X = 48;
const MARGIN_Y = 48;
const FOOTER = 24;

export const contentWidth = (s: Sheet) => PAPER[s.paper].w - 2 * MARGIN_X;
export const sheetSize = (s: Sheet) => SIZES[s.size] ?? SIZES.m;

/**
 * The rows the sheet will trace: each text line, wrapped at word boundaries so that no row has to be
 * shrunk below the chosen size. Needs the font loaded for exact measuring (the caller awaits it).
 * Returns at most LIMITS.rows rows; `cut` says whether text was left out.
 */
export function sheetLines(s: Sheet): { lines: string[]; cut: boolean } {
  const W = contentWidth(s) - 8, size = sheetSize(s);
  const o = document.createElement('canvas').getContext('2d')!;
  o.font = `${size}px ${fontFamily(s.font)}`;
  const fits = (t: string) => o.measureText(t).width <= W;
  const out: string[] = [];
  for (const raw of s.text.split('\n')) {
    const line = raw.replace(/\s+/g, ' ').trim();
    if (!line) continue;
    if (fits(line)) { out.push(line); continue; }
    let cur = '';
    for (const word of line.split(' ')) {
      const next = cur ? `${cur} ${word}` : word;
      if (!cur || fits(next)) cur = next;
      else { out.push(cur); cur = word; }
    }
    if (cur) out.push(cur); // a single over-long word still gets its own (shrunk) row
  }
  return { lines: out.slice(0, LIMITS.rows), cut: out.length > LIMITS.rows };
}

interface Paint { stroke?: string; fill?: string; w?: number; dash?: number[]; opacity?: number }
export type Prim =
  | ({ t: 'line'; x1: number; y1: number; x2: number; y2: number } & Paint)
  | ({ t: 'text'; x: number; y: number; text: string; font: string; size: number; weight?: number; align: 'right' | 'left' | 'center'; ltr?: boolean } & Paint)
  | ({ t: 'path'; pts: Pt[]; trace?: boolean } & Paint)
  | ({ t: 'circle'; cx: number; cy: number; r: number } & Paint)
  | { t: 'arrow'; x: number; y: number; angle: number; size: number; fill: string }
  | { t: 'g'; dx: number; dy: number; kids: Prim[] };

export interface Page { w: number; h: number; prims: Prim[] }

const C = { ink: '#1d1b17', soft: '#4a453c', faint: '#e3d9c6', mid: '#e9c9b6', accent: '#b4532a', start: '#2e8b57', ghost: '#000' };

/** Vertical extent of a row's content relative to its baseline: harakat above tall letters, tails below. */
const TOP = 1.15, BOTTOM = 0.55;

function guideLines(s: Sheet, W: number, base: number, fs: number): Prim[] {
  const out: Prim[] = [];
  if (s.guides === 'four') {
    out.push({ t: 'line', x1: 0, x2: W, y1: base - fs * 0.95, y2: base - fs * 0.95, stroke: C.faint, w: 1 });
    out.push({ t: 'line', x1: 0, x2: W, y1: base - fs * 0.45, y2: base - fs * 0.45, stroke: C.mid, w: 1, dash: [4, 5] });
    out.push({ t: 'line', x1: 0, x2: W, y1: base + fs * 0.45, y2: base + fs * 0.45, stroke: C.faint, w: 1 });
  }
  out.push({ t: 'line', x1: 0, x2: W, y1: base, y2: base, stroke: C.accent, w: 1.2, opacity: 0.6 });
  return out;
}

function traceRow(s: Sheet, line: string, tr: Trace | undefined, k: number, marks: boolean): Prim[] {
  const W = contentWidth(s), size = sheetSize(s), base = rowBase(size), fs = tr ? tr.fs : size;
  const out = guideLines(s, W, base, fs);
  // Rows fade from the first to the last, so the child relies less and less on the guide.
  const fade = s.reps > 1 ? k / (s.reps - 1) : 0;
  // A faint copy of the letters shows their shape; the dashed centre line shows where the pen goes.
  out.push({ t: 'text', x: W - 2, y: base, text: line, font: fontFamily(s.font), size: fs, align: 'right', fill: C.ghost, opacity: +(0.2 - 0.1 * fade).toFixed(3) });
  if (!tr) return out;
  const w = Math.max(1.6, fs * 0.026);
  const paint = { stroke: s.ink, w, dash: [+(fs * 0.075).toFixed(2), +(fs * 0.06).toFixed(2)], opacity: +(1 - 0.5 * fade).toFixed(2) };
  for (const st of tr.strokes) out.push({ t: 'path', pts: st.pts, trace: true, ...paint });
  for (const d of tr.dots) {
    const r = Math.max(2, d.r * 0.75);
    out.push({ t: 'circle', cx: d.cx, cy: d.cy, r, ...paint, w: w * 0.8, dash: [+((Math.PI * r) / 3).toFixed(2), +((Math.PI * r) / 6).toFixed(2)] });
  }
  if (marks) {
    const sz = Math.max(5, fs * 0.085);
    for (const st of tr.strokes) {
      // Only mark real strokes; short pieces would just add clutter.
      if (st.closed || polyLength(st.pts) < fs * (tr.guided ? 0.15 : 0.3)) continue;
      const [x, y] = st.pts[0];
      out.push({ t: 'circle', cx: x, cy: y, r: Math.max(2.8, w * 1.5), fill: C.start });
      const a = startArrow(st.pts, fs * 0.16);
      if (a) out.push({ t: 'arrow', x: a.x, y: a.y, angle: a.angle, size: sz, fill: C.start });
    }
  }
  return out;
}

/** Lays the sheet out into pages. Rows whose trace isn't computed yet show the letters without strokes. */
export function layout(s: Sheet, lines: string[]): Page[] {
  const { w: PW, h: PH } = PAPER[s.paper];
  const size = sheetSize(s), W = contentWidth(s), base = rowBase(size);
  const font = fontFamily(s.font);
  const pitch = Math.round(size * (TOP + BOTTOM)) + 6;
  const lift = base - size * TOP; // rows are drawn in trace coordinates; this moves their top to the row top
  const pages: Page[] = [];
  let page!: Page, y = 0;
  const bottom = PH - MARGIN_Y - FOOTER;
  const newPage = () => {
    page = { w: PW, h: PH, prims: [] };
    pages.push(page);
    y = MARGIN_Y;
    if (pages.length === 1 && (s.title.trim() || s.nameLine)) {
      const hy = y + 20;
      if (s.title.trim()) page.prims.push({ t: 'text', x: PW - MARGIN_X, y: hy, text: s.title.trim(), font: "'IBM Plex Sans Arabic'", size: 22, weight: 600, align: 'right', fill: C.ink });
      if (s.nameLine) page.prims.push({ t: 'text', x: MARGIN_X, y: hy, text: 'الاسم: ______________   التاريخ: __________', font: "'IBM Plex Sans Arabic'", size: 14, align: 'left', fill: C.soft });
      page.prims.push({ t: 'line', x1: MARGIN_X, x2: PW - MARGIN_X, y1: hy + 12, y2: hy + 12, stroke: C.ink, w: 1.5 });
      y = hy + 24;
    }
  };
  newPage();
  for (const line of lines) {
    const tr = cachedTrace(line, font, size, W);
    const fs = tr ? tr.fs : size;
    const rows: Prim[][] = [];
    const model = guideLines(s, W, base, fs);
    model.push({ t: 'text', x: W - 2, y: base, text: line, font, size: fs, align: 'right', fill: C.ink });
    rows.push(model);
    for (let k = 0; k < s.reps; k++) rows.push(traceRow(s, line, tr, k, s.starts && k === 0));
    for (let k = 0; k < s.blanks; k++) rows.push(guideLines(s, W, base, fs));
    // Start a line on a new page only when fewer than two of its rows (the example and a trace row) still fit.
    if (y + 2 * pitch > bottom) newPage();
    for (const r of rows) {
      if (y + pitch > bottom) newPage();
      page.prims.push({ t: 'g', dx: MARGIN_X, dy: y - lift, kids: r });
      y += pitch;
    }
    y += 8; // a little air between lines
  }
  pages.forEach((p, i) =>
    p.prims.push({ t: 'text', x: PW / 2, y: PH - MARGIN_Y + 10, text: `${i + 1} / ${pages.length}`, font: "'IBM Plex Sans Arabic'", size: 11, align: 'center', fill: '#9a9183', ltr: true }),
  );
  return pages;
}
