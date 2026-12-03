import { lazy, Suspense, useEffect, useRef } from 'react';
import { useRoute, nav } from './lib/router';
import { Icon } from './components/Icon';
import { UpdateBanner } from './components/UpdateBanner';
import { useToast, useToday } from './lib/hooks';
// each tab loads only when it's opened
const LogRouter = lazy(() => import('./screens/Log').then((m) => ({ default: m.LogRouter })));
const LiftRouter = lazy(() => import('./screens/Lift').then((m) => ({ default: m.LiftRouter })));
const ProgressRouter = lazy(() => import('./screens/Progress').then((m) => ({ default: m.ProgressRouter })));
const SettingsScreen = lazy(() => import('./screens/Settings').then((m) => ({ default: m.SettingsScreen })));
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from './db';
import { setMealTimesCache } from './lib/defaults';
import { setSoundOn } from './lib/hooks';
import { DesktopBridge, desktopBridge } from './components/DesktopBridge';
const IN_MAC_APP = !!desktopBridge();

const TABS = [
  { id: 'log', label: 'Log', icon: 'food' },
  { id: 'lift', label: 'Lift', icon: 'lift' },
  { id: 'progress', label: 'Progress', icon: 'goal' },
];
const TAB_IDS = TABS.map((t) => t.id);
const store = { get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };

/** Remove ?date= so every tab lands on today. */
function stripDate() {
  const h = location.hash.replace(/^#/, '');
  if (!h.includes('date=')) return;
  const [p, qs] = h.split('?');
  const q = new URLSearchParams(qs); q.delete('date');
  nav(p + (q.toString() ? `?${q}` : ''), true);
}

// Cold start: open the last tab used (Log the first time), always on today.
// Old "#/food..." links (the tab before Log) open the same screen under "#/log...".
(() => {
  if (/^#\/?food\b/.test(location.hash)) history.replaceState(null, '', location.hash.replace(/^#\/?food/, '#/log'));
  const h = location.hash.replace(/^#\/?/, '');
  const top = h.split(/[/?]/)[0];
  const last = store.get('lastTab');
  if (!h || !TAB_IDS.includes(top) && top !== 'settings') history.replaceState(null, '', `#/${last && TAB_IDS.includes(last) ? last : 'log'}`);
  else stripDate();
})();

export function App() {
  const route = useRoute();
  const [msg, closeToast] = useToast();
  const today = useToday();
  const top = route.parts[0] ?? 'log';
  const hiddenAt = useRef<number | null>(null);
  const settings = useLiveQuery(() => db.settings.get('main'), []);
  useEffect(() => { setMealTimesCache(settings?.mealTimes); setSoundOn(settings?.soundOn !== false); }, [settings?.mealTimes, settings?.soundOn]);

  useEffect(() => { if (TAB_IDS.includes(top)) store.set('lastTab', top); }, [top]);
  useEffect(() => { if (top === 'food') nav(location.hash.replace(/^#\/?food/, '/log'), true); }, [top]);
  // New day -> back to today everywhere. Returning after 15+ min in the background also resets to today.
  const first = useRef(true);
  useEffect(() => { if (first.current) { first.current = false; return; } stripDate(); }, [today]);
  useEffect(() => {
    const f = () => {
      if (document.hidden) hiddenAt.current = Date.now();
      else if (hiddenAt.current && Date.now() - hiddenAt.current > 15 * 60000) stripDate();
    };
    document.addEventListener('visibilitychange', f);
    return () => document.removeEventListener('visibilitychange', f);
  }, []);
  // iOS-style swipe from the left edge = back on detail screens.
  useEffect(() => {
    let sx: number | null = null, sy = 0;
    const ts = (e: TouchEvent) => { const t = e.touches[0]; sx = t.clientX < 24 ? t.clientX : null; sy = t.clientY; };
    const te = (e: TouchEvent) => {
      if (sx == null) return; const t = e.changedTouches[0];
      if (t.clientX - sx > 70 && Math.abs(t.clientY - sy) < 60 && location.hash.split('?')[0].split('/').filter(Boolean).length > 2) history.back();
      sx = null;
    };
    addEventListener('touchstart', ts, { passive: true }); addEventListener('touchend', te, { passive: true });
    return () => { removeEventListener('touchstart', ts); removeEventListener('touchend', te); };
  }, []);

  let screen;
  switch (top) {
    case 'lift': screen = <LiftRouter route={route} />; break;
    case 'progress': case 'goal': screen = <ProgressRouter route={route} />; break;
    case 'settings': screen = <SettingsScreen route={route} />; break;
    default: screen = <LogRouter route={route} />;
  }
  return (
    <>
      <UpdateBanner />
      {IN_MAC_APP && <DesktopBridge />}
      <main className="app"><Suspense fallback={null}>{screen}</Suspense></main>
      <nav className="tabbar">
        <div className="tabbar-inner">
          {TABS.map((t) => (
            <button key={t.id} className={`tab ${top === t.id ? 'on' : ''}`} onClick={() => nav('/' + t.id)} aria-current={top === t.id}>
              <Icon name={t.icon} size={25} />{t.label}
            </button>
          ))}
        </div>
      </nav>
      {msg && <div className="toast" role="status"><span>{msg.text}</span>{msg.action && <button className="undo" onClick={() => { msg.action!.run(); closeToast(); }}>{msg.action.label}</button>}</div>}
    </>
  );
}
