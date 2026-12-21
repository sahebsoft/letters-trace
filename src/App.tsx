import { useEffect, useRef, useState } from 'react';
import { I18n, STRINGS, type Lang } from './lib/i18n';
import { isNative, store } from './lib/native';
import { newSheet, normalizeSheet, type Sheet } from './engine/worksheet';
import { LETTERS } from './data/letters';
import { letterSheetText } from './data/templates';
import { WorksheetScreen } from './screens/WorksheetScreen';
import { PracticeScreen, type Progress, type Target } from './screens/PracticeScreen';
import { LettersScreen } from './screens/LettersScreen';
import { SavedScreen } from './screens/SavedScreen';
import { Icon } from './ui';

type Tab = 'practice' | 'letters' | 'sheet' | 'saved';

interface BeforeInstallPromptEvent extends Event { prompt: () => Promise<void> }

export default function App() {
  const [loaded, setLoaded] = useState(false);
  const [lang, setLang] = useState<Lang>(() => (navigator.language.startsWith('ar') ? 'ar' : 'en'));
  const [tab, setTab] = useState<Tab>('practice');
  const [sheet, setSheet] = useState<Sheet>(() => newSheet());
  const [sheets, setSheets] = useState<Sheet[]>([]);
  // True once the open worksheet has edits that aren't in My sheets yet.
  const [dirty, setDirty] = useState(false);
  const [progress, setProgress] = useState<Progress>({});
  const [target, setTarget] = useState<Target>({ letter: 1, form: 'iso', custom: '' });
  const [toastMsg, setToastMsg] = useState('');
  const [installEvt, setInstallEvt] = useState<BeforeInstallPromptEvent | null>(null);
  const toastTimer = useRef(0);
  const t = STRINGS[lang];

  // Restore everything once, then persist on change.
  useEffect(() => {
    (async () => {
      const [l, sh, all, pr, tg, tb, dt] = await Promise.all([
        store.get<Lang | null>('lang', null), store.get<unknown>('sheet', null), store.get<unknown[]>('sheets', []),
        store.get<Progress>('progress', {}), store.get<Target | null>('target', null), store.get<Tab | null>('tab', null),
        store.get<boolean>('sheetDirty', false),
      ]);
      if (l) setLang(l);
      if (sh) setSheet(normalizeSheet(sh));
      setDirty(dt);
      setSheets(Array.isArray(all) ? all.map(normalizeSheet) : []);
      setProgress(pr);
      if (tg) setTarget(tg);
      if (tb) setTab(tb);
      setLoaded(true);
    })();
  }, []);
  useEffect(() => { if (loaded) store.set('lang', lang); }, [lang, loaded]);
  useEffect(() => { if (loaded) store.set('sheets', sheets); }, [sheets, loaded]);
  useEffect(() => { if (loaded) store.set('progress', progress); }, [progress, loaded]);
  useEffect(() => { if (loaded) store.set('target', target); }, [target, loaded]);
  useEffect(() => { if (loaded) store.set('tab', tab); }, [tab, loaded]);
  useEffect(() => { if (loaded) store.set('sheetDirty', dirty); }, [dirty, loaded]);
  useEffect(() => {
    if (!loaded) return;
    const id = setTimeout(() => store.set('sheet', sheet), 400);
    return () => clearTimeout(id);
  }, [sheet, loaded]);
  // The debounced save above can miss the last edit if the app is backgrounded and killed right away.
  const sheetRef = useRef(sheet);
  useEffect(() => { sheetRef.current = sheet; }, [sheet]);
  useEffect(() => {
    if (!loaded) return;
    const flush = () => { if (document.visibilityState === 'hidden') store.set('sheet', sheetRef.current); };
    const now = () => store.set('sheet', sheetRef.current);
    document.addEventListener('visibilitychange', flush);
    document.addEventListener('pause', now); // Capacitor: app sent to background
    window.addEventListener('pagehide', now);
    return () => {
      document.removeEventListener('visibilitychange', flush);
      document.removeEventListener('pause', now);
      window.removeEventListener('pagehide', now);
    };
  }, [loaded]);

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);

  useEffect(() => {
    if (isNative) {
      import('@capacitor/splash-screen').then(({ SplashScreen }) => SplashScreen.hide()).catch(() => {});
      return;
    }
    const onBip = (e: Event) => { e.preventDefault(); setInstallEvt(e as BeforeInstallPromptEvent); };
    window.addEventListener('beforeinstallprompt', onBip);
    try {
      if (import.meta.env.PROD && window.isSecureContext && 'serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
    } catch { /* sandboxed */ }
    return () => window.removeEventListener('beforeinstallprompt', onBip);
  }, []);

  const toast = (m: string) => {
    clearTimeout(toastTimer.current);
    setToastMsg(m);
    if (m) toastTimer.current = window.setTimeout(() => setToastMsg(''), 3500);
  };

  const storeSheet = (s: Sheet) => {
    const saved = { ...s, name: s.title.trim(), updated: Date.now() };
    setSheets((all) => [...all.filter((x) => x.id !== saved.id), saved]);
    setDirty(false);
    return saved;
  };

  const saveSheet = () => {
    setSheet(storeSheet(sheet));
    toast(t.saved);
  };

  const isSaved = sheets.some((x) => x.id === sheet.id);

  // Starts another sheet with the same settings. The open one is kept: a saved sheet keeps its latest
  // edits, and an unsaved one with text goes to My sheets rather than being thrown away.
  const startSheet = (patch: Partial<Sheet>) => {
    if (dirty && (isSaved || sheet.text.trim())) {
      storeSheet(sheet);
      if (!isSaved) toast(t.autoSaved);
    }
    const fresh = newSheet();
    setSheet({ ...sheet, id: fresh.id, name: '', title: fresh.title, updated: Date.now(), ...patch });
    setDirty(false);
  };

  const editSheet = (s: Sheet) => {
    setSheet(s);
    setDirty(true);
  };

  // Opening another worksheet keeps the current one: unsaved edits go to My sheets first.
  const openSheet = (next: Sheet) => {
    if (next.id === sheet.id) {
      // Re-opening the sheet being edited: the open copy is the newest, keep it.
      setTab('sheet');
      return;
    }
    if (dirty) {
      storeSheet(sheet);
      toast(t.autoSaved);
    }
    setSheet(next);
    setTab('sheet');
  };

  const tabs: { id: Tab; label: string; icon: React.ReactNode }[] = [
    { id: 'practice', label: t.tabPractice, icon: Icon.practice },
    { id: 'letters', label: t.tabLetters, icon: Icon.letters },
    { id: 'sheet', label: t.tabSheet, icon: Icon.sheet },
    { id: 'saved', label: t.tabSaved, icon: Icon.saved },
  ];

  return (
    <I18n.Provider value={{ t, lang }}>
      <div className="app">
        <header className="topbar">
          <div className="brand"><img src="icons/icon.svg" alt="" />{t.appName}</div>
          {installEvt && (
            <button className="btn ghost" onClick={() => { installEvt.prompt(); setInstallEvt(null); }}>{Icon.install}{t.install}</button>
          )}
          <button className="btn ghost" onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}>{Icon.globe}{t.language}</button>
        </header>
        <nav className="tabs">
          {tabs.map((x) => (
            <button key={x.id} aria-current={tab === x.id ? 'page' : undefined} onClick={() => setTab(x.id)}>
              {x.icon}
              {x.label}
            </button>
          ))}
        </nav>
        <main className="main">
          {tab === 'practice' && <PracticeScreen target={target} setTarget={setTarget} progress={progress} setProgress={setProgress} />}
          {tab === 'letters' && (
            <LettersScreen
              progress={progress}
              onTrace={(i) => { setTarget({ ...target, letter: i, form: 'iso' }); setTab('practice'); }}
              onSheet={(i) => openSheet(newSheet({ text: letterSheetText(LETTERS[i]), title: t.letterSheetTitle(LETTERS[i].name, LETTERS[i].en), size: 'l' }))}
            />
          )}
          {tab === 'sheet' && <WorksheetScreen sheet={sheet} setSheet={editSheet} onSave={saveSheet} onNew={startSheet} saved={isSaved} dirty={dirty} toast={toast} />}
          {tab === 'saved' && (
            <SavedScreen
              sheets={sheets}
              onOpen={openSheet}
              onDelete={(id) => {
                if (!window.confirm(t.confirmDelete)) return;
                setSheets((all) => all.filter((x) => x.id !== id));
                // Deleting the open sheet: its pending edits must not bring it back later.
                if (id === sheet.id) setDirty(false);
              }}
              onDuplicate={(s) => setSheets((all) => {
                const stem = (s.title || t.untitled).replace(/ \(\d+\)$/, '');
                let n = 2;
                while (all.some((x) => x.title === `${stem} (${n})`)) n++;
                const title = `${stem} (${n})`;
                return [...all, { ...s, id: newSheet().id, title, name: title, updated: Date.now() }];
              })}
            />
          )}
        </main>
        {toastMsg && <div className="toast" role="status">{toastMsg}</div>}
      </div>
    </I18n.Provider>
  );
}
