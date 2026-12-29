import { useEffect, useState, useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { today as todayISO, addDays } from './dates';
import { buildPlans, type Ctx, type DayPlan } from './schedule';
import { adaptiveTDEE, dayTargets, planTargets, type Targets } from './macros';
import { PLAN_KEY, goalOn, newPlan, type PlanState } from './calorieGoal';
import { guardrailStatus } from './analysis';
import type { Settings } from '../types';
import { undoable, undoEntry, lastUndoId } from './undo';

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

/** Nutrition engine: the calorie plan, plus the old TDEE + guardrail for days before it began. */
export function useEngine(today: string) {
  return useLiveQuery(async () => {
    const since = addDays(today, -40);
    const [diary, weighIns, sessions, plan] = await Promise.all([
      db.diary.where('date').between(since, today, true, true).toArray(), db.weighIns.toArray(), db.sessions.where('date').aboveOrEqual(addDays(today, -28)).toArray(), db.kv.get(PLAN_KEY),
    ]);
    const tdee = adaptiveTDEE(diary, weighIns, today);
    const guard = guardrailStatus(weighIns, sessions, today);
    return { tdee, guard, plan: (plan?.value as PlanState | undefined) ?? newPlan(today) };
  }, [today]);
}

export function targetsFor(settings: Settings, plan: DayPlan | undefined, engine: { tdee: number | null; guard: { active: boolean }; plan: PlanState } | undefined): Targets {
  const tier = plan?.tier ?? 'base';
  const kcal = plan && engine ? goalOn(engine.plan, plan.date) : null;
  if (kcal != null) return planTargets(settings, kcal, tier, !!plan?.practice || tier === 'practice');
  return dayTargets(settings, tier, engine?.tdee ?? null, !!engine?.guard.active, !!plan?.practice || tier === 'practice');
}

// ---------- toast (with optional Undo) ----------
export interface ToastMsg { id: number; text: string; action?: { label: string; run: () => void } }
type Listener = (m: ToastMsg) => void;
const listeners = new Set<Listener>();
let tid = 0;
export function toast(text: string, action?: ToastMsg['action']) { const m = { id: ++tid, text, action }; listeners.forEach((l) => l(m)); }
export function useToast(): [ToastMsg | null, () => void] {
  const [msg, setMsg] = useState<ToastMsg | null>(null);
  useEffect(() => {
    let t: any;
    const l: Listener = (m) => { setMsg(m); clearTimeout(t); t = setTimeout(() => setMsg(null), m.action ? 5000 : 2600); };
    listeners.add(l); return () => { listeners.delete(l); clearTimeout(t); };
  }, []);
  return [msg, () => setMsg(null)];
}
/** Do an everyday action instantly and offer Undo for ~5 seconds. */
export async function act<T>(label: string, fn: () => Promise<T>): Promise<T> {
  const out = await undoable(label, fn);
  const id = lastUndoId();
  if (id) toast(label, { label: 'Undo', run: () => { undoEntry(id).then((ok) => ok && toast('Undone')); } });
  return out;
}

/** false only when the device clearly has no camera (most laptops without one); unknown counts as yes */
export function useHasCamera() {
  const [has, setHas] = useState(true);
  useEffect(() => { const md = navigator.mediaDevices; if (!md?.enumerateDevices) { setHas(false); return; } md.enumerateDevices().then((ds) => setHas(ds.some((d) => d.kind === 'videoinput'))).catch(() => {}); }, []);
  return has;
}

export function useOnline() {
  const [on, setOn] = useState(navigator.onLine);
  useEffect(() => { const a = () => setOn(true), b = () => setOn(false); addEventListener('online', a); addEventListener('offline', b); return () => { removeEventListener('online', a); removeEventListener('offline', b); }; }, []);
  return on;
}

/** Beep + vibrate (iOS Safari ignores vibrate; beep via WebAudio). */
let actx: AudioContext | null = null;
export function unlockAudio() { try { actx = actx ?? new (window.AudioContext || (window as any).webkitAudioContext)(); if (actx.state === 'suspended') actx.resume(); } catch { /* ignore */ } }
let soundOn = true;
export function setSoundOn(v: boolean) { soundOn = v; }
export function beep(times = 2, freq = 880) {
  if (!soundOn) return;
  try {
    unlockAudio();
    if (actx) for (let i = 0; i < times; i++) {
      const o = actx.createOscillator(), g = actx.createGain();
      o.frequency.value = freq; o.connect(g); g.connect(actx.destination);
      const t = actx.currentTime + i * 0.28; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.4, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
      o.start(t); o.stop(t + 0.24);
    }
  } catch { /* ignore */ }
}
