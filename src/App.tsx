import { warmOcr, ocrWarmed, stopOcr } from './lib/receipt';
import { useEffect, useRef } from 'react';
import { useRoute, nav } from './lib/router';
import { Icon } from './components/Icon';
import { UpdateBanner } from './components/UpdateBanner';
import { useToast, useToday } from './lib/hooks';
import { RatingHost } from './components/RateMeal';
import { FoodRouter } from './screens/Food';
import { LiftRouter } from './screens/Lift';
import { GoalRouter } from './screens/Goal';
import { CoachScreen } from './screens/Coach';
import { SettingsScreen } from './screens/Settings';
import { MilestoneHost } from './screens/Streak';
import { SleepHost } from './screens/Today5';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from './db';
import { setMealTimesCache } from './lib/defaults';
import { setSoundOn } from './lib/hooks';

const TABS = [
  { id: 'food', label: 'Food', icon: 'food' },
  { id: 'lift', label: 'Lift', icon: 'lift' },
  { id: 'goal', label: 'Goal', icon: 'goal' },
  { id: 'coach', label: 'Coach', icon: 'coach' },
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

// Cold start: open the last tab used (Food the first time), always on today.
(() => {
  const h = location.hash.replace(/^#\/?/, '');
  const top = h.split(/[/?]/)[0];
  if (!h || !TAB_IDS.includes(top) && top !== 'settings') history.replaceState(null, '', `#/${store.get('lastTab') ?? 'food'}`);
  else stripDate();
})();

export function App() {
  const route = useRoute();
  const [msg, closeToast] = useToast();
  const today = useToday();
  const top = route.parts[0] ?? 'food';
  const hiddenAt = useRef<number | null>(null);
  const settings = useLiveQuery(() => db.settings.get('main'), []);
  useEffect(() => { setMealTimesCache(settings?.mealTimes); setSoundOn(settings?.soundOn !== false); }, [settings?.mealTimes, settings?.soundOn]);

  useEffect(() => { if (TAB_IDS.includes(top)) store.set('lastTab', top); }, [top]);
  // once, in the background: download the on-device receipt reader so Scan receipt works offline
  useEffect(() => { const t = setTimeout(() => { if (navigator.onLine && !ocrWarmed()) warmOcr().then(() => stopOcr()); }, 12000); return () => clearTimeout(t); }, []);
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
    case 'goal': screen = <GoalRouter route={route} />; break;
    case 'coach': screen = <CoachScreen route={route} />; break;
    case 'settings': screen = <SettingsScreen route={route} />; break;
    default: screen = <FoodRouter route={route} />;
  }
  return (
    <>
      <UpdateBanner />
      <main className="app">{screen}</main>
      <nav className="tabbar">
        <div className="tabbar-inner">
          {TABS.map((t) => (
            <button key={t.id} className={`tab ${top === t.id ? 'on' : ''}`} onClick={() => nav('/' + t.id)} aria-current={top === t.id}>
              <Icon name={t.icon} size={25} />{t.label}
            </button>
          ))}
        </div>
      </nav>
      <RatingHost />
      <MilestoneHost />
      <SleepHost />
      {msg && <div className="toast" role="status"><span>{msg.text}</span>{msg.action && <button className="undo" onClick={() => { msg.action!.run(); closeToast(); }}>{msg.action.label}</button>}</div>}
    </>
  );
}
