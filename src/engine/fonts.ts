// Fonts are bundled (no network needed), so worksheets and the native apps work offline.
import '@fontsource/amiri/arabic-400.css';
import '@fontsource/amiri/arabic-700.css';
import '@fontsource/amiri/latin-400.css';
import '@fontsource/noto-naskh-arabic/arabic-400.css';
import '@fontsource/noto-naskh-arabic/arabic-700.css';
import '@fontsource/noto-naskh-arabic/latin-400.css';
import '@fontsource/cairo/arabic-400.css';
import '@fontsource/cairo/arabic-700.css';
import '@fontsource/cairo/latin-400.css';
import '@fontsource/reem-kufi/arabic-400.css';
import '@fontsource/reem-kufi/latin-400.css';
import '@fontsource/aref-ruqaa/arabic-400.css';
import '@fontsource/aref-ruqaa/latin-400.css';
import '@fontsource/ibm-plex-sans-arabic/arabic-400.css';
import '@fontsource/ibm-plex-sans-arabic/arabic-500.css';
import '@fontsource/ibm-plex-sans-arabic/arabic-600.css';
import '@fontsource/ibm-plex-sans-arabic/latin-400.css';
import '@fontsource/ibm-plex-sans-arabic/latin-500.css';
import '@fontsource/ibm-plex-sans-arabic/latin-600.css';

export type FontId = 'amiri' | 'naskh' | 'cairo' | 'kufi' | 'ruqaa' | 'plex';

export const FONTS: { id: FontId; family: string; en: string; ar: string }[] = [
  { id: 'naskh', family: "'Noto Naskh Arabic'", en: 'Naskh — school print', ar: 'نسخ — خط المدرسة' },
  { id: 'amiri', family: "'Amiri'", en: 'Amiri — classical Naskh', ar: 'أميري — نسخ كلاسيكي' },
  { id: 'cairo', family: "'Cairo'", en: 'Cairo — modern', ar: 'القاهرة — حديث' },
  { id: 'plex', family: "'IBM Plex Sans Arabic'", en: 'Plex — clean sans', ar: 'بلكس — بسيط' },
  { id: 'kufi', family: "'Reem Kufi'", en: 'Reem Kufi — geometric', ar: 'ريم كوفي — هندسي' },
  { id: 'ruqaa', family: "'Aref Ruqaa'", en: 'Ruqaa — handwriting', ar: 'رقعة — خط اليد' },
];

export const fontFamily = (id: FontId) => (FONTS.find((f) => f.id === id) ?? FONTS[0]).family;

export const UI_FONT = "'IBM Plex Sans Arabic', system-ui, sans-serif";
