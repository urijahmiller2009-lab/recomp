import { db } from '../db';
import type { ISODate, DayOverride } from '../types';
import { planMove, resolveSlot, isLiftSlot, isCardioSlot, type Ctx } from './schedule';
import { addDays } from './dates';

async function putOverride(o: DayOverride) {
  const cur = await db.overrides.get(o.date);
  await db.overrides.put({ ...cur, ...o });
}

/** "Rest today": move today's split to the next free day (or skip), and switch to rest-day macros. */
export async function restToday(ctx: Ctx, date: ISODate): Promise<string> {
  const r = resolveSlot(ctx, date);
  let msg = 'Rest day set. Macros switched to rest-day.';
  if (r.slot === 'upper' || r.slot === 'lower') {
    const mv = planMove(ctx, r.slot, date, { searchFrom: addDays(date, 1), restFrom: true });
    for (const o of mv.overrides) await putOverride(o);
    await db.resolutions.add({ date, status: mv.target ? 'moved' : 'skipped', movedTo: mv.target ?? undefined, note: 'Rest today' });
    msg = mv.target ? `Rest day. ${r.slot === 'upper' ? 'Upper' : 'Lower'} session ${mv.note.toLowerCase()}` : `Rest day. ${mv.note}`;
  } else if (isLiftSlot(r.slot)) {
    await db.resolutions.add({ date, status: 'skipped', note: 'Rest today' });
  }
  await putOverride({ date, restDay: true });
  return msg;
}

export async function undoRest(date: ISODate) {
  const o = await db.overrides.get(date);
  if (o) await db.overrides.put({ ...o, restDay: false });
  const res = await db.resolutions.where('date').equals(date).toArray();
  for (const x of res) if (x.note === 'Rest today') {
    if (x.movedTo) { const m = await db.overrides.get(x.movedTo); if (m?.note?.startsWith('Moved from')) await db.overrides.delete(x.movedTo); }
    await db.resolutions.delete(x.id!);
  }
}

export type MissedChoice = 'today' | 'move' | 'skip';
export async function resolveMissed(ctx: Ctx, missed: { date: ISODate; kind: 'upper' | 'lower' }, choice: MissedChoice): Promise<string> {
  if (choice === 'skip') { await db.resolutions.add({ date: missed.date, status: 'skipped' }); return 'Skipped. It stays next in the rotation.'; }
  if (choice === 'today') {
    const r = resolveSlot(ctx, ctx.today);
    if (isLiftSlot(r.slot)) return 'You already have a lift today - never stack two lifts. Try "Move it".';
    await putOverride({ date: ctx.today, slot: missed.kind, note: `Make-up from ${missed.date}` });
    await db.resolutions.add({ date: missed.date, status: 'moved', movedTo: ctx.today });
    return isCardioSlot(r.slot) ? 'Lift moved to today; today\'s cardio is skipped (no back-to-back cardio).' : 'Lift moved to today.';
  }
  const mv = planMove(ctx, missed.kind, missed.date, { searchFrom: addDays(ctx.today, 1) });
  for (const o of mv.overrides) await putOverride(o);
  await db.resolutions.add({ date: missed.date, status: mv.target ? 'moved' : 'skipped', movedTo: mv.target ?? undefined });
  return mv.note;
}
