// Shared data types for Recomp. All dates are local "YYYY-MM-DD" strings.

export type ISODate = string;
export type Meal = 'breakfast' | 'lunch' | 'snack' | 'dinner';
export const MEALS: Meal[] = ['breakfast', 'lunch', 'snack', 'dinner'];
export const MEAL_LABEL: Record<Meal, string> = { breakfast: 'Breakfast', lunch: 'Lunch', snack: 'Snack', dinner: 'Dinner' };

export interface Macros { kcal: number; p: number; c: number; f: number }

// ---------- schedule ----------
export type SlotKind = 'school' | 'upper' | 'lower' | 'cardio1' | 'cardio2' | 'rest';
export type MacroTier = 'practice' | 'base'; // practice = maintenance, base = maintenance - 250
export interface DayTemplate {
  slot: SlotKind;
  practice: boolean;
  practiceNote?: string;
  tier: MacroTier;
  label: string; // e.g. "School lift + practice"
  reminders: string[];
  optional?: string; // e.g. optional 10 min bike
}
export type WeekSchedule = Record<number, DayTemplate>; // 0 = Sun ... 6 = Sat

export type EventType = 'travel' | 'tournament' | 'game' | 'sushi' | 'sick';
export interface CalEvent { id?: number; type: EventType; title: string; start: ISODate; end: ISODate; note?: string }

/** A per-date override of what's planned (moves, swaps, rest, skips). */
export interface DayOverride {
  date: ISODate;
  slot?: SlotKind | null; // replace planned slot (null -> nothing)
  restDay?: boolean; // "Rest today" pressed -> rest macros
  note?: string;
}

// ---------- lifting ----------
export type Equip = 'barbell' | 'dumbbell' | 'machine' | 'cable' | 'bodyweight' | 'plate' | 'kettlebell' | 'band' | 'smith' | 'cardio' | 'other';
export type Muscle = 'chest' | 'lats' | 'sideDelts' | 'quads' | 'hams' | 'upperBack' | 'triceps' | 'biceps' | 'rearDelts' | 'calves' | 'abs' | 'upperChest' | 'glutes' | 'frontDelts' | 'forearms' | 'obliques' | 'lowerBack' | 'adductors' | 'abductors' | 'fullBody' | 'cardio';
export interface ExerciseDef {
  id: string; // slug
  name: string;
  equip: Equip;
  muscles: Muscle[]; // primary muscles counted for weekly sets
  howTo: string;
  substitutes?: string[]; // exercise ids or names
  step?: number; // lb step override
  lower?: boolean;
  tracked?: boolean; // shown on maxes
  category?: string; aliases?: string[];
}

export interface SetLog { w: number; r: number; done: boolean; pr?: 'weight' | 'rep' | 'e1rm' | null }
export interface ExerciseLog {
  exId: string; // the actual exercise done (substitute keeps own id)
  name: string;
  plannedExId?: string;
  /** swapped in by ankle-safe mode */
  ankle?: boolean;
  sets: SetLog[];
  group?: string; // superset group letter
  pctNote?: string; // e.g. "5 x 3 @ 75%"
  reps?: string; note?: string; addon?: boolean; // prescription, e.g. '7-10', 'each arm'
}
export type SessionKind = 'split' | 'school' | 'custom' | 'cardio';
export interface Readiness {
  sleep?: number; soreness?: number; energy?: number; pain?: boolean; painNote?: string;
  whoopRecovery?: number; whoopSleep?: number;
}
export interface Session {
  id?: number;
  date: ISODate;
  kind: SessionKind;
  splitDay?: 1 | 2 | 3 | 4;
  name: string;
  category?: 'upper' | 'lower' | 'full' | 'cardio';
  status: 'done' | 'in-progress';
  relation?: 'planned' | 'replaced' | 'extra';
  exercises: ExerciseLog[];
  readiness?: Readiness;
  startedAt?: number; finishedAt?: number;
  aiReviewPending?: boolean;
  lighter?: boolean;
  cardio?: CardioLog;
}
export interface CardioLog {
  option: string; machine: string; minutes: number; settings: string;
  whoopKcal?: number; machineKcal?: number; avgHr?: number; difficulty?: number;
  plannedMinutes: number; goalKcal: number;
}

/** A missed / skipped / replaced marker for a split slot on a date. */
export interface SlotResolution { id?: number; date: ISODate; splitDay?: number; status: 'missed' | 'skipped' | 'replaced' | 'moved'; note?: string; movedTo?: ISODate }

export interface Target {
  exId: string; weight: number; reps: string; // "8+" or "7-8"
  why: string; source: 'rule' | 'ai' | 'manual'; updated: ISODate; aiPending?: boolean;
  ai?: { weight: number; reps: string; why: string };
}
export interface MaxRecord {
  id?: number; exId: string; value: number; date: ISODate; source: 'tested' | 'predicted' | 'manual';
}
export interface TrackedMax { exId: string; name: string; current: number; date: ISODate; locked: boolean; goal?: number }
export interface PR { id?: number; exId: string; name: string; date: ISODate; kind: 'weight' | 'rep' | 'e1rm'; w: number; r: number; e1rm: number }
export interface Template { id?: number; name: string; kind: 'school' | 'custom'; category?: 'upper' | 'lower' | 'full' | 'cardio'; exercises: { name: string; exId: string; sets: number; reps: string; pct?: number; group?: string }[] }

// ---------- food ----------
export type Unit = 'g' | 'oz' | 'cup' | 'piece' | 'tbsp' | 'slice' | 'serving' | 'ml' | 'fl oz';
export interface Food {
  id?: number;
  key?: string; // stable key for seeded foods
  name: string; brand?: string;
  store?: 'Publix' | 'Costco' | 'Any';
  section?: 'meat' | 'dairy' | 'produce' | 'bread' | 'frozen' | 'pantry' | 'snacks' | 'drinks';
  serving: { qty: number; unit: Unit; grams?: number; label?: string };
  macros: Macros; // per serving
  fiber?: number; sugar?: number; sodium?: number;
  tags: string[]; // ingredient tags for dislike filter e.g. 'chicken', 'shrimp'
  barcode?: string;
  pkg?: { qty: number; label: string }; // package size in servings, e.g. 18 eggs
  recipe?: { ingredients: { foodId: number; servings: number }[]; servings: number };
  custom?: boolean; favorite?: boolean;
  source?: 'seed' | 'usda' | 'off' | 'custom';
  nova?: number; // NOVA processing group 1-4 (4 = ultra-processed)
  ingredients?: string; allergens?: string;
}
export interface DiaryEntry {
  id?: number; date: ISODate; meal: Meal;
  foodId?: number; name: string; servings: number; macros: Macros; // totals
  quick?: boolean; templateId?: string; planned?: boolean; ts: number;
  recipeId?: string; amountLabel?: string; // e.g. "2 eggs"
}
export interface MealRating { id?: number; date: ISODate; key: string; name: string; rating: number; tags: string[] }
export interface SavedMeal { id?: number; name: string; items: { foodId: number; servings: number }[] }

export interface MealTemplate {
  id: string; name: string; meal: 'breakfast' | 'lunch' | 'snack';
  items: { food: string; servings: number }[]; // food names in library
  tags: string[]; packable?: boolean; prep?: string; preWorkout?: boolean;
}
export interface PlanSnack { label: string; t: string }
export interface PlanDay { date: ISODate; breakfast: string; lunch: string; snacks: PlanSnack[]; dinner: string; logged: Record<string, boolean>; sushi?: boolean }
export interface WeekPlan { id?: number; weekStart: ISODate; days: PlanDay[]; locked: boolean; created: number }
export interface SwapLog { id?: number; templateId: string; date: ISODate }
export interface PantryItem { id?: number; name: string; have: boolean }
export interface GroceryCheck { key: string; checked: boolean }

// ---------- body ----------
export interface WeighIn { date: ISODate; lb: number }
export interface Measurement { date: ISODate; waist?: number; shoulders?: number; bodyFatPct?: number; bfSource?: string }
export interface Photo { id?: number; date: ISODate; pose: 'front' | 'side'; blob: Blob }
export interface WeeklyCheckin {
  weekStart: ISODate; energy?: number; hunger?: number; sleep?: number; waist?: number; done: boolean; ts: number;
}
export interface MacroChange { id?: number; date: ISODate; from: number; to: number; reason: string; approved: boolean }

export interface Settings {
  id: 'main';
  /** Healing ankle: no-impact cardio, seated/lying leg exercises. */
  ankleSafe?: boolean;
  /** Upper and lower split days swap places every other week. */
  alternateSplits?: boolean;
  proteinTarget: number; proteinMin: number; proteinMax: number;
  fatTarget: number;
  maintenanceStart: number; maintenanceOverride?: number | null;
  calorieAdjust: number; // approved macro review changes (kcal)
  guardrailBoost: number; // auto guardrail kcal
  floor: number;
  waterGoal: number; waterGoalPractice: number;
  restTimerSec: number;
  weightSteps: Record<string, number>;
  schedule: WeekSchedule;
  apiKey?: string; model: string;
  coachSeesPhotos: boolean;
  dislikes: string[]; likes: string[];
  rotationStart: ISODate;
  heightIn: number; goalWeightLo: number; goalWeightHi: number;
  waistTarget: [number, number]; ratioTarget: [number, number];
  lastExport?: number;
  momPhone?: string; usdaApiKey?: string; lastTab?: string;
  lastOpenDate?: ISODate;
  onboarded?: boolean;
  keepReceiptPhotos?: boolean;
  mealTimes?: { lunch: string; snack: string; dinner: string };
  soundOn?: boolean;
  syncPhotos?: boolean;
  goalBodyFat?: number;
}

export interface WaterLog { date: ISODate; oz: number }
export interface CoachMsg { id?: number; ts: number; role: 'user' | 'assistant'; text: string; json?: any }
export interface CustomExercise extends ExerciseDef {}
export interface KV { key: string; value: any }

// ---------- v2: recipes, water, supplements, streaks ----------
export type RecipeTag = 'Restaurant' | 'Breakfast' | 'Lunch' | 'Dinner' | 'Snack' | 'Pre-practice' | 'Post-lift' | 'Meal-prep friendly' | 'Under 10 min' | 'Packable for school';
export interface RecipeIngredient {
  food: string; // seed food key (data/foods.ts) or free text when foodId is set
  foodId?: number; // user-recipe ingredient from the food database
  servings: number; // number of that food's servings for the WHOLE recipe
  amount: string; // display amount for the whole recipe, US units: "4 large eggs"
  grams?: number; // whole recipe
}
export interface Recipe {
  id: string; name: string; tags: RecipeTag[];
  servings: number; servingSize: string; // "1 serving = 1 bowl, about 450 g"
  prepMin: number; cookMin: number;
  ingredients: RecipeIngredient[];
  steps: string[]; storage: string; summary?: string;
  custom?: boolean; macros?: Macros; // macros per serving (computed for custom)
  restaurant?: RestaurantInfo; // set for takeout orders saved from a receipt
}
/** One item on a saved restaurant order (macros are for ONE of the item, before quantity/portion). */
export interface RestaurantItem { name: string; qty: number; portion: number; modifiers: string[]; foodId?: number; macros: Macros; confidence?: 'high' | 'medium' | 'low'; note?: string; price?: number }
export interface RestaurantInfo { name: string; items: RestaurantItem[]; timesOrdered: number; lastHad?: ISODate; signature: string; created: number }
export interface ReceiptPhoto { id?: number; date: ISODate; restaurant: string; recipeId?: string; blob: Blob }
export interface WaterEntry { id?: number; date: ISODate; oz: number; ts: number }
export interface SuppItem { id: string; name: string; kind: 'med' | 'supp'; when: 'daily' | 'needProtein' | 'practiceCardio' | 'optional'; note?: string; dose?: string; on: boolean }
export interface SuppLog { key: string; date: ISODate; itemId: string; takenAt: number }
export interface DayCheck { date: ISODate; restDone?: boolean; practiceDone?: boolean; sick?: boolean; sleepHours?: number; whoopSleep?: number }
export interface GroceryItem { id?: number; weekStart: ISODate; name: string; amount?: string; store?: string; section?: string; foodKey?: string; servings?: number }
export interface RecipePlan { weekStart: ISODate; days: Record<ISODate, { recipeId: string; servings: number; meal: Meal }[]> }
export interface UsdaFood { id?: number; name: string; cat: string; kcal: number; p: number; c: number; f: number; fiber: number; sugar: number; sodium: number; portions: [string, number][]; n: string }
