import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { FONTS, fontFamily, type FontId } from '../engine/fonts';
import { getTrace, rowBase, startArrow, strokePath, type Pt, type Trace } from '../engine/trace';
import { LETTERS, letterForms } from '../data/letters';
import { buzz, speak } from '../lib/native';
import { useI18n } from '../lib/i18n';
import { Icon, Seg, Stars, Toggle } from '../ui';

export type FormKey = 'iso' | 'ini' | 'med' | 'fin' | 'word' | 'custom';
export interface Target { letter: number; form: FormKey; custom: string }
export type Progress = Record<string, number>;
export const progressKey = (tg: Target) => (tg.form === 'custom' ? '' : `${LETTERS[tg.letter].ch}:${tg.form}`);

interface Sample { x: number; y: number; stroke: number; tol: number }

function targetText(tg: Target) {
  const l = LETTERS[tg.letter];
  if (tg.form === 'word') return l.word;
  if (tg.form === 'custom') return tg.custom.trim() || l.word;
  return (letterForms(l).find((f) => f.key === tg.form) ?? letterForms(l)[0]).text;
}

function resample(pts: Pt[], step: number): Pt[] {
  const out: Pt[] = [pts[0]];
  let carry = 0;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
    const seg = Math.hypot(x1 - x0, y1 - y0);
    let d = step - carry;
    while (d <= seg) {
      out.push([x0 + ((x1 - x0) * d) / seg, y0 + ((y1 - y0) * d) / seg]);
      d += step;
    }
    carry = seg - (d - step);
  }
  out.push(pts[pts.length - 1]);
  return out;
}

export function PracticeScreen({ target, setTarget, progress, setProgress }: {
  target: Target;
  setTarget: (t: Target) => void;
  progress: Progress;
  setProgress: (p: Progress) => void;
}) {
  const { t, lang } = useI18n();
  const boxRef = useRef<HTMLDivElement>(null);
  const inkRef = useRef<HTMLCanvasElement>(null);
  const fxRef = useRef<HTMLCanvasElement>(null);
  const [dims, setDims] = useState({ w: 0, h: 0 });
  const [font, setFont] = useState<FontId>('naskh');
  const [trace, setTrace] = useState<Trace | null>(null);
  const [showGuide, setShowGuide] = useState(true);
  const [coverage, setCoverage] = useState(0);
  const [current, setCurrent] = useState(0);
  const [result, setResult] = useState<{ stars: number; msg: string } | null>(null);
  const [hint, setHint] = useState('');
  const strokes = useRef<Pt[][]>([]);
  // Mirrors strokes.current.length so the Undo button re-renders when a stroke is added or removed.
  const [drawn, setDrawn] = useState(0);
  const drawing = useRef<Pt[] | null>(null);
  const covered = useRef<Uint8Array>(new Uint8Array(0));
  const onOff = useRef({ on: 0, off: 0 });
  const demo = useRef(0);

  const letter = LETTERS[target.letter];
  const text = targetText(target);
  const forms = useMemo(() => letterForms(letter), [letter]);

  // Board size follows the screen; the trace is recomputed for it.
  useLayoutEffect(() => {
    const el = boxRef.current!;
    const ro = new ResizeObserver(() => {
      const w = el.clientWidth;
      const h = Math.round(Math.min(w * 0.66, window.innerHeight * 0.52, 560));
      setDims((d) => (d.w === w && d.h === h ? d : { w, h }));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const size = Math.max(30, Math.round(dims.h / 1.6));
  useEffect(() => {
    if (!dims.w) return;
    let live = true;
    getTrace(text, fontFamily(font), size, dims.w).then((tr) => live && setTrace(tr));
    return () => { live = false; };
  }, [text, font, size, dims.w]);

  const fs = trace?.fs ?? size;
  const inkW = Math.max(6, fs * 0.075);
  const samples: Sample[] = useMemo(() => {
    if (!trace) return [];
    const out: Sample[] = [];
    const tol = fs * 0.09 + inkW / 2;
    trace.strokes.forEach((st, i) => resample(st.pts, Math.max(2, fs * 0.03)).forEach(([x, y]) => out.push({ x, y, stroke: i, tol })));
    // Dots need their own tap: a tighter radius so tracing the body nearby doesn't count.
    trace.dots.forEach((d) => out.push({ x: d.cx, y: d.cy, stroke: -1, tol: d.r + fs * 0.06 }));
    return out;
  }, [trace, fs, inkW]);

  // Centre the glyph on the board; everything below works in trace coordinates shifted by `off`.
  const off = useMemo(() => {
    if (!trace) return { dx: 0, dy: 0 };
    let x0 = Infinity, x1 = -Infinity;
    for (const s of trace.strokes) for (const [x] of s.pts) { if (x < x0) x0 = x; if (x > x1) x1 = x; }
    for (const d of trace.dots) { x0 = Math.min(x0, d.cx - d.r); x1 = Math.max(x1, d.cx + d.r); }
    if (!isFinite(x0)) return { dx: 0, dy: 0 };
    return { dx: Math.round(dims.w / 2 - (x0 + x1) / 2), dy: Math.round(dims.h / 2 - 1.1 * size) };
  }, [trace, dims.w, dims.h, size]);

  const nStrokes = trace?.strokes.length ?? 0;
  const strokeCoverage = useCallback(() => {
    const tot = new Array(nStrokes).fill(0), hit = new Array(nStrokes).fill(0);
    samples.forEach((s, i) => { if (s.stroke >= 0) { tot[s.stroke]++; if (covered.current[i]) hit[s.stroke]++; } });
    return tot.map((n, i) => (n ? hit[i] / n : 1));
  }, [samples, nStrokes]);

  const paintInk = useCallback(() => {
    const c = inkRef.current;
    if (!c) return;
    const ctx = c.getContext('2d')!;
    const dpr = window.devicePixelRatio || 1;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.setTransform(dpr, 0, 0, dpr, dpr * off.dx, dpr * off.dy);
    ctx.strokeStyle = '#2f5d8a';
    ctx.lineWidth = inkW;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const s of [...strokes.current, ...(drawing.current ? [drawing.current] : [])]) {
      ctx.beginPath();
      s.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      if (s.length === 1) ctx.lineTo(s[0][0] + 0.1, s[0][1]);
      ctx.stroke();
    }
  }, [inkW, off]);

  const reset = useCallback(() => {
    strokes.current = [];
    setDrawn(0);
    drawing.current = null;
    covered.current = new Uint8Array(samples.length);
    onOff.current = { on: 0, off: 0 };
    setCoverage(0);
    setCurrent(0);
    setResult(null);
    setHint('');
    paintInk();
  }, [samples, paintInk]);

  // New target, size or font → fresh board.
  useEffect(() => { reset(); }, [reset]);

  useLayoutEffect(() => {
    const dpr = window.devicePixelRatio || 1;
    for (const c of [inkRef.current, fxRef.current]) {
      if (!c) continue;
      c.width = Math.round(dims.w * dpr);
      c.height = Math.round(dims.h * dpr);
      c.getContext('2d')!.setTransform(dpr, 0, 0, dpr, dpr * off.dx, dpr * off.dy);
    }
    paintInk();
  }, [dims, paintInk, off]);

  const addPoint = (x: number, y: number) => {
    let near = Infinity;
    samples.forEach((s, i) => {
      const d = Math.hypot(s.x - x, s.y - y);
      if (d < near) near = d;
      if (d <= s.tol) covered.current[i] = 1;
    });
    if (near <= fs * 0.17 + inkW / 2) onOff.current.on++;
    else onOff.current.off++;
  };

  const finish = () => {
    const cov = covered.current.reduce((a, b) => a + b, 0) / Math.max(1, samples.length);
    const per = strokeCoverage();
    setCoverage(cov);
    const cur = per.findIndex((v) => v < 0.85);
    setCurrent(cur < 0 ? nStrokes : cur);
    const { on, off: miss } = onOff.current;
    const acc = on / Math.max(1, on + miss);
    const dotsDone = samples.every((s, i) => s.stroke >= 0 || covered.current[i]);
    if (cov >= 0.9 && dotsDone && per.every((v) => v >= 0.7)) {
      const stars = acc >= 0.85 ? 3 : acc >= 0.7 ? 2 : 1;
      const msg = stars >= 2 ? t.great[Math.floor(Math.random() * t.great.length)] : t.good;
      setResult({ stars, msg });
      buzz('success');
      if (stars >= 2) speak(STRINGS_AR_PRAISE[Math.floor(Math.random() * STRINGS_AR_PRAISE.length)]);
      confetti(fxRef.current, dims.w, dims.h, off);
      const key = progressKey(target);
      if (key && (progress[key] ?? 0) < stars) setProgress({ ...progress, [key]: stars });
    } else if (acc < 0.5 && on + miss > 30) setHint(t.good);
    else setHint(cov > 0.3 ? t.keepGoing : '');
  };

  const pos = (e: React.PointerEvent) => {
    const r = boxRef.current!.getBoundingClientRect();
    return [e.clientX - r.left - off.dx, e.clientY - r.top - off.dy] as Pt;
  };
  const onDown = (e: React.PointerEvent) => {
    if (result || !trace) return;
    (e.target as Element).setPointerCapture(e.pointerId);
    demo.current++;
    const p = pos(e);
    drawing.current = [p];
    addPoint(...p);
    paintInk();
  };
  const onMove = (e: React.PointerEvent) => {
    if (!drawing.current) return;
    const evs = (e.nativeEvent as PointerEvent).getCoalescedEvents?.() ?? [e.nativeEvent];
    const r = boxRef.current!.getBoundingClientRect();
    for (const ev of evs) {
      const p: Pt = [ev.clientX - r.left - off.dx, ev.clientY - r.top - off.dy];
      drawing.current.push(p);
      addPoint(...p);
    }
    paintInk();
    setCoverage(covered.current.reduce((a, b) => a + b, 0) / Math.max(1, samples.length));
  };
  const onUp = () => {
    if (!drawing.current) return;
    strokes.current.push(drawing.current);
    setDrawn(strokes.current.length);
    drawing.current = null;
    finish();
  };

  const undo = () => {
    strokes.current.pop();
    setDrawn(strokes.current.length);
    covered.current = new Uint8Array(samples.length);
    onOff.current = { on: 0, off: 0 };
    for (const s of strokes.current) for (const p of s) addPoint(...p);
    setResult(null);
    paintInk();
    finish();
  };

  // "Show me": animate the strokes in order on the effects layer.
  const showMe = () => {
    if (!trace) return;
    const run = ++demo.current;
    const c = fxRef.current!, ctx = c.getContext('2d')!;
    const polys = trace.strokes.map((s) => s.pts);
    const lens = polys.map((p) => p.reduce((a, q, i) => (i ? a + Math.hypot(q[0] - p[i - 1][0], q[1] - p[i - 1][1]) : 0), 0));
    const speed = fs * 2.4; // px per second
    const t0 = performance.now();
    const frame = (now: number) => {
      if (run !== demo.current) { ctx.clearRect(-off.dx, -off.dy, dims.w, dims.h); return; }
      let budget = ((now - t0) / 1000) * speed;
      ctx.clearRect(-off.dx, -off.dy, dims.w, dims.h);
      ctx.strokeStyle = 'rgba(180, 83, 42, .75)';
      ctx.lineWidth = inkW * 0.8;
      ctx.lineCap = ctx.lineJoin = 'round';
      let tip: Pt | null = null;
      for (let k = 0; k < polys.length && budget > 0; k++) {
        const p = polys[k];
        ctx.beginPath();
        ctx.moveTo(p[0][0], p[0][1]);
        tip = p[0];
        for (let i = 1; i < p.length; i++) {
          const seg = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
          if (budget < seg) {
            const f = budget / seg;
            tip = [p[i - 1][0] + (p[i][0] - p[i - 1][0]) * f, p[i - 1][1] + (p[i][1] - p[i - 1][1]) * f];
            ctx.lineTo(tip[0], tip[1]);
            budget = 0;
            break;
          }
          budget -= seg;
          ctx.lineTo(p[i][0], p[i][1]);
          tip = p[i];
        }
        ctx.stroke();
        budget -= fs * 0.4; // short pause between strokes
      }
      if (tip) {
        ctx.fillStyle = '#b4532a';
        ctx.beginPath();
        ctx.arc(tip[0], tip[1], inkW * 0.9, 0, Math.PI * 2);
        ctx.fill();
      }
      const total = lens.reduce((a, b) => a + b, 0) + fs * 0.4 * polys.length;
      if (((now - t0) / 1000) * speed < total + fs * 0.8) requestAnimationFrame(frame);
      else setTimeout(() => run === demo.current && ctx.clearRect(-off.dx, -off.dy, dims.w, dims.h), 400);
    };
    requestAnimationFrame(frame);
  };

  const go = (d: number) => {
    const n = (target.letter + d + LETTERS.length) % LETTERS.length;
    const l = LETTERS[n];
    const form = !l.connects && (target.form === 'ini' || target.form === 'med') ? 'iso' : target.form;
    setTarget({ ...target, letter: n, form });
    speak(l.name);
    buzz();
  };

  const say = () => speak(target.form === 'word' || target.form === 'custom' ? text : letter.name);

  const base = rowBase(size);
  const W = dims.w, H = dims.h;
  const formOpts = [
    ...forms.map((f) => ({ v: f.key as FormKey, label: f.key === 'iso' ? t.formIso : f.key === 'ini' ? t.formIni : f.key === 'med' ? t.formMed : t.formFin })),
    { v: 'word' as FormKey, label: t.wholeWord },
    { v: 'custom' as FormKey, label: '✎' },
  ];
  const cur = trace?.strokes[current];
  const arrow = cur ? startArrow(cur.pts, fs * 0.18) : null;
  const best = progress[progressKey(target)] ?? 0;

  return (
    <div className="pr">
      <div className="pr-top">
        <button className="icon-btn" onClick={() => go(-1)} aria-label={t.prev}>{lang === 'ar' ? Icon.prev : Icon.next}</button>
        <div className="pr-title">
          {target.form === 'custom' ? t.custom : `${letter.name} · ${letter.en}`}
          <small>{target.form === 'word' ? `${letter.emoji} ${letter.word}` : t.practiceHint}</small>
        </div>
        <button className="icon-btn" onClick={() => go(1)} aria-label={t.next}>{lang === 'ar' ? Icon.next : Icon.prev}</button>
      </div>

      <div style={{ width: '100%', maxWidth: 560 }}>
        <Seg<FormKey> value={target.form} options={formOpts} onChange={(form) => setTarget({ ...target, form })} label={t.form} />
      </div>
      {target.form === 'custom' && (
        <input type="text" dir="rtl" className="field" placeholder={letter.word} value={target.custom}
          onChange={(e) => setTarget({ ...target, custom: e.target.value })}
          style={{ width: '100%', maxWidth: 560, border: '1px solid var(--line)', borderRadius: 10, padding: 10, fontSize: 20, fontFamily: "'Noto Naskh Arabic', serif", background: 'var(--card)' }} />
      )}

      <div ref={boxRef} className="board" style={{ height: H || 300 }}
        onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
        {trace && W > 0 && (
          <svg viewBox={`0 0 ${W} ${H}`} aria-hidden="true"><g transform={`translate(${off.dx} ${off.dy})`}>
            <line x1={-off.dx} x2={W - off.dx} y1={base - fs * 0.95} y2={base - fs * 0.95} stroke="#eee5d6" />
            <line x1={-off.dx} x2={W - off.dx} y1={base - fs * 0.45} y2={base - fs * 0.45} stroke="#efd9cb" strokeDasharray="6 7" />
            <line x1={-off.dx} x2={W - off.dx} y1={base} y2={base} stroke="#b4532a" strokeOpacity=".45" strokeWidth={1.5} />
            <line x1={-off.dx} x2={W - off.dx} y1={base + fs * 0.45} y2={base + fs * 0.45} stroke="#eee5d6" />
            {showGuide && (
              <text x={W - 4} y={base} direction="rtl" textAnchor="start" style={{ fontFamily: fontFamily(font) + ',serif', fontSize: fs }} fill="#f1ebe0">{text}</text>
            )}
            {trace.strokes.map((s, i) => (
              <path key={i} d={strokePath(s.pts)} fill="none" strokeLinecap="round" strokeLinejoin="round"
                stroke={i === current ? '#b4532a' : '#bdb2a0'} strokeWidth={i === current ? Math.max(2.5, fs * 0.03) : Math.max(2, fs * 0.022)}
                strokeDasharray={`${fs * 0.07} ${fs * 0.06}`} />
            ))}
            {trace.dots.map((d, i) => (
              <circle key={i} cx={d.cx} cy={d.cy} r={Math.max(3, d.r * 0.8)} fill="none" stroke="#bdb2a0" strokeWidth={Math.max(2, fs * 0.02)} strokeDasharray="3 3" />
            ))}
            {cur && !cur.closed && (
              <g className="start">
                <circle cx={cur.pts[0][0]} cy={cur.pts[0][1]} r={Math.max(9, fs * 0.06)} fill="#2e8b57" opacity=".18">
                  <animate attributeName="r" values={`${Math.max(9, fs * 0.06)};${Math.max(16, fs * 0.11)};${Math.max(9, fs * 0.06)}`} dur="1.4s" repeatCount="indefinite" />
                </circle>
                <circle cx={cur.pts[0][0]} cy={cur.pts[0][1]} r={Math.max(6, fs * 0.04)} fill="#2e8b57" />
                {arrow && (
                  <path d={`M0 0L${-fs * 0.08} ${-fs * 0.05}L${-fs * 0.055} 0L${-fs * 0.08} ${fs * 0.05}Z`} fill="#2e8b57"
                    transform={`translate(${arrow.x} ${arrow.y}) rotate(${(arrow.angle * 180) / Math.PI})`} />
                )}
              </g>
            )}
          </g></svg>
        )}
        <canvas ref={fxRef} />
        <canvas ref={inkRef} />
        {result && (
          <div className="celebrate" onPointerDown={(e) => e.stopPropagation()}>
            <div className="msg">{result.msg}</div>
            <Stars n={result.stars} />
            <div className="pr-row">
              <button className="btn" onClick={reset}>{t.tryAgain}</button>
              <button className="btn primary" onClick={() => go(1)}>{t.next}</button>
            </div>
          </div>
        )}
      </div>

      <div className="meter" aria-label={t.progress}><div style={{ width: `${Math.round(coverage * 100)}%` }} /></div>
      <div className="note">{hint || '\u00a0'}</div>

      <div className="pr-row">
        <button className="btn" onClick={say}>{Icon.speaker}{t.listen}</button>
        <button className="btn" onClick={showMe}>{Icon.play}{lang === 'ar' ? 'أرني' : 'Show me'}</button>
        <button className="btn" onClick={undo} disabled={!drawn}>{Icon.undo}{t.undo}</button>
        <button className="btn" onClick={reset}>{Icon.clear}{t.clear}</button>
      </div>
      <div className="pr-row" style={{ maxWidth: 560, alignItems: 'center' }}>
        <div style={{ flex: 1, minWidth: 200 }}><Toggle label={t.showGuide} checked={showGuide} onChange={setShowGuide} /></div>
        <select value={font} onChange={(e) => setFont(e.target.value as FontId)} aria-label={t.font}
          style={{ border: '1px solid var(--line)', borderRadius: 10, padding: 8, background: 'var(--card)', fontSize: 16 }}>
          {FONTS.map((f) => <option key={f.id} value={f.id}>{lang === 'ar' ? f.ar : f.en}</option>)}
        </select>
      </div>
      {best > 0 && !result && <Stars n={best} />}
    </div>
  );
}

const STRINGS_AR_PRAISE = ['أحسنت', 'ممتاز', 'رائع', 'أحسنت يا بطل'];

function confetti(c: HTMLCanvasElement | null, w: number, h: number, off: { dx: number; dy: number }) {
  if (!c) return;
  const ctx = c.getContext('2d')!;
  const colors = ['#b4532a', '#e2a53a', '#2e8b57', '#2f5d8a', '#c2185b'];
  const parts = Array.from({ length: 90 }, () => ({
    x: w / 2 - off.dx, y: h * 0.45 - off.dy, vx: (Math.random() - 0.5) * 9, vy: -Math.random() * 9 - 3,
    s: 4 + Math.random() * 5, c: colors[(Math.random() * colors.length) | 0], r: Math.random() * 6,
  }));
  const t0 = performance.now();
  const step = (now: number) => {
    ctx.clearRect(-off.dx, -off.dy, w, h);
    for (const p of parts) {
      p.vy += 0.25; p.x += p.vx; p.y += p.vy; p.r += 0.15;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillStyle = p.c; ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); ctx.restore();
    }
    if (now - t0 < 1600) requestAnimationFrame(step);
    else ctx.clearRect(-off.dx, -off.dy, w, h);
  };
  requestAnimationFrame(step);
}
