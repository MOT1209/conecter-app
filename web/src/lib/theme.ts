/** Follows the device until someone chooses. */
const KEY = 'wasl-theme';
type Theme = 'light' | 'dark';

const system = () => (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
export const currentTheme = (): Theme => (localStorage.getItem(KEY) as Theme | null) ?? system();

export function applyTheme(theme: Theme | null = localStorage.getItem(KEY) as Theme | null) {
  if (theme !== 'light' && theme !== 'dark') return;
  localStorage.setItem(KEY, theme);
  document.documentElement.style.colorScheme = theme;
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name=theme-color]')) {
    meta.content = theme === 'dark' ? '#0B1120' : '#F1F5FB';
  }
}
