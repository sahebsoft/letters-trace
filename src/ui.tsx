import { useEffect, useRef, type ReactNode } from 'react';

export function Stepper(p: { label: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <div className="field stepper-row">
      <span>{p.label}</span>
      <span className="stepper" role="group" aria-label={p.label}>
        <button type="button" aria-label="−" disabled={p.value <= p.min} onClick={() => p.onChange(Math.max(p.min, p.value - 1))}>−</button>
        <output aria-live="polite">{p.value}</output>
        <button type="button" aria-label="+" disabled={p.value >= p.max} onClick={() => p.onChange(Math.min(p.max, p.value + 1))}>+</button>
      </span>
    </div>
  );
}

export function Toggle(p: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="toggle">
      <span>{p.label}</span>
      <span className="switch">
        <input type="checkbox" role="switch" checked={p.checked} onChange={(e) => p.onChange(e.target.checked)} />
        <span />
      </span>
    </label>
  );
}

export function Seg<T extends string>(p: { value: T; options: { v: T; label: string; aria?: string }[]; onChange: (v: T) => void; label?: string }) {
  return (
    <div className="seg" role="group" aria-label={p.label}>
      {p.options.map((o) => (
        <button key={o.v} type="button" aria-pressed={o.v === p.value} aria-label={o.aria} title={o.aria} onClick={() => p.onChange(o.v)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Bottom sheet on phones, centred dialog on larger screens. Closes on Escape or a tap outside. */
export function Modal(p: { title: ReactNode; label: string; closeLabel: string; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(p.onClose);
  useEffect(() => { close.current = p.onClose; });
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current(); };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); before?.focus?.(); };
  }, []);
  return (
    <div className="modal-bg" onClick={p.onClose}>
      <div ref={box} className="modal" tabIndex={-1} role="dialog" aria-modal="true" aria-label={p.label} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div>{p.title}</div>
          <button className="icon-btn" onClick={p.onClose} aria-label={p.closeLabel}>{Icon.close}</button>
        </div>
        {p.children}
      </div>
    </div>
  );
}

const path = (d: string) => <path d={d} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />;

export const Icon: Record<string, ReactNode> = {
  sheet: <svg viewBox="0 0 24 24">{path('M6 3h9l4 4v14H6zM15 3v4h4M9 12h7M9 16h5')}</svg>,
  practice: <svg viewBox="0 0 24 24">{path('M4 18c3-1 4-9 8-9s3 6 7 4M18 5l2 2-7 7-3 1 1-3z')}</svg>,
  letters: <svg viewBox="0 0 24 24">{path('M4 5h7v7H4zM13 5h7v7h-7zM4 14h7v6H4zM13 14h7v6h-7z')}</svg>,
  plus: <svg viewBox="0 0 24 24">{path('M12 5v14M5 12h14')}</svg>,
  saved: <svg viewBox="0 0 24 24">{path('M6 3h12v18l-6-4-6 4z')}</svg>,
  pdf: <svg viewBox="0 0 24 24">{path('M12 4v11M7 10l5 5 5-5M5 20h14')}</svg>,
  share: <svg viewBox="0 0 24 24">{path('M12 15V4M8 8l4-4 4 4M5 12v8h14v-8')}</svg>,
  print: <svg viewBox="0 0 24 24">{path('M7 9V3h10v6M7 17H4v-7h16v7h-3M7 14h10v7H7z')}</svg>,
  save: <svg viewBox="0 0 24 24">{path('M5 4h11l3 3v13H5zM8 4v5h8V4M8 20v-6h8v6')}</svg>,
  speaker: <svg viewBox="0 0 24 24">{path('M4 9h4l5-4v14l-5-4H4zM16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11')}</svg>,
  undo: <svg viewBox="0 0 24 24">{path('M9 6L4 11l5 5M4 11h10a5 5 0 0 1 0 10h-3')}</svg>,
  clear: <svg viewBox="0 0 24 24">{path('M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13')}</svg>,
  play: <svg viewBox="0 0 24 24">{path('M7 5l12 7-12 7z')}</svg>,
  next: <svg viewBox="0 0 24 24">{path('M15 5l-7 7 7 7')}</svg>,
  prev: <svg viewBox="0 0 24 24">{path('M9 5l7 7-7 7')}</svg>,
  globe: <svg viewBox="0 0 24 24">{path('M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18')}</svg>,
  install: <svg viewBox="0 0 24 24">{path('M12 3v12M7 10l5 5 5-5M4 19h16')}</svg>,
  close: <svg viewBox="0 0 24 24">{path('M6 6l12 12M18 6L6 18')}</svg>,
  gear: <svg viewBox="0 0 24 24">{path('M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM9 14.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z')}</svg>,
  check: <svg viewBox="0 0 24 24">{path('M5 12.5l4.5 4.5L19 7.5')}</svg>,
  copy: <svg viewBox="0 0 24 24">{path('M8 8h11v12H8zM5 16V4h11')}</svg>,
  eye: <svg viewBox="0 0 24 24">{path('M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z')}</svg>,
};

export const Stars = ({ n, of = 3 }: { n: number; of?: number }) => (
  <div className="stars" aria-label={`${n} / ${of}`}>
    {Array.from({ length: of }, (_, i) => (
      <span key={i} className={i < n ? '' : 'off'}>★</span>
    ))}
  </div>
);
