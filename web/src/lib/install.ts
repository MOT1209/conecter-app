import { useEffect, useState } from 'react';
import { isAppleMobile } from './save.ts';

interface InstallPrompt extends Event { prompt(): Promise<unknown> }

// Chrome may announce this before React has rendered.
let available: InstallPrompt | null = null;
const changed = new EventTarget();
addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  available = event as InstallPrompt;
  changed.dispatchEvent(new Event('change'));
});
addEventListener('appinstalled', () => {
  available = null;
  changed.dispatchEvent(new Event('change'));
});

/** How this device can put Wasl on its home screen, if it can and has not yet. */
export function useInstall() {
  const [prompt, setPrompt] = useState(available);
  useEffect(() => {
    const update = () => setPrompt(available);
    changed.addEventListener('change', update);
    return () => changed.removeEventListener('change', update);
  }, []);
  const installed = matchMedia('(display-mode: standalone)').matches;
  return {
    install: prompt && (() => {
      available = null; // the browser allows one use per event
      setPrompt(null);
      void prompt.prompt();
    }),
    manual: isAppleMobile && !installed,
  };
}
