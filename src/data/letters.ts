export interface Letter {
  ch: string;
  name: string;   // Arabic letter name, also used for text-to-speech
  en: string;     // English transliteration
  connects: boolean; // false for letters that never join to the following letter (ا د ذ ر ز و)
  word: string;
  emoji: string;
  wordEn: string;
}

export const LETTERS: Letter[] = [
  { ch: 'ا', name: 'ألف', en: 'Alif', connects: false, word: 'أَرْنَب', emoji: '🐇', wordEn: 'rabbit' },
  { ch: 'ب', name: 'باء', en: 'Baa', connects: true, word: 'بَطَّة', emoji: '🦆', wordEn: 'duck' },
  { ch: 'ت', name: 'تاء', en: 'Taa', connects: true, word: 'تُفّاحَة', emoji: '🍎', wordEn: 'apple' },
  { ch: 'ث', name: 'ثاء', en: 'Thaa', connects: true, word: 'ثَعْلَب', emoji: '🦊', wordEn: 'fox' },
  { ch: 'ج', name: 'جيم', en: 'Jeem', connects: true, word: 'جَمَل', emoji: '🐫', wordEn: 'camel' },
  { ch: 'ح', name: 'حاء', en: 'Haa', connects: true, word: 'حِصان', emoji: '🐎', wordEn: 'horse' },
  { ch: 'خ', name: 'خاء', en: 'Khaa', connects: true, word: 'خَروف', emoji: '🐑', wordEn: 'sheep' },
  { ch: 'د', name: 'دال', en: 'Daal', connects: false, word: 'دُبّ', emoji: '🐻', wordEn: 'bear' },
  { ch: 'ذ', name: 'ذال', en: 'Dhaal', connects: false, word: 'ذُرَة', emoji: '🌽', wordEn: 'corn' },
  { ch: 'ر', name: 'راء', en: 'Raa', connects: false, word: 'ريشَة', emoji: '🪶', wordEn: 'feather' },
  { ch: 'ز', name: 'زاي', en: 'Zaay', connects: false, word: 'زَرافَة', emoji: '🦒', wordEn: 'giraffe' },
  { ch: 'س', name: 'سين', en: 'Seen', connects: true, word: 'سَمَكَة', emoji: '🐟', wordEn: 'fish' },
  { ch: 'ش', name: 'شين', en: 'Sheen', connects: true, word: 'شَمْس', emoji: '☀️', wordEn: 'sun' },
  { ch: 'ص', name: 'صاد', en: 'Saad', connects: true, word: 'صاروخ', emoji: '🚀', wordEn: 'rocket' },
  { ch: 'ض', name: 'ضاد', en: 'Daad', connects: true, word: 'ضِفْدَع', emoji: '🐸', wordEn: 'frog' },
  { ch: 'ط', name: 'طاء', en: 'Taa', connects: true, word: 'طائِرَة', emoji: '✈️', wordEn: 'airplane' },
  { ch: 'ظ', name: 'ظاء', en: 'Dhaa', connects: true, word: 'ظَرْف', emoji: '✉️', wordEn: 'envelope' },
  { ch: 'ع', name: 'عين', en: 'Ayn', connects: true, word: 'عِنَب', emoji: '🍇', wordEn: 'grapes' },
  { ch: 'غ', name: 'غين', en: 'Ghayn', connects: true, word: 'غَيْمَة', emoji: '☁️', wordEn: 'cloud' },
  { ch: 'ف', name: 'فاء', en: 'Faa', connects: true, word: 'فيل', emoji: '🐘', wordEn: 'elephant' },
  { ch: 'ق', name: 'قاف', en: 'Qaaf', connects: true, word: 'قَمَر', emoji: '🌙', wordEn: 'moon' },
  { ch: 'ك', name: 'كاف', en: 'Kaaf', connects: true, word: 'كِتاب', emoji: '📖', wordEn: 'book' },
  { ch: 'ل', name: 'لام', en: 'Laam', connects: true, word: 'لَيْمون', emoji: '🍋', wordEn: 'lemon' },
  { ch: 'م', name: 'ميم', en: 'Meem', connects: true, word: 'مَوْز', emoji: '🍌', wordEn: 'banana' },
  { ch: 'ن', name: 'نون', en: 'Noon', connects: true, word: 'نَحْلَة', emoji: '🐝', wordEn: 'bee' },
  { ch: 'ه', name: 'هاء', en: 'Haa', connects: true, word: 'هَدِيَّة', emoji: '🎁', wordEn: 'gift' },
  { ch: 'و', name: 'واو', en: 'Waaw', connects: false, word: 'وَرْدَة', emoji: '🌹', wordEn: 'rose' },
  { ch: 'ي', name: 'ياء', en: 'Yaa', connects: true, word: 'يَد', emoji: '✋', wordEn: 'hand' },
];

const T = 'ـ'; // tatweel, forces the joined shape when shown on its own

/** Positional forms in reading order: isolated, initial, medial, final. Non-joining letters have no initial/medial form. */
export function letterForms(l: Letter): { key: 'iso' | 'ini' | 'med' | 'fin'; text: string }[] {
  const all = [
    { key: 'iso' as const, text: l.ch },
    { key: 'ini' as const, text: l.ch + T },
    { key: 'med' as const, text: T + l.ch + T },
    { key: 'fin' as const, text: T + l.ch },
  ];
  return l.connects ? all : [all[0], all[3]];
}

export const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

export const HARAKAT = ['بَ', 'بُ', 'بِ', 'بْ', 'بّ', 'بً', 'بٌ', 'بٍ'];
