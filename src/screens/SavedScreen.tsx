import { useMemo } from 'react';
import { PageSvg } from '../engine/render';
import type { Sheet } from '../engine/worksheet';
import { useI18n } from '../lib/i18n';
import { Icon } from '../ui';
import { usePages } from './WorksheetScreen';

function Thumb({ sheet }: { sheet: Sheet }) {
  // Only the first page is shown: trace just the first few lines.
  const first = useMemo(() => ({ ...sheet, text: sheet.text.split('\n').filter((l) => l.trim()).slice(0, 4).join('\n') }), [sheet]);
  const { pages } = usePages(first);
  return pages[0] ? <PageSvg page={pages[0]} className="page-svg" /> : null;
}

export function SavedScreen({ sheets, onOpen, onDelete, onDuplicate, onCreate }: {
  sheets: Sheet[];
  onOpen: (s: Sheet) => void;
  onDelete: (id: string) => void;
  onDuplicate: (s: Sheet) => void;
  onCreate: () => void;
}) {
  const { t, lang } = useI18n();
  if (!sheets.length) return (
    <div className="empty">
      <p>{t.noSheets}</p>
      <button className="btn primary" onClick={onCreate}>{Icon.plus}{t.createSheet}</button>
    </div>
  );
  const fmt = new Intl.DateTimeFormat(lang === 'ar' ? 'ar' : 'en', { dateStyle: 'medium', timeStyle: 'short' });
  return (
    <div className="saved">
      {[...sheets].sort((a, b) => b.updated - a.updated).map((s) => (
        <div key={s.id} className="saved-card">
          <button className="thumb" style={{ border: 0, cursor: 'pointer' }} onClick={() => onOpen(s)} aria-label={t.open}>
            <Thumb sheet={s} />
          </button>
          <div className="meta">
            <b dir="auto">{s.title || s.name || t.untitled}</b>
            <span className="note">{fmt.format(s.updated)}</span>
            <div className="acts">
              <button className="btn" style={{ flex: 1 }} onClick={() => onOpen(s)}>{t.open}</button>
              <button className="icon-btn" onClick={() => onDuplicate(s)} aria-label={t.duplicate} title={t.duplicate}>{Icon.copy}</button>
              <button className="icon-btn" onClick={() => onDelete(s.id)} aria-label={t.delete} title={t.delete}>{Icon.clear}</button>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
