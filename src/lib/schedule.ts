// Weekly schedule resolution: base template -> user overrides -> event rules -> rotation projection.
import type { Settings, CalEvent, DayOverride, Session, SlotResolution, SlotKind, ISODate, DayTemplate, MacroTier } from '../types';
import { addDays, dow, weekStart, daysBetween, inRange, weekDates } from './dates';
import { SPLIT_BASE } from '../data/exercises';
import { ALL_CARDIO, cardioList, type CardioOption } from '../data/cardio';

export interface Ctx {
  settings: Settings; events: CalEvent[]; overrides: DayOverride[]; sessions: Session[]; resolutions: SlotResolution[]; today: ISODate;
}
export type DayStatus = 'done' | 'missed' | 'replaced' | 'skipped' | 'moved' | 'planned' | 'rest' | 'partial';
export type DayType = 'Practice' | 'Lift' | 'Cardio' | 'Rest' | 'Tournament' | 'Game' | 'Travel' | 'Sick';

export interface DayPlan {
  date: ISODate; base: DayTemplate; slot: SlotKind; splitDay?: 1 | 2 | 3 | 4; label: string; tier: MacroTier;
  practice: boolean; practiceNote?: string; events: CalEvent[]; banners: string[]; reminders: string[];
  cardio?: CardioOption; walkingCounts?: boolean; mobility?: string; optional?: string;
  sessions: Session[]; status: DayStatus; dayType: DayType; isLift: boolean; restDay: boolean; note?: string;
}

export const isLiftSlot = (s: SlotKind) => s === 'school' || s === 'upper' || s === 'lower';
export const isCardioSlot = (s: SlotKind) => s === 'cardio1' || s === 'cardio2';

function eventsOn(ctx: Ctx, d: ISODate) { return ctx.events.filter((e) => inRange(d, e.start, e.end)); }
const isGameDay = (ctx: Ctx, d: ISODate) => eventsOn(ctx, d).some((e) => e.type === 'tournament' || e.type === 'game');
function gameWeek(ctx: Ctx, d: ISODate) { return weekDates(d).some((x) => isGameDay(ctx, x)); }

export function weekIndex(ctx: Ctx, d: ISODate) { return Math.floor(daysBetween(weekStart(ctx.settings.rotationStart), weekStart(d)) / 7); }

export function cardioOptionFor(ctx: Ctx, d: ISODate, slot: 'cardio1' | 'cardio2', chosen?: string): CardioOption {
  if (chosen) { const c = ALL_CARDIO.find((x) => x.id === chosen && x.slot === slot); if (c) return c; }
  const list = cardioList(slot, !!ctx.settings.ankleSafe);
  const n = list.length;
  const i = ((weekIndex(ctx, d) % n) + n) % n;
  return slot === 'cardio1' || ctx.settings.ankleSafe ? list[i] : list[0];
}

/** Every other week the upper and lower split days trade places (e.g. Tue upper / Sat lower,
 *  then Tue lower / Sat upper), counted from the rotation start week. */
export function alternated(ctx: Ctx, d: ISODate, base: DayTemplate): DayTemplate {
  if (!ctx.settings.alternateSplits || (base.slot !== 'upper' && base.slot !== 'lower') || weekIndex(ctx, d) % 2 === 0) return base;
  const slot = base.slot === 'upper' ? 'lower' : 'upper';
  const label = base.label.replace(/\b(Upper|Lower)\b/, slot === 'upper' ? 'Upper' : 'Lower');
  return { ...base, slot, label };
}

/** Slot after user overrides and event rules (no rotation). */
export function resolveSlot(ctx: Ctx, d: ISODate) {
  const base = alternated(ctx, d, ctx.settings.schedule[dow(d)]);
  const ov = ctx.overrides.find((o) => o.date === d);
  let slot: SlotKind = ov?.slot !== undefined && ov.slot !== null ? ov.slot : ov?.slot === null ? 'rest' : base.slot;
  let tier: MacroTier = base.tier;
  let practice = base.practice;
  let label = base.label;
  const banners: string[] = [];
  const reminders = [...base.reminders];
  let walkingCounts = false;
  let mobility: string | undefined;
  let dayType: DayType = practice ? 'Practice' : isLiftSlot(slot) ? 'Lift' : isCardioSlot(slot) ? 'Cardio' : 'Rest';
  const restDay = !!ov?.restDay;
  if (ov?.slot !== undefined && ov.slot !== base.slot) {
    label = ov.slot === 'upper' ? 'Upper split (moved)' : ov.slot === 'lower' ? 'Lower split (moved)' : isCardioSlot(ov.slot ?? 'rest') ? 'Cardio (moved)' : ov.note || 'Rest';
    if (isLiftSlot(slot)) dayType = practice ? 'Practice' : 'Lift';
    else if (isCardioSlot(slot)) dayType = practice ? 'Practice' : 'Cardio';
    else dayType = practice ? 'Practice' : 'Rest';
  }
  if (restDay) { slot = 'rest'; tier = 'base'; label = 'Rest day'; dayType = practice ? 'Practice' : 'Rest'; }

  const evs = eventsOn(ctx, d);
  const next = addDays(d, 1);
  for (const e of evs) {
    if (e.type === 'sick') { slot = 'rest'; practice = false; tier = 'base'; label = 'Sick / skip: rest and recover'; dayType = 'Sick'; reminders.length = 0; }
    if (e.type === 'travel') {
      if (isLiftSlot(slot)) { label = `${e.title}: lift skipped`; slot = 'rest'; }
      else if (isCardioSlot(slot)) { label = `${e.title}: walking counts as cardio`; slot = 'rest'; walkingCounts = true; }
      else label = e.title;
      dayType = 'Travel'; practice = false;
      banners.push('Travel: order protein first (grilled chicken, steak, burgers, salmon), then add carbs. Keep a protein bar in your bag.');
    }
    if (e.type === 'tournament' || e.type === 'game') {
      slot = 'rest'; practice = false; tier = 'practice'; label = `${e.title}: no lifting, games count as cardio`; dayType = e.type === 'game' ? 'Game' : 'Tournament';
      banners.push('Game-day fueling: carb-heavy meal 3-4 h before the first game. Between games: bananas, PB&J, pretzels, sports drink. After: protein + a real meal.');
    }
    if (e.type === 'sushi') banners.push('Sushi tonight: breakfast and lunch are protein-forward, dinner macros are reserved.');
  }
  if (!isGameDay(ctx, d) && isGameDay(ctx, next)) {
    if (slot === 'lower') { slot = 'rest'; label = 'Day before games: lower lift waits (stays next in line)'; }
    if (isCardioSlot(slot)) { slot = 'rest'; mobility = '10 min easy mobility (hips, groin, hamstrings, T-spine)'; label = 'Day before games: 10 min mobility instead of cardio'; }
    reminders.push('Bigger carb dinner tonight (rice, pasta, bagels).');
    if (dayType === 'Cardio' || dayType === 'Lift') dayType = 'Rest';
  }
  if (slot === 'cardio1' && gameWeek(ctx, d)) { slot = 'rest'; mobility = '10 min mobility (game week: no intervals)'; label = 'Game week: no intervals, 10 min mobility'; dayType = 'Rest'; }
  // Monday after a tournament
  if (dow(d) === 1 && evs.length === 0 && [addDays(d, -1), addDays(d, -2)].some((x) => eventsOn(ctx, x).some((e) => e.type === 'tournament'))) {
    reminders.push('After the tournament: easy mobility if you are sore.');
  }
  return { base, slot, tier, practice, label, banners, reminders, walkingCounts, mobility, dayType, restDay, evs, ov };
}

/** Next split day in rotation, from completed sessions only. */
export function nextInRotation(ctx: Ctx, kind: 'upper' | 'lower', beforeOrOn?: ISODate): 1 | 2 | 3 | 4 {
  const done = ctx.sessions
    .filter((s) => s.kind === 'split' && s.status === 'done' && s.splitDay && (kind === 'upper' ? s.splitDay % 2 === 1 : s.splitDay % 2 === 0) && (!beforeOrOn || s.date <= beforeOrOn))
    .sort((a, b) => (a.date + (a.finishedAt ?? 0)).localeCompare(b.date + (b.finishedAt ?? 0)) || (a.finishedAt ?? 0) - (b.finishedAt ?? 0));
  const last = done[done.length - 1]?.splitDay;
  if (kind === 'upper') return last === 1 ? 3 : 1;
  return last === 2 ? 4 : 2;
}

/** Build plans for a list of dates (any order). Projects rotation from today forward. */
export function buildPlans(ctx: Ctx, dates: ISODate[]): Record<ISODate, DayPlan> {
  const out: Record<ISODate, DayPlan> = {};
  const maxDate = dates.reduce((m, d) => (d > m ? d : m), ctx.today);
  // projection
  const proj: Record<ISODate, 1 | 2 | 3 | 4> = {};
  let nu = nextInRotation(ctx, 'upper', addDays(ctx.today, -1));
  let nl = nextInRotation(ctx, 'lower', addDays(ctx.today, -1));
  for (let d = ctx.today; d <= maxDate; d = addDays(d, 1)) {
    const r = resolveSlot(ctx, d);
    const doneSplit = ctx.sessions.find((s) => s.date === d && s.kind === 'split' && s.status === 'done');
    if (doneSplit?.splitDay) {
      proj[d] = doneSplit.splitDay;
      if (doneSplit.splitDay % 2) nu = doneSplit.splitDay === 1 ? 3 : 1; else nl = doneSplit.splitDay === 2 ? 4 : 2;
      continue;
    }
    if (r.slot === 'upper') { proj[d] = nu; if (d !== ctx.today || true) nu = nu === 1 ? 3 : 1; }
    if (r.slot === 'lower') { proj[d] = nl; nl = nl === 2 ? 4 : 2; }
  }
  for (const d of dates) out[d] = planFor(ctx, d, proj[d]);
  return out;
}

function planFor(ctx: Ctx, d: ISODate, projected?: 1 | 2 | 3 | 4): DayPlan {
  const r = resolveSlot(ctx, d);
  const sessions = ctx.sessions.filter((s) => s.date === d);
  const done = sessions.filter((s) => s.status === 'done');
  const res = ctx.resolutions.filter((x) => x.date === d);
  let splitDay: DayPlan['splitDay'];
  const doneSplit = done.find((s) => s.kind === 'split');
  if (doneSplit?.splitDay) splitDay = doneSplit.splitDay;
  else if (projected) splitDay = projected;
  let label = r.label;
  if ((r.slot === 'upper' || r.slot === 'lower') && splitDay) label = `${SPLIT_BASE[splitDay].name}: ${SPLIT_BASE[splitDay].focus}`;
  else if (r.slot === 'upper' || r.slot === 'lower') label = r.slot === 'upper' ? 'Upper split slot' : 'Lower split slot';
  let cardio: CardioOption | undefined;
  if (isCardioSlot(r.slot)) cardio = cardioOptionFor(ctx, d, r.slot as 'cardio1' | 'cardio2', done.find((s) => s.kind === 'cardio')?.cardio?.option);

  let status: DayStatus = 'planned';
  const replaced = done.find((s) => s.relation === 'replaced') || res.find((x) => x.status === 'replaced');
  const slotDone = done.some((s) => s.relation !== 'extra' && (
    (r.slot === 'school' && (s.kind === 'school' || s.kind === 'custom')) ||
    ((r.slot === 'upper' || r.slot === 'lower') && s.kind === 'split') ||
    (isCardioSlot(r.slot) && s.kind === 'cardio')));
  if (replaced) status = 'replaced';
  else if (slotDone) status = 'done';
  else if (res.some((x) => x.status === 'moved')) status = 'moved';
  else if (res.some((x) => x.status === 'skipped')) status = 'skipped';
  else if (r.slot === 'rest') status = done.length ? 'done' : 'rest';
  else if (d < ctx.today && d >= ctx.settings.rotationStart) status = 'missed';
  else if (d < ctx.settings.rotationStart && d < ctx.today) status = done.length ? 'done' : 'rest';

  return {
    date: d, base: r.base, slot: r.slot, splitDay: r.slot === 'upper' || r.slot === 'lower' || doneSplit ? splitDay : undefined,
    label, tier: r.tier, practice: r.practice, practiceNote: r.practice ? r.base.practiceNote : undefined,
    events: r.evs, banners: r.banners, reminders: r.reminders, cardio, walkingCounts: r.walkingCounts, mobility: r.mobility,
    optional: r.slot === r.base.slot ? r.base.optional : undefined,
    sessions, status, dayType: r.dayType, isLift: isLiftSlot(r.slot), restDay: r.restDay,
    note: replaced ? `Replaced: did ${(done.find((s) => s.relation === 'replaced')?.name) ?? (replaced as SlotResolution).note ?? 'another workout'}` : undefined,
  };
}

export function liftCountInWeek(ctx: Ctx, d: ISODate, extra?: { date: ISODate; slot: SlotKind }[]): number {
  return weekDates(d).filter((x) => {
    const e = extra?.find((y) => y.date === x);
    return isLiftSlot(e ? e.slot : resolveSlot(ctx, x).slot);
  }).length;
}

/** Past split slots (rotationStart..yesterday) with nothing logged and no decision yet. */
export function findMissedSplits(ctx: Ctx): { date: ISODate; kind: 'upper' | 'lower'; splitDay: 1 | 2 | 3 | 4 }[] {
  const out: { date: ISODate; kind: 'upper' | 'lower'; splitDay: 1 | 2 | 3 | 4 }[] = [];
  const from = ctx.settings.rotationStart;
  const start = addDays(ctx.today, -10) > from ? addDays(ctx.today, -10) : from;
  for (let d = start; d < ctx.today; d = addDays(d, 1)) {
    const r = resolveSlot(ctx, d);
    if (r.slot !== 'upper' && r.slot !== 'lower') continue;
    const done = ctx.sessions.some((s) => s.date === d && s.status === 'done' && (s.kind === 'split' || s.relation === 'replaced'));
    if (done || ctx.resolutions.some((x) => x.date === d)) continue;
    out.push({ date: d, kind: r.slot, splitDay: nextInRotation(ctx, r.slot) });
  }
  return out;
}

export interface MovePlan { target: ISODate | null; overrides: DayOverride[]; note: string }

/**
 * Find where a split session can go: next free day (rest, or a cardio day which swaps).
 * Rules: never stack two lifts, never a lower day before a game, max 5 lift days/week,
 * never two cardio days in a row, skip event-blocked days.
 */
export function planMove(ctx: Ctx, kind: 'upper' | 'lower', from: ISODate, opts: { searchFrom: ISODate; restFrom?: boolean }): MovePlan {
  for (let i = 0; i < 7; i++) {
    const d = addDays(opts.searchFrom, i);
    if (d === from) continue;
    const r = resolveSlot(ctx, d);
    const blocked = r.evs.some((e) => e.type !== 'sushi') || r.restDay;
    if (blocked) continue;
    if (isLiftSlot(r.slot)) continue;
    if (kind === 'lower' && isGameDay(ctx, addDays(d, 1))) continue;
    if (r.slot === 'rest' && r.mobility) continue; // day-before-game mobility days stay easy
    const sameWeek = weekStart(d) === weekStart(from);
    const extra = [{ date: d, slot: kind as SlotKind }, ...(sameWeek ? [{ date: from, slot: 'rest' as SlotKind }] : [])];
    if (liftCountInWeek(ctx, d, extra) > 5) continue;
    const overrides: DayOverride[] = [{ date: d, slot: kind, note: `Moved from ${from}` }];
    let note = `Moved to ${d}.`;
    if (isCardioSlot(r.slot)) {
      // swap: cardio goes to the original day when possible, never back-to-back with another cardio day
      const canTake = from >= ctx.today && !opts.restFrom &&
        !isCardioSlot(resolveSlot(ctx, addDays(from, -1)).slot) && !isCardioSlot(resolveSlot(ctx, addDays(from, 1)).slot);
      if (canTake) { overrides.push({ date: from, slot: r.slot, note: 'Cardio swapped here' }); note += ' Cardio swapped to the original day.'; }
      else note += ' That day\'s cardio is skipped this week (no back-to-back cardio).';
    }
    return { target: d, overrides, note };
  }
  return { target: null, overrides: [], note: 'No free day in the next week - skipping it. It stays next in the rotation.' };
}
