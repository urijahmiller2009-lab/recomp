import { lazy, Suspense, useEffect, useRef } from 'react';
import { useRoute, nav } from './lib/router';
import { Icon } from './components/Icon';
import GooeyNav from './components/reactbits/GooeyNav';
import { LogBackdrop } from './components/LogBackdrop';
import { UpdateBanner } from './components/UpdateBanner';
import { RestTimer } from './components/RestTimer';
import { useToast, useToday } from './lib/hooks';
// each tab loads only when it's opened
const TodayScreen = lazy(() => import('./screens/Today').then((m) => ({ default: m.TodayScreen })));
const LogRouter = lazy(() => import('./screens/Log').then((m) => ({ default: m.LogRouter })));
const LiftRouter = lazy(() => import('./screens/Lift').then((m) => ({ default: m.LiftRouter })));
const ProgressRouter = lazy(() => import('./screens/Progress').then((m) => ({ default: m.ProgressRouter })));
const SettingsScreen = lazy(() => import('./screens/Settings').then((m) => ({ default: m.SettingsScreen })));
// sets the day's calorie goal; loads after the first screen because it needs sync
const PlanKeeper = lazy(() => import('./lib/plan').then((m) => ({ default: m.PlanKeeper })));
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from './db';
import { setMealTimesCache } from './lib/defaults';
import { setSoundOn } from './lib/hooks';
import { DesktopBridge, desktopBridge } from './components/DesktopBridge';
const IN_MAC_APP = !!desktopBridge();

const TABS = [
  { id: 'today', label: 'Today', icon: 'today' },
  { id: 'log', label: 'Log', icon: 'food' },
  { id: 'lift', label: 'Lift', icon: 'lift' },
  { id: 'progress', label: 'Progress', icon: 'goal' },
];
const TAB_IDS = TABS.map((t) => t.id);
const NAV_ITEMS = TABS.map((t) => ({ label: t.label, icon: <Icon name={t.icon} size={25} /> }));
const store = { get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };

/** Remove ?date= so every tab lands on today. */
function stripDate() {
  const h = location.hash.replace(/^#/, '');
  if (!h.includes('date=')) return;
  const [p, qs] = h.split('?');
  const q = new URLSearchParams(qs); q.delete('date');
  nav(p + (q.toString() ? `?${q}` : ''), true);
}

// Cold start: open the last tab used (Today the first time), always on today.
// Old "#/food..." links (the tab before Log) open the same screen under "#/log...".
(() => {
  if (/^#\/?food\b/.test(location.hash)) history.replaceState(null, '', location.hash.replace(/^#\/?food/, '#/log'));
  const h = location.hash.replace(/^#\/?/, '');
  const top = h.split(/[/?]/)[0];
  const last = store.get('lastTab');
  if (!h || !TAB_IDS.includes(top) && top !== 'settings') history.replaceState(null, '', `#/${last && TAB_IDS.includes(last) ? last : 'today'}`);
  else stripDate();
})();

export function App() {
  const route = useRoute();
  const [msg, closeToast] = useToast();
  const today = useToday();
  const top = route.parts[0] ?? 'today';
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
    case 'today': screen = <TodayScreen />; break;
    case 'lift': screen = <LiftRouter route={route} />; break;
    case 'progress': case 'goal': screen = <ProgressRouter route={route} />; break;
    case 'settings': screen = <SettingsScreen route={route} />; break;
    default: screen = <LogRouter route={route} />;
  }
  return (
    <>
      <UpdateBanner />
      {IN_MAC_APP && <><DesktopBridge /><div className="mac-drag" /></>}
      <Suspense fallback={null}><PlanKeeper today={today} /></Suspense>
      <main className={`app ${TAB_IDS.includes(top) && !route.parts[1] ? 'wide' : ''}`}><LogBackdrop show={top === 'log' && !route.parts[1]} /><Suspense fallback={null}>{screen}</Suspense></main>
      <RestTimer show={top === 'lift'} />
      <div className="tabbar">
        <GooeyNav className="tabbar-inner" linkClassName="tab" items={NAV_ITEMS} activeIndex={TAB_IDS.indexOf(top)} onChange={(i) => nav('/' + TAB_IDS[i])}
          frame={false} color="#155470" activeTextColor="var(--accent)" animationTime={420} timeVariance={160} particleCount={9} spread={20} wobble={0.35} hoverEffect={false} />
      </div>
      {msg && <div className="toast" role="status"><span>{msg.text}</span>{msg.action && <button className="undo" onClick={() => { msg.action!.run(); closeToast(); }}>{msg.action.label}</button>}</div>}
    </>
  );
}
