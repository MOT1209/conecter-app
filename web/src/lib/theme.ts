/** Follows the device until someone chooses. */
const KEY = 'wasl-theme';
type Theme = 'light' | 'dark';

/** Our apps open the site in the theme they are in. */
const inherited = new URLSearchParams(location.search).get('theme');

const system = () => (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
const chosen = () => (inherited ?? localStorage.getItem(KEY)) as Theme | null;
export const currentTheme = (): Theme => chosen() ?? system();

export function applyTheme(theme: Theme | null = chosen()) {
  if (theme !== 'light' && theme !== 'dark') return;
  localStorage.setItem(KEY, theme);
  document.documentElement.style.colorScheme = theme;
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name=theme-color]')) {
    meta.content = theme === 'dark' ? '#0B1120' : '#F1F5FB';
  }
}
