// The calorie plan inside the app: reads the data, runs the morning step once a day, and saves your choices.
// Stored under one kv key, so it syncs with the rest of the settings and needs no new table.
import { useEffect } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { PLAN } from '../config/plan';
import type { ISODate } from '../types';
import { addDays } from './dates';
import { dailyTotals } from './macros';
import { markRemote } from './sync/track';
import { supabase, useSyncStatus } from './sync';
import { PLAN_KEY, clampGoalLb, newPlan, stepPlan, type PlanInput, type PlanState } from './calorieGoal';
import { WHOOP_COLS, readWhoopCache, writeWhoopCache, type WhoopCache, type WhoopDay } from './whoop';

/** Newest 40 rows: enough for 14 days, plus a fallback day if the band was off for a while. Saves a copy for offline. */
export async function loadWhoop(): Promise<WhoopCache | null> {
  const r = await supabase().from('whoop_daily').select(WHOOP_COLS).order('day', { ascending: false }).order('cycle_id', { ascending: false }).limit(40);
  if (r.error) return null;
  const c = { at: Date.now(), rows: r.data as unknown as WhoopDay[] };
  writeWhoopCache(c);
  return c;
}

export const readPlan = async (): Promise<PlanState | null> => (await db.kv.get(PLAN_KEY))?.value ?? null;
export const goalLbOf = (p: PlanState | null | undefined) => clampGoalLb(p?.goalLb ?? PLAN.body.goalLb);

export async function planInput(today: ISODate, p: PlanState | null): Promise<PlanInput> {
  const [diary, weighIns, sessions] = await Promise.all([
    db.diary.where('date').between(addDays(today, -30), today, true, true).toArray(), db.weighIns.toArray(), db.sessions.where('date').aboveOrEqual(addDays(today, -30)).toArray(),
  ]);
  const food = Object.fromEntries(Object.entries(dailyTotals(diary)).map(([d, m]) => [d, m.kcal]));
  return { today, whoop: readWhoopCache()?.rows ?? [], weighIns, sessions, food, goalLb: goalLbOf(p) };
}

/** The plan plus everything its rules look at. undefined while loading. */
export function usePlan(today: ISODate): { plan: PlanState; input: PlanInput } | undefined {
  return useLiveQuery(async () => { const p = await readPlan(); return { plan: p ?? newPlan(today), input: await planInput(today, p) }; }, [today]);
}

/** Save something you changed yourself. */
export async function changePlan(today: ISODate, fn: (p: PlanState) => void) {
  await db.transaction('rw', db.kv, async () => {
    const p = structuredClone((await readPlan()) ?? newPlan(today));
    fn(p);
    await db.kv.put({ key: PLAN_KEY, value: p });
  });
}

let running = false;
/** Set today's goal if it isn't set yet. `upload` is only true right after a good sync: a device that has not
 *  heard from the server keeps the result to itself, so it can never replace newer settings from another device. */
async function morningStep(today: ISODate, upload: boolean) {
  if (running) return;
  running = true;
  try {
    if (((await readPlan())?.date ?? '') >= today) return;
    if (upload) await Promise.race([loadWhoop().catch(() => null), new Promise((ok) => setTimeout(ok, 5000))]);
    const p = await readPlan();
    const next = stepPlan(p, await planInput(today, p));
    await db.transaction('rw', db.kv, async (tx) => {
      const row = await db.kv.get(PLAN_KEY);
      if (((row?.value as PlanState | undefined)?.date ?? '') >= today) return;
      // a mode or number changed while we were reading: leave it, the next pass picks it up
      if (JSON.stringify(row?.value ?? null) !== JSON.stringify(p)) return;
      if (!upload) markRemote(tx);
      await db.kv.put({ ...(row ?? {}), key: PLAN_KEY, value: next });
    });
  } finally { running = false; }
}

/** Runs in the app shell: once a day, after the first sync of the session (or after 10 s without one). */
export function PlanKeeper({ today }: { today: ISODate }) {
  const { state, ready } = useSyncStatus();
  const date = useLiveQuery(async () => (await readPlan())?.date ?? '', []);
  useEffect(() => {
    if (date === undefined || date >= today) return;
    if (ready && state !== 'syncing') { morningStep(today, state === 'synced'); return; }
    const t = setTimeout(() => morningStep(today, false), 10000);
    return () => clearTimeout(t);
  }, [date, today, state, ready]);
  return null;
}
