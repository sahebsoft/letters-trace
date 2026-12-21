import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { FONTS, fontFamily, type FontId } from '../engine/fonts';
import { getTrace } from '../engine/trace';
import {
  INKS, LIMITS, PAPER, SHEET_FONTS, contentWidth, layout, sheetLines, sheetSize,
  type Guides, type Page, type Paper, type Sheet, type SizeKey,
} from '../engine/worksheet';
import { PageSvg } from '../engine/render';
import { pagesToPdf } from '../engine/pdf';
import { templates } from '../data/templates';
import { isNative, printPdf, savePdf, sharePdf } from '../lib/native';
import { useI18n } from '../lib/i18n';
import { Icon, Seg, Stepper, Toggle } from '../ui';

/** Wraps the text into rows and traces them; pages update as each row's strokes arrive. */
export function usePages(sheet: Sheet): { pages: Page[]; ready: boolean; cut: boolean } {
  const font = fontFamily(sheet.font), size = sheetSize(sheet), W = contentWidth(sheet);
  // Typing shouldn't re-trace on every key press.
  const [text, setText] = useState(sheet.text);
  useEffect(() => {
    if (text === sheet.text) return;
    const id = setTimeout(() => setText(sheet.text), 300);
    return () => clearTimeout(id);
  }, [sheet.text, text]);

  const [rows, setRows] = useState<{ lines: string[]; cut: boolean; key: string } | null>(null);
  const [ver, setVer] = useState(0);
  const [ready, setReady] = useState(false);
  const paper = sheet.paper, sizeKey = sheet.size, fontId = sheet.font;
  useEffect(() => {
    let live = true;
    setReady(false);
    document.fonts.load(`${size}px ${font}`, text || 'ا').catch(() => []).then(async () => {
      if (!live) return;
      const r = sheetLines({ text, font: fontId, size: sizeKey, paper } as Sheet);
      setRows({ ...r, key: `${text}|${fontId}|${sizeKey}|${paper}` });
      await Promise.all(r.lines.map((l) => getTrace(l, font, size, W).then(() => live && setVer((v) => v + 1))));
      if (live) setReady(true);
    });
    return () => { live = false; };
  }, [text, font, fontId, size, sizeKey, W, paper]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const pages = useMemo(() => layout(sheet, rows?.lines ?? []), [sheet, rows, ver]);
  return { pages, ready: ready && !!rows, cut: !!rows?.cut };
}

export async function buildSheetPdf(sheet: Sheet) {
  const font = fontFamily(sheet.font), size = sheetSize(sheet);
  await document.fonts.load(`${size}px ${font}`, sheet.text || 'ا').catch(() => []);
  const { lines } = sheetLines(sheet);
  await Promise.all(lines.map((l) => getTrace(l, font, size, contentWidth(sheet))));
  return pagesToPdf(layout(sheet, lines), PAPER[sheet.paper].pt);
}

// ASCII names travel safely through share sheets, email and older file systems.
const fileName = (s: Sheet) => {
  const slug = s.title.normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-').toLowerCase().slice(0, 40);
  return `${slug || 'tracing-worksheet'}-${new Date().toISOString().slice(0, 10)}.pdf`;
};

export function WorksheetScreen({ sheet, setSheet, onSave, onNew, saved, dirty, toast }: {
  sheet: Sheet;
  setSheet: (s: Sheet) => void;
  onSave: () => void;
  onNew: (patch: Partial<Sheet>) => void; // start another sheet, keeping this one
  saved: boolean;                          // this sheet is in My sheets
  dirty: boolean;                          // it has edits that aren't in My sheets yet
  toast: (m: string) => void;
}) {
  const { t, lang } = useI18n();
  const { pages, ready, cut } = usePages(sheet);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof Sheet>(k: K, v: Sheet[K]) => setSheet({ ...sheet, [k]: v, updated: Date.now() });
  const patch = (p: Partial<Sheet>) => setSheet({ ...sheet, ...p, updated: Date.now() });
  const empty = !sheet.text.trim();

  const run = async (kind: 'pdf' | 'share' | 'print') => {
    if (busy) return;
    if (empty) { toast(t.typeFirst); return; }
    if (kind === 'print' && !isNative) {
      // The browser prints the vector pages directly (sharper than the PDF images).
      window.print();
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
    } finally {
      setBusy(false);
    }
  };

  // Paper size for browser printing. Together with the always-mounted print pages below, nothing is
  // torn down around window.print(), which phones often return from before the page is captured.
  useEffect(() => {
    const style = document.createElement('style');
    style.textContent = `@page { size: ${sheet.paper === 'a4' ? 'A4' : 'letter'} portrait; margin: 0 }`;
    document.head.appendChild(style);
    return () => style.remove();
  }, [sheet.paper]);

  const fonts = FONTS.filter((f) => SHEET_FONTS.includes(f.id));

  return (
    <div className="ws">
      <div className="ws-controls panel section">
        <div className="ws-head">
          <span className="ws-state">{saved ? (dirty ? t.unsavedChanges : t.savedState) : t.newSheetState}</span>
          <button type="button" className="btn ghost small" onClick={() => onNew({ text: '' })}>{Icon.plus}{t.newSheet}</button>
        </div>
        {/* The title is also the sheet's name in My sheets, so it stays visible. */}
        <label className="field">
          {t.title}
          <input type="text" dir="auto" maxLength={80} value={sheet.title} onChange={(e) => set('title', e.target.value)} />
        </label>
        <div className="field">
          <span className="field-head">
            <label htmlFor="ws-text">{t.text}</label>
            {!empty && <button type="button" className="link-btn" onClick={() => (saved ? onNew({ text: '' }) : set('text', ''))}>{t.clearText}</button>}
          </span>
          <textarea id="ws-text" dir="rtl" rows={3} value={sheet.text} maxLength={LIMITS.chars} placeholder={t.textPlaceholder}
            onChange={(e) => set('text', e.target.value)} />
        </div>
        <div className="field">
          {t.quick}
          <div className="chips">
            {templates(t).map((tp) => (
              <button key={tp.label} type="button" className="chip" onClick={() => (saved ? onNew(tp.patch) : patch(tp.patch))}>{tp.label}</button>
            ))}
          </div>
        </div>

        <div className="field">
          {t.size}
          <Seg<SizeKey> value={sheet.size} onChange={(v) => set('size', v)} label={t.size}
            options={[{ v: 's', label: t.sizeS }, { v: 'm', label: t.sizeM }, { v: 'l', label: t.sizeL }]} />
        </div>
        <Stepper label={t.reps} value={sheet.reps} min={LIMITS.reps[0]} max={LIMITS.reps[1]} onChange={(v) => set('reps', v)} />

        <details className="more">
          <summary>{t.moreOptions}</summary>
          <div className="section">
            <label className="field">
              {t.font}
              <select value={sheet.font} onChange={(e) => set('font', e.target.value as FontId)}>
                {fonts.map((f) => <option key={f.id} value={f.id}>{lang === 'ar' ? f.ar : f.en}</option>)}
              </select>
            </label>
            <Stepper label={t.blanks} value={sheet.blanks} min={LIMITS.blanks[0]} max={LIMITS.blanks[1]} onChange={(v) => set('blanks', v)} />
            <Toggle label={t.starts} checked={sheet.starts} onChange={(v) => set('starts', v)} />
            <div className="field">
              {t.ink}
              <div className="swatches">
                {INKS.map((c, i) => (
                  <button key={c} type="button" className="swatch" style={{ background: c }} aria-label={`${t.ink} ${i + 1}`} aria-pressed={sheet.ink === c} onClick={() => set('ink', c)} />
                ))}
              </div>
            </div>
            <div className="field">
              {t.guides}
              <Seg<Guides> value={sheet.guides} onChange={(v) => set('guides', v)} label={t.guides}
                options={[{ v: 'four', label: t.guidesFour }, { v: 'base', label: t.guidesBase }]} />
            </div>
            <Toggle label={t.nameLine} checked={sheet.nameLine} onChange={(v) => set('nameLine', v)} />
            <div className="field">
              {t.paper}
              <Seg<Paper> value={sheet.paper} onChange={(v) => set('paper', v)} label={t.paper} options={[{ v: 'a4', label: 'A4' }, { v: 'letter', label: 'US Letter' }]} />
            </div>
          </div>
        </details>
      </div>

      <div className="ws-preview">
        <div className="ws-meta note">
          {empty ? t.typeFirst : `${t.pages(pages.length)}${ready ? '' : ' · …'}`}
          {cut && <span className="warn"> · {t.textCut}</span>}
        </div>
        <div className="pages" aria-busy={!ready}>
          {pages.map((p, i) => <PageSvg key={i} page={p} className="page-svg small" label={t.pageLabel(i + 1)} />)}
        </div>
        <div className="ws-actions">
          <button className="btn primary" disabled={busy || empty} onClick={() => run('pdf')}>{Icon.pdf}{t.pdf}</button>
          <button className="btn" disabled={busy || empty} onClick={() => run('share')}>{Icon.share}{t.share}</button>
          <button className="btn" disabled={busy || empty} onClick={() => run('print')}>{Icon.print}{t.print}</button>
          <button className="btn ghost" disabled={empty} onClick={onSave} aria-label={t.save} title={t.save}>{Icon.save}<span className="lbl">{t.save}</span></button>
        </div>
      </div>
      {/* Hidden on screen (styles.css shows it only in @media print). */}
      {!isNative && createPortal(<div className="print-pages">{pages.map((p, i) => <PageSvg key={i} page={p} />)}</div>, document.body)}
    </div>
  );
}
