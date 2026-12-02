// Runs only inside the Recomp Mac app. Hands today's food and water totals to the app,
// which saves them to a local file the Übersicht widget reads. Does nothing in a browser.
import { useEffect } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { useToday, useCtx, usePlans, useEngine, targetsFor } from '../lib/hooks';
import { sumMacros } from '../lib/macros';
import { getSyncStatus } from '../lib/sync';

export interface TodaySnapshot {
  date: string;
  updated: number;
  eaten: { kcal: number; p: number; c: number; f: number };
  target: { kcal: number; p: number; c: number; f: number };
  water: { oz: number; goal: number };
  sync: string;
}

type Bridge = { writeToday: (s: TodaySnapshot) => void };
export const desktopBridge = (): Bridge | undefined => (window as unknown as { recompDesktop?: Bridge }).recompDesktop;

export function DesktopBridge() {
  const today = useToday();
  const ctx = useCtx(today);
  const plans = usePlans(ctx, [today]);
  const engine = useEngine(today);
  const entries = useLiveQuery(() => db.diary.where('date').equals(today).toArray(), [today]);
  const water = useLiveQuery(() => db.waterLog.where('date').equals(today).toArray(), [today]);

  const plan = plans?.[today];
  const snap: TodaySnapshot | null = ctx && plan && entries && water ? (() => {
    const t = targetsFor(ctx.settings, plan, engine);
    const e = sumMacros(entries);
    const r = (n: number) => Math.round(n);
    return {
      date: today,
      updated: 0,
      eaten: { kcal: r(e.kcal), p: r(e.p), c: r(e.c), f: r(e.f) },
      target: { kcal: r(t.kcal), p: r(t.p), c: r(t.c), f: r(t.f) },
      water: { oz: water.reduce((a, w) => a + w.oz, 0), goal: plan.practice ? ctx.settings.waterGoalPractice : ctx.settings.waterGoal },
      sync: getSyncStatus().state,
    };
  })() : null;

  const key = snap ? JSON.stringify(snap) : '';
  useEffect(() => {
    if (!snap) return;
    const send = () => desktopBridge()?.writeToday({ ...snap, sync: getSyncStatus().state, updated: Date.now() });
    send();
    // keep the "updated" time fresh so the widget can tell the app is still running
    const id = setInterval(send, 60_000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return null;
}
