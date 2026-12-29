import { createRoot } from 'react-dom/client';
import '@fontsource/ibm-plex-sans-arabic/400.css';
import '@fontsource/ibm-plex-sans-arabic/500.css';
import '@fontsource/ibm-plex-sans-arabic/700.css';
import './styles.css';
import { App } from './App.tsx';
import { applyTheme } from './lib/theme.ts';

applyTheme();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(console.error);

createRoot(document.getElementById('root')!).render(<App />);
