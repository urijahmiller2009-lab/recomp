// Contour lines behind the Log header. This is the logging screen, so they never move and never cost a tab switch:
// drawn once, after the app is up and idle, then only shown or hidden.
import { lazy, memo, Suspense, useEffect, useState } from 'react';
const TopographicFlow = lazy(() => import('./reactdrops/topographic-flow').then((m) => ({ default: m.TopographicFlow })));

const Lines = memo(() => (
  <TopographicFlow preset="paper" paused speed={0} hover={0} animateEntrance={false} backgroundColor="transparent"
    lineColor="#FF8A3D" accentColor="#FF8A3D" lineWidth={1} opacity={0.3} scale={300} density={5} seed={11} />
));

export function LogBackdrop({ show }: { show: boolean }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!show || ready) return;
    const w = window as any, go = () => setReady(true);
    let idle = 0;
    const t = setTimeout(() => { if (w.requestIdleCallback) idle = w.requestIdleCallback(go, { timeout: 3000 }); else go(); }, 600);
    return () => { clearTimeout(t); if (idle) w.cancelIdleCallback(idle); };
  }, [show, ready]);
  return <div className="log-backdrop" style={{ visibility: show ? 'visible' : 'hidden' }} aria-hidden="true">{ready && <Suspense fallback={null}><Lines /></Suspense>}</div>;
}
