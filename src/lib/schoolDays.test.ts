import 'fake-indexeddb/auto';
import { describe, it, expect, beforeAll } from 'vitest';
import { db } from '../db';
import { defaultSchoolTemplate, setSchoolDay, getSchoolDays, buildDraft } from './lift';
import { DEFAULT_SETTINGS } from '../db';
import { DEFAULT_SCHEDULE } from '../data/schedule';
import type { Ctx } from './schedule';

let mon = 0, wed = 0, thu = 0;
beforeAll(async () => {
  await db.settings.put(DEFAULT_SETTINGS);
  const ex = (name: string, exId: string) => ({ name, exId, sets: 3, reps: '3 x 8' });
  mon = (await db.templates.add({ name: 'Monday lift', kind: 'school', exercises: [ex('Bench press', 'bench')] })) as number;
  wed = (await db.templates.add({ name: 'Wednesday lift', kind: 'school', exercises: [ex('Back squat', 'back-squat')] })) as number;
  thu = (await db.templates.add({ name: 'Thursday lift', kind: 'school', exercises: [ex('Power clean', 'power-clean')] })) as number;
});

describe('school lift per weekday', () => {
  it('uses the template assigned to that weekday', async () => {
    await setSchoolDay(1, mon); await setSchoolDay(3, wed); await setSchoolDay(4, thu);
    expect((await defaultSchoolTemplate('2026-12-07'))?.name).toBe('Monday lift');    // Monday
    expect((await defaultSchoolTemplate('2026-12-02'))?.name).toBe('Wednesday lift'); // Wednesday
    expect((await defaultSchoolTemplate('2026-12-03'))?.name).toBe('Thursday lift');  // Thursday
  });
  it('a weekday with nothing assigned stays empty once others are set (no other day\'s lift)', async () => {
    expect(await defaultSchoolTemplate('2026-12-04')).toBeUndefined();
    const w = await buildDraft({ settings: { ...DEFAULT_SETTINGS, schedule: DEFAULT_SCHEDULE }, events: [], overrides: [], sessions: [], resolutions: [], today: '2026-12-01' } as Ctx, '2026-12-04', 'school');
    expect(w?.exercises).toEqual([]);
  });
  it('before any weekday is assigned, the newest school template is used (old behaviour)', async () => {
    await db.kv.delete('schoolTplByDow');
    expect((await defaultSchoolTemplate('2026-12-07'))?.name).toBe('Thursday lift');
    await setSchoolDay(1, mon); await setSchoolDay(3, wed); await setSchoolDay(4, thu);
  });
  it('assigning moves a weekday and can be cleared', async () => {
    await setSchoolDay(4, wed);
    expect((await getSchoolDays())[4]).toBe(wed);
    await setSchoolDay(4, null);
    expect((await getSchoolDays())[4]).toBeUndefined();
    await setSchoolDay(4, thu);
  });
  it("the school day's workout is prebuilt from that day's template", async () => {
    const ctx = { settings: { ...DEFAULT_SETTINGS, schedule: DEFAULT_SCHEDULE }, events: [], overrides: [], sessions: [], resolutions: [], today: '2026-12-01' } as Ctx;
    const w = await buildDraft(ctx, '2026-12-02', 'school');
    expect(w?.name).toBe('Wednesday lift');
    expect(w?.exercises.map((e) => e.exId)).toEqual(['back-squat']);
    expect((await buildDraft(ctx, '2026-12-03', 'school'))?.exercises.map((e) => e.exId)).toEqual(['power-clean']);
  });
});
