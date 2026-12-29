// Sync core: push dirty rows, pull changed rows, first sign-in upload/download.
// Dexie stays the source of truth; the server keeps the newest edit (by device edit time) per row.
import type { Dexie, Table } from 'dexie';
import { SPECS, FOOD_SPEC, natId, iso, ms, nn, sessionKind, localKind, type Ctx, type Spec } from './specs';
import { markRemote, SYNCED, STORED, DEVICE_KV } from './track';
import { findExercise } from '../../data/exercises';

export interface Remote {
  user(): string | null;
  upsert(table: string, rows: any[]): Promise<void>;
  softDelete(table: string, ids: string[], at: string): Promise<void>;
  since(table: string, after: string): Promise<any[]>;
  byIds(table: string, col: string, ids: string[]): Promise<any[]>;
  count(table: string): Promise<number>;
  uploadPhoto?(path: string, blob: Blob): Promise<void>;
  downloadPhoto?(path: string): Promise<Blob | null>;
}

const DEVICE_SETTINGS = ['id', 'apiKey', 'usdaApiKey', 'lastTab', 'lastOpenDate', 'lastExport', 'mAt', 'dirty'];
/** Progress photos never leave the device. There is no switch for this on purpose. */
const SYNC_PHOTOS: boolean = false;
const GOAL_SETTINGS = ['heightIn', 'goalWeightLo', 'goalWeightHi', 'waistTarget', 'ratioTarget'];
const PULL_ORDER = ['fit_foods', 'fit_exercises', 'fit_food_log', 'fit_meal_ratings', 'fit_saved_meals', 'fit_grocery_items', 'fit_water_log', 'fit_events', 'fit_plan_overrides',
  'fit_prs', 'fit_templates', 'fit_macro_changes', 'fit_coach_messages', 'fit_checkins', 'fit_targets', 'fit_maxes', 'fit_max_history', 'fit_supplement_log', 'fit_meal_plans',
  'fit_pantry', 'fit_body_metrics', 'fit_recipes', 'fit_recipe_ingredients', 'fit_sessions', 'fit_sets', 'fit_settings', 'fit_goals', 'fit_supplements', 'fit_photos', 'fit_saved_dishes'];
/** Tables added after the first release: a project that hasn't run their migration yet just skips them. */
const OPTIONAL = new Set(['fit_saved_dishes']);

const pkOf = (t: Table<any, any>, row: any) => row[t.schema.primKey.keyPath as string];
const strip = (o: any, keys: string[]) => { const x = { ...o }; for (const k of keys) delete x[k]; for (const k of Object.keys(x)) if (k.startsWith('_')) delete x[k]; return x; };
const remoteTime = (r: any) => ms(r.modified_at) ?? ms(r.updated_at) ?? 0;

export class SyncCore {
  constructor(public db: Dexie, public remote: Remote, public store: { get(k: string): string | null; set(k: string, v: string): void } = memStore()) {}

  private user() { const u = this.remote.user(); if (!u) throw new Error('Not signed in'); return u; }
  private t(name: string) { return this.db.table(name) as Table<any, any>; }

  async ctx(): Promise<Ctx> {
    const user = this.user();
    const c: Ctx = { user, db: this.db, foodUid: new Map(), foodLocal: new Map() };
    for (const f of await this.t('foods').toArray()) { const id = await FOOD_SPEC.id(f, c); if (id) { c.foodUid.set(f.id, id); c.foodLocal.set(id, f.id); } }
    return c;
  }

  /** Remote-marked write: hooks don't mark it dirty, undo doesn't record it. */
  async apply(tables: string[], fn: () => Promise<void>) {
    await this.db.transaction('rw', tables.map((n) => this.t(n)), async (tx) => { markRemote(tx); await fn(); });
  }
  private async clearDirty(table: string, rows: any[], extra?: (row: any) => any) {
    const t = this.t(table);
    await this.apply([table], async () => {
      for (const r of rows) {
        const cur = await t.get(pkOf(t, r)); if (!cur) continue;
        await t.put({ ...cur, ...(extra?.(r) ?? {}), ...(cur.mAt === r.mAt ? { dirty: 0 } : {}) });
      }
    });
  }
  private dirty(table: string) { return this.t(table).filter((r: any) => r.dirty === 1).toArray(); }
  private base(c: Ctx, id: string, mAt?: number) { return { id, user_id: c.user, modified_at: iso(mAt ?? Date.now()), deleted_at: null }; }

  // ---------------- push ----------------
  async push(onProgress?: (done: number, total: number, label: string) => void): Promise<number> {
    const c = await this.ctx();
    let n = 0;
    const steps: [string, () => Promise<number>][] = [
      ['Deletes', () => this.pushTombstones(c)],
      ['Foods', () => this.pushSpec(c, FOOD_SPEC)],
      ...SPECS.filter((s) => s !== FOOD_SPEC).map((s) => [s.local, () => this.pushSpec(c, s)] as [string, () => Promise<number>]),
      ['Body stats', () => this.pushBody(c)],
      ['Recipes', () => this.pushRecipes(c)],
      ['Workouts', () => this.pushSessions(c)],
      ['Settings', () => this.pushSettings(c)],
      ['Photos', () => this.pushPhotos(c)],
    ];
    for (const [i, [label, f]] of steps.entries()) { onProgress?.(i, steps.length, label); n += await f(); }
    onProgress?.(steps.length, steps.length, 'Done');
    return n;
  }

  async pushSpec(c: Ctx, s: Spec): Promise<number> {
    const rows = await this.dirty(s.local);
    if (!rows.length) return 0;
    const out = [];
    for (const r of rows) out.push({ ...this.base(c, await s.id(r, c), r.mAt), ...(await s.toR(r, c)) });
    try { await this.remote.upsert(s.remote, out); }
    catch (e) { if (OPTIONAL.has(s.remote)) return 0; throw e; } // stays dirty; uploads once the table exists
    await this.clearDirty(s.local, rows);
    return rows.length;
  }

  async pushTombstones(c: Ctx): Promise<number> {
    const ts = await this.t('tombstones').toArray();
    if (!ts.length) return 0;
    const del: Record<string, { id: string; at: string }[]> = {};
    const add = (table: string, id: string, at: number) => (del[table] ??= []).push({ id, at: iso(at)! });
    const bodyDates = new Set<string>();
    for (const t of ts) {
      const spec = SPECS.find((s) => s.local === t.table);
      if (spec) add(spec.remote, await spec.id(t.row, c), t.at);
      else if (t.table === 'sessions' && t.row.uid) { add('fit_sessions', t.row.uid, t.at); for (const id of t.row._setIds ?? []) add('fit_sets', id, t.at); }
      else if (t.table === 'recipes') { const rid = await natId(c, `recipe:${t.row.id}`); add('fit_recipes', rid, t.at); for (let i = 0; i < (t.row._ingN ?? t.row.ingredients?.length ?? 0); i++) add('fit_recipe_ingredients', await natId(c, `ing:${t.row.id}:${i}`), t.at); }
      else if (t.table === 'weighIns' || t.table === 'measurements') bodyDates.add(t.row.date);
      else if (t.table === 'photos' && t.row.uid) add('fit_photos', t.row.uid, t.at);
      else if (t.table === 'kv' || t.table === 'groceryChecks' || t.table === 'settings') await this.touchSettings();
    }
    for (const [table, xs] of Object.entries(del)) {
      const byAt: Record<string, string[]> = {};
      for (const x of xs) (byAt[x.at] ??= []).push(x.id);
      for (const [at, ids] of Object.entries(byAt)) {
        try { await this.remote.softDelete(table, ids, at); } catch (e) { if (!OPTIONAL.has(table)) throw e; }
      }
    }
    if (bodyDates.size) await this.pushBodyDates(c, [...bodyDates]);
    await this.t('tombstones').bulkDelete(ts.map((t) => t.id));
    return ts.length;
  }
  private async touchSettings() { const s = await this.t('settings').get('main'); if (s && !s.dirty) await this.apply(['settings'], async () => { await this.t('settings').put({ ...s, dirty: 1, mAt: Date.now() }); }); }

  async pushBody(c: Ctx) {
    const dates = new Set([...(await this.dirty('weighIns')), ...(await this.dirty('measurements'))].map((r) => r.date));
    if (!dates.size) return 0;
    await this.pushBodyDates(c, [...dates]);
    return dates.size;
  }
  private async pushBodyDates(c: Ctx, dates: string[]) {
    const up: any[] = [], gone: string[] = [];
    const ws: any[] = [], mss: any[] = [];
    for (const d of dates) {
      const w = await this.t('weighIns').get(d), m = await this.t('measurements').get(d);
      const id = await natId(c, `body:${d}`);
      if (!w && !m) { gone.push(id); continue; }
      if (w) ws.push(w); if (m) mss.push(m);
      up.push({ ...this.base(c, id, Math.max(w?.mAt ?? 0, m?.mAt ?? 0) || Date.now()), measured_on: d, weight_lb: nn(w?.lb), waist_in: nn(m?.waist), shoulders_in: nn(m?.shoulders), body_fat_pct: nn(m?.bodyFatPct), notes: nn(m?.bfSource) });
    }
    if (up.length) await this.remote.upsert('fit_body_metrics', up);
    if (gone.length) await this.remote.softDelete('fit_body_metrics', gone, iso(Date.now())!);
    await this.clearDirty('weighIns', ws); await this.clearDirty('measurements', mss);
  }

  async pushRecipes(c: Ctx) {
    const rows = await this.dirty('recipes');
    if (!rows.length) return 0;
    const recs: any[] = [], ings: any[] = [], gone: string[] = [];
    for (const r of rows) {
      const rid = await natId(c, `recipe:${r.id}`);
      const rest = r.restaurant ? { ...r.restaurant, items: (r.restaurant.items ?? []).map((i: any) => ({ ...i, foodId: undefined, food: i.foodId != null ? c.foodUid.get(i.foodId) ?? null : null })) } : null;
      recs.push({ ...this.base(c, rid, r.mAt), recipe_key: r.id, name: r.name, tags: r.tags ?? [], servings: r.servings, serving_size: nn(r.servingSize), prep_min: nn(r.prepMin), cook_min: nn(r.cookMin),
        steps: r.steps ?? [], storage: nn(r.storage), summary: nn(r.summary), macros: nn(r.macros), restaurant: rest });
      const n = r.ingredients?.length ?? 0;
      for (let i = 0; i < n; i++) { const g = r.ingredients[i]; ings.push({ ...this.base(c, await natId(c, `ing:${r.id}:${i}`), r.mAt), recipe_id: rid, position: i, food_id: g.foodId != null ? c.foodUid.get(g.foodId) ?? null : null, food_key: g.food || null, servings: g.servings, amount: nn(g.amount), grams: nn(g.grams) }); }
      for (let i = n; i < (r._ingN ?? 0); i++) gone.push(await natId(c, `ing:${r.id}:${i}`));
    }
    await this.remote.upsert('fit_recipes', recs);
    if (ings.length) await this.remote.upsert('fit_recipe_ingredients', ings);
    if (gone.length) await this.remote.softDelete('fit_recipe_ingredients', gone, iso(Date.now())!);
    await this.clearDirty('recipes', rows, (r) => ({ _ingN: r.ingredients?.length ?? 0 }));
    return rows.length;
  }

  async pushSessions(c: Ctx) {
    const rows = await this.dirty('sessions');
    if (!rows.length) return 0;
    const custom = await this.t('customExercises').toArray();
    const known = await this.remote.since('fit_exercises', '1970-01-01T00:00:00Z');
    const nameTaken = new Map<string, string>(known.filter((e: any) => !e.deleted_at).map((e: any) => [String(e.name).toLowerCase(), e.id]));
    const exRows = new Map<string, any>(), sess: any[] = [], sets: any[] = [], gone: string[] = [];
    const setIds = new Map<string, string[]>();
    for (const s of rows) {
      for (const e of s.exercises ?? []) {
        if (exRows.has(e.exId)) continue;
        const id = await natId(c, `ex:${e.exId}`); const def = findExercise(e.exId, custom);
        let name = def.name; const owner = nameTaken.get(name.toLowerCase());
        if (owner && owner !== id) name = `${name} (${e.exId})`;
        nameTaken.set(name.toLowerCase(), id);
        exRows.set(e.exId, { ...this.base(c, id), name, slug: e.exId, category: s.kind === 'cardio' ? 'cardio' : 'lift', muscle_group: nn(def.muscles?.[0]), muscles: def.muscles ?? [], equipment: nn(def.equip), weight_step: nn(def.step), how_to: nn(def.howTo), substitutes: def.substitutes ?? [] });
      }
      const r = s.readiness ?? {}; const cd = s.cardio;
      const details = strip({ ...s, ex: (s.exercises ?? []).map((e: any) => ({ ...e, sets: e.sets.length })) }, ['id', 'uid', 'mAt', 'dirty', 'exercises']);
      sess.push({ ...this.base(c, s.uid, s.mAt), session_date: s.date, kind: sessionKind(s), name: s.name, split_day: nn(s.splitDay), category: nn(s.category), status: s.status, relation: nn(s.relation),
        started_at: iso(s.startedAt), finished_at: iso(s.finishedAt), duration_min: cd?.minutes ?? (s.startedAt && s.finishedAt ? Math.round((s.finishedAt - s.startedAt) / 60000) : null),
        avg_hr: nn(cd?.avgHr), whoop_recovery: nn(r.whoopRecovery), sleep_hours: nn(r.sleep), whoop_sleep_hours: nn(r.whoopSleep), soreness: nn(r.soreness), energy: nn(r.energy), pain: nn(r.pain), pain_note: nn(r.painNote),
        lighter: !!s.lighter, ai_review_pending: !!s.aiReviewPending, cardio_option: nn(cd?.option), cardio_machine: nn(cd?.machine), cardio_settings: nn(cd?.settings), planned_minutes: nn(cd?.plannedMinutes),
        goal_calories: nn(cd?.goalKcal), calories: nn(cd?.whoopKcal), machine_calories: nn(cd?.machineKcal), difficulty: cd?.difficulty >= 1 && cd?.difficulty <= 5 ? cd.difficulty : null, details });
      const ids: string[] = [];
      for (const [ei, e] of (s.exercises ?? []).entries()) for (const [si, x] of e.sets.entries()) {
        const id = await natId(c, `set:${s.uid}:${ei}:${si}`); ids.push(id);
        sets.push({ ...this.base(c, id, s.mAt), session_id: s.uid, exercise_id: exRows.get(e.exId).id, set_number: si + 1, reps: x.r || null, weight_lb: x.w || null, completed: !!x.done, is_warmup: false,
          exercise_order: ei, exercise_name: e.name, planned_exercise: nn(e.plannedExId), superset_group: nn(e.group), prescribed_reps: nn(e.reps), pct_note: nn(e.pctNote), exercise_note: nn(e.note), is_addon: !!e.addon, pr: nn(x.pr) });
      }
      setIds.set(s.uid, ids);
      for (const old of s._setIds ?? []) if (!ids.includes(old)) gone.push(old);
    }
    if (exRows.size) await this.remote.upsert('fit_exercises', [...exRows.values()]);
    await this.remote.upsert('fit_sessions', sess);
    if (sets.length) await this.remote.upsert('fit_sets', sets);
    if (gone.length) await this.remote.softDelete('fit_sets', gone, iso(Date.now())!);
    await this.clearDirty('sessions', rows, (r) => ({ _setIds: setIds.get(r.uid) }));
    return rows.length;
  }

  async pushSettings(c: Ctx) {
    const s = await this.t('settings').get('main');
    const kv = (await this.t('kv').toArray()).filter((k) => !DEVICE_KV.has(k.key));
    const gc = await this.t('groceryChecks').toArray();
    if (!s || !(s.dirty || kv.some((k) => k.dirty) || gc.some((g) => g.dirty))) return 0;
    const tpls = await this.t('templates').toArray();
    const kvOut: Record<string, any> = {};
    let supps: any[] | null = null;
    for (const k of kv) {
      if (k.key === 'supps') { supps = k.value; continue; }
      if (k.key === 'usualBreakfast') kvOut[k.key] = (k.value ?? []).map((x: any) => ({ label: x.label, food: x.foodId != null ? c.foodUid.get(x.foodId) ?? null : null }));
      else if (k.key === 'defaultSchoolTpl') kvOut[k.key] = tpls.find((t) => t.id === k.value)?.uid ?? null;
      else if (k.key === 'schoolTplByDow') kvOut[k.key] = Object.fromEntries(Object.entries(k.value ?? {}).map(([d, id]) => [d, tpls.find((t) => t.id === id)?.uid ?? null]).filter(([, u]) => u));
      else kvOut[k.key] = k.value;
    }
    const mAt = Math.max(s.mAt ?? 0, ...kv.map((k) => k.mAt ?? 0), ...gc.map((g) => g.mAt ?? 0)) || Date.now();
    const prefs = { settings: strip(s, [...DEVICE_SETTINGS, ...GOAL_SETTINGS]), kv: kvOut, groceryChecks: Object.fromEntries(gc.map((g) => [g.key, !!g.checked])) };
    await this.remote.upsert('fit_settings', [{ ...this.base(c, await natId(c, 'settings'), mAt), prefs }]);
    await this.remote.upsert('fit_goals', [{ ...this.base(c, await natId(c, 'goals'), s.mAt), height_in: nn(s.heightIn), goal_weight_lo: nn(s.goalWeightLo), goal_weight_hi: nn(s.goalWeightHi),
      waist_target_lo: s.waistTarget?.[0] ?? null, lift_goals: s.goalBodyFat != null ? { bodyFatPct: s.goalBodyFat } : null, waist_target_hi: s.waistTarget?.[1] ?? null, ratio_target_lo: s.ratioTarget?.[0] ?? null, ratio_target_hi: s.ratioTarget?.[1] ?? null }]);
    if (supps) {
      const rows = []; for (const [i, x] of supps.entries()) rows.push({ ...this.base(c, await natId(c, `supp:${x.id}`), mAt), item_key: x.id, name: x.name, kind: x.kind, when_taken: nn(x.when), note: nn(x.note), dose: nn(x.dose), active: !!x.on, position: i });
      await this.remote.upsert('fit_supplements', rows);
      const gone = []; for (const id of (s._suppIds ?? []) as string[]) if (!supps.some((x) => x.id === id)) gone.push(await natId(c, `supp:${id}`));
      if (gone.length) await this.remote.softDelete('fit_supplements', gone, iso(mAt)!);
    }
    // current targets, for anything else that reads fit_macro_targets (push only)
    const day = new Date(); const d = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
    const kcal = kvOut.caloriePlan?.kcal ?? Math.round((s.maintenanceOverride ?? s.maintenanceStart) + (s.calorieAdjust ?? 0));
    await this.remote.upsert('fit_macro_targets', [{ ...this.base(c, await natId(c, `macro:${d}`), mAt), effective_date: d, calories: kcal, protein_g: s.proteinTarget, fat_g: s.fatTarget, carbs_g: Math.max(0, Math.round((kcal - s.proteinTarget * 4 - s.fatTarget * 9) / 4)) }]);
    await this.clearDirty('settings', [s], () => ({ _suppIds: supps ? supps.map((x) => x.id) : s._suppIds }));
    await this.clearDirty('kv', kv.filter((k) => k.dirty));
    await this.clearDirty('groceryChecks', gc.filter((g) => g.dirty));
    return 1;
  }

  async pushPhotos(c: Ctx) {
    if (!SYNC_PHOTOS || !this.remote.uploadPhoto) return 0;
    const rows = await this.dirty('photos');
    for (const p of rows) {
      const path = `${c.user}/${p.uid}.jpg`;
      await this.remote.uploadPhoto(path, p.blob);
      await this.remote.upsert('fit_photos', [{ ...this.base(c, p.uid, p.mAt), taken_on: p.date, pose: p.pose, storage_path: path }]);
    }
    await this.clearDirty('photos', rows);
    return rows.length;
  }

  // ---------------- pull ----------------
  private cursorKey() { return `recomp.sync.cursor.${this.user()}`; }
  private cursors(): Record<string, string> { try { return JSON.parse(this.store.get(this.cursorKey()) ?? '{}'); } catch { return {}; } }
  resetCursors() { this.store.set(this.cursorKey(), '{}'); }

  async pull(): Promise<number> {
    const cur = this.cursors();
    const got: Record<string, any[]> = {};
    for (const table of PULL_ORDER) {
      if (table === 'fit_photos' && !SYNC_PHOTOS) continue;
      let rows: any[];
      try { rows = await this.remote.since(table, cur[table] ?? '1970-01-01T00:00:00Z'); }
      catch (e) { if (OPTIONAL.has(table)) { got[table] = []; continue; } throw e; }
      got[table] = rows;
      if (rows.length) {
        const max = rows.reduce((a, r) => (r.updated_at > a ? r.updated_at : a), '');
        cur[table] = new Date(Date.parse(max) - 5000).toISOString(); // small overlap; applying twice is harmless
      }
    }
    let n = 0;
    let c = await this.ctx();
    if (got.fit_foods.length) { n += await this.applySpec(c, FOOD_SPEC, got.fit_foods); c = await this.ctx(); }
    for (const spec of SPECS) if (spec !== FOOD_SPEC && got[spec.remote]?.length) n += await this.applySpec(c, spec, got[spec.remote]);
    n += await this.applyBody(got.fit_body_metrics);
    n += await this.applyRecipes(c, got.fit_recipes, got.fit_recipe_ingredients);
    n += await this.applySessions(got.fit_sessions, got.fit_sets);
    n += await this.applySettings(c, got.fit_settings, got.fit_goals, got.fit_supplements);
    if (got.fit_photos?.length) n += await this.applyPhotos(got.fit_photos);
    this.store.set(this.cursorKey(), JSON.stringify(cur));
    return n;
  }

  private skip(ex: any, r: any) { return ex && ex.dirty === 1 && (ex.mAt ?? 0) > remoteTime(r); }

  async applySpec(c: Ctx, s: Spec, rows: any[]): Promise<number> {
    const mine = rows.filter((r) => (!s.kind || r.kind === s.kind) && (s.local !== 'customExercises' || r.notes === 'custom'));
    if (!mine.length) return 0;
    const t = this.t(s.local); const isStored = (STORED as readonly string[]).includes(s.local);
    let n = 0;
    await this.apply([s.local], async () => {
      for (const r of mine) {
        const ex = await s.find(r, c);
        if (this.skip(ex, r)) continue;
        if (r.deleted_at) { if (ex) { await t.delete(pkOf(t, ex)); n++; } continue; }
        const row = { ...(ex ?? {}), ...(await s.fromR(r, c, ex)), mAt: remoteTime(r), dirty: 0, ...(isStored ? { uid: r.id } : {}) };
        if (isStored && ex?.id != null) row.id = ex.id;
        await t.put(row); n++;
      }
    });
    return n;
  }

  async applyBody(rows: any[] = []) {
    if (!rows.length) return 0;
    await this.apply(['weighIns', 'measurements'], async () => {
      for (const r of rows) {
        const d = r.measured_on; const w = await this.t('weighIns').get(d), m = await this.t('measurements').get(d);
        if (this.skip(w, r) || this.skip(m, r)) continue;
        const keepW = !r.deleted_at && r.weight_lb != null, keepM = !r.deleted_at && (r.waist_in != null || r.shoulders_in != null || r.body_fat_pct != null);
        if (keepW) await this.t('weighIns').put({ date: d, lb: +r.weight_lb, mAt: remoteTime(r), dirty: 0 }); else if (w) await this.t('weighIns').delete(d);
        if (keepM) await this.t('measurements').put({ date: d, waist: r.waist_in ?? undefined, shoulders: r.shoulders_in ?? undefined, bodyFatPct: r.body_fat_pct ?? undefined, bfSource: r.notes ?? undefined, mAt: remoteTime(r), dirty: 0 }); else if (m) await this.t('measurements').delete(d);
      }
    });
    return rows.length;
  }

  async applyRecipes(c: Ctx, recs: any[] = [], ings: any[] = []) {
    const ids = new Set([...recs.map((r) => r.id), ...ings.map((i) => i.recipe_id)]);
    if (!ids.size) return 0;
    const all = [...ids];
    const fresh = await this.remote.byIds('fit_recipes', 'id', all);
    const parts = (await this.remote.byIds('fit_recipe_ingredients', 'recipe_id', all)).filter((i) => !i.deleted_at).sort((a, b) => a.position - b.position);
    await this.apply(['recipes'], async () => {
      for (const r of fresh) {
        const key = r.recipe_key ?? r.id; const ex = await this.t('recipes').get(key);
        if (this.skip(ex, r)) continue;
        if (r.deleted_at) { if (ex) await this.t('recipes').delete(key); continue; }
        const mine = parts.filter((i) => i.recipe_id === r.id);
        const rest = r.restaurant ? { ...r.restaurant, items: (r.restaurant.items ?? []).map((i: any) => ({ ...i, food: undefined, foodId: i.food ? c.foodLocal.get(i.food) : undefined })) } : undefined;
        await this.t('recipes').put({ id: key, name: r.name, tags: r.tags ?? [], servings: +r.servings, servingSize: r.serving_size ?? '', prepMin: r.prep_min ?? 0, cookMin: r.cook_min ?? 0, steps: r.steps ?? [], storage: r.storage ?? '',
          summary: r.summary ?? undefined, macros: r.macros ?? undefined, custom: true, restaurant: rest,
          ingredients: mine.map((i) => ({ food: i.food_key ?? '', foodId: i.food_id ? c.foodLocal.get(i.food_id) : undefined, servings: +i.servings, amount: i.amount ?? '', grams: i.grams ?? undefined })),
          mAt: remoteTime(r), dirty: 0, _ingN: mine.length });
      }
    });
    return fresh.length;
  }

  async applySessions(sess: any[] = [], sets: any[] = []) {
    const ids = new Set([...sess.map((s) => s.id), ...sets.map((x) => x.session_id)]);
    if (!ids.size) return 0;
    const all = [...ids];
    const fresh = await this.remote.byIds('fit_sessions', 'id', all);
    const live = (await this.remote.byIds('fit_sets', 'session_id', all)).filter((x) => !x.deleted_at);
    const exIds = [...new Set(live.map((x) => x.exercise_id))];
    const exs = exIds.length ? await this.remote.byIds('fit_exercises', 'id', exIds) : [];
    const slug = new Map(exs.map((e: any) => [e.id, e.slug ?? String(e.name).toLowerCase().replace(/[^a-z0-9]+/g, '-')]));
    await this.apply(['sessions'], async () => {
      for (const r of fresh) {
        const ex = await this.t('sessions').where('uid').equals(r.id).first();
        if (this.skip(ex, r)) continue;
        if (r.deleted_at) { if (ex) await this.t('sessions').delete(ex.id); continue; }
        const mine = live.filter((x) => x.session_id === r.id).sort((a, b) => a.exercise_order - b.exercise_order || a.set_number - b.set_number);
        const d = r.details ?? {};
        const toSet = (x: any) => ({ w: +x.weight_lb || 0, r: +x.reps || 0, done: !!x.completed, ...(x.pr ? { pr: x.pr } : {}) });
        let exercises: any[];
        if (Array.isArray(d.ex)) exercises = d.ex.map((e: any, ei: number) => { const xs = mine.filter((x) => x.exercise_order === ei); return { ...e, sets: xs.length ? xs.map(toSet) : Array.from({ length: e.sets || 0 }, () => ({ w: 0, r: 0, done: false })) }; });
        else { const by = new Map<number, any[]>(); for (const x of mine) (by.get(x.exercise_order) ?? by.set(x.exercise_order, []).get(x.exercise_order)!).push(x); exercises = [...by.values()].map((xs) => ({ exId: slug.get(xs[0].exercise_id) ?? 'unknown', name: xs[0].exercise_name ?? 'Exercise', sets: xs.map(toSet) })); }
        const { ex: _ex, ...rest } = d;
        await this.t('sessions').put({ ...rest, ...(ex?.id != null ? { id: ex.id } : {}), uid: r.id, date: r.session_date, kind: d.kind ?? localKind(r.kind), name: r.name ?? d.name ?? 'Workout', status: r.status ?? 'done',
          exercises, mAt: remoteTime(r), dirty: 0, _setIds: mine.map((x) => x.id) });
      }
    });
    return fresh.length;
  }

  async applySettings(c: Ctx, st: any[] = [], goals: any[] = [], supps: any[] = []) {
    let n = 0;
    const s = await this.t('settings').get('main');
    const r = st.filter((x) => !x.deleted_at).sort((a, b) => remoteTime(b) - remoteTime(a))[0];
    if (r && s && !this.skip(s, r) && remoteTime(r) > (s.mAt ?? 0) - 1) {
      const p = r.prefs ?? {};
      const tpls = await this.t('templates').toArray();
      await this.apply(['settings', 'kv', 'groceryChecks'], async () => {
        const keep = Object.fromEntries(DEVICE_SETTINGS.concat(GOAL_SETTINGS).map((k) => [k, s[k]]));
        await this.t('settings').put({ ...s, ...(p.settings ?? {}), ...keep, id: 'main', mAt: remoteTime(r), dirty: 0 });
        for (const [key, v] of Object.entries(p.kv ?? {})) {
          let value: any = v;
          if (key === 'usualBreakfast') value = (v as any[]).map((x) => ({ label: x.label, ...(x.food && c.foodLocal.has(x.food) ? { foodId: c.foodLocal.get(x.food) } : {}) }));
          if (key === 'defaultSchoolTpl') value = tpls.find((t) => t.uid === v)?.id ?? null;
          if (key === 'schoolTplByDow') value = Object.fromEntries(Object.entries((v ?? {}) as Record<string, string>).map(([d, u]) => [d, tpls.find((t) => t.uid === u)?.id]).filter(([, id]) => id != null));
          await this.t('kv').put({ key, value, mAt: remoteTime(r), dirty: 0 });
        }
        for (const [key, checked] of Object.entries(p.groceryChecks ?? {})) await this.t('groceryChecks').put({ key, checked, mAt: remoteTime(r), dirty: 0 });
      });
      n++;
    }
    const g = goals.filter((x) => !x.deleted_at)[0];
    const s2 = await this.t('settings').get('main');
    if (g && s2 && !this.skip(s2, g)) {
      await this.apply(['settings'], async () => {
        await this.t('settings').put({ ...s2, heightIn: g.height_in ?? s2.heightIn, goalWeightLo: g.goal_weight_lo ?? s2.goalWeightLo, goalWeightHi: g.goal_weight_hi ?? s2.goalWeightHi,
          waistTarget: [g.waist_target_lo ?? s2.waistTarget[0], g.waist_target_hi ?? s2.waistTarget[1]], ratioTarget: [g.ratio_target_lo ?? s2.ratioTarget[0], g.ratio_target_hi ?? s2.ratioTarget[1]], goalBodyFat: g.lift_goals?.bodyFatPct ?? s2.goalBodyFat });
      });
      n++;
    }
    if (supps.length) {
      const allRows = (await this.remote.since('fit_supplements', '1970-01-01T00:00:00Z')).filter((x) => !x.deleted_at).sort((a, b) => a.position - b.position);
      const k = await this.t('kv').get('supps');
      if (!this.skip(k, supps[0])) await this.apply(['kv'], async () => { await this.t('kv').put({ key: 'supps', value: allRows.map((x) => ({ id: x.item_key, name: x.name, kind: x.kind, when: x.when_taken, note: x.note ?? undefined, dose: x.dose ?? undefined, on: x.active })), mAt: remoteTime(supps[0]), dirty: 0 }); });
      n++;
    }
    return n;
  }

  async applyPhotos(rows: any[]) {
    let n = 0;
    for (const r of rows) {
      const ex = await this.t('photos').where('uid').equals(r.id).first();
      if (r.deleted_at) { if (ex) await this.apply(['photos'], async () => { await this.t('photos').delete(ex.id); }); continue; }
      if (ex || !this.remote.downloadPhoto) continue;
      const blob = await this.remote.downloadPhoto(r.storage_path); if (!blob) continue;
      await this.apply(['photos'], async () => { await this.t('photos').add({ uid: r.id, date: r.taken_on, pose: r.pose, blob, mAt: remoteTime(r), dirty: 0 }); });
      n++;
    }
    return n;
  }

  // ---------------- first sign-in on this device ----------------
  /** Upload (this device has data) or download (new device), never creating duplicates. */
  async firstSync(backup: () => Promise<string>, onProgress?: (pct: number, label: string) => void): Promise<'upload' | 'download' | 'merge'> {
    const user = this.user();
    const serverHas = (await this.remote.count('fit_food_log')) + (await this.remote.count('fit_sessions')) + (await this.remote.count('fit_settings')) > 0;
    const localHas = (await this.t('diary').count()) + (await this.t('sessions').count()) + (await this.t('weighIns').count()) + (await this.t('waterLog').count()) > 0;
    let mode: 'upload' | 'download' | 'merge';
    if (serverHas && !localHas) {
      mode = 'download';
      onProgress?.(5, 'Downloading your data');
      // a new device: its local copy is just the starter data, so the account's data replaces it
      await this.apply([...SYNCED, 'tombstones'], async () => {
        for (const n of [...SYNCED, 'tombstones']) {
          if (n === 'settings') { const s = await this.t('settings').get('main'); if (s) await this.t('settings').put({ ...s, mAt: 0, dirty: 0 }); }
          else if (n === 'kv') await this.t('kv').filter((k: any) => !DEVICE_KV.has(k.key)).delete();
          else await this.t(n).clear();
        }
      });
      this.resetCursors();
      await this.pull();
      onProgress?.(100, 'Done');
    } else {
      mode = serverHas ? 'merge' : 'upload';
      if (localHas) { const json = await backup(); await this.t('backups').add({ at: Date.now(), reason: 'Automatic backup before first upload', json }); }
      // same preloaded events on every device -> same id
      const c = await this.ctx();
      const evs = await this.t('events').toArray();
      const evIds = await Promise.all(evs.map((e) => natId(c, `event:${e.title}:${e.start}`))); // hashing outside the transaction
      await this.apply(SYNCED, async () => {
        for (const [i, e] of evs.entries()) await this.t('events').put({ ...e, uid: evIds[i] });
        for (const n of SYNCED) await this.t(n).toCollection().modify((r: any) => { if (!(n === 'kv' && DEVICE_KV.has(r.key))) { r.dirty = 1; if (!r.mAt) r.mAt = Date.now(); } });
      });
      await this.push((d, t, label) => onProgress?.(Math.round((d / t) * 90), `Uploading: ${label}`));
      this.resetCursors();
      await this.pull();
      onProgress?.(100, 'Done');
    }
    this.store.set(`recomp.sync.first.${user}`, '1');
    return mode;
  }
  firstDone() { const u = this.remote.user(); return !!u && this.store.get(`recomp.sync.first.${u}`) === '1'; }
}

function memStore() { const m = new Map<string, string>(); return { get: (k: string) => m.get(k) ?? null, set: (k: string, v: string) => void m.set(k, v) }; }
export { remoteTime };
