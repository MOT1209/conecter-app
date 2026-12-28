export type Lang = 'ar' | 'en';

const saved = localStorage.getItem('wasl-lang');
export const lang: Lang = saved === 'ar' || saved === 'en' ? saved
  : navigator.languages.some(l => l.startsWith('ar')) ? 'ar' : 'en';

document.documentElement.lang = lang;
document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';

/** Both languages sit side by side at the point of use, so neither is forgotten. */
export const tr = (ar: string, en: string) => (lang === 'ar' ? ar : en);

export function switchLang() {
  localStorage.setItem('wasl-lang', lang === 'ar' ? 'en' : 'ar');
  location.reload();
}
