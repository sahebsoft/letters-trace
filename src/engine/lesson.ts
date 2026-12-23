// The learning path. Every letter is a short lesson: each of its forms is traced, then written from memory,
// and the lesson ends with a word. Progress is a flat map of step key → best stars (1–3).
import { LETTERS, letterForms, type Letter } from '../data/letters.ts';

export type FormKey = 'iso' | 'ini' | 'med' | 'fin' | 'word' | 'custom';
export interface Target { letter: number; form: FormKey; custom: string; memory?: boolean }
export type Progress = Record<string, number>;
export type Activity = Record<string, number>; // local day → steps finished
export interface Step { form: FormKey; memory: boolean }

export const lessonSteps = (l: Letter): Step[] => [
  ...letterForms(l).flatMap((f) => [{ form: f.key, memory: false }, { form: f.key, memory: true }]),
  { form: 'word', memory: false },
];

export const stepKey = (ch: string, s: { form: FormKey; memory?: boolean }) => `${ch}:${s.form}${s.memory ? ':mem' : ''}`;
export const progressKey = (tg: Target) => (tg.form === 'custom' ? '' : stepKey(LETTERS[tg.letter].ch, tg));

export function letterStats(l: Letter, p: Progress) {
  const got = lessonSteps(l).map((s) => p[stepKey(l.ch, s)] ?? 0);
  const done = got.filter(Boolean).length;
  return { done, total: got.length, stars: got.reduce((a, b) => a + b, 0), weak: got.some((x) => x === 1), finished: done === got.length };
}

/** The first step of a letter that hasn't been done, or its first step once everything is. */
export function letterTarget(i: number, p: Progress, custom = ''): Target {
  const l = LETTERS[i], steps = lessonSteps(l);
  return { letter: i, custom, ...(steps.find((s) => !p[stepKey(l.ch, s)]) ?? steps[0]) };
}

/** Where to go on: the letter being learned if its lesson is under way, otherwise the first unfinished letter. */
export function resumeTarget(p: Progress, cur: Target): Target {
  const st = letterStats(LETTERS[cur.letter], p);
  if (st.done && !st.finished) return letterTarget(cur.letter, p, cur.custom);
  const i = LETTERS.findIndex((l) => !letterStats(l, p).finished);
  return letterTarget(Math.max(0, i), p, cur.custom);
}

/** The step after this one; the last step of a letter leads to the next letter. */
export function nextTarget(tg: Target): Target {
  const steps = lessonSteps(LETTERS[tg.letter]);
  const at = steps.findIndex((s) => s.form === tg.form && s.memory === !!tg.memory);
  if (at >= 0 && at < steps.length - 1) return { ...tg, ...steps[at + 1] };
  const letter = (tg.letter + 1) % LETTERS.length;
  return { ...tg, letter, ...lessonSteps(LETTERS[letter])[0] };
}

/** Stored targets can be from an older version or damaged: always return something that can be shown. */
export function normalizeTarget(raw: unknown): Target {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Target>;
  const letter = Number.isInteger(r.letter) && LETTERS[r.letter!] ? r.letter! : 0;
  const custom = typeof r.custom === 'string' ? r.custom : '';
  const ok = r.form === 'custom' || lessonSteps(LETTERS[letter]).some((s) => s.form === r.form);
  const form = ok ? r.form! : 'iso';
  return { letter, form, custom, memory: form !== 'word' && form !== 'custom' && !!r.memory };
}

/** Letters with a step that only earned one star. */
export const weakLetters = (p: Progress) => LETTERS.map((_, i) => i).filter((i) => letterStats(LETTERS[i], p).weak);

/** The weakest step of a letter, for "practise again". */
export function weakTarget(i: number, p: Progress, custom = ''): Target {
  const l = LETTERS[i];
  return { letter: i, custom, ...(lessonSteps(l).find((s) => p[stepKey(l.ch, s)] === 1) ?? lessonSteps(l)[0]) };
}

export const dayKey = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Days in a row with practice. Today not practised yet doesn't break the run. */
export function streak(a: Activity, today = new Date()): number {
  const d = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 12);
  if (!a[dayKey(d)]) d.setDate(d.getDate() - 1);
  let n = 0;
  while (a[dayKey(d)]) { n++; d.setDate(d.getDate() - 1); }
  return n;
}

export function addActivity(a: Activity, day = dayKey()): Activity {
  const next = { ...a, [day]: (a[day] ?? 0) + 1 };
  return Object.fromEntries(Object.entries(next).sort().slice(-400));
}
