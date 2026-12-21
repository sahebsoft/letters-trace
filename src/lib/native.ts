// One place for everything that differs between the native apps (Capacitor) and the web/PWA build.
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { Preferences } from '@capacitor/preferences';
import { Haptics, NotificationType } from '@capacitor/haptics';
import { TextToSpeech } from '@capacitor-community/text-to-speech';
import { Printer } from '@capgo/capacitor-printer';

export const isNative = Capacitor.isNativePlatform();
export const platform = Capacitor.getPlatform(); // 'android' | 'ios' | 'web'

export type ExportResult = { ok: true; message?: string } | { ok: false; cancelled?: boolean; message?: string };

async function toBase64(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(s);
}

const isCancel = (e: unknown) => /cancel|abort/i.test(String((e as Error)?.message ?? e)) || (e as Error)?.name === 'AbortError';

function download(blob: Blob, filename: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}

/** Opens the system share sheet with the PDF (WhatsApp, Gmail, Drive, printer apps …). */
export async function sharePdf(blob: Blob, filename: string, title: string): Promise<ExportResult> {
  try {
    if (isNative) {
      const { uri } = await Filesystem.writeFile({ path: filename, data: await toBase64(blob), directory: Directory.Cache });
      await Share.share({ title, files: [uri], dialogTitle: title });
      return { ok: true };
    }
    const file = new File([blob], filename, { type: 'application/pdf' });
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title });
      return { ok: true };
    }
    download(blob, filename);
    return { ok: true, message: 'downloaded' };
  } catch (e) {
    if (isCancel(e)) return { ok: false, cancelled: true };
    // Web: the share sheet needs a fresh tap; building the PDF can outlast it.
    if ((e as Error)?.name === 'NotAllowedError') return { ok: false, message: 'tapAgain' };
    return { ok: false, message: String((e as Error)?.message ?? e) };
  }
}

/** Saves the PDF where the user can find it: Files app (iOS), Documents (Android), Downloads (web). */
export async function savePdf(blob: Blob, filename: string): Promise<ExportResult> {
  try {
    if (isNative) {
      if (platform === 'android') {
        // Android 10 and older ask for storage access; newer versions always answer "granted".
        const p = await Filesystem.checkPermissions();
        if (p.publicStorage !== 'granted' && (await Filesystem.requestPermissions()).publicStorage !== 'granted') throw new Error('denied');
      }
      await Filesystem.writeFile({ path: `Letters Trace/${filename}`, data: await toBase64(blob), directory: Directory.Documents, recursive: true });
      return { ok: true, message: platform === 'ios' ? 'savedFiles' : 'savedDocuments' };
    }
    download(blob, filename);
    return { ok: true, message: 'downloaded' };
  } catch {
    // Some Android versions refuse the public Documents folder; the share sheet's "Save to…" always works.
    const r = await sharePdf(blob, filename, filename);
    return r.ok ? { ok: true, message: 'saveViaShare' } : r;
  }
}

/** Native print dialog for the PDF. On the web the caller prints the on-screen pages instead. */
export async function printPdf(blob: Blob, name: string): Promise<ExportResult> {
  try {
    await Printer.printBase64({ data: await toBase64(blob), mimeType: 'application/pdf', name });
    return { ok: true };
  } catch (e) {
    return isCancel(e) ? { ok: false, cancelled: true } : { ok: false, message: String((e as Error)?.message ?? e) };
  }
}

let voices: SpeechSynthesisVoice[] = [];
if (!isNative && 'speechSynthesis' in window) {
  const load = () => (voices = speechSynthesis.getVoices());
  load();
  speechSynthesis.addEventListener?.('voiceschanged', load);
}

export async function speak(text: string, lang = 'ar-SA') {
  try {
    if (isNative) {
      await TextToSpeech.stop().catch(() => {});
      await TextToSpeech.speak({ text, lang, rate: 0.85, pitch: 1.05 });
      return;
    }
    if (!('speechSynthesis' in window)) return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang;
    u.rate = 0.85;
    const v = voices.find((x) => x.lang.startsWith(lang.slice(0, 2)));
    if (v) u.voice = v;
    speechSynthesis.speak(u);
  } catch {
    /* no Arabic voice on this device — stay silent */
  }
}

export async function canSpeakArabic(): Promise<boolean> {
  try {
    if (isNative) {
      const { languages } = await TextToSpeech.getSupportedLanguages();
      return languages.some((l) => l.toLowerCase().startsWith('ar'));
    }
    return voices.some((v) => v.lang.startsWith('ar'));
  } catch {
    return false;
  }
}

export function buzz(kind: 'success' | 'light' = 'light') {
  if (!isNative) return;
  (kind === 'success' ? Haptics.notification({ type: NotificationType.Success }) : Haptics.selectionChanged()).catch(() => {});
}

// Small JSON store: Preferences on native (survives iOS storage purges), localStorage on the web.
export const store = {
  async get<T>(key: string, fallback: T): Promise<T> {
    try {
      const raw = isNative ? (await Preferences.get({ key })).value : localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as T) : fallback;
    } catch {
      return fallback;
    }
  },
  async set(key: string, value: unknown) {
    const raw = JSON.stringify(value);
    try {
      if (isNative) await Preferences.set({ key, value: raw });
      else localStorage.setItem(key, raw);
    } catch {
      /* storage unavailable (private mode) — keep working in memory */
    }
  },
};
