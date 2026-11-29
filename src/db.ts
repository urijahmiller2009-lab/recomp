import Dexie, { type Table } from 'dexie';
import type {
  Settings, KV, CalEvent, DayOverride, Session, SlotResolution, Target, MaxRecord, TrackedMax, PR, Template,
  Food, DiaryEntry, MealRating, SavedMeal, WeekPlan, SwapLog, PantryItem, GroceryCheck, WeighIn, Measurement,
  Photo, WeeklyCheckin, MacroChange, WaterLog, CoachMsg, CustomExercise,
} from './types';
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

  constructor() {
    super('recomp');
    this.version(1).stores({
      settings: 'id', kv: 'key', events: '++id, start, end', overrides: 'date',
      sessions: '++id, date, kind, splitDay', resolutions: '++id, date', targets: 'exId',
      maxHistory: '++id, exId, date', maxes: 'exId', prs: '++id, exId, date', templates: '++id, kind',
      customExercises: 'id', foods: '++id, name, key, barcode', diary: '++id, date, [date+meal], foodId',
      ratings: '++id, key, date', savedMeals: '++id', plans: '++id, weekStart', swaps: '++id, templateId, date',
      pantry: '++id, name', groceryChecks: 'key', weighIns: 'date', measurements: 'date', photos: '++id, date',
      checkins: 'weekStart', macroChanges: '++id, date', water: 'date', coach: '++id, ts',
    });
  }
}

export const db = new RecompDB();

export const DEFAULT_SETTINGS: Settings = {
  id: 'main',
  proteinTarget: 175, proteinMin: 160, proteinMax: 185,
  fatTarget: 80,
  maintenanceStart: 3100, maintenanceOverride: null,
  calorieAdjust: 0, guardrailBoost: 175, floor: 2500,
  waterGoal: 90, waterGoalPractice: 100,
  restTimerSec: 150,
  weightSteps: {},
  schedule: DEFAULT_SCHEDULE,
  model: 'claude-haiku-5-5',
  coachSeesPhotos: true,
  dislikes: DEFAULT_DISLIKES, likes: DEFAULT_LIKES,
  rotationStart: '2026-11-30',
  heightIn: 73, goalWeightLo: 180, goalWeightHi: 195,
  waistTarget: [31, 32], ratioTarget: [1.55, 1.6],
};

export async function seed() {
  await db.transaction('rw', [db.settings, db.foods, db.events, db.maxes, db.maxHistory, db.pantry, db.kv], async () => {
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
  });
}

export async function getKV<T>(key: string, fallback: T): Promise<T> { const r = await db.kv.get(key); return r ? (r.value as T) : fallback; }
export async function setKV(key: string, value: any) { await db.kv.put({ key, value }); }
