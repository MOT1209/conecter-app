import { inApp, notifyInApp } from './native.ts';
import { tr } from './i18n.ts';

/** Whether to offer turning notifications on. The Android app asks by itself. */
export const canAsk = () => !inApp && 'Notification' in window && Notification.permission === 'default';

export const askToNotify = async () => { await Notification.requestPermission().catch(() => {}); };

/** Tells the person something happened, unless they are looking at the page. */
export function notify(text: string) {
  if (document.visibilityState === 'visible') return;
  if (inApp) { notifyInApp(text); return; }
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  // Phones only allow notifications that belong to the service worker.
  void navigator.serviceWorker?.getRegistration().then(registration =>
    registration?.showNotification(tr('وصل', 'Wasl'), { body: text, icon: '/icon-192.png', tag: 'wasl', data: location.href }));
}
