import { useRegisterSW } from 'virtual:pwa-register/react';

export function UpdateBanner() {
  const { needRefresh: [needRefresh], updateServiceWorker } = useRegisterSW({
    onRegisteredSW(_url, reg) { if (reg) setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000); },
  });
  if (!needRefresh) return null;
  return <button className="update-banner" onClick={() => updateServiceWorker(true)}>Update available, tap to refresh</button>;
}
