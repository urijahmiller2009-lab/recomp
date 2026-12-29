import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach } from 'vitest';
import { RecompDB, DEFAULT_SETTINGS } from '../../db';
import { installTracking } from './track';
import { SyncCore, type Remote } from './core';

/** In-memory server with the same rules as Supabase + the fit_last_write_wins trigger. */
class FakeServer {
  tables = new Map<string, Map<string, any>>();
  clock = Date.parse('2026-12-01T12:00:00Z');
  online = true;
  calls = 0;
  t(n: string) { return this.tables.get(n) ?? this.tables.set(n, new Map()).get(n)!; }
  tick() { return new Date(++this.clock).toISOString(); }
  remote(user: string): Remote {
    const need = () => { this.calls++; if (!this.online) throw new Error('Failed to fetch'); };
    return {
      user: () => user,
      upsert: async (table, rows) => { need(); for (const r of rows) { const ex = this.t(table).get(r.id); if (ex?.modified_at && r.modified_at && r.modified_at < ex.modified_at) continue; this.t(table).set(r.id, { ...ex, ...r, updated_at: this.tick() }); } },
      softDelete: async (table, ids, at) => { need(); for (const id of ids) { const ex = this.t(table).get(id); if (!ex || (ex.modified_at && at < ex.modified_at)) continue; this.t(table).set(id, { ...ex, deleted_at: at, modified_at: at, updated_at: this.tick() }); } },
      since: async (table, after) => { need(); return [...this.t(table).values()].filter((r) => r.updated_at > after).sort((a, b) => a.updated_at.localeCompare(b.updated_at)); },
      byIds: async (table, col, ids) => { need(); return [...this.t(table).values()].filter((r) => ids.includes(r[col])); },
      count: async (table) => { need(); return [...this.t(table).values()].filter((r) => !r.deleted_at).length; },
    };
  }
  live(table: string) { return [...this.t(table).values()].filter((r) => !r.deleted_at); }
}

let n = 0;
async function device(server: FakeServer) {
  const db = new RecompDB(`dev-${++n}`); installTracking(db);
  await db.open();
  await db.settings.put({ ...DEFAULT_SETTINGS });
  return { db, sync: new SyncCore(db, server.remote('user-1')) };
}
const food = { date: '2026-12-01', meal: 'snack' as const, name: 'Chobani drink', servings: 1, macros: { kcal: 140, p: 20, c: 10, f: 2 }, ts: 1 };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('sync', () => {
  let server: FakeServer;
  beforeEach(() => { server = new FakeServer(); });

  it('first sign-in: phone uploads, a new computer downloads (no duplicates)', async () => {
    const phone = await device(server);
    await phone.db.diary.add({ ...food });
    await phone.db.weighIns.put({ date: '2026-12-01', lb: 186 });
    await phone.db.events.add({ type: 'travel', title: 'Trip', start: '2026-12-04', end: '2026-12-06' });
    let backupMade = false;
    expect(await phone.sync.firstSync(async () => { backupMade = true; return '{}'; })).toBe('upload');
    expect(backupMade).toBe(true);
    expect(await phone.db.backups.count()).toBe(1);
    expect(server.live('fit_food_log')).toHaveLength(1);
    expect(server.live('fit_body_metrics')[0].weight_lb).toBe(186);

    const computer = await device(server);
    await computer.db.events.add({ type: 'travel', title: 'Trip', start: '2026-12-04', end: '2026-12-06' }); // starter data on the new device
    expect(await computer.sync.firstSync(async () => '{}')).toBe('download');
    expect(await computer.db.diary.count()).toBe(1);
    expect(await computer.db.events.count()).toBe(1);
    expect((await computer.db.weighIns.get('2026-12-01'))?.lb).toBe(186);
    // running the upload again (or on both devices) doesn't create duplicates
    await phone.sync.firstSync(async () => '{}');
    expect(server.live('fit_food_log')).toHaveLength(1);
    expect(server.live('fit_events')).toHaveLength(1);
  });

  it('a food logged on the phone appears on the computer, an edit on the computer comes back', async () => {
    const phone = await device(server), computer = await device(server);
    await phone.sync.firstSync(async () => '{}'); await computer.sync.firstSync(async () => '{}');
    const id = await phone.db.diary.add({ ...food });
    await phone.sync.push(); await computer.sync.pull();
    const onComputer = (await computer.db.diary.toArray())[0];
    expect(onComputer.name).toBe('Chobani drink');
    await wait(3);
    await computer.db.diary.update(onComputer.id!, { servings: 2 });
    await computer.sync.push(); await phone.sync.pull();
    expect((await phone.db.diary.get(id))?.servings).toBe(2);
    expect((await phone.db.diary.get(id) as any)?.dirty).toBe(0);
  });

  it('last write wins by edit time, even when the older edit uploads later', async () => {
    const phone = await device(server), computer = await device(server);
    await phone.sync.firstSync(async () => '{}');
    const id = await phone.db.diary.add({ ...food }); await phone.sync.push();
    await computer.sync.firstSync(async () => '{}');
    const cid = (await computer.db.diary.toArray())[0].id!;
    await wait(3);
    await phone.db.diary.update(id, { servings: 3 });          // phone edits first (offline)
    await wait(3);
    await computer.db.diary.update(cid, { servings: 5 });      // computer edits later
    await computer.sync.push();                                // computer uploads first
    await phone.sync.push();                                   // phone's older edit arrives late
    expect(server.live('fit_food_log')[0].servings).toBe(5);
    await phone.sync.pull();
    expect((await phone.db.diary.get(id))?.servings).toBe(5);
  });

  it('deletes sync as soft deletes and beat older edits', async () => {
    const phone = await device(server), computer = await device(server);
    await phone.sync.firstSync(async () => '{}');
    const id = await phone.db.diary.add({ ...food }); await phone.sync.push();
    await computer.sync.firstSync(async () => '{}');
    await wait(3);
    await phone.db.diary.delete(id);
    await wait(10); // tombstone is written after the transaction completes
    expect(await phone.db.tombstones.count()).toBe(1);
    await phone.sync.push();
    const row = [...server.t('fit_food_log').values()][0];
    expect(row.deleted_at).toBeTruthy();
    await computer.sync.pull();
    expect(await computer.db.diary.count()).toBe(0);
  });

  it('offline changes stay queued and upload when back online', async () => {
    const phone = await device(server);
    await phone.sync.firstSync(async () => '{}');
    server.online = false;
    await phone.db.waterLog.add({ date: '2026-12-01', oz: 16, ts: 1 });
    await expect(phone.sync.push()).rejects.toThrow();
    expect(((await phone.db.waterLog.toArray())[0] as any).dirty).toBe(1);
    server.online = true;
    await phone.sync.push();
    expect(server.live('fit_water_log')).toHaveLength(1);
    expect(((await phone.db.waterLog.toArray())[0] as any).dirty).toBe(0);
  });

  it('workouts round-trip through fit_sessions + fit_sets + fit_exercises', async () => {
    const phone = await device(server), computer = await device(server);
    await phone.sync.firstSync(async () => '{}'); await computer.sync.firstSync(async () => '{}');
    const sid = await phone.db.sessions.add({ date: '2026-12-01', kind: 'split', splitDay: 1, name: 'Day 1', status: 'done', exercises: [
      { exId: 'bench', name: 'Bench press', sets: [{ w: 135, r: 8, done: true }, { w: 135, r: 7, done: true, pr: 'rep' }] },
      { exId: 'lat-raise', name: 'Lateral raises', group: 'A', sets: [{ w: 20, r: 12, done: true }] }] });
    await phone.sync.push();
    expect(server.live('fit_sets')).toHaveLength(3);
    expect(server.live('fit_sessions')[0].kind).toBe('split_upper');
    await computer.sync.pull();
    const s = (await computer.db.sessions.toArray())[0];
    expect(s.exercises.map((e) => `${e.exId}:${e.sets.map((x) => `${x.w}x${x.r}`).join(',')}`)).toEqual(['bench:135x8,135x7', 'lat-raise:20x12']);
    expect(s.exercises[0].sets[1].pr).toBe('rep');
    expect(s.exercises[1].group).toBe('A');
    // removing a set soft-deletes it on the server
    await wait(3);
    const cur = (await phone.db.sessions.get(sid))!;
    cur.exercises[0].sets.pop(); await phone.db.sessions.put(cur);
    await phone.sync.push(); await computer.sync.pull();
    expect(server.live('fit_sets')).toHaveLength(2);
    expect((await computer.db.sessions.toArray())[0].exercises[0].sets).toHaveLength(1);
  });

  it('settings and preferences sync, API key never leaves the device', async () => {
    const phone = await device(server), computer = await device(server);
    await phone.db.settings.update('main', { apiKey: 'sk-ant-secret', proteinTarget: 180, momPhone: '555-1234' });
    await phone.db.kv.put({ key: 'recipeFavs', value: ['b-steak-eggs'] });
    await phone.sync.firstSync(async () => '{}');
    expect(JSON.stringify([...server.t('fit_settings').values()])).not.toContain('sk-ant-secret');
    await computer.sync.firstSync(async () => '{}');
    const s = await computer.db.settings.get('main');
    expect(s?.proteinTarget).toBe(180);
    expect(s?.momPhone).toBe('555-1234');
    expect(s?.apiKey).toBeUndefined();
    expect((await computer.db.kv.get('recipeFavs'))?.value).toEqual(['b-steak-eggs']);
  });

  it('undo of a synced change syncs too', async () => {
    const { undoable, undoLast, installUndo } = await import('../undo');
    const phone = await device(server), computer = await device(server);
    installUndo(phone.db);
    await phone.sync.firstSync(async () => '{}'); await computer.sync.firstSync(async () => '{}');
    await undoable('add water', () => phone.db.waterLog.add({ date: '2026-12-01', oz: 24, ts: 2 }));
    await phone.sync.push(); await computer.sync.pull();
    expect(await computer.db.waterLog.count()).toBe(1);
    await wait(3);
    await undoLast();
    await wait(10);
    await phone.sync.push(); await computer.sync.pull();
    expect(await computer.db.waterLog.count()).toBe(0);
  });

  it('supplement checks: on, off and on again reach the other device, also when done offline', async () => {
    const phone = await device(server), computer = await device(server);
    await phone.sync.firstSync(async () => '{}'); await computer.sync.firstSync(async () => '{}');
    const key = '2026-12-01:magnesium', put = () => phone.db.suppLog.put({ key, date: '2026-12-01', itemId: 'magnesium', takenAt: Date.now() });
    const send = async () => { await phone.sync.push(); await computer.sync.pull(); return computer.db.suppLog.count(); };
    await put(); expect(await send()).toBe(1);
    await wait(3); await phone.db.suppLog.delete(key); await wait(3); expect(await send()).toBe(0);
    await put(); expect(await send()).toBe(1);
    await wait(3); await phone.db.suppLog.delete(key); await wait(3); await put(); await wait(3); // off and on before the next sync
    expect(await send()).toBe(1); await phone.sync.pull();
    expect(await phone.db.suppLog.count()).toBe(1);
    expect(server.t('fit_supplement_log').size).toBe(1);
  });

  it('a supplement list saved in the account replaces the built-in one', async () => {
    const phone = await device(server); await phone.sync.firstSync(async () => '{}');
    await server.remote('user-1').upsert('fit_supplements', [{ id: 'a', item_key: 'magnesium', name: 'Magnesium', kind: 'supp', when_taken: 'daily', note: null, dose: '145 mg', active: true, position: 0, deleted_at: null, modified_at: new Date().toISOString() }]);
    await phone.sync.pull();
    expect((await phone.db.kv.get('supps'))?.value).toEqual([{ id: 'magnesium', name: 'Magnesium', kind: 'supp', when: 'daily', note: undefined, dose: '145 mg', on: true }]);
  });
});
