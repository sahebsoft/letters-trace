// npm test — scoring and lesson rules, run on real letter strokes exported from the tracer.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { followStroke, makePath, memoryStroke, params, score } from '../src/engine/practice.ts';
import { addActivity, lessonSteps, letterStats, letterTarget, nextTarget, normalizeTarget, resumeTarget, streak, stepKey, weakLetters } from '../src/engine/lesson.ts';
import { LETTERS } from '../src/data/letters.ts';

type Pt = [number, number];
const forms: { id: string; fs: number; strokes: Pt[][] }[] = JSON.parse(readFileSync(new URL('./strokes.json', import.meta.url), 'utf8'));
const strokes = forms.flatMap((f) => f.strokes.map((pts, i) => ({ id: `${f.id}#${i}`, fs: f.fs, pts, path: makePath(pts, params(f.fs, 'normal').step) })));

// The sign inside ك is about as small as the tolerance itself, so its direction isn't enforced.
const big = strokes.filter((s) => s.path.len > s.fs * 0.4);

const wobble = (p: Pt[], fs: number, amt: number, scale = 1): Pt[] =>
  p.map(([x, y], i) => [
    p[0][0] + (x - p[0][0]) * scale + Math.sin(i * 0.5) * fs * amt,
    p[0][1] + (y - p[0][1]) * scale + Math.cos(i * 0.4) * fs * amt,
  ]);

test('tracing: right stroke scores 3 stars, backwards is refused', () => {
  for (const s of strokes) {
    const P = params(s.fs, 'normal');
    const r = followStroke(s.path, 0, s.pts, P);
    assert.ok(r.ok && r.done, s.id);
    assert.equal(score(r.q, 0).stars, 3, s.id);
  }
  for (const s of big) assert.equal(followStroke(s.path, 0, [...s.pts].reverse(), params(s.fs, 'normal')).ok, false, s.id);
});

test('memory: accepts a smaller, larger or shaky version of the stroke', () => {
  for (const s of strokes) for (const k of [0.7, 1, 1.3]) {
    const r = memoryStroke(s.path, wobble(s.pts, s.fs, 0.015, k), s.fs, 'normal');
    assert.ok(r.ok, `${s.id} ×${k}: ${JSON.stringify(r).slice(0, 80)}`);
    assert.ok(score(r.q, 0).stars >= 2, s.id);
  }
});

test('memory: refuses backwards, half-written and scribbled strokes', () => {
  for (const s of big) {
    const back = memoryStroke(s.path, [...s.pts].reverse(), s.fs, 'normal');
    assert.equal(!back.ok && back.reason, 'direction', s.id);
    const part = memoryStroke(s.path, s.pts.slice(0, Math.ceil(s.pts.length * 0.3)), s.fs, 'normal');
    assert.equal(part.ok, false, s.id);
    const zig = Array.from({ length: 24 }, (_, i): Pt => [s.pts[0][0] - (s.fs * i) / 30, s.pts[0][1] + (i % 2) * s.fs * 0.5]);
    assert.equal(memoryStroke(s.path, zig, s.fs, 'easy').ok, false, s.id);
  }
});

test('memory: a different letter is refused', () => {
  const by = (id: string) => strokes.find((s) => s.id === id)!;
  for (const [want, wrote] of [['ب:iso#0', 'ج:iso#0'], ['س:iso#0', 'ب:iso#0'], ['ه:iso#0', 'و:iso#0'], ['ج:iso#0', 'ا:iso#0'], ['ا:iso#0', 'ب:iso#0']]) {
    const t = by(want), w = by(wrote);
    const moved = w.pts.map(([x, y]): Pt => [x - w.pts[0][0] + t.pts[0][0], y - w.pts[0][1] + t.pts[0][1]]);
    assert.equal(memoryStroke(t.path, moved, t.fs, 'normal').ok, false, `${wrote} for ${want}`);
  }
});

test('memory: the right shape in the wrong place asks for the start dot', () => {
  const s = strokes[1];
  const r = memoryStroke(s.path, s.pts.map(([x, y]): Pt => [x + s.fs, y]), s.fs, 'normal');
  assert.equal(!r.ok && r.reason, 'start');
});

test('lesson: following "Next" visits every step of every letter once', () => {
  const seen = new Set<string>();
  let tg = letterTarget(0, {});
  const total = LETTERS.reduce((a, l) => a + lessonSteps(l).length, 0);
  for (let i = 0; i < total; i++) { seen.add(stepKey(LETTERS[tg.letter].ch, tg)); tg = nextTarget(tg); }
  assert.equal(seen.size, total);
  assert.equal(tg.letter, 0);
});

test('lesson: resumes the letter in progress, then the first unfinished one', () => {
  const p = { 'م:iso': 3, 'ب:iso': 1 };
  assert.deepEqual(resumeTarget(p, { letter: 23, form: 'iso', custom: '' }), { letter: 23, form: 'iso', memory: true, custom: '' });
  assert.equal(resumeTarget(p, { letter: 5, form: 'iso', custom: '' }).letter, 0);
  assert.deepEqual(weakLetters(p), [1]);
  const alif = Object.fromEntries(lessonSteps(LETTERS[0]).map((s) => [stepKey(LETTERS[0].ch, s), 2]));
  assert.ok(letterStats(LETTERS[0], alif).finished);
  assert.equal(resumeTarget(alif, { letter: 0, form: 'word', custom: '' }).letter, 1);
});

test('stored targets are repaired', () => {
  assert.deepEqual(normalizeTarget({ letter: 99, form: 'zzz' }), { letter: 0, form: 'iso', custom: '', memory: false });
  assert.equal(normalizeTarget({ letter: 0, form: 'med' }).form, 'iso'); // alif has no middle form
  assert.equal(normalizeTarget(null).letter, 0);
  assert.equal(normalizeTarget({ letter: 3, form: 'word', memory: true }).memory, false);
});

test('streak counts days in a row, across months, and survives until today is over', () => {
  const now = new Date(2026, 2, 2, 0, 30);
  assert.equal(streak({ '2026-02-28': 1, '2026-03-01': 4 }, now), 2);
  assert.equal(streak({ '2026-02-28': 1, '2026-03-01': 4, '2026-03-02': 1 }, now), 3);
  assert.equal(streak({ '2026-02-27': 2 }, now), 0);
  assert.equal(addActivity({ '2026-03-02': 1 }, '2026-03-02')['2026-03-02'], 2);
});
