import { useEffect, useMemo, useState } from 'react';
import { FONTS, fontFamily } from '../engine/fonts';
import { getTrace } from '../engine/trace';
import { INKS, PAPER, contentWidth, layout, sheetLines, type Guides, type Page, type Paper, type Sheet } from '../engine/worksheet';
import { PageSvg } from '../engine/render';
import { pagesToPdf } from '../engine/pdf';
import { templates } from '../data/templates';
import { isNative, printPdf, savePdf, sharePdf } from '../lib/native';
import { useI18n } from '../lib/i18n';
import { Icon, Seg, Slider, Toggle } from '../ui';
import { createPortal } from 'react-dom';

/** Recomputes the sheet's pages whenever a line's tracing strokes finish computing. */
export function usePages(sheet: Sheet): { pages: Page[]; ready: boolean } {
  const [ver, setVer] = useState(0);
  const lines = useMemo(() => sheetLines(sheet), [sheet.text]);
  const font = fontFamily(sheet.font), W = contentWidth(sheet);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let live = true;
    setReady(false);
    Promise.all(lines.map((l) => getTrace(l, font, sheet.size, W).then(() => live && setVer((v) => v + 1)))).then(() => live && setReady(true));
    return () => { live = false; };
  }, [lines, font, sheet.size, W]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const pages = useMemo(() => layout(sheet, lines), [sheet, lines, ver]);
  return { pages, ready };
}

export async function buildSheetPdf(sheet: Sheet) {
  const lines = sheetLines(sheet);
  await Promise.all(lines.map((l) => getTrace(l, fontFamily(sheet.font), sheet.size, contentWidth(sheet))));
  return pagesToPdf(layout(sheet, lines), PAPER[sheet.paper].pt);
}

// ASCII names travel safely through share sheets, email and older file systems.
const fileName = (s: Sheet) => {
  const slug = (s.name || s.title).normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-').toLowerCase().slice(0, 40);
  return `${slug || 'tracing-worksheet'}-${new Date().toISOString().slice(0, 10)}.pdf`;
};

export function WorksheetScreen({ sheet, setSheet, onSave, toast }: {
  sheet: Sheet;
  setSheet: (s: Sheet) => void;
  onSave: () => void;
  toast: (m: string) => void;
}) {
  const { t, lang } = useI18n();
  const { pages, ready } = usePages(sheet);
  const [view, setView] = useState<'edit' | 'preview'>('preview');
  const [busy, setBusy] = useState(false);
  const [narrow, setNarrow] = useState(() => matchMedia('(max-width: 899px)').matches);
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    const mq = matchMedia('(max-width: 899px)');
    const f = () => setNarrow(mq.matches);
    mq.addEventListener('change', f);
    return () => mq.removeEventListener('change', f);
  }, []);
  const set = <K extends keyof Sheet>(k: K, v: Sheet[K]) => setSheet({ ...sheet, [k]: v, updated: Date.now() });
  const patch = (p: Partial<Sheet>) => setSheet({ ...sheet, ...p, updated: Date.now() });

  const run = async (kind: 'pdf' | 'share' | 'print') => {
    if (busy) return;
    if (kind === 'print' && !isNative) {
      // The browser prints the vector pages directly (sharper than the PDF images).
      setPrinting(true);
      return;
    }
    setBusy(true);
    toast(t.preparing);
    try {
      const blob = await buildSheetPdf(sheet);
      const name = fileName(sheet);
      const r = kind === 'pdf' ? await savePdf(blob, name) : kind === 'share' ? await sharePdf(blob, name, sheet.title || t.appName) : await printPdf(blob, name);
      if (r.ok) toast(r.message ? (t as unknown as Record<string, string>)[r.message] ?? '' : '');
      else if (!r.cancelled) toast(r.message === 'tapAgain' ? t.tapAgain : `${t.failed} ${r.message ?? ''}`);
      else toast('');
    } catch (e) {
      toast(`${t.failed} ${(e as Error).message}`);
    }
    setBusy(false);
  };

  useEffect(() => {
    if (!printing) return;
    const style = document.createElement('style');
    style.textContent = `@page { size: ${sheet.paper === 'a4' ? 'A4' : 'letter'} portrait; margin: 0 }`;
    document.head.appendChild(style);
    const done = () => setPrinting(false);
    window.addEventListener('afterprint', done, { once: true });
    const id = setTimeout(() => { window.print(); setTimeout(done, 500); }, 50);
    return () => { clearTimeout(id); style.remove(); window.removeEventListener('afterprint', done); };
  }, [printing, sheet.paper]);

  const pageScaleSmall = narrow; // phones: keep trace lines visible when the page is shrunk

  return (
    <div className="ws" data-view={narrow ? view : undefined}>
      <div className="mobile-switch" style={{ gridColumn: '1 / -1' }}>
        <Seg value={view} onChange={setView} options={[{ v: 'edit', label: t.edit }, { v: 'preview', label: `${t.preview} · ${t.pages(pages.length)}` }]} />
      </div>

      <div className="ws-controls panel section">
        <label className="field">
          {t.text}
          <textarea dir="rtl" rows={4} value={sheet.text} onChange={(e) => set('text', e.target.value)} />
        </label>
        <div className="field">
          {t.quick}
          <div className="chips">
            {templates(t).map((tp) => (
              <button key={tp.label} className="chip" onClick={() => patch(tp.patch)}>{tp.label}</button>
            ))}
          </div>
        </div>

        <h3>{t.style}</h3>
        <label className="field">
          {t.font}
          <select value={sheet.font} onChange={(e) => set('font', e.target.value as Sheet['font'])}>
            {FONTS.map((f) => (
              <option key={f.id} value={f.id}>{lang === 'ar' ? f.ar : f.en}</option>
            ))}
          </select>
        </label>
        <Slider label={t.size} value={sheet.size} min={40} max={160} step={2} onChange={(v) => set('size', v)} />
        <Slider label={t.dash} value={sheet.dash} min={2} max={24} onChange={(v) => set('dash', v)} />
        <Slider label={t.gap} value={sheet.gap} min={2} max={20} onChange={(v) => set('gap', v)} />
        <Slider label={t.thick} value={sheet.thick} min={0.5} max={6} step={0.1} onChange={(v) => set('thick', v)} fmt={(v) => v.toFixed(1)} />
        <div className="field">
          {t.ink}
          <div className="swatches">
            {INKS.map((c) => (
              <button key={c} className="swatch" style={{ background: c }} aria-label={c} aria-pressed={sheet.ink === c} onClick={() => set('ink', c)} />
            ))}
          </div>
        </div>
        <Toggle label={t.starts} checked={sheet.starts} onChange={(v) => set('starts', v)} />
        <Toggle label={t.outline} checked={sheet.outline} onChange={(v) => set('outline', v)} />

        <h3>{t.rows}</h3>
        <Toggle label={t.model} checked={sheet.model} onChange={(v) => set('model', v)} />
        <Slider label={t.reps} value={sheet.reps} min={1} max={6} onChange={(v) => set('reps', v)} />
        <Toggle label={t.fade} checked={sheet.fade} onChange={(v) => set('fade', v)} />
        <Slider label={t.blanks} value={sheet.blanks} min={0} max={4} onChange={(v) => set('blanks', v)} />
        <div className="field">
          {t.guides}
          <Seg<Guides> value={sheet.guides} onChange={(v) => set('guides', v)} options={[{ v: 'four', label: t.guidesFour }, { v: 'base', label: t.guidesBase }, { v: 'none', label: t.guidesNone }]} />
        </div>

        <h3>{t.page}</h3>
        <label className="field">
          {t.title}
          <input type="text" dir="auto" value={sheet.title} onChange={(e) => set('title', e.target.value)} />
        </label>
        <div className="field">
          {t.paper}
          <Seg<Paper> value={sheet.paper} onChange={(v) => set('paper', v)} options={[{ v: 'a4', label: 'A4' }, { v: 'letter', label: 'US Letter' }]} />
        </div>
        <Toggle label={t.nameLine} checked={sheet.nameLine} onChange={(v) => set('nameLine', v)} />
        <Toggle label={t.footer} checked={sheet.footer} onChange={(v) => set('footer', v)} />
      </div>

      <div className="ws-preview">
        <div className="ws-actions">
          <button className="btn primary" disabled={busy} onClick={() => run('pdf')}>{Icon.pdf}{t.pdf}</button>
          <button className="btn" disabled={busy} onClick={() => run('share')}>{Icon.share}{t.share}</button>
          <button className="btn" disabled={busy} onClick={() => run('print')}>{Icon.print}{t.print}</button>
          <button className="btn ghost" onClick={onSave} aria-label={t.save} title={t.save}>{Icon.save}<span className="lbl">{t.save}</span></button>
        </div>
        <div className="pages" style={{ display: 'flex', flexDirection: 'column', gap: 18, width: '100%', alignItems: 'center', opacity: ready ? 1 : 0.85 }}>
          {pages.map((p, i) => (
            <PageSvg key={i} page={p} className={'page-svg' + (pageScaleSmall ? ' small' : '')} />
          ))}
        </div>
      </div>
      {printing && createPortal(<div className="print-pages">{pages.map((p, i) => <PageSvg key={i} page={p} />)}</div>, document.body)}
    </div>
  );
}
