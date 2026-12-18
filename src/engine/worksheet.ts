import type { FontId } from './fonts';
import { fontFamily } from './fonts';
import { cachedTrace, polyLength, rowBase, rowHeight, startArrow, type Pt, type Trace } from './trace';

export type Guides = 'four' | 'base' | 'none';
export type Paper = 'a4' | 'letter';

export interface Sheet {
  id: string;
  name: string;
  updated: number;
  text: string;      // one worksheet line per text line
  font: FontId;
  size: number;
  dash: number;
  gap: number;
  thick: number;
  ink: string;
  guides: Guides;
  model: boolean;    // solid example before the trace rows
  reps: number;      // trace rows per line
  fade: boolean;     // each trace row a little lighter
  blanks: number;    // empty practice rows after the trace rows
  starts: boolean;   // start dot + direction arrow on the first trace row
  outline: boolean;  // hollow double-line letters instead of single-line strokes
  paper: Paper;
  title: string;
  nameLine: boolean;
  footer: boolean;
}

export const INKS = ['#3b362e', '#2f5d8a', '#b4532a', '#3f7d4e', '#7a4a9a'];

export const newSheet = (over: Partial<Sheet> = {}): Sheet => ({
  id: Math.random().toString(36).slice(2, 10),
  name: '',
  updated: Date.now(),
  text: 'ا ب ت ث ج\nسَلام\nبِسْمِ اللهِ',
  font: 'naskh',
  size: 84,
  dash: 7,
  gap: 5,
  thick: 1.4,
  ink: INKS[0],
  guides: 'four',
  model: true,
  reps: 2,
  fade: true,
  blanks: 1,
  starts: true,
  outline: false,
  paper: 'a4',
  title: 'تَتَبَّعْ واكْتُبْ',
  nameLine: true,
  footer: true,
  ...over,
});

export const PAPER: Record<Paper, { w: number; h: number; pt: [number, number] }> = {
  a4: { w: 794, h: 1123, pt: [595.28, 841.89] },
  letter: { w: 816, h: 1056, pt: [612, 792] },
};
export const MARGIN_X = 48;
const MARGIN_Y = 52;
const ROW_GAP = 6;

export const sheetLines = (s: Sheet) => s.text.split('\n').map((t) => t.trim()).filter(Boolean);
export const contentWidth = (s: Sheet) => PAPER[s.paper].w - 2 * MARGIN_X;

interface Paint { stroke?: string; fill?: string; w?: number; dash?: number[]; opacity?: number }
export type Prim =
  | ({ t: 'line'; x1: number; y1: number; x2: number; y2: number } & Paint)
  | ({ t: 'text'; x: number; y: number; text: string; font: string; size: number; weight?: number; align: 'right' | 'left' | 'center' } & Paint)
  | ({ t: 'path'; pts: Pt[]; trace?: boolean } & Paint)
  | ({ t: 'circle'; cx: number; cy: number; r: number } & Paint)
  | { t: 'arrow'; x: number; y: number; angle: number; size: number; fill: string }
  | { t: 'g'; dx: number; dy: number; kids: Prim[] };

export interface Page { w: number; h: number; prims: Prim[] }

const C = { ink: '#1d1b17', soft: '#4a453c', faint: '#e3d9c6', mid: '#e9c9b6', accent: '#b4532a', start: '#2e8b57' };

function guideLines(s: Sheet, W: number, base: number, fs: number): Prim[] {
  if (s.guides === 'none') return [];
  const out: Prim[] = [];
  if (s.guides === 'four') {
    out.push({ t: 'line', x1: 0, x2: W, y1: base - fs * 0.95, y2: base - fs * 0.95, stroke: C.faint, w: 1 });
    out.push({ t: 'line', x1: 0, x2: W, y1: base - fs * 0.45, y2: base - fs * 0.45, stroke: C.mid, w: 1, dash: [4, 5] });
  }
  out.push({ t: 'line', x1: 0, x2: W, y1: base, y2: base, stroke: C.accent, w: 1.2, opacity: 0.55 });
  out.push({ t: 'line', x1: 0, x2: W, y1: base + fs * 0.45, y2: base + fs * 0.45, stroke: C.faint, w: 1 });
  return out;
}

function traceRow(s: Sheet, line: string, tr: Trace | undefined, opacity: number, marks: boolean): Prim[] {
  const W = contentWidth(s), base = rowBase(s.size), fs = tr ? tr.fs : s.size;
  const out = guideLines(s, W, base, fs);
  const paint = { stroke: s.ink, w: s.thick, dash: [s.dash, s.gap], opacity };
  if (s.outline) {
    out.push({ t: 'text', x: W - 2, y: base, text: line, font: fontFamily(s.font), size: fs, align: 'right', ...paint, w: s.thick * 0.8 });
    return out;
  }
  if (!tr) return out;
  for (const st of tr.strokes) out.push({ t: 'path', pts: st.pts, trace: true, ...paint });
  for (const d of tr.dots) {
    const r = Math.max(1.5, d.r - s.thick / 2);
    out.push({ t: 'circle', cx: d.cx, cy: d.cy, r, ...paint, dash: [+((Math.PI * r) / 4).toFixed(2), +((Math.PI * r) / 4).toFixed(2)] });
  }
  if (marks) {
    const sz = Math.max(5, fs * 0.09);
    for (const st of tr.strokes) {
      // Only mark real strokes; short skeleton pieces at joins would just add clutter.
      if (st.closed || polyLength(st.pts) < fs * 0.3) continue;
      const [x, y] = st.pts[0];
      out.push({ t: 'circle', cx: x, cy: y, r: Math.max(2.6, s.thick * 1.7), fill: C.start });
      const a = startArrow(st.pts, fs * 0.16);
      if (a) out.push({ t: 'arrow', x: a.x, y: a.y, angle: a.angle, size: sz, fill: C.start });
    }
  }
  return out;
}

/** Lays the sheet out into pages. Lines whose trace isn't computed yet render without strokes. */
export function layout(s: Sheet, lines = sheetLines(s)): Page[] {
  const { w: PW, h: PH } = PAPER[s.paper];
  const W = contentWidth(s), h = rowHeight(s.size), base = rowBase(s.size);
  const font = fontFamily(s.font);
  const pages: Page[] = [];
  let page!: Page, y = 0;
  const bottom = PH - MARGIN_Y - (s.footer ? 22 : 0);
  const newPage = () => {
    page = { w: PW, h: PH, prims: [] };
    pages.push(page);
    y = MARGIN_Y;
    if (pages.length === 1 && (s.title || s.nameLine)) {
      const hy = y + 22;
      if (s.title) page.prims.push({ t: 'text', x: PW - MARGIN_X, y: hy, text: s.title, font: "'IBM Plex Sans Arabic'", size: 21, weight: 600, align: 'right', fill: C.ink });
      if (s.nameLine) page.prims.push({ t: 'text', x: MARGIN_X, y: hy, text: 'الاسم: ______________   التاريخ: __________', font: "'IBM Plex Sans Arabic'", size: 14, align: 'left', fill: C.soft });
      page.prims.push({ t: 'line', x1: MARGIN_X, x2: PW - MARGIN_X, y1: hy + 12, y2: hy + 12, stroke: C.ink, w: 1.5 });
      y = hy + 30;
    }
  };
  newPage();
  for (const line of lines) {
    const tr = cachedTrace(line, font, s.size, W);
    const fs = tr ? tr.fs : s.size;
    const rows: Prim[][] = [];
    if (s.model) {
      const r = guideLines(s, W, base, fs);
      r.push({ t: 'text', x: W - 2, y: base, text: line, font, size: fs, align: 'right', fill: C.ink });
      rows.push(r);
    }
    for (let i = 0; i < s.reps; i++) {
      const op = s.fade && s.reps > 1 ? 1 - (i * 0.55) / (s.reps - 1) : 1;
      rows.push(traceRow(s, line, tr, +op.toFixed(2), s.starts && i === 0));
    }
    for (let i = 0; i < s.blanks; i++) rows.push(guideLines(s, W, base, fs));
    // Keep a line's rows together when they fit on one page.
    const groupH = rows.length * (h + ROW_GAP);
    if (y + groupH > bottom && y > MARGIN_Y + 40 && groupH <= bottom - MARGIN_Y) newPage();
    for (const r of rows) {
      if (y + h > bottom) newPage();
      page.prims.push({ t: 'g', dx: MARGIN_X, dy: y, kids: r });
      y += h + ROW_GAP;
    }
  }
  if (s.footer)
    pages.forEach((p, i) =>
      p.prims.push({ t: 'text', x: PW / 2, y: PH - MARGIN_Y + 6, text: `${i + 1} / ${pages.length}`, font: "'IBM Plex Sans Arabic'", size: 11, align: 'center', fill: '#9a9183' }),
    );
  return pages;
}
