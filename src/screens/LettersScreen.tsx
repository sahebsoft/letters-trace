import { useState } from 'react';
import { LETTERS, letterForms } from '../data/letters';
import { letterStats, letterTarget, resumeTarget, stepKey, streak, dayKey, weakLetters, weakTarget, type Activity, type FormKey, type Progress, type Target } from '../engine/lesson';
import { useI18n } from '../lib/i18n';
import { speak } from '../lib/native';
import { Icon, Modal } from '../ui';

export function LettersScreen({ progress, activity, target, onStart, onSheet, onReviewSheet }: {
  progress: Progress;
  activity: Activity;
  target: Target;
  onStart: (t: Target) => void;
  onSheet: (letter: number) => void;
  onReviewSheet: (letters: number[]) => void;
}) {
  const { t, lang } = useI18n();
  const [open, setOpen] = useState<number | null>(null);
  const stats = LETTERS.map((l) => letterStats(l, progress));
  const finished = stats.filter((s) => s.finished).length;
  const started = Object.keys(progress).length > 0;
  const weak = weakLetters(progress).slice(0, 8);
  const go = resumeTarget(progress, target);
  const L = LETTERS[go.letter];
  const formLabel: Record<string, string> = { iso: t.formIso, ini: t.formIni, med: t.formMed, fin: t.formFin, word: t.wholeWord };
  const name = (i: number) => (lang === 'ar' ? LETTERS[i].name : `${LETTERS[i].en} · ${LETTERS[i].name}`);
  const glyph = go.form === 'word' ? L.emoji : letterForms(L).find((f) => f.key === go.form)?.text ?? L.ch;
  const begin = (tg: Target) => {
    speak(LETTERS[tg.letter].name);
    onStart(tg);
  };

  const l = open === null ? null : LETTERS[open];
  const starsOf = (f: FormKey) => (l ? [false, true].map((m) => progress[stepKey(l.ch, { form: f, memory: m })] ?? 0) : [0, 0]);

  return (
    <div className="learn">
      <section className="hero">
        <div className="glyph" aria-hidden="true">{glyph}</div>
        <div className="what">
          <span>{started ? t.continueHere : t.startHere}</span>
          <b>{name(go.letter)}</b>
          <span>{formLabel[go.form]}{go.form !== 'word' && ` · ${go.memory ? t.modeMemory : t.modeTrace}`}</span>
          <button className="btn" onClick={() => begin(go)}>{Icon.practice}{started ? t.continueBtn : t.start}</button>
        </div>
      </section>

      {started && (
        <>
          <div className="stats">
            <div><b>{stats.reduce((a, s) => a + s.stars, 0)}</b>{t.starsTotal}</div>
            <div><b>{streak(activity)}</b>{t.dayStreak}</div>
            <div><b>{activity[dayKey()] ?? 0}</b>{t.todayDone}</div>
          </div>
          {weak.length > 0 && (
            <section className="panel section review">
              <div><b>{t.practiseAgain}</b><div className="note">{t.practiseAgainSub}</div></div>
              <div className="chips">
                {weak.map((i) => (
                  <button key={i} className="chip" aria-label={name(i)} onClick={() => begin(weakTarget(i, progress, target.custom))}>{LETTERS[i].ch}</button>
                ))}
              </div>
              <button className="btn" style={{ alignSelf: 'flex-start' }} onClick={() => onReviewSheet(weak)}>{Icon.sheet}{t.reviewSheet}</button>
            </section>
          )}
        </>
      )}

      <h2>{t.allLetters}</h2>
      {started && <div className="note">{t.lettersDone(finished)}</div>}
      <div className="letters">
        {LETTERS.map((x, i) => {
          const s = stats[i];
          return (
            <button key={x.ch} className={`letter-card${i === go.letter ? ' here' : ''}`} onClick={() => { setOpen(i); speak(x.name); }}>
              {s.finished && <span className="ok" role="img" aria-label={t.letterFinished}>{Icon.check}</span>}
              <span className="big">{x.ch}</span>
              <span className="nm">{lang === 'ar' ? x.name : x.en}</span>
              {s.done > 0 && !s.finished && <span className="bar" role="img" aria-label={t.stepOf(s.done, s.total)}><i style={{ width: `${(s.done / s.total) * 100}%` }} /></span>}
            </button>
          );
        })}
      </div>

      {l && open !== null && (
        <Modal title={`${l.name} · ${l.en}`} label={l.name} closeLabel={t.close} onClose={() => setOpen(null)}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 12, fontSize: 30 }}>
            <span style={{ fontSize: 44 }}>{l.emoji}</span>
            <span style={{ fontFamily: "'Noto Naskh Arabic', serif" }}>{l.word}</span>
            {lang === 'en' && <span style={{ fontSize: 15, color: 'var(--muted)' }}>{l.wordEn}</span>}
          </div>
          <div className="forms" dir="rtl">
            {letterForms(l).map((f) => (
              <button key={f.key} onClick={() => begin({ letter: open, form: f.key, custom: target.custom })}>
                <div className="f">{f.text}</div>
                <div className="l">{formLabel[f.key]}</div>
                <div className="st">{'★'.repeat(Math.max(...starsOf(f.key)))}</div>
              </button>
            ))}
          </div>
          <div className="pr-row">
            <button className="btn" onClick={() => speak(l.name)}>{Icon.speaker}{t.listen}</button>
            <button className="btn" onClick={() => speak(l.word)}>{Icon.speaker}{l.word}</button>
          </div>
          <div className="pr-row">
            <button className="btn primary" style={{ flex: 1 }} onClick={() => begin(letterTarget(open, progress, target.custom))}>
              {Icon.practice}{stats[open].done && !stats[open].finished ? t.continueBtn : t.traceIt}
            </button>
            <button className="btn" style={{ flex: 1 }} onClick={() => onSheet(open)}>{Icon.sheet}{t.makeSheet}</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
