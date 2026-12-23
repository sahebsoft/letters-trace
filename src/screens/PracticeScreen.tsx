import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { FONTS, fontFamily, type FontId } from '../engine/fonts';
import { getTrace, pointAt, strokePath, type Pt, type Trace } from '../engine/trace';
import {
  followStroke, freeStroke, hitDot, isTap, memoryStroke, params, quality, score, targetsOf,
  type Path, type Reason, type Strictness,
} from '../engine/practice';
import { LETTERS, letterForms } from '../data/letters';
import { SHEET_FONTS } from '../engine/worksheet';
import { lessonSteps, nextTarget, progressKey, stepKey, type FormKey, type Progress, type Target } from '../engine/lesson';
import { buzz, canSpeakArabic, speak, store } from '../lib/native';
import { play, setSound, soundOn } from '../lib/sound';
import { useI18n } from '../lib/i18n';
import { Icon, Modal, Seg, Stars, Toggle } from '../ui';

// Letters are traced at one size and scaled up to fill the board: sharp at any size, and equally fast on every phone.
const TRACE_SIZE = 160, TRACE_WIDTH = 2400;

/** The trace scaled so the writing fills a w × h board. */
function fitTrace(tr: Trace, w: number, h: number): Trace {
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  const add = (x: number, y: number, r: number) => { x0 = Math.min(x0, x - r); x1 = Math.max(x1, x + r); y0 = Math.min(y0, y - r); y1 = Math.max(y1, y + r); };
  for (const s of tr.strokes) for (const [x, y] of s.pts) add(x, y, 0);
  for (const d of tr.dots) add(d.cx, d.cy, d.r);
  if (!isFinite(x0)) return tr;
  const k = Math.min((w * 0.78) / Math.max(1, x1 - x0), (h * 0.72) / Math.max(1, y1 - y0), (h * 1.15) / tr.fs);
  return {
    ...tr,
    fs: tr.fs * k, width: tr.width * k, height: tr.height * k, base: tr.base * k,
    strokes: tr.strokes.map((s) => ({ ...s, pts: s.pts.map(([x, y]) => [x * k, y * k] as Pt) })),
    dots: tr.dots.map((d) => ({ cx: d.cx * k, cy: d.cy * k, r: d.r * k })),
  };
}

function targetText(tg: Target) {
  const l = LETTERS[tg.letter];
  if (tg.form === 'word') return l.word;
  if (tg.form === 'custom') return tg.custom.trim() || l.word;
  return (letterForms(l).find((f) => f.key === tg.form) ?? letterForms(l)[0]).text;
}

/** Where the child is: guided mode walks the strokes in order, free mode only tracks coverage. */
interface Game {
  cur: number;        // guided: index of the stroke being written (= number of strokes once the body is done)
  prog: number;       // guided: sample index reached on the current stroke
  dots: boolean[];
  coverage: number;   // free: share of the letter traced
  moves: number;      // accepted strokes and taps (enables Undo)
  rejects: number;
  fails: number;      // failed attempts in a row on the current stroke
  msg: string;
  bad: boolean;
}
const fresh = (dots: number): Game => ({ cur: 0, prog: 0, dots: new Array(dots).fill(false), coverage: 0, moves: 0, rejects: 0, fails: 0, msg: '', bad: false });

interface Snap { g: Game; ink: number; q: number; cov: Uint8Array[] }

const INK = '#2f5d8a', GOOD = '#2e8b57', BAD = '#d43b2f', ACCENT = '#b4532a';

export function PracticeScreen({ target, setTarget, progress, onDone, toast }: {
  target: Target;
  setTarget: (t: Target) => void;
  progress: Progress;
  onDone: (key: string, stars: number) => void;
  toast: (m: string) => void;
}) {
  const { t, lang } = useI18n();
  const boxRef = useRef<HTMLDivElement>(null);
  const inkRef = useRef<HTMLCanvasElement>(null);
  const fxRef = useRef<HTMLCanvasElement>(null);
  const [dims, setDims] = useState({ w: 0, h: 0 });
  const [font, setFontState] = useState<FontId>('naskh');
  const [strict, setStrict] = useState<Strictness>('normal');
  const [raw, setRaw] = useState<{ text: string; trace: Trace } | null>(null);
  const [settings, setSettings] = useState(false);
  const [sound, setSoundState] = useState(soundOn);
  const [showGuide, setGuideState] = useState(true);
  const [game, setGame] = useState<Game>(fresh(0));
  const [result, setResult] = useState<{ stars: number; acc: number; msg: string } | null>(null);
  const ink = useRef<Pt[][]>([]);
  const q = useRef<number[]>([]);
  const cov = useRef<Uint8Array[]>([]);
  const hist = useRef<Snap[]>([]);
  const drawing = useRef<Pt[] | null>(null);
  const flash = useRef<{ pts: Pt[]; t0: number } | null>(null);
  const demo = useRef(0);

  const letter = LETTERS[target.letter];
  const text = targetText(target);
  const forms = useMemo(() => letterForms(letter), [letter]);

  useEffect(() => {
    store.get<Strictness>('strictness', 'normal').then(setStrict);
    store.get<FontId>('practiceFont', 'naskh').then((f) => setFontState(PRACTICE_FONTS.includes(f) ? f : 'naskh'));
    store.get<boolean>('practiceGuide', true).then(setGuideState);
  }, []);
  const changeStrict = (s: Strictness) => { setStrict(s); store.set('strictness', s); };
  const setFont = (f: FontId) => { setFontState(f); store.set('practiceFont', f); };
  const setShowGuide = (v: boolean) => { setGuideState(v); store.set('practiceGuide', v); };

  // Board size follows the screen; the trace is recomputed for it.
  useLayoutEffect(() => {
    const el = boxRef.current!;
    const ro = new ResizeObserver(() => {
      const w = el.clientWidth;
      const h = Math.round(Math.max(190, Math.min(w * 0.94, (el.closest('main')?.clientHeight ?? window.innerHeight) - 328, 560)));
      setDims((d) => (d.w === w && d.h === h ? d : { w, h }));
    });
    ro.observe(el);
    const main = el.closest('main');
    if (main) ro.observe(main);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    let live = true;
    getTrace(text, fontFamily(font), TRACE_SIZE, TRACE_WIDTH).then((tr) => live && setRaw({ text, trace: tr }));
    return () => { live = false; };
  }, [text, font]);
  // While a new letter is being traced the old one must not be shown under the new title.
  const trace = useMemo(() => (raw && raw.text === text && dims.w ? fitTrace(raw.trace, dims.w, dims.h) : null), [raw, text, dims]);

  const fs = trace?.fs ?? 100;
  const P = useMemo(() => params(fs, strict), [fs, strict]);
  const targets: Path[] = useMemo(() => (trace ? targetsOf(trace, P) : []), [trace, P]);
  const guided = !!trace?.guided;
  const memory = !!target.memory && guided;
  const n = targets.length;
  const inkW = Math.min(24, Math.max(6, fs * 0.07));
  const startR = Math.min(20, Math.max(11, fs * 0.07));
  const totalLen = useMemo(() => targets.reduce((a, p) => a + p.len, 0), [targets]);

  // Centre the glyph on the board; everything below works in trace coordinates shifted by `off`.
  const off = useMemo(() => {
    if (!trace) return { dx: 0, dy: 0 };
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const s of trace.strokes) for (const [x, y] of s.pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    for (const d of trace.dots) { x0 = Math.min(x0, d.cx - d.r); x1 = Math.max(x1, d.cx + d.r); y0 = Math.min(y0, d.cy - d.r); y1 = Math.max(y1, d.cy + d.r); }
    if (!isFinite(x0)) return { dx: 0, dy: 0 };
    return { dx: Math.round(dims.w / 2 - (x0 + x1) / 2), dy: Math.round(dims.h / 2 - (y0 + y1) / 2) };
  }, [trace, dims.w, dims.h]);

  const paintInk = useCallback(() => {
    const c = inkRef.current;
    if (!c) return;
    const ctx = c.getContext('2d')!;
    const dpr = window.devicePixelRatio || 1;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.setTransform(dpr, 0, 0, dpr, dpr * off.dx, dpr * off.dy);
    ctx.lineWidth = inkW;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const line = (s: Pt[]) => {
      ctx.beginPath();
      s.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      if (s.length === 1) ctx.lineTo(s[0][0] + 0.1, s[0][1]);
      ctx.stroke();
    };
    ctx.strokeStyle = INK;
    for (const s of ink.current) line(s);
    if (drawing.current) line(drawing.current);
    // A rejected stroke flashes red and fades away.
    const f = flash.current;
    if (f) {
      const a = 1 - (performance.now() - f.t0) / 700;
      if (a > 0) {
        ctx.globalAlpha = a;
        ctx.strokeStyle = BAD;
        line(f.pts);
        ctx.globalAlpha = 1;
        requestAnimationFrame(() => paintRef.current());
      } else flash.current = null;
    }
  }, [inkW, off]);
  const paintRef = useRef(paintInk);
  useEffect(() => { paintRef.current = paintInk; }, [paintInk]);

  const reset = useCallback(() => {
    demo.current++;
    ink.current = [];
    q.current = [];
    hist.current = [];
    cov.current = targets.map((p) => new Uint8Array(p.pts.length));
    drawing.current = null;
    flash.current = null;
    setGame(fresh(trace?.dots.length ?? 0));
    setResult(null);
    paintInk();
  }, [targets, trace, paintInk]);

  // New target, size, font, mode or strictness → fresh board.
  useEffect(() => { reset(); }, [reset, memory]);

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

  // "Show me": animate strokes [from, to) on the effects layer, with a pen dot at the tip.
  const showMe = useCallback((from = 0, to = n) => {
    if (!trace) return;
    const run = ++demo.current;
    const c = fxRef.current!, ctx = c.getContext('2d')!;
    const polys = trace.strokes.slice(from, to).map((s) => s.pts);
    const lens = polys.map((p) => p.reduce((a, pt, i) => (i ? a + Math.hypot(pt[0] - p[i - 1][0], pt[1] - p[i - 1][1]) : 0), 0));
    const speed = fs * 1.6; // px per second: slow enough to follow
    const pause = fs * 0.5;
    const clear = () => ctx.clearRect(-off.dx, -off.dy, dims.w, dims.h);
    const t0 = performance.now();
    const frame = (now: number) => {
      if (run !== demo.current) { clear(); return; }
      let budget = ((now - t0) / 1000) * speed;
      clear();
      ctx.strokeStyle = 'rgba(180, 83, 42, .8)';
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
        budget -= pause;
      }
      if (tip) {
        ctx.fillStyle = ACCENT;
        ctx.beginPath();
        ctx.arc(tip[0], tip[1], inkW * 0.9, 0, Math.PI * 2);
        ctx.fill();
      }
      const total = lens.reduce((a, b) => a + b, 0) + pause * polys.length;
      if (((now - t0) / 1000) * speed < total + fs * 0.6) requestAnimationFrame(frame);
      else setTimeout(() => run === demo.current && clear(), 500);
    };
    requestAnimationFrame(frame);
  }, [trace, n, fs, inkW, off, dims]);

  // A step that hasn't been done yet starts by showing how it's written; touching the board stops it.
  const key = progressKey({ ...target, memory: !!target.memory && (!trace || guided) });
  const isNew = !!key && !progress[key] && !memory && guided;
  const showRef = useRef(showMe);
  useEffect(() => { showRef.current = showMe; }, [showMe]);
  useEffect(() => {
    if (!isNew || !trace) return;
    const id = setTimeout(() => { if (!ink.current.length && !drawing.current) showRef.current(); }, 600);
    return () => clearTimeout(id);
  }, [isNew, trace]);

  const reasonText = (r: Reason) => (memory ? {
    start: t.rStartMem, direction: t.rDirectionMem, offline: t.rShapeMem, short: t.rShortMem, dotsLast: t.rDotsLast, dotsMissed: t.memoryDots,
  } : {
    start: t.rStart, direction: t.rDirection, offline: t.rOffline, short: t.rShort, dotsLast: t.rDotsLast, dotsMissed: t.rDotsMissed,
  })[r];

  const complete = (g: Game) => {
    const { acc, stars } = score(q.current, g.rejects);
    const msg = stars >= 2 ? t.great[Math.floor(Math.random() * t.great.length)] : memory ? t.goodMemory : t.good;
    setResult({ stars, acc, msg });
    buzz('success');
    play('win');
    if (stars >= 2) speak(STRINGS_AR_PRAISE[Math.floor(Math.random() * STRINGS_AR_PRAISE.length)]);
    confetti(fxRef.current, dims.w, dims.h, off);
    onDone(key, stars);
  };

  /** Judge a finished user stroke and move the game on. */
  const judge = (pts: Pt[]) => {
    if (!trace) return;
    const g: Game = { ...game, dots: [...game.dots], msg: '', bad: false };
    const snap: Snap = { g: game, ink: ink.current.length, q: q.current.length, cov: cov.current.map((c) => c.slice()) };
    const accept = () => { hist.current.push(snap); ink.current.push(pts); g.moves++; };
    const reject = (r: Reason) => {
      g.rejects++;
      g.fails++;
      g.msg = reasonText(r);
      g.bad = true;
      flash.current = { pts, t0: performance.now() };
      buzz();
      play('oops');
      if (guided && g.cur < n && g.fails >= (memory ? 2 : 3)) {
        g.fails = 0;
        g.msg = t.watchHow;
        showMe(g.cur, g.cur + 1);
      }
    };
    const dotsLeft = () => g.dots.some((d) => !d);
    const tap = isTap(pts, P);
    // From memory the dots aren't shown, so they may sit further from their exact place.
    const DP = memory ? { ...P, tol: Math.max(P.tol, fs * 0.18) } : P;
    const di = tap ? hitDot(trace.dots, g.dots, pts, DP) : -1;
    const bodyDone = guided ? g.cur >= n : g.coverage >= 0.9;

    if (di >= 0 && (bodyDone || !guided)) {
      accept();
      g.dots[di] = true;
      const d = trace.dots[di];
      const c = pts.reduce<Pt>((a, p) => [a[0] + p[0] / pts.length, a[1] + p[1] / pts.length], [0, 0]);
      q.current.push(quality(Math.max(0, Math.hypot(c[0] - d.cx, c[1] - d.cy) - d.r * 0.6), DP.tol));
      play('stroke');
    } else if (di >= 0) {
      reject('dotsLast');
    } else if (guided && bodyDone) {
      if (dotsLeft()) reject('dotsMissed');
    } else if (guided) {
      const r = memory ? memoryStroke(targets[g.cur], pts, fs, strict) : followStroke(targets[g.cur], g.prog, pts, P);
      if (r.ok) {
        accept();
        q.current.push(...r.q);
        g.fails = 0;
        if (r.done) { g.cur++; g.prog = 0; buzz(); play('stroke'); }
        else { g.prog = r.to; g.msg = t.continueHint; }
        
      } else reject(r.reason);
    } else {
      // Free mode. Small marks (sukun, hamza, shadda) are written with movements as short as a tap,
      // so a tap counts when it lands on the writing; elsewhere it is ignored rather than marked wrong.
      const r = freeStroke(targets, pts, P);
      if (tap && !(r.ok && r.covered.some(([si, j]) => !cov.current[si][j]))) return paintInk();
      if (r.ok) {
        accept();
        q.current.push(...r.q);
        for (const [si, j] of r.covered) cov.current[si][j] = 1;
        let hit = 0, all = 0;
        for (const c of cov.current) { all += c.length; for (const v of c) hit += v; }
        g.coverage = all ? hit / all : 1;
        if (g.coverage < 0.9) g.msg = t.keepGoing;
      } else reject('offline');
    }
    setGame(g);
    paintInk();
    const done = guided ? g.cur >= n : g.coverage >= 0.9;
    if (done && !dotsLeft()) complete(g);
  };

  // Dev only: lets the browser tests trace along the real target strokes.
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    (window as unknown as { __practice: unknown }).__practice = {
      off, guided, memory, tol: P.tol, fs, strokes: targets.map((p) => p.pts), dots: trace?.dots ?? [],
    };
  }, [off, guided, memory, P, fs, targets, trace]);

  const pos = (ev: { clientX: number; clientY: number }) => {
    const r = boxRef.current!.getBoundingClientRect();
    return [ev.clientX - r.left - off.dx, ev.clientY - r.top - off.dy] as Pt;
  };
  const onDown = (e: React.PointerEvent) => {
    if (result || !trace) return;
    (e.target as Element).setPointerCapture(e.pointerId);
    demo.current++;
    drawing.current = [pos(e)];
    paintInk();
  };
  const onMove = (e: React.PointerEvent) => {
    if (!drawing.current) return;
    const evs = (e.nativeEvent as PointerEvent).getCoalescedEvents?.() ?? [e.nativeEvent];
    for (const ev of evs) drawing.current.push(pos(ev));
    paintInk();
  };
  const onUp = () => {
    const pts = drawing.current;
    if (!pts) return;
    drawing.current = null;
    judge(pts);
  };

  const undo = () => {
    const s = hist.current.pop();
    if (!s) return;
    ink.current.length = s.ink;
    q.current.length = s.q;
    cov.current = s.cov;
    setGame({ ...s.g, rejects: game.rejects, msg: '', bad: false });
    setResult(null);
    paintInk();
  };

  const go = (d: number) => {
    const i = (target.letter + d + LETTERS.length) % LETTERS.length;
    const l = LETTERS[i];
    setTarget({ ...target, letter: i, ...lessonSteps(l)[0] });
    speak(l.name);
    buzz();
  };

  const next = () => {
    const tg = nextTarget(target);
    setTarget(tg);
    if (tg.letter !== target.letter) speak(LETTERS[tg.letter].name);
    else if (tg.form === 'word') speak(letter.word);
  };

  const say = async () => {
    speak(target.form === 'word' || target.form === 'custom' ? text : letter.name);
    if (!(await canSpeakArabic())) toast(t.noVoice);
  };

  const base = trace?.base ?? 0;
  const W = dims.w, H = dims.h;
  const formOpts = [
    ...forms.map((f) => ({ v: f.key as FormKey, label: f.key === 'iso' ? t.formIso : f.key === 'ini' ? t.formIni : f.key === 'med' ? t.formMed : t.formFin })),
    { v: 'word' as FormKey, label: t.wholeWord },
    { v: 'custom' as FormKey, label: '✎', aria: t.custom },
  ];
  const steps = lessonSteps(letter);
  const stepAt = steps.findIndex((s) => s.form === target.form && s.memory === !!target.memory);
  const lastStep = stepAt === steps.length - 1;
  const single = target.form !== 'word' && target.form !== 'custom';
  const bodyDone = guided ? game.cur >= n : game.coverage >= 0.9;
  const dotPhase = bodyDone && game.dots.some((d) => !d);

  // Progress: body length written (guided) or covered (free), then the dots.
  const nd = trace?.dots.length ?? 0;
  const bodyFrac = guided
    ? (targets.slice(0, game.cur).reduce((a, p) => a + p.len, 0) + (targets[game.cur]?.cum[game.prog] ?? 0)) / Math.max(1, totalLen)
    : Math.min(1, game.coverage / 0.9);
  const meter = nd ? bodyFrac * 0.85 + (game.dots.filter(Boolean).length / nd) * 0.15 : bodyFrac;

  // From memory only the start dot shows, until the letter is finished and can be compared with the model.
  const hide = memory && !result;
  const dotsShown = !hide || (dotPhase && game.fails >= 2);
  const curPath = guided && game.cur < n ? targets[game.cur] : null;
  const startPt = curPath ? curPath.pts[game.prog] : null;
  const lane = P.tol * 2;
  const chevrons = useMemo(() => {
    if (!curPath) return [];
    const gap = Math.max(fs * 0.28, 24), out: { x: number; y: number; angle: number }[] = [];
    for (let at = curPath.cum[game.prog] + gap * 0.7; at < curPath.len - gap * 0.3; at += gap) out.push(pointAt(curPath.pts, at));
    return out;
  }, [curPath, game.prog, fs]);
  const chev = fs * 0.045;

  const status = !trace ? '\u00a0'
    : memory && dotPhase ? t.memoryDots
    : guided ? (game.cur < n ? n === 1 ? t.traceHint : t.strokeOf.replace('{i}', String(game.cur + 1)).replace('{n}', String(n)) : dotPhase ? t.nowDots : '\u00a0')
    : t.freeHint;

  return (
    <div className="pr">
      <div className="pr-top">
        <button className="icon-btn" onClick={() => go(-1)} aria-label={t.prev}>{lang === 'ar' ? Icon.prev : Icon.next}</button>
        <div className="pr-title">
          {target.form === 'custom' ? t.custom : target.form === 'word' ? `${letter.emoji} ${letter.word}` : `${letter.name} · ${letter.en}`}
          {stepAt >= 0 && (
            <span className="steps" role="img" aria-label={t.stepOf(stepAt + 1, steps.length)}>
              {steps.map((s, i) => <i key={i} className={`${progress[stepKey(letter.ch, s)] ? 'done' : ''}${i === stepAt ? ' cur' : ''}`} />)}
            </span>
          )}
        </div>
        <button className="icon-btn" onClick={() => go(1)} aria-label={t.next}>{lang === 'ar' ? Icon.next : Icon.prev}</button>
        <button className="icon-btn" onClick={() => setSettings(true)} aria-label={t.settings} title={t.settings}>{Icon.gear}</button>
      </div>

      <div className="pr-wide">
        <Seg<FormKey> value={target.form} options={formOpts} onChange={(form) => setTarget({ ...target, form, memory: false })} label={t.form} />
      </div>
      {single && (!trace || guided) && (
        <div className="pr-wide">
          <Seg<'trace' | 'mem'> value={target.memory ? 'mem' : 'trace'} onChange={(v) => setTarget({ ...target, memory: v === 'mem' })} label={t.mode}
            options={[{ v: 'trace', label: t.modeTrace }, { v: 'mem', label: t.modeMemory }]} />
        </div>
      )}
      {target.form === 'custom' && (
        <input type="text" dir="rtl" className="pr-wide pr-custom" placeholder={letter.word} value={target.custom} aria-label={t.custom} maxLength={60}
          onChange={(e) => setTarget({ ...target, custom: e.target.value })} />
      )}

      <div className="pr-status" aria-live="polite">
        <span>{memory && !dotPhase && !result ? t.memoryHint : status}</span>
        {guided && n > 1 && (
          <span className="pr-pips">{targets.map((_, i) => <i key={i} className={i < game.cur ? 'done' : i === game.cur ? 'cur' : ''} />)}</span>
        )}
      </div>

      <div ref={boxRef} className="board" style={{ height: H || 300 }}
        onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
        {trace && W > 0 && (
          <svg viewBox={`0 0 ${W} ${H}`} aria-hidden="true"><g transform={`translate(${off.dx} ${off.dy})`}>
            <line x1={-off.dx} x2={W - off.dx} y1={base - fs * 0.95} y2={base - fs * 0.95} stroke="#eee5d6" />
            <line x1={-off.dx} x2={W - off.dx} y1={base - fs * 0.45} y2={base - fs * 0.45} stroke="#efd9cb" strokeDasharray="6 7" />
            <line x1={-off.dx} x2={W - off.dx} y1={base} y2={base} stroke={ACCENT} strokeOpacity=".45" strokeWidth={1.5} />
            <line x1={-off.dx} x2={W - off.dx} y1={base + fs * 0.45} y2={base + fs * 0.45} stroke="#eee5d6" />
            {showGuide && !hide && (
              <text x={trace.width - 2 * (fs / raw!.trace.fs)} y={base} direction="rtl" textAnchor="start" style={{ fontFamily: fontFamily(font) + ',serif', fontSize: fs }} fill="#f0e8db">{text}</text>
            )}
            {/* Lanes: how far from the centre line the ink may go. */}
            {!hide && targets.map((p, i) => (guided ? i === game.cur : true) && (
              <path key={`l${i}`} d={strokePath(p.pts)} fill="none" strokeLinecap="round" strokeLinejoin="round"
                stroke={guided ? GOOD : '#9db7cf'} strokeOpacity={guided ? 0.13 : 0.16} strokeWidth={lane} />
            ))}
            {!hide && targets.map((p, i) => {
              const done = guided && i < game.cur, cur = guided && i === game.cur;
              return (
                <path key={i} d={strokePath(p.pts)} fill="none" strokeLinecap="round" strokeLinejoin="round"
                  stroke={done ? GOOD : cur ? ACCENT : '#c5bba9'}
                  strokeWidth={done ? Math.max(3, fs * 0.035) : cur ? Math.max(2.5, fs * 0.028) : Math.max(2, fs * 0.02)}
                  strokeDasharray={done ? undefined : `${fs * 0.06} ${fs * 0.055}`} />
              );
            })}
            {!hide && chevrons.map((c, i) => (
              <path key={`c${i}`} d={`M${-chev} ${-chev}L0 0L${-chev} ${chev}`} fill="none" stroke={ACCENT} strokeWidth={Math.max(2, fs * 0.018)}
                strokeLinecap="round" strokeLinejoin="round" transform={`translate(${c.x} ${c.y}) rotate(${(c.angle * 180) / Math.PI})`} />
            ))}
            {trace.dots.map((d, i) => (dotsShown || game.dots[i]) && (
              <g key={`d${i}`}>
                {dotPhase && !game.dots[i] && (
                  <circle cx={d.cx} cy={d.cy} r={d.r + 4} fill={GOOD} opacity=".18">
                    <animate attributeName="r" values={`${d.r + 2};${d.r + fs * 0.07};${d.r + 2}`} dur="1.2s" repeatCount="indefinite" />
                  </circle>
                )}
                <circle cx={d.cx} cy={d.cy} r={Math.max(3, d.r * 0.85)} fill={game.dots[i] ? GOOD : 'none'}
                  stroke={game.dots[i] || dotPhase ? GOOD : '#bdb2a0'} strokeWidth={Math.max(2, fs * 0.02)} strokeDasharray={game.dots[i] ? undefined : '3 3'} />
              </g>
            ))}
            {/* Numbered starts of the strokes still to come. */}
            {guided && !hide && targets.map((p, i) => i > game.cur && (
              <g key={`n${i}`} opacity=".75">
                <circle cx={p.pts[0][0]} cy={p.pts[0][1]} r={Math.max(8, fs * 0.05)} fill="#fff" stroke="#a89d8a" strokeWidth={1.5} />
                <text x={p.pts[0][0]} y={p.pts[0][1]} dy=".35em" textAnchor="middle" fontSize={Math.max(10, fs * 0.06)} fill="#7a6f5e" fontWeight={700}>{i + 1}</text>
              </g>
            ))}
            {startPt && (
              <g className="start">
                <circle cx={startPt[0]} cy={startPt[1]} r={startR} fill={GOOD} opacity=".2">
                  <animate attributeName="r" values={`${startR};${startR * 1.7};${startR}`} dur="1.4s" repeatCount="indefinite" />
                </circle>
                <circle cx={startPt[0]} cy={startPt[1]} r={startR} fill={GOOD} />
                <text x={startPt[0]} y={startPt[1]} dy=".35em" textAnchor="middle" fontSize={startR * 1.15} fill="#fff" fontWeight={700}>{game.cur + 1}</text>
              </g>
            )}
          </g></svg>
        )}
        <canvas ref={fxRef} />
        <canvas ref={inkRef} />
      </div>

      <div className="meter" role="progressbar" aria-label={t.progress} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(meter * 100)}><div style={{ width: `${Math.round(meter * 100)}%` }} /></div>
      {result ? (
        <div className="celebrate" role="status" ref={(el) => el?.scrollIntoView({ block: 'nearest' })}>
          <div className="top">
            <div><div className="msg">{result.msg}</div><div className="acc">{t.accuracy}: <b>{Math.round(result.acc * 100)}%</b></div></div>
            <Stars n={result.stars} />
          </div>
          <div className="pr-row">
            <button className={`btn${target.form === 'custom' || result.stars < 2 ? ' primary' : ''}`} onClick={reset}>{t.tryAgain}</button>
            {target.form !== 'custom' && (
              <button className={`btn${result.stars >= 2 ? ' primary' : ''}`} onClick={next}>{lastStep ? t.nextLetter : t.next}</button>
            )}
          </div>
        </div>
      ) : (
        <>
          <div className={`note${game.bad ? ' bad' : ''}`} aria-live="assertive">{game.msg || '\u00a0'}</div>

          <div className="pr-tools">
            <button className="btn" onClick={say}>{Icon.speaker}{t.listen}</button>
            <button className="btn" onClick={() => showMe(guided && game.cur < n ? game.cur : 0)}>{Icon.play}{t.showMe}</button>
            <button className="btn" onClick={undo} disabled={!game.moves}>{Icon.undo}{t.undo}</button>
            <button className="btn" onClick={reset}>{Icon.clear}{t.clear}</button>
          </div>
        </>
      )}

      {settings && (
        <Modal title={t.settings} label={t.settings} closeLabel={t.close} onClose={() => setSettings(false)}>
          <div className="field">
            {t.strictness}
            <Seg<Strictness> value={strict} label={t.strictness} onChange={changeStrict}
              options={[{ v: 'easy', label: t.easy }, { v: 'normal', label: t.normal }, { v: 'strict', label: t.strict }]} />
          </div>
          <Toggle label={t.showGuide} checked={showGuide} onChange={setShowGuide} />
          <Toggle label={t.sound} checked={sound} onChange={(v) => { setSound(v); setSoundState(v); if (v) play('stroke'); }} />
          <label className="field">
            {t.font}
            <select value={font} onChange={(e) => setFont(e.target.value as FontId)}>
              {FONTS.filter((f) => PRACTICE_FONTS.includes(f.id)).map((f) => <option key={f.id} value={f.id}>{lang === 'ar' ? f.ar : f.en}</option>)}
            </select>
          </label>
          {single && trace && !guided && font !== 'naskh' && (
            <button className="btn" onClick={() => setFont('naskh')}>{t.freeFont}</button>
          )}
        </Modal>
      )}
    </div>
  );
}

// The typefaces whose letters trace cleanly (the same set as worksheets).
const PRACTICE_FONTS: FontId[] = SHEET_FONTS;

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
