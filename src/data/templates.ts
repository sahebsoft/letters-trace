import type { Strings } from '../lib/i18n';
import type { Sheet } from '../engine/worksheet';
import { HARAKAT, LETTERS, letterForms, type Letter } from './letters';

const chunk = <T,>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

export const formsRow = (l: Letter) => letterForms(l).map((f) => f.text).join('  ');
export const letterSheetText = (l: Letter) => `${formsRow(l)}\n${l.word}`;

export function templates(t: Strings): { label: string; patch: Partial<Sheet> }[] {
  return [
    { label: t.tplAlphabet, patch: { text: chunk(LETTERS.map((l) => l.ch), 7).map((r) => r.join(' ')).join('\n'), size: 'm', reps: 2, blanks: 1 } },
    { label: t.tplForms, patch: { text: letterSheetText(LETTERS[1]), size: 'l' } },
    { label: t.tplWords, patch: { text: LETTERS.slice(0, 8).map((l) => l.word).join('\n'), size: 'm', reps: 2, blanks: 1 } },
    { label: t.tplHarakat, patch: { text: chunk(HARAKAT, 4).map((r) => r.join('  ')).join('\n'), size: 'l' } },
    { label: t.tplNumbers, patch: { text: '١ ٢ ٣ ٤ ٥\n٦ ٧ ٨ ٩ ١٠', size: 'l' } },
    { label: t.tplBasmala, patch: { text: 'بِسْمِ اللهِ الرَّحْمٰنِ الرَّحِيمِ', size: 's', reps: 3, blanks: 1 } },
  ];
}
