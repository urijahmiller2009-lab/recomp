import Dexie, { type Table } from 'dexie';
import { installUndo } from './lib/undo';
import { installTracking, SYNCED, STORED } from './lib/sync/track';
import { uuid } from './lib/sync/ids';
import type {
  Settings, KV, CalEvent, DayOverride, Session, SlotResolution, Target, MaxRecord, TrackedMax, PR, Template,
  Food, DiaryEntry, MealRating, SavedMeal, WeekPlan, SwapLog, PantryItem, GroceryCheck, WeighIn, Measurement,
  Photo, WeeklyCheckin, MacroChange, WaterLog, CoachMsg, CustomExercise,
  Recipe, WaterEntry, SuppLog, DayCheck, GroceryItem, RecipePlan, UsdaFood, ReceiptPhoto,
} from './types';
import type { SavedDish } from './lib/dishes';
import { DEFAULT_SCHEDULE, PRELOADED_EVENTS } from './data/schedule';
import { SEED_FOODS, DEFAULT_DISLIKES, DEFAULT_LIKES } from './data/foods';

export class RecompDB extends Dexie {
  settings!: Table<Settings, string>;
  kv!: Table<KV, string>;
  events!: Table<CalEvent, number>;
  overrides!: Table<DayOverride, string>;
  sessions!: Table<Session, number>;
  resolutions!: Table<SlotResolution, number>;
  targets!: Table<Target, string>;
  maxHistory!: Table<MaxRecord, number>;
  maxes!: Table<TrackedMax, string>;
  prs!: Table<PR, number>;
  templates!: Table<Template, number>;
  customExercises!: Table<CustomExercise, string>;
  foods!: Table<Food, number>;
  diary!: Table<DiaryEntry, number>;
  ratings!: Table<MealRating, number>;
  savedMeals!: Table<SavedMeal, number>;
  plans!: Table<WeekPlan, number>;
  swaps!: Table<SwapLog, number>;
  pantry!: Table<PantryItem, number>;
  groceryChecks!: Table<GroceryCheck, string>;
  weighIns!: Table<WeighIn, string>;
  measurements!: Table<Measurement, string>;
  photos!: Table<Photo, number>;
  checkins!: Table<WeeklyCheckin, string>;
  macroChanges!: Table<MacroChange, number>;
  water!: Table<WaterLog, string>;
  coach!: Table<CoachMsg, number>;
  recipes!: Table<Recipe, string>;
  waterLog!: Table<WaterEntry, number>;
  suppLog!: Table<SuppLog, string>;
  dayChecks!: Table<DayCheck, string>;
  groceryItems!: Table<GroceryItem, number>;
  recipePlans!: Table<RecipePlan, string>;
  usda!: Table<UsdaFood, number>;
  receipts!: Table<ReceiptPhoto, number>;
  savedDishes!: Table<SavedDish, string>;
  tombstones!: Table<{ id?: number; table: string; row: any; at: number }, number>;
  backups!: Table<{ id?: number; at: number; reason: string; json: string }, number>;

  constructor(name = 'recomp') {
    super(name);
    this.version(1).stores({
      settings: 'id', kv: 'key', events: '++id, start, end', overrides: 'date',
      sessions: '++id, date, kind, splitDay', resolutions: '++id, date', targets: 'exId',
      maxHistory: '++id, exId, date', maxes: 'exId', prs: '++id, exId, date', templates: '++id, kind',
      customExercises: 'id', foods: '++id, name, key, barcode', diary: '++id, date, [date+meal], foodId',
      ratings: '++id, key, date', savedMeals: '++id', plans: '++id, weekStart', swaps: '++id, templateId, date',
      pantry: '++id, name', groceryChecks: 'key', weighIns: 'date', measurements: 'date', photos: '++id, date',
      checkins: 'weekStart', macroChanges: '++id, date', water: 'date', coach: '++id, ts',
    });
    // v2: recipe book, water entries, supplements, streak day checks, grocery items, offline USDA foods.
    this.version(2).stores({
      recipes: 'id', waterLog: '++id, date', suppLog: 'key, date', dayChecks: 'date',
      groceryItems: '++id, weekStart', recipePlans: 'weekStart', usda: '++id, n',
    }).upgrade(async (tx) => {
      // keep existing water totals as single entries
      const old = await tx.table('water').toArray();
      for (const w of old) if (w.oz > 0) await tx.table('waterLog').add({ date: w.date, oz: w.oz, ts: new Date(w.date + 'T12:00:00').getTime() });
      // remove frozen waffles / frozen breakfast burritos from the seeded library (diary entries keep their own macros)
      await tx.table('foods').where('key').anyOf(['eggo', 'kodiak-waffle', 'jd-burrito']).delete();
      const st = await tx.table('settings').get('main');
      if (st && st.waterGoal === 90) await tx.table('settings').put({ ...st, waterGoal: 80 });
    });
    // v3: restaurant meals from receipts. Restaurant meals live in `recipes` (no new index needed);
    // receipt photos are only kept when "Keep receipt photos" is on.
    this.version(3).stores({ receipts: '++id, date, recipeId' }).upgrade(async (tx) => {
      const st = await tx.table('settings').get('main');
      if (st && st.keepReceiptPhotos === undefined) await tx.table('settings').put({ ...st, keepReceiptPhotos: false });
    });
    // v4: sync. Stored tables get a uid index; every synced row gets mAt (edit time) and dirty=1 so the
    // first sign-in uploads it. Tombstones record deletes; backups keep the automatic pre-upload backup.
    this.version(4).stores({
      foods: '++id, name, key, barcode, uid', diary: '++id, date, [date+meal], foodId, uid', sessions: '++id, date, kind, splitDay, uid',
      ratings: '++id, key, date, uid', savedMeals: '++id, uid', groceryItems: '++id, weekStart, uid', waterLog: '++id, date, uid',
      events: '++id, start, end, uid', resolutions: '++id, date, uid', prs: '++id, exId, date, uid', templates: '++id, kind, uid',
      macroChanges: '++id, date, uid', photos: '++id, date, uid', coach: '++id, ts, uid',
      tombstones: '++id', backups: '++id',
    }).upgrade(async (tx) => {
      const now = Date.now();
      for (const name of SYNCED) {
        const stored = (STORED as readonly string[]).includes(name);
        await tx.table(name).toCollection().modify((r: any) => { if (stored && !r.uid) r.uid = uuid(); if (!r.mAt) r.mAt = now; r.dirty = 1; });
      }
    });
    // v5: dishes remembered by the Log tab (name, unit, macros per unit, times used), keyed by normalized name.
    this.version(5).stores({ savedDishes: 'key, timesUsed' });
  }
}

export const db = new RecompDB();
installUndo(db);
installTracking(db);

export const DEFAULT_SETTINGS: Settings = {
  id: 'main',
  proteinTarget: 175, proteinMin: 160, proteinMax: 185,
  fatTarget: 80,
  maintenanceStart: 3100, maintenanceOverride: null,
  calorieAdjust: 0, guardrailBoost: 175, floor: 2500,
  waterGoal: 80, waterGoalPractice: 100,
  restTimerSec: 150,
  weightSteps: {},
  schedule: DEFAULT_SCHEDULE,
  model: 'claude-haiku-5-5',
  coachSeesPhotos: true,
  dislikes: DEFAULT_DISLIKES, likes: DEFAULT_LIKES,
  rotationStart: '2026-11-30',
  ankleSafe: true,
  alternateSplits: true,
  heightIn: 73, goalWeightLo: 180, goalWeightHi: 195,
  waistTarget: [31, 32], ratioTarget: [1.55, 1.6],
  keepReceiptPhotos: false,
};

export async function seed() {
  await db.transaction('rw', [db.settings, db.foods, db.events, db.maxes, db.maxHistory, db.pantry, db.kv, db.savedMeals], async () => {
    const s = await db.settings.get('main');
    if (!s) await db.settings.put(DEFAULT_SETTINGS);
    else {
      // fill any new fields added in updates
      await db.settings.put({ ...DEFAULT_SETTINGS, ...s });
    }
    const seeded = await db.kv.get('seedVersion');
    if (!seeded || seeded.value < 1) {
      if ((await db.foods.count()) === 0) await db.foods.bulkAdd(SEED_FOODS.map((f) => ({ ...f })));
      if ((await db.events.count()) === 0) await db.events.bulkAdd(PRELOADED_EVENTS.map((e) => ({ ...e })));
      const d = '2026-11-29';
      const maxes = [
        { exId: 'bench', name: 'Bench press', current: 155, date: d, locked: true, goal: 185 },
        { exId: 'back-squat', name: 'Back squat', current: 185, date: d, locked: true, goal: 225 },
        { exId: 'power-clean', name: 'Power clean', current: 120, date: d, locked: true, goal: 145 },
      ];
      if ((await db.maxes.count()) === 0) {
        await db.maxes.bulkPut(maxes);
        await db.maxHistory.bulkAdd(maxes.map((m) => ({ exId: m.exId, value: m.current, date: d, source: 'tested' as const })));
      }
      if ((await db.pantry.count()) === 0) {
        await db.pantry.bulkAdd(['Peanut butter', 'Strawberry jelly', 'Honey', 'Olive oil', 'Teriyaki sauce', 'BBQ sauce', 'Salsa', 'Mayo (light)', 'Butter'].map((name) => ({ name, have: true })));
      }
      await db.kv.put({ key: 'seedVersion', value: 1 });
    }
    // Ursinus trip: leaving Saturday, not Friday (Friday is a cardio day).
    if (!(await db.kv.get('fixUrsinus1'))) {
      const ev = (await db.events.toArray()).find((e) => e.title === 'College visit (Ursinus)' && e.start === '2026-12-04');
      if (ev?.id != null) await db.events.update(ev.id, { start: '2026-12-05' });
      await db.kv.put({ key: 'fixUrsinus1', value: 1 });
    }
    const v = (await db.kv.get('seedVersion'))?.value ?? 1;
    if (v < 2) {
      // new whole-food ingredients for the Recipe Book
      const have = new Set((await db.foods.toArray()).map((f) => f.key).filter(Boolean));
      const add = SEED_FOODS.filter((f) => f.key && !have.has(f.key));
      if (add.length) await db.foods.bulkAdd(add.map((f) => ({ ...f, source: 'seed' as const })));
      await db.kv.put({ key: 'seedVersion', value: 2 });
    }
  });
}

export async function getKV<T>(key: string, fallback: T): Promise<T> { const r = await db.kv.get(key); return r ? (r.value as T) : fallback; }
export async function setKV(key: string, value: any) { await db.kv.put({ key, value }); }
