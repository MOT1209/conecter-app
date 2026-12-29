/** Follows the device until someone chooses. */
const KEY = 'wasl-theme';
type Theme = 'light' | 'dark';
const isTheme = (text: string | null): text is Theme => text === 'light' || text === 'dark';

const dark = matchMedia('(prefers-color-scheme: dark)');

function show(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name=theme-color]')) {
    meta.content = theme === 'dark' ? '#0B1120' : '#F1F5FB';
  }
}

const chosen = () => {
  const saved = localStorage.getItem(KEY);
  return isTheme(saved) ? saved : null;
};
export const currentTheme = (): Theme => chosen() ?? (dark.matches ? 'dark' : 'light');

export function chooseTheme(theme: Theme) {
  localStorage.setItem(KEY, theme);
  show(theme);
}

/** Before the first paint. Our apps open the site in the theme they are in. */
export function startTheme() {
  const inherited = new URLSearchParams(location.search).get('theme');
  if (isTheme(inherited)) localStorage.setItem(KEY, inherited);
  show(currentTheme());
  dark.addEventListener('change', () => show(currentTheme()));
}
