// AI coach: context builder, JSON schema, parsing/validation, and direct browser call (Mode B).
import { db, getKV } from '../db';
import type { Session, Settings, ISODate, Photo } from '../types';
import { addDays, fmtLong, weekStart } from './dates';
import { buildPlans, type Ctx } from './schedule';
import { sumMacros, rollingAvg } from './macros';
import { dayTargets, planTargets, adaptiveTDEE } from './macros';
import { PLAN_KEY, effectiveMode, goalOn, type PlanState } from './calorieGoal';
import { MODE_LABEL, PLAN } from '../config/plan';
import { guardrailStatus, exerciseHistory } from './analysis';
import { isDisliked, isUltraProcessed } from '../data/foods';
import { validateAiWeight } from './progression';
import { stepFor } from './lift';
import { ratingOf } from './food';
import { allRecipes, foodLookup, recipeMacros } from './recipes';
import { suppItems } from './daydata';
import type { Recipe } from '../types';

export const SAFETY_RULES = `Rules you must follow:
- Never suggest skipping meals, crash dieting, fasting, or any supplement other than protein powder.
- Never suggest pre-workout, energy drinks, caffeine pills, fat burners or any stimulant, and never testosterone boosters, SARMs, or anything banned in sports. If creatine comes up, say to check with his doctor and parents first.
- He takes a prescribed medication. Never comment on its dose or timing beyond "eat a solid breakfast"; for anything about medication, defer to his doctor.
- Every meal you suggest MUST be a recipe from the Recipe Book list in the context, referenced by its recipe_id. Never invent meals and never suggest ultra-processed convenience foods (frozen waffles, toaster pastries, sugary cereal, frozen breakfast sandwiches, candy, chips, soda).
- Protein 160-185 g/day is the top priority. Calories never below 2,500 on any day.
- Respect likes/dislikes exactly: salmon is the ONLY fish/seafood allowed; never shrimp, tuna or other seafood; never deli/sandwich meats; never spinach; sausage only Jimmy Dean Original pork; no oatmeal.
- Cardio is conditioning for lacrosse, never punishment; never suggest extra cardio to make up for food.
- For any injury or pain, tell him to check with his athletic trainer or doctor.
- Never compare him to other people. He is a natural high-school athlete.`;

export const SCHEMA = `Reply with a short plain-English answer, then ONE fenced \`\`\`json block matching this schema (omit fields you do not use):
{
  "type": "meals" | "day_adjust" | "message" | "session_review",
  "message": "1-3 sentence summary",
  "meals": [{ "meal": "breakfast|lunch|snack|dinner", "recipe_id": "an id from the Recipe Book list", "servings": 1, "reason": "one line" }],
  "day_adjustments": [{ "date": "YYYY-MM-DD", "change": "string", "reason": "string" }],
  "targets": [{ "exercise_id": "string", "weight_lb": 0, "reps": "7-8", "reason": "one line" }],
  "note": "optional string"
}`;

export interface CoachJSON {
  type: 'meals' | 'day_adjust' | 'message' | 'session_review';
  message?: string;
  meals?: { meal: string; recipe_id: string; servings: number; reason?: string; name: string; kcal: number; protein_g: number; carbs_g: number; fat_g: number }[];
  day_adjustments?: { date: string; change: string; reason: string }[];
  targets?: { exercise_id: string; weight_lb: number; reps: string; reason: string }[];
  note?: string;
}

export function extractJSON(text: string): string | null {
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) return fence[1].trim();
  const i = text.indexOf('{'), j = text.lastIndexOf('}');
  return i >= 0 && j > i ? text.slice(i, j + 1) : null;
}

export function parseCoach(text: string, dislikes: string[], recipes?: Recipe[]): { ok: true; data: CoachJSON; removed: string[] } | { ok: false; error: string } {
  const raw = extractJSON(text);
  if (!raw) return { ok: false, error: "Couldn't find a JSON block. Make sure you copied Claude's whole answer, including the ```json part." };
  let data: any;
  try { data = JSON.parse(raw); } catch (e: any) { return { ok: false, error: `The JSON didn't parse (${e.message}). Ask Claude to "resend just the JSON block" and paste again.` }; }
  if (typeof data !== 'object' || !data) return { ok: false, error: 'The JSON was not an object.' };
  const types = ['meals', 'day_adjust', 'message', 'session_review'];
  if (!types.includes(data.type)) data.type = data.meals ? 'meals' : data.targets ? 'session_review' : 'message';
  const removed: string[] = [];
  if (Array.isArray(data.meals)) {
    data.meals = data.meals.filter((m: any) => {
      if (!m) return false;
      const r = recipes?.find((x) => x.id === m.recipe_id) ?? recipes?.find((x) => x.name.toLowerCase() === String(m.name ?? '').toLowerCase());
      if (!r) { removed.push(`${m.name ?? m.recipe_id ?? 'a meal'} (not in your Recipe Book)`); return false; }
      const bad = isDisliked(r.name, [], dislikes) || isUltraProcessed(r.name);
      if (bad) { removed.push(`${r.name} (contains ${bad})`); return false; }
      m.recipe_id = r.id; m.name = r.name; m.servings = Math.max(0.5, Math.min(3, Number(m.servings) || 1));
      if (!['breakfast', 'lunch', 'snack', 'dinner'].includes(m.meal)) m.meal = 'snack';
      return true;
    });
  } else data.meals = undefined;
  if (data.targets && !Array.isArray(data.targets)) data.targets = undefined;
  if (Array.isArray(data.targets)) data.targets = data.targets.filter((t: any) => t && typeof t.exercise_id === 'string' && isFinite(Number(t.weight_lb))).map((t: any) => ({ ...t, weight_lb: Number(t.weight_lb), reps: String(t.reps ?? '7-10'), reason: String(t.reason ?? '') }));
  if (data.day_adjustments && !Array.isArray(data.day_adjustments)) data.day_adjustments = undefined;
  return { ok: true, data, removed };
}

/** Build the shared context for Mode A and Mode B. */
export async function buildContext(today: ISODate): Promise<string> {
  const [settings, events, overrides, sessions, resolutions] = await Promise.all([db.settings.get('main'), db.events.toArray(), db.overrides.toArray(), db.sessions.toArray(), db.resolutions.toArray()]);
  const ctx: Ctx = { settings: settings!, events, overrides, sessions, resolutions, today };
  const dates = Array.from({ length: 8 }, (_, i) => addDays(today, i));
  const plans = buildPlans(ctx, dates);
  const diary = await db.diary.where('date').aboveOrEqual(addDays(today, -40)).toArray();
  const weighIns = await db.weighIns.toArray();
  const tdee = adaptiveTDEE(diary, weighIns, today);
  const guard = guardrailStatus(weighIns, sessions, today);
  const tp = plans[today];
  const cp = await getKV<PlanState | null>(PLAN_KEY, null);
  const goal = cp && goalOn(cp, today);
  const t = goal != null ? planTargets(settings!, goal, tp.tier, tp.practice) : dayTargets(settings!, tp.tier, tdee, guard.active, tp.practice);
  const eaten = sumMacros(diary.filter((e) => e.date === today));
  const ratings = await db.ratings.toArray();
  const keys = [...new Set(ratings.map((r) => r.key))];
  const rated = keys.map((k) => ({ k, name: ratings.find((r) => r.key === k)!.name, ...ratingOf(ratings, k) })).sort((a, b) => (b.avg ?? 0) - (a.avg ?? 0));
  const targets = await db.targets.toArray();
  const recentSessions = sessions.filter((s) => s.status === 'done' && s.date >= addDays(today, -14)).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5);
  const meas = (await db.measurements.toArray()).sort((a, b) => b.date.localeCompare(a.date));
  const momDinner = await getKV('momDinner', { kcal: 850, p: 50 });
  const [allR, fl, supps, favs] = await Promise.all([allRecipes(), foodLookup(), suppItems(), getKV<string[]>('recipeFavs', [])]);
  const recipes = allR.filter((r) => !r.restaurant || favs.includes(r.id));
  const lines = [
    `Athlete: high-school lacrosse goalie, 6'1", ~185 lb, natural. Goal: body recomp (visible abs + V-taper). Goal weight ${Math.max(PLAN.body.minGoalLb, cp?.goalLb ?? PLAN.body.goalLb)} lb at about ${PLAN.body.paceLbPerWeek} lb a week, never lower; waist is the main metric (target 31-32 in).`,
    `Lifts (1RM): ${(await db.maxes.toArray()).map((m) => `${m.name} ${m.current}`).join(', ')}.`,
    `Today ${fmtLong(today)}: ${tp.restDay ? 'Rest day' : tp.label} (${tp.dayType}${tp.practice ? ', practice' : ''}). Events: ${tp.events.map((e) => e.title).join(', ') || 'none'}.`,
    `Today targets: ${t.kcal} kcal, ${t.p} g protein, ${t.c} g carbs, ${t.f} g fat (${cp ? `${MODE_LABEL[effectiveMode(cp)]} mode, never below ${PLAN.calories.min} kcal` : `maintenance ${t.maintenance}`}).`,
    `Eaten so far: ${Math.round(eaten.kcal)} kcal, ${Math.round(eaten.p)} P, ${Math.round(eaten.c)} C, ${Math.round(eaten.f)} F. Left: ${Math.round(t.kcal - eaten.kcal)} kcal, ${Math.round(t.p - eaten.p)} g protein.`,
    `Dinner is usually Mom's home cooking (~${momDinner.kcal} kcal, ~${momDinner.p} g P).`,
    `Next 7 days: ${dates.slice(1).map((d) => `${d.slice(5)} ${plans[d].label}${plans[d].events.length ? ' [' + plans[d].events.map((e) => e.title).join(', ') + ']' : ''}`).join('; ')}.`,
    `Likes: ${settings!.likes.join(', ')}.`,
    `Dislikes / never: ${settings!.dislikes.slice(0, 20).join(', ')}.`,
    `Top-rated meals: ${rated.filter((r) => (r.avg ?? 0) >= 4).slice(0, 6).map((r) => `${r.name} (${r.avg!.toFixed(1)})`).join(', ') || 'none yet'}.`,
    `Disliked meals (rated 1-2): ${rated.filter((r) => (r.avg ?? 5) <= 2).map((r) => r.name).join(', ') || 'none'}.`,
    `Recipe Book (recipe_id: name - protein/cal per serving - tags): ${recipes.map((r) => { const m = recipeMacros(r, fl); return `${r.id}: ${r.name} - ${Math.round(m.p)} g/${Math.round(m.kcal)} cal - ${r.tags.join('/')}`; }).join('; ')}.`,
    `Supplements & meds list (defer to his doctor on medication): ${supps.filter((x) => x.on).map((x) => x.name).join(', ')}.`,
    `Recent lifts: ${recentSessions.map((s) => `${s.date} ${s.name}: ${s.exercises.filter((e) => e.sets.some((x) => x.done)).map((e) => `${e.name} ${e.sets.filter((x) => x.done).map((x) => `${x.w}x${x.r}`).join('/')}`).join('; ')}`).join(' | ') || 'none yet'}.`,
    `Next-time targets: ${targets.slice(0, 15).map((x) => `${x.exId} ${x.weight}x${x.reps}`).join(', ') || 'none yet'}.`,
    `Body: 7-day avg weight ${rollingAvg(weighIns, today)?.toFixed(1) ?? 'n/a'} lb; latest waist ${meas.find((m) => m.waist)?.waist ?? 'n/a'} in; shoulders ${meas.find((m) => m.shoulders)?.shoulders ?? 'n/a'} in.`,
  ];
  return lines.join('\n');
}

export function modeAPrompt(context: string, request: string, photoNote?: string) {
  return `You are my fitness + nutrition coach inside my app "Recomp".\n\n${SAFETY_RULES}\n\nMY CONTEXT\n${context}\n\nMY REQUEST\n${request}\n${photoNote ? '\n' + photoNote + '\n' : ''}\n${SCHEMA}`;
}

export function aiReady(s: Settings) { return !!s.apiKey && navigator.onLine; }

export interface ApiImage { media_type: string; data: string }
export async function callClaude(settings: Settings, system: string, messages: { role: 'user' | 'assistant'; content: string }[], images: ApiImage[] = [], opts: { maxTokens?: number; signal?: AbortSignal } = {}): Promise<string> {
  if (!settings.apiKey) throw new Error('No API key set (Settings > Coach).');
  if (!navigator.onLine) throw new Error("You're offline. The built-in coach needs a connection - use Ask Claude (Mode A) or try again later.");
  const msgs: any[] = messages.map((m, i) => (i === messages.length - 1 && m.role === 'user' && images.length
    ? { role: 'user', content: [...images.map((im) => ({ type: 'image', source: { type: 'base64', media_type: im.media_type, data: im.data } })), { type: 'text', text: m.content }] }
    : m));
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': settings.apiKey, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true', 'content-type': 'application/json' },
    body: JSON.stringify({ model: settings.model || 'claude-haiku-5-5', max_tokens: opts.maxTokens ?? 1500, system, messages: msgs }),
    signal: opts.signal,
  });
  if (!res.ok) {
    let detail = '';
    try { const j = await res.json(); detail = j?.error?.message ?? ''; } catch { /* ignore */ }
    throw new Error(`Coach error ${res.status}${detail ? ': ' + detail : ''}`);
  }
  const j = await res.json();
  return (j.content ?? []).filter((c: any) => c.type === 'text').map((c: any) => c.text).join('\n');
}

export function systemPrompt(context: string) { return `You are the built-in coach in the "Recomp" app for a high-school lacrosse goalie.\n\n${SAFETY_RULES}\n\nCONTEXT\n${context}\n\n${SCHEMA}`; }

// ---------- photos ----------
export async function blobToB64(b: Blob): Promise<ApiImage> {
  const buf = new Uint8Array(await b.arrayBuffer());
  let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return { media_type: b.type || 'image/jpeg', data: btoa(s) };
}
export async function coachPhotos(today: ISODate): Promise<{ photos: Photo[]; note: string }> {
  const all = (await db.photos.toArray()).sort((a, b) => b.date.localeCompare(a.date));
  if (!all.length) return { photos: [], note: '' };
  const latestDate = all[0].date;
  const latest = all.filter((p) => p.date === latestDate);
  const target = addDays(latestDate, -28);
  const older = all.filter((p) => p.date <= addDays(target, 7)).sort((a, b) => Math.abs(+new Date(a.date) - +new Date(target)) - Math.abs(+new Date(b.date) - +new Date(target)));
  const olderDate = older[0]?.date;
  const old = olderDate ? all.filter((p) => p.date === olderDate) : [];
  const photos = [...latest, ...old];
  return { photos, note: `Attach these progress photos in the Claude app: ${latest.map((p) => `${p.pose} ${p.date}`).join(', ')}${old.length ? ` and ${old.map((p) => `${p.pose} ${p.date}`).join(', ')} (about 4 weeks earlier)` : ''}. Comment on visible changes alongside the measurements.` };
}

// ---------- session review ----------
export async function sessionReviewRequest(s: Session): Promise<string> {
  const sessions = (await db.sessions.toArray()).filter((x) => x.id !== s.id);
  const hist = s.exercises.filter((e) => e.sets.some((x) => x.done)).map((e) => {
    const h = exerciseHistory(sessions, e.exId).slice(-6);
    return `${e.exId} (${e.name}): today ${e.sets.filter((x) => x.done).map((x) => `${x.w}x${x.r}`).join(', ')}; previous: ${h.map((x) => `${x.date} ${x.sets.map((y) => `${y.w}x${y.r}`).join('/')}`).join(' | ') || 'first time'}`;
  });
  const r = s.readiness;
  return `Review my finished workout (${s.name}, ${s.date}). Rules: 2 sets x 7-10 reps, tempo 3-1-1-0, close to failure, double progression (both sets 10+ -> add weight, target 7-8; inside 7-10 -> same weight +1 rep; under 7 twice -> drop 5-10%). Never more than +10% or +10 lb per session, never below 70% of last weight.\nReadiness: sleep ${r?.sleep ?? '?'} h, soreness ${r?.soreness ?? '?'}/5, energy ${r?.energy ?? '?'}/5, pain ${r?.pain ? 'YES: ' + (r.painNote ?? '') : 'no'}.\n${hist.join('\n')}\nReturn type "session_review" with a next-time target for every exercise (use the exercise_id exactly as given) and an optional note about the upcoming schedule (games, tournaments, travel).`;
}

export async function validateTargets(s: Session, data: CoachJSON) {
  const settings = (await db.settings.get('main'))!;
  const custom = await db.customExercises.toArray();
  const out: { exId: string; weight: number; reps: string; why: string }[] = [];
  for (const t of data.targets ?? []) {
    const e = s.exercises.find((x) => x.exId === t.exercise_id);
    if (!e) continue;
    const last = Math.max(0, ...e.sets.filter((x) => x.done).map((x) => x.w));
    out.push({ exId: e.exId, weight: validateAiWeight(t.weight_lb, last, stepFor(e.exId, settings, custom)), reps: t.reps, why: t.reason });
  }
  return out;
}
export const weekKey = (d: ISODate) => weekStart(d);
