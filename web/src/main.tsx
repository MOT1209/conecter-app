import { createRoot } from 'react-dom/client';
import '@fontsource/ibm-plex-sans-arabic/400.css';
import '@fontsource/ibm-plex-sans-arabic/500.css';
import '@fontsource/ibm-plex-sans-arabic/700.css';
import './styles.css';
import { App } from './App.tsx';
import { inApp } from './lib/native.ts';
import { applyTheme } from './lib/theme.ts';

applyTheme();
// What our apps pass along is read by now; a reload should keep what is chosen here.
const address = new URL(location.href);
if (['app', 'theme'].some(key => address.searchParams.has(key))) {
  address.searchParams.delete('app');
  address.searchParams.delete('theme');
  history.replaceState(null, '', address);
}

// The Android app hands shared files over itself, and notifies itself.
if (!inApp && 'serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(console.error);

createRoot(document.getElementById('root')!).render(<App />);
