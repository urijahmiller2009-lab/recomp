import type { ExerciseDef, Muscle } from '../types';

const E = (id: string, name: string, equip: ExerciseDef['equip'], muscles: Muscle[], howTo: string, substitutes: string[] = [], extra: Partial<ExerciseDef> = {}): ExerciseDef =>
  ({ id, name, equip, muscles, howTo, substitutes, ...extra });

export const EXERCISES: ExerciseDef[] = [
  // Day 1
  E('plate-chest-press', 'Plate-loaded chest press', 'plate', ['chest'], 'Sit tall, shoulder blades pinned back and down. Lower the handles until you feel a deep chest stretch, pause, press without locking hard.', ['db-bench', 'machine-chest-press', 'smith-flat-press']),
  E('upper-chest-fly', 'Upper chest fly (machine/cable)', 'cable', ['upperChest', 'chest'], 'Cables set low, hands sweep up and in to upper-chest height. Slight elbow bend that never changes. Stretch wide, pause, squeeze up.', ['incline-db-fly']),
  E('mid-chest-fly', 'Mid chest fly (machine/cable)', 'cable', ['chest'], 'Pec deck or cables at shoulder height. Open wide until a big stretch, pause, bring hands together in front of your chest.', ['pec-deck', 'db-stretch-fly']),
  E('sa-pulldown', 'Single-arm pulldown', 'cable', ['lats'], 'Arm out in front of you, not overhead. Pull the elbow down to your hip, feel the lat. Let the arm stretch fully up at the top.', ['lat-pulldown', 'pull-up']),
  E('lying-lat-pullover', 'Lying cable lat pulldown/pullover', 'cable', ['lats'], 'Lie on a bench under a high cable. Arms straight-ish, pull the bar from behind your head toward your hips using the lats. Big stretch overhead.', ['db-pullover', 'straight-arm-pulldown']),
  E('incline-tri-pushdown', 'Incline triceps pushdown', 'cable', ['triceps'], 'Lean forward on an incline bench facing away from the cable. Elbows stay fixed, push to full lockout, let the forearms come all the way back.', ['rope-pushdown', 'oh-tri-ext']),
  E('cable-curl', 'Cable curl', 'cable', ['biceps'], 'Stand tall, elbows at your sides. Curl to the top without swinging, lower slowly to a full stretch.', ['db-curl', 'ez-curl']),
  // Day 2
  E('hack-squat', 'Hack squat', 'plate', ['quads', 'glutes'], 'Feet shoulder-width, mid-platform. Sit as deep as you can with heels down, pause at the bottom, drive up through the whole foot.', ['leg-press', 'smith-squat', 'back-squat'], { step: 10, lower: true }),
  E('hack-sissy', 'Hack sissy squat', 'plate', ['quads'], 'On the hack machine, feet low and close, heels up. Let the knees travel forward over the toes for a deep quad stretch.', ['leg-extension', 'goblet-squat'], { lower: true }),
  E('bulgarian', 'Bulgarian split squat', 'dumbbell', ['quads', 'glutes'], 'Back foot on a bench, front foot far enough forward that the heel stays down. Drop straight down, torso slightly forward.', ['walking-lunge', 'reverse-lunge'], { lower: true }),
  E('seated-ham-curl', 'Seated hamstring curl', 'machine', ['hams'], 'Pad snug above the ankles, lean your chest forward for more stretch. Curl all the way, return slowly until the legs are straight.', ['lying-ham-curl'], { lower: true }),
  E('hack-calf', 'Calf raise on hack machine', 'plate', ['calves'], 'Balls of the feet on the bottom edge of the platform. Sink into a deep stretch, pause 1 s, rise as high as possible.', ['standing-calf', 'leg-press-calf'], { lower: true }),
  E('cable-crunch', 'Cable crunch', 'cable', ['abs'], 'Kneel facing the cable, rope by your head. Round your spine down toward your knees, hips stay still. Exhale hard at the bottom.', ['ab-wheel', 'hanging-leg-raise']),
  // Day 3
  E('lat-row', 'Lat-focused row', 'cable', ['lats', 'upperBack'], 'Elbows low and close, pull toward the hips (not the chest). Let the shoulders reach forward at the stretch.', ['sa-db-row', 'chest-supported-row']),
  E('sa-low-row', 'Single-arm low cable row', 'cable', ['lats', 'upperBack'], 'Sit or stand with one handle at a low pulley. Reach forward into a stretch, then row the elbow back past your hip.', ['sa-db-row']),
  E('reverse-fly', 'Reverse fly (rear delts)', 'machine', ['rearDelts'], 'Reverse pec deck or cables. Arms out wide, lead with the pinkies, squeeze the back of your shoulders without shrugging.', ['face-pull', 'db-rear-delt-fly']),
  E('cable-y-raise', 'Cable Y raise (side delts)', 'cable', ['sideDelts'], 'Cross the cables low in front. Raise the arms up and out in a Y shape to about head height. Slow on the way down.', ['lateral-raise']),
  E('incline-db-curl', 'Incline dumbbell curl', 'dumbbell', ['biceps'], 'Lie back on a 45-60 degree bench, arms hanging behind you. Curl without moving the upper arm. Full stretch at the bottom.', ['cable-curl', 'db-curl']),
  // Day 4
  E('leg-extension', 'Leg extension', 'machine', ['quads'], 'Back against the pad, knee lined up with the machine pivot. Kick up to full lockout, squeeze, lower slowly to a deep bend.', ['hack-sissy'], { lower: true }),
  E('leg-press-heels', 'Leg press (heels elevated on wedge)', 'plate', ['quads', 'glutes'], 'Heels on a wedge, feet lower on the platform for more knee travel. Go deep without your lower back peeling off the pad.', ['hack-squat', 'leg-press'], { step: 10, lower: true }),
  E('deficit-rdl', 'Deficit Romanian deadlift', 'barbell', ['hams', 'glutes'], 'Stand on a small plate. Soft knees, push the hips back and slide the bar down your legs until a big hamstring stretch. Stand up by driving hips forward.', ['db-rdl', 'rdl'], { step: 10, lower: true }),
  E('ghr-back-ext', 'Weighted glute-ham raise / back extension', 'bodyweight', ['hams', 'glutes'], 'Hold a plate at your chest. Hinge at the hips over the pad, then lift until your body is straight. Do not hyperextend.', ['seated-ham-curl', 'lying-ham-curl'], { lower: true }),
  E('db-stretch-fly', 'Dumbbell stretch fly', 'dumbbell', ['chest'], 'Flat bench, slight elbow bend. Lower wide until a deep chest stretch, pause, bring the bells up in a hugging arc.', ['mid-chest-fly', 'pec-deck']),
  E('cable-front-raise', 'Cable front raise', 'cable', ['frontDelts'], 'Cable low behind you or between legs. Raise straight-armed to eye level, lower slowly.', ['db-front-raise']),
  E('oh-tri-ext', 'Overhead triceps extension', 'cable', ['triceps'], 'Face away from the cable, rope overhead. Let the hands go deep behind your head for a stretch, then extend fully.', ['incline-tri-pushdown', 'skull-crusher']),
  // add-ons
  E('lateral-raise', 'Lateral raises (cable or dumbbell)', 'dumbbell', ['sideDelts'], 'Slight lean, lead with the elbows, raise to shoulder height. No swinging. Lower under control.', ['cable-lateral', 'machine-lateral'], { step: 5 }),
  E('pull-up', 'Pull-ups (assisted or weighted)', 'bodyweight', ['lats', 'upperBack'], 'Full hang at the bottom, pull your chest toward the bar. Log added weight as positive, assistance as negative.', ['lat-pulldown', 'sa-pulldown']),
  E('incline-press', 'Incline dumbbell or Smith press', 'dumbbell', ['upperChest', 'chest'], 'Bench at 30 degrees. Lower to the upper chest with elbows slightly tucked, press up and slightly back.', ['smith-incline', 'incline-machine-press']),
  E('rope-pushdown', 'Rope pushdown', 'cable', ['triceps'], 'Elbows pinned to your sides. Push down and spread the rope at the bottom.', ['incline-tri-pushdown']),
  E('hanging-leg-raise', 'Hanging leg raises', 'bodyweight', ['abs'], 'Hang from a bar, curl the pelvis up and bring knees or legs toward your chest. No swinging.', ['captain-chair', 'cable-crunch']),
  E('ab-wheel', 'Ab wheel rollouts', 'bodyweight', ['abs'], 'From your knees, roll out as far as you can keep your back flat, pull back with your abs.', ['cable-crunch']),
  // substitutes / common school lifts
  E('bench', 'Bench press', 'barbell', ['chest', 'triceps'], 'Feet planted, shoulder blades back, touch mid-chest, press up.', ['db-bench'], { tracked: true }),
  E('back-squat', 'Back squat', 'barbell', ['quads', 'glutes'], 'Bar on upper back, brace, sit down between the hips to at least parallel, drive up.', ['hack-squat'], { tracked: true, step: 10, lower: true }),
  E('power-clean', 'Power clean', 'barbell', ['hams', 'glutes', 'upperBack'], 'Pull from the floor, explode the hips, catch on the shoulders in a quarter squat.', [], { tracked: true, lower: true }),
  E('db-bench', 'Dumbbell bench press', 'dumbbell', ['chest', 'triceps'], 'Flat bench, lower the bells beside your chest, press up.', []),
  E('machine-chest-press', 'Machine chest press', 'machine', ['chest'], 'Seat so handles line up mid-chest, press and return slowly.', []),
  E('smith-flat-press', 'Smith machine flat press', 'barbell', ['chest'], 'Bar to mid-chest, press.', []),
  E('incline-db-fly', 'Incline dumbbell fly', 'dumbbell', ['upperChest'], 'Incline bench, wide arc with a deep stretch.', []),
  E('pec-deck', 'Pec deck', 'machine', ['chest'], 'Open wide, squeeze together.', []),
  E('lat-pulldown', 'Lat pulldown', 'cable', ['lats'], 'Pull the bar to the upper chest, elbows down and back.', []),
  E('straight-arm-pulldown', 'Straight-arm pulldown', 'cable', ['lats'], 'Arms straight, sweep the bar from eye level to your thighs.', []),
  E('db-pullover', 'Dumbbell pullover', 'dumbbell', ['lats'], 'Lie across a bench, lower the bell behind your head, pull back over.', []),
  E('db-curl', 'Dumbbell curl', 'dumbbell', ['biceps'], 'Elbows at sides, curl, lower slowly.', []),
  E('ez-curl', 'EZ-bar curl', 'barbell', ['biceps'], 'Curl the bar without swinging.', []),
  E('leg-press', 'Leg press', 'plate', ['quads', 'glutes'], 'Feet mid-platform, deep and controlled.', [], { step: 10, lower: true }),
  E('smith-squat', 'Smith machine squat', 'barbell', ['quads'], 'Feet slightly forward, squat deep.', [], { step: 10, lower: true }),
  E('goblet-squat', 'Goblet squat', 'dumbbell', ['quads'], 'Hold a dumbbell at your chest, squat deep.', [], { lower: true }),
  E('walking-lunge', 'Walking lunge', 'dumbbell', ['quads', 'glutes'], 'Long steps, back knee near the floor.', [], { lower: true }),
  E('reverse-lunge', 'Reverse lunge', 'dumbbell', ['quads', 'glutes'], 'Step back, drop the back knee, drive up through the front heel.', [], { lower: true }),
  E('lying-ham-curl', 'Lying hamstring curl', 'machine', ['hams'], 'Hips down on the pad, curl fully.', [], { lower: true }),
  E('standing-calf', 'Standing calf raise', 'machine', ['calves'], 'Deep stretch, pause, rise high.', [], { lower: true }),
  E('leg-press-calf', 'Leg press calf raise', 'plate', ['calves'], 'Balls of feet on the platform edge, push through the big toe.', [], { lower: true }),
  E('sa-db-row', 'Single-arm dumbbell row', 'dumbbell', ['lats', 'upperBack'], 'Hand on bench, row to the hip.', []),
  E('chest-supported-row', 'Chest-supported row', 'machine', ['upperBack', 'lats'], 'Chest on the pad, row elbows back.', []),
  E('face-pull', 'Face pull', 'cable', ['rearDelts'], 'Rope at face height, pull to your eyes with elbows high.', []),
  E('db-rear-delt-fly', 'Dumbbell rear delt fly', 'dumbbell', ['rearDelts'], 'Bent over, raise the bells out wide.', []),
  E('cable-lateral', 'Cable lateral raise', 'cable', ['sideDelts'], 'Cable low on the opposite side, raise out to shoulder height.', []),
  E('machine-lateral', 'Machine lateral raise', 'machine', ['sideDelts'], 'Pads on the outside of the elbows, raise to shoulder height.', []),
  E('db-front-raise', 'Dumbbell front raise', 'dumbbell', ['frontDelts'], 'Raise to eye level.', []),
  E('skull-crusher', 'Skull crusher', 'barbell', ['triceps'], 'Lower the bar toward your forehead, extend.', []),
  E('db-rdl', 'Dumbbell RDL', 'dumbbell', ['hams', 'glutes'], 'Hips back, bells down the legs, stand tall.', [], { lower: true }),
  E('rdl', 'Romanian deadlift', 'barbell', ['hams', 'glutes'], 'Hips back, bar down the legs, stand tall.', [], { step: 10, lower: true }),
  E('captain-chair', 'Captain chair knee raise', 'bodyweight', ['abs'], 'Back on the pad, raise knees to chest.', []),
  E('smith-incline', 'Smith machine incline press', 'barbell', ['upperChest'], 'Bench at 30 degrees under the bar.', []),
  E('incline-machine-press', 'Incline machine press', 'machine', ['upperChest'], 'Press up and slightly back.', []),
  E('ohp', 'Overhead press', 'barbell', ['frontDelts', 'triceps'], 'Brace, press the bar overhead.', []),
  E('deadlift', 'Deadlift', 'barbell', ['hams', 'glutes', 'upperBack'], 'Bar over midfoot, brace, stand up.', [], { step: 10, lower: true }),
  E('trap-bar-deadlift', 'Trap bar deadlift', 'barbell', ['quads', 'glutes', 'hams'], 'Stand in the middle, brace, push the floor away.', [], { step: 10, lower: true }),
  E('front-squat', 'Front squat', 'barbell', ['quads'], 'Bar on the front of the shoulders, elbows high.', [], { step: 10, lower: true }),
  E('hang-clean', 'Hang clean', 'barbell', ['hams', 'upperBack'], 'From the hang, explode and catch.', [], { lower: true }),
  E('box-jump', 'Box jump', 'bodyweight', ['quads'], 'Jump up, land soft, step down.', [], { lower: true }),
  E('dips', 'Dips', 'bodyweight', ['chest', 'triceps'], 'Lower until shoulders are below elbows, press up.', []),
  E('push-up', 'Push-up', 'bodyweight', ['chest', 'triceps'], 'Body straight, chest to the floor.', []),
];

// Full Crunch Fitness library (machines, cables, free weights, bodyweight, cardio). The split plan's own
// entries above keep their coaching cues and substitutes; the library adds everything else.
import LIBRARY from './library.json';
for (const x of LIBRARY as ExerciseDef[]) {
  const mine = EXERCISES.find((e) => e.id === x.id);
  if (mine) Object.assign(mine, { category: x.category, aliases: x.aliases, howTo: mine.howTo || x.howTo });
  else EXERCISES.push(x);
}
export const EX_BY_ID: Record<string, ExerciseDef> = Object.fromEntries(EXERCISES.map((e) => [e.id, e]));

export function slugify(name: string) { return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }

/** Find exercise by id or name (case-insensitive). Unknown names become ad-hoc defs. */
export function findExercise(idOrName: string, custom: ExerciseDef[] = []): ExerciseDef {
  const all = [...EXERCISES, ...custom];
  const byId = all.find((e) => e.id === idOrName);
  if (byId) return byId;
  const n = idOrName.trim().toLowerCase();
  const byName = all.find((e) => e.name.toLowerCase() === n || e.aliases?.some((a) => a.toLowerCase() === n));
  if (byName) return byName;
  return { id: slugify(idOrName), name: idOrName.trim(), equip: 'machine', muscles: guessMuscles(idOrName), howTo: '' };
}

/** Guess muscles for an ad-hoc school exercise name so weekly set counts still work. */
export function guessMuscles(name: string): Muscle[] {
  const n = name.toLowerCase();
  const m: Muscle[] = [];
  const has = (...k: string[]) => k.some((x) => n.includes(x));
  if (has('lateral', 'side raise', 'y raise')) m.push('sideDelts');
  if (has('pulldown', 'pull-up', 'pullup', 'chin', 'pullover')) m.push('lats');
  if (has('row')) m.push('upperBack', 'lats');
  if (has('incline press', 'incline bench', 'incline db press')) m.push('upperChest');
  if (has('bench', 'chest', 'fly', 'push-up', 'pushup', 'dip')) m.push('chest');
  if (has('squat', 'lunge', 'leg press', 'step up', 'extension') && !has('tricep', 'back ext')) m.push('quads');
  if (has('rdl', 'deadlift', 'ham', 'nordic', 'clean')) m.push('hams');
  if (has('curl') && !has('ham', 'leg curl')) m.push('biceps');
  if (has('tricep', 'pushdown', 'skull', 'dip')) m.push('triceps');
  if (has('rear delt', 'face pull', 'reverse fly')) m.push('rearDelts');
  if (has('calf')) m.push('calves');
  if (has('crunch', 'plank', 'ab ', 'abs', 'leg raise', 'sit-up', 'situp', 'core')) m.push('abs');
  if (has('shrug', 'upper back')) m.push('upperBack');
  return [...new Set(m)];
}

export interface PlannedExercise { exId: string; sets: number; reps: string; addon?: boolean; group?: string; note?: 'each arm' | 'each leg'; name?: string; ankle?: boolean }

export const SPLIT_BASE: Record<1 | 2 | 3 | 4, { name: string; title: string; focus: string; lower: boolean; ex: string[] }> = {
  1: { name: 'Day 1 Upper', title: 'Day 1 - Upper (chest, back, arms)', focus: 'Chest, back, arms', lower: false, ex: ['plate-chest-press', 'upper-chest-fly', 'mid-chest-fly', 'sa-pulldown', 'lying-lat-pullover', 'incline-tri-pushdown', 'cable-curl'] },
  2: { name: 'Day 2 Lower', title: 'Day 2 - Lower (quads, hamstrings, calves, abs)', focus: 'Quads, hamstrings, calves, abs', lower: true, ex: ['hack-squat', 'hack-sissy', 'bulgarian', 'seated-ham-curl', 'hack-calf', 'cable-crunch'] },
  3: { name: 'Day 3 Upper', title: 'Day 3 - Upper (back, shoulders, arms)', focus: 'Back, shoulders, arms', lower: false, ex: ['lat-row', 'sa-pulldown', 'sa-low-row', 'reverse-fly', 'cable-y-raise', 'incline-db-curl'] },
  4: { name: 'Day 4 Lower', title: 'Day 4 - Lower (legs + chest, shoulders, arms)', focus: 'Legs + chest, shoulders, arms', lower: true, ex: ['leg-extension', 'leg-press-heels', 'deficit-rdl', 'ghr-back-ext', 'db-stretch-fly', 'cable-front-raise', 'oh-tri-ext'] },
};

const X = (exId: string, sets = 2, reps = '7-10', extra: Partial<PlannedExercise> = {}): PlannedExercise => ({ exId, sets, reps, ...extra });
const ADD = { addon: true };
/** Exact plan per split day (order, sets x reps). Every split exercise: tempo 3-1-1-0, rest 2-2:30. */
export const SPLIT_PLANS: Record<1 | 2 | 3 | 4, PlannedExercise[]> = {
  // Back and side delts go first on upper days, and side delts right after the main leg lift on lower days.
  1: [X('pull-up', 2, '7-10', { ...ADD, name: 'Pull-ups (assisted if needed)' }), X('sa-pulldown', 2, '7-10', { note: 'each arm' }), X('lateral-raise', 5, '7-10', ADD), X('lying-lat-pullover'),
    X('plate-chest-press'), X('incline-press', 2, '7-10', ADD), X('upper-chest-fly'), X('mid-chest-fly'), X('incline-tri-pushdown'), X('cable-curl'), X('hanging-leg-raise', 3, '10-15', ADD)],
  3: [X('pull-up', 2, '7-10', ADD), X('lat-row'), X('sa-low-row', 2, '7-10', { note: 'each arm' }), X('lateral-raise', 5, '7-10', ADD), X('sa-pulldown', 2, '7-10', { note: 'each arm' }),
    X('cable-y-raise'), X('reverse-fly'), X('incline-press', 2, '7-10', ADD), X('incline-db-curl'), X('rope-pushdown', 2, '7-10', ADD), X('ab-wheel', 3, '8-12', ADD)],
  2: [X('hack-squat'), X('lateral-raise', 5, '7-10', ADD), X('hack-sissy'), X('bulgarian', 2, '7-10', { note: 'each leg' }), X('seated-ham-curl'), X('hack-calf'),
    X('cable-curl', 2, '7-10', { ...ADD, name: 'Cable or dumbbell curl' }), X('rope-pushdown', 2, '7-10', ADD), X('cable-crunch', 3, '10-15')],
  4: [X('leg-press-heels'), X('lateral-raise', 5, '7-10', ADD), X('leg-extension'), X('deficit-rdl'), X('ghr-back-ext'), X('db-stretch-fly'), X('cable-front-raise'),
    X('oh-tri-ext'), X('cable-curl', 2, '7-10', { ...ADD, name: 'Cable or dumbbell curl' }), X('hanging-leg-raise', 3, '10-15 (ab wheel 8-12)', { ...ADD, name: 'Hanging leg raises or ab wheel' })],
};

// ---------- Variety: accessories rotate every 4-week block ----------
// Each day's main lift stays the same so progress is easy to track. Every other exercise
// swaps to another move for the same muscle at the start of each block. Lists are picked
// for hypertrophy: machines, cables and dumbbells with a good stretch, all at Crunch.
export const ANCHORS = new Set(['plate-chest-press', 'lat-row', 'hack-squat', 'leg-press-heels']);
export const BLOCK_WEEKS = 4;
export const ROTATIONS: Record<string, string[]> = {
  'incline-press': ['incline-press', 'incline-machine-press', 'smith-incline', 'plate-incline-press'],
  'upper-chest-fly': ['upper-chest-fly', 'incline-db-fly'],
  'mid-chest-fly': ['mid-chest-fly', 'pec-deck', 'high-to-low-cable-fly'],
  'db-stretch-fly': ['db-stretch-fly', 'pec-deck', 'mid-chest-fly'],
  'pull-up': ['pull-up', 'neutral-grip-pull-up', 'chin-up'],
  'sa-pulldown': ['sa-pulldown', 'kneeling-cable-pulldown', 'close-grip-pulldown', 'lat-pulldown'],
  'lying-lat-pullover': ['lying-lat-pullover', 'machine-pullover', 'straight-arm-pulldown', 'db-pullover'],
  'sa-low-row': ['sa-low-row', 'sa-db-row', 'meadows-row', 'chest-supported-row'],
  'lateral-raise': ['lateral-raise', 'cable-lateral', 'machine-lateral', 'seated-lateral-raise'],
  'cable-y-raise': ['cable-y-raise', 'incline-y-raise', 'cable-upright-row'],
  'reverse-fly': ['reverse-fly', 'cable-rear-delt-fly', 'face-pull', 'db-rear-delt-fly'],
  'cable-front-raise': ['cable-front-raise', 'machine-shoulder-press', 'seated-db-press'],
  'incline-tri-pushdown': ['incline-tri-pushdown', 'db-skull-crusher', 'machine-tri-ext'],
  'rope-pushdown': ['rope-pushdown', 'bar-pushdown', 'sa-cable-pushdown', 'db-oh-tri-ext'],
  'oh-tri-ext': ['oh-tri-ext', 'db-oh-tri-ext', 'skull-crusher', 'machine-tri-ext'],
  'cable-curl': ['cable-curl', 'bayesian-curl', 'db-preacher-curl', 'ez-curl', 'hammer-curl'],
  'incline-db-curl': ['incline-db-curl', 'bayesian-curl', 'spider-curl', 'machine-preacher-curl'],
  'hanging-leg-raise': ['hanging-leg-raise', 'captain-chair', 'ab-crunch-machine', 'reverse-crunch'],
  'ab-wheel': ['ab-wheel', 'cable-crunch', 'decline-sit-up'],
  'cable-crunch': ['cable-crunch', 'ab-crunch-machine', 'decline-sit-up'],
  'hack-sissy': ['hack-sissy', 'sl-leg-extension', 'belt-squat'],
  'bulgarian': ['bulgarian', 'smith-bulgarian', 'db-split-squat'],
  'seated-ham-curl': ['seated-ham-curl', 'lying-ham-curl'],
  'hack-calf': ['hack-calf', 'seated-calf', 'standing-calf', 'leg-press-calf'],
  'leg-extension': ['leg-extension', 'sl-leg-extension', 'plate-leg-extension'],
  'deficit-rdl': ['deficit-rdl', 'db-rdl', 'smith-rdl', 'stiff-leg-deadlift'],
  'ghr-back-ext': ['ghr-back-ext', 'lying-ham-curl', 'standing-ham-curl'],
};
/** Done one arm or leg at a time, so sets count "each arm/leg". */
const UNILATERAL: Record<string, 'each arm' | 'each leg'> = {
  'sa-pulldown': 'each arm', 'kneeling-cable-pulldown': 'each arm', 'sa-low-row': 'each arm', 'sa-db-row': 'each arm', 'meadows-row': 'each arm',
  'sa-cable-pushdown': 'each arm', 'bulgarian': 'each leg', 'smith-bulgarian': 'each leg', 'db-split-squat': 'each leg',
  'sl-leg-extension': 'each leg', 'sl-leg-press': 'each leg', 'db-preacher-curl': 'each arm',
};

// ---------- Ankle-safe mode: lower days use seated or lying moves only ----------
// Each ankle-loading move maps to replacements in order of preference (first one not already in the day wins).
export const ANKLE_SWAPS: Record<string, string[]> = {
  'hack-squat': ['leg-press', 'seated-leg-press'],
  'leg-press-heels': ['leg-press', 'seated-leg-press'],
  'belt-squat': ['leg-extension', 'sl-leg-extension', 'seated-leg-press'],
  'hack-sissy': ['leg-extension', 'sl-leg-extension'],
  'bulgarian': ['sl-leg-press', 'sl-leg-extension'], 'smith-bulgarian': ['sl-leg-press', 'sl-leg-extension'], 'db-split-squat': ['sl-leg-press', 'sl-leg-extension'],
  // hinges become a hip thrust (glutes) so hamstring curls don't double up
  'deficit-rdl': ['machine-hip-thrust', 'seated-ham-curl'], 'db-rdl': ['machine-hip-thrust', 'seated-ham-curl'], 'smith-rdl': ['machine-hip-thrust', 'seated-ham-curl'], 'stiff-leg-deadlift': ['machine-hip-thrust', 'seated-ham-curl'],
  'ghr-back-ext': ['lying-ham-curl', 'seated-ham-curl'],
  'standing-ham-curl': ['lying-ham-curl', 'seated-ham-curl'],
  'hack-calf': ['hip-adduction', 'hip-abduction'], 'seated-calf': ['hip-adduction', 'hip-abduction'], 'standing-calf': ['hip-adduction', 'hip-abduction'], 'leg-press-calf': ['hip-adduction', 'hip-abduction'],
};

export interface SplitOpts { block?: number; ankleSafe?: boolean }
/** Which 4-week block a week number falls in (week 0 = rotation start). */
export const blockOf = (weekIdx: number) => Math.floor(Math.max(0, weekIdx) / BLOCK_WEEKS);

/** Planned list for a split day. No block = the original program; with a block, accessories rotate. */
export function splitPlan(day: 1 | 2 | 3 | 4, opts: SplitOpts | number = {}): PlannedExercise[] {
  const { block, ankleSafe = false }: SplitOpts = typeof opts === 'number' ? {} : opts;
  const out: PlannedExercise[] = [];
  const used = new Set<string>();
  for (const x of SPLIT_PLANS[day]) {
    let id = x.exId;
    const pool = ROTATIONS[id];
    if (block !== undefined && pool && !ANCHORS.has(id)) {
      // offset by day so the same move on two days (e.g. curls) gets different picks
      const start = (block + day) % pool.length;
      for (let k = 0; k < pool.length; k++) { const c = pool[(start + k) % pool.length]; if (!used.has(c)) { id = c; break; } }
    }
    let ankleNote = false;
    if (ankleSafe && SPLIT_BASE[day].lower && ANKLE_SWAPS[id]) {
      const alt = ANKLE_SWAPS[id].find((c) => !used.has(c));
      if (alt) { id = alt; ankleNote = true; }
    }
    used.add(id);
    const p: PlannedExercise = { ...x, exId: id };
    if (id !== x.exId) {
      delete p.name;
      p.note = UNILATERAL[id];
      if (/\(/.test(p.reps)) p.reps = p.reps.replace(/\s*\(.*\)/, '');
      if (ankleNote) p.ankle = true;
    }
    out.push(p);
  }
  return out;
}

/** Rough session length: each set ~45 s of work + 2:15 rest. */
export function estMinutes(totalSets: number) { return Math.round((totalSets * 3) / 5) * 5; }

export const MUSCLE_LABEL: Record<Muscle, string> = { chest: 'Chest', lats: 'Lats', sideDelts: 'Side delts', quads: 'Quads', hams: 'Hamstrings', upperBack: 'Upper back', triceps: 'Triceps', biceps: 'Biceps', rearDelts: 'Rear delts', calves: 'Calves', abs: 'Abs', upperChest: 'Upper chest', glutes: 'Glutes', frontDelts: 'Front delts', forearms: 'Forearms', obliques: 'Obliques', lowerBack: 'Lower back', adductors: 'Adductors', abductors: 'Abductors', fullBody: 'Full body', cardio: 'Cardio' };

export const TEMPO_TEXT = '3 s down, 1 s pause in the stretch, 1 s up, no pause at top';

export const MUSCLE_TARGETS: { key: Muscle; label: string; lo: number; hi: number }[] = [
  { key: 'chest', label: 'Chest', lo: 8, hi: 12 },
  { key: 'lats', label: 'Lats', lo: 8, hi: 12 },
  { key: 'sideDelts', label: 'Side delts', lo: 10, hi: 16 },
  { key: 'quads', label: 'Quads', lo: 8, hi: 12 },
  { key: 'hams', label: 'Hamstrings', lo: 6, hi: 10 },
  { key: 'upperBack', label: 'Upper back', lo: 6, hi: 10 },
  { key: 'triceps', label: 'Triceps', lo: 4, hi: 8 },
  { key: 'biceps', label: 'Biceps', lo: 4, hi: 8 },
  { key: 'rearDelts', label: 'Rear delts', lo: 2, hi: 6 },
  { key: 'calves', label: 'Calves', lo: 4, hi: 8 },
  { key: 'abs', label: 'Abs', lo: 6, hi: 9 },
  { key: 'upperChest', label: 'Upper chest', lo: 4, hi: 8 },
];
export const VTAPER_KEYS: Muscle[] = ['sideDelts', 'lats', 'upperChest', 'abs'];
