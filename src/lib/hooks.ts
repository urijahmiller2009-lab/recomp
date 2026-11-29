import { useEffect, useState, useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { today as todayISO, addDays } from './dates';
import { buildPlans, type Ctx, type DayPlan } from './schedule';
import { adaptiveTDEE, dayTargets, type Targets } from './macros';
import { guardrailStatus } from './analysis';
import type { Settings } from '../types';

/** Current local date; refreshes on foreground, focus and past midnight. */
export function useToday(): string {
  const [d, setD] = useState(todayISO());
  useEffect(() => {
    const check = () => { const t = todayISO(); setD((p) => (p === t ? p : t)); };
    document.addEventListener('visibilitychange', check);
    window.addEventListener('focus', check);
    const id = setInterval(check, 20000);
    return () => { document.removeEventListener('visibilitychange', check); window.removeEventListener('focus', check); clearInterval(id); };
  }, []);
  return d;
}

export function useSettings(): Settings | undefined { return useLiveQuery(() => db.settings.get('main'), []); }

export function useCtx(today: string): Ctx | undefined {
  return useLiveQuery(async () => {
    const [settings, events, overrides, sessions, resolutions] = await Promise.all([
      db.settings.get('main'), db.events.toArray(), db.overrides.toArray(), db.sessions.toArray(), db.resolutions.toArray(),
    ]);
    if (!settings) return undefined;
    return { settings, events, overrides, sessions, resolutions, today } as Ctx;
  }, [today]);
}

export function usePlans(ctx: Ctx | undefined, dates: string[]): Record<string, DayPlan> | undefined {
  const key = dates.join(',');
  return useMemo(() => (ctx ? buildPlans(ctx, dates) : undefined), [ctx, key]);
}

/** Nutrition engine: TDEE + guardrail, memoized via live query. */
export function useEngine(today: string) {
  return useLiveQuery(async () => {
    const since = addDays(today, -40);
    const [diary, weighIns, sessions] = await Promise.all([
      db.diary.where('date').between(since, today, true, true).toArray(), db.weighIns.toArray(), db.sessions.where('date').aboveOrEqual(addDays(today, -28)).toArray(),
    ]);
    const tdee = adaptiveTDEE(diary, weighIns, today);
    const guard = guardrailStatus(weighIns, sessions, today);
    return { tdee, guard };
  }, [today]);
}

export function targetsFor(settings: Settings, plan: DayPlan | undefined, engine: { tdee: number | null; guard: { active: boolean } } | undefined): Targets {
  const tier = plan?.tier ?? 'base';
  return dayTargets(settings, tier, engine?.tdee ?? null, !!engine?.guard.active, !!plan?.practice || tier === 'practice');
}

// ---------- toast ----------
type Listener = (msg: string) => void;
const listeners = new Set<Listener>();
export function toast(msg: string) { listeners.forEach((l) => l(msg)); }
export function useToast() {
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    let t: any;
    const l: Listener = (m) => { setMsg(m); clearTimeout(t); t = setTimeout(() => setMsg(null), 2600); };
    listeners.add(l); return () => { listeners.delete(l); };
  }, []);
  return msg;
}

export function useOnline() {
  const [on, setOn] = useState(navigator.onLine);
  useEffect(() => { const a = () => setOn(true), b = () => setOn(false); addEventListener('online', a); addEventListener('offline', b); return () => { removeEventListener('online', a); removeEventListener('offline', b); }; }, []);
  return on;
}

/** Beep + vibrate (iOS Safari ignores vibrate; beep via WebAudio). */
let actx: AudioContext | null = null;
export function unlockAudio() { try { actx = actx ?? new (window.AudioContext || (window as any).webkitAudioContext)(); if (actx.state === 'suspended') actx.resume(); } catch { /* ignore */ } }
export function beep(times = 2, freq = 880) {
  try {
    unlockAudio();
    if (actx) for (let i = 0; i < times; i++) {
      const o = actx.createOscillator(), g = actx.createGain();
      o.frequency.value = freq; o.connect(g); g.connect(actx.destination);
      const t = actx.currentTime + i * 0.28; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.4, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
      o.start(t); o.stop(t + 0.24);
    }
  } catch { /* ignore */ }
  try { navigator.vibrate?.([200, 100, 200]); } catch { /* ignore */ }
}
