import { useRegisterSW } from 'virtual:pwa-register/react';

/** Checks for a new version on open, whenever the app comes back to the foreground, and every 30 min. */
export function UpdateBanner() {
  const { needRefresh: [needRefresh], updateServiceWorker } = useRegisterSW({
    onRegisteredSW(_url, reg) {
      if (!reg) return;
      const check = () => { if (navigator.onLine) reg.update().catch(() => {}); };
      check();
      setInterval(check, 30 * 60 * 1000);
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
    },
  });
  if (!needRefresh) return null;
  return <button className="update-banner" onClick={() => updateServiceWorker(true)}>Update available, tap to refresh</button>;
}
