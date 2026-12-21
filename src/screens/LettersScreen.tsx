import { useState } from 'react';
import { LETTERS, letterForms } from '../data/letters';
import { useI18n } from '../lib/i18n';
import { speak } from '../lib/native';
import { Icon } from '../ui';
import type { Progress } from './PracticeScreen';

export function LettersScreen({ progress, onTrace, onSheet }: {
  progress: Progress;
  onTrace: (letter: number) => void;
  onSheet: (letter: number) => void;
}) {
  const { t, lang } = useI18n();
  const [open, setOpen] = useState<number | null>(null);
  const bestFor = (ch: string) => Math.max(0, ...Object.entries(progress).filter(([k]) => k.startsWith(ch + ':')).map(([, v]) => v));
  const l = open === null ? null : LETTERS[open];
  const formLabel = { iso: t.formIso, ini: t.formIni, med: t.formMed, fin: t.formFin };

  return (
    <>
      <div className="letters">
        {LETTERS.map((x, i) => {
          const b = bestFor(x.ch);
          return (
            <button key={x.ch} className="letter-card" onClick={() => { setOpen(i); speak(x.name); }}>
              {b > 0 && <span className="st">{'★'.repeat(b)}</span>}
              <span className="big">{x.ch}</span>
              <span className="nm">{lang === 'ar' ? x.name : x.en}</span>
            </button>
          );
        })}
      </div>
      {l && open !== null && (
        <div className="modal-bg" onClick={() => setOpen(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={l.name}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <div style={{ flex: 1, fontWeight: 600, fontSize: 18 }}>{l.name} · {l.en}</div>
              <button className="icon-btn" onClick={() => setOpen(null)} aria-label={t.close}>{Icon.close}</button>
            </div>
            <div style={{ textAlign: 'center', fontFamily: "'Noto Naskh Arabic', serif", fontSize: 110, lineHeight: 1.3 }}>{l.ch}</div>
            <div className="forms" dir="rtl">
              {letterForms(l).map((f) => (
                <div key={f.key}><div className="f">{f.text}</div><div className="l">{formLabel[f.key]}</div></div>
              ))}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 12, fontSize: 30 }}>
              <span style={{ fontSize: 44 }}>{l.emoji}</span>
              <span style={{ fontFamily: "'Noto Naskh Arabic', serif" }}>{l.word}</span>
              {lang === 'en' && <span style={{ fontSize: 15, color: 'var(--muted)' }}>{l.wordEn}</span>}
            </div>
            <div className="pr-row">
              <button className="btn" onClick={() => speak(l.name)}>{Icon.speaker}{t.listen}</button>
              <button className="btn" onClick={() => speak(l.word)}>{Icon.speaker}{l.word}</button>
            </div>
            <div className="pr-row">
              <button className="btn primary" style={{ flex: 1 }} onClick={() => onTrace(open)}>{Icon.practice}{t.traceIt}</button>
              <button className="btn" style={{ flex: 1 }} onClick={() => onSheet(open)}>{Icon.sheet}{t.makeSheet}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
