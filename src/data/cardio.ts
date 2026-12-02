export interface Phase { label: string; sec: number; detail: string; work?: boolean }
export interface CardioOption { id: string; slot: 'cardio1' | 'cardio2'; name: string; machine: string; minutes: number; goalKcal: number; summary: string; settings: string; phases: Phase[] }

const rep = (n: number, ps: Phase[]) => Array.from({ length: n }, (_, i) => ps.map((p) => ({ ...p, label: `${p.label} ${i + 1}/${n}` }))).flat();

export const CARDIO1: CardioOption[] = [
  { id: 'c1a', slot: 'cardio1', name: 'Treadmill hills', machine: 'Treadmill', minutes: 35, goalKcal: 400,
    summary: '5 min walk, 10 x (1 min run + 1.5 min incline walk), 5 min cool-down',
    settings: 'Walk 3.5 mph @ 3%. Run 6.5-7.5 mph @ 2%. Recovery walk 3.5 mph @ 8%.',
    phases: [{ label: 'Warm-up walk', sec: 300, detail: '3.5 mph, 3% incline' }, ...rep(10, [{ label: 'Run', sec: 60, detail: '6.5-7.5 mph, 2% incline (8/10 effort)', work: true }, { label: 'Walk', sec: 90, detail: '3.5 mph, 8% incline' }]), { label: 'Cool-down', sec: 300, detail: 'Easy walk' }] },
  { id: 'c1b', slot: 'cardio1', name: 'Bike sprints + goalie work', machine: 'Bike', minutes: 35, goalKcal: 300,
    summary: '5 min easy, 10 x (30 s hard + 90 s easy), 5 min goalie shuffles / drop steps on the turf',
    settings: 'Hard = high resistance, 8/10 effort. Easy = light resistance spin.',
    phases: [{ label: 'Easy spin', sec: 300, detail: 'Light resistance' }, ...rep(10, [{ label: 'Sprint', sec: 30, detail: 'High resistance, 8/10', work: true }, { label: 'Easy', sec: 90, detail: 'Light spin' }]), { label: 'Goalie work', sec: 300, detail: 'Shuffles and drop steps on the turf' }, { label: 'Cool-down', sec: 300, detail: 'Walk it out' }] },
  { id: 'c1c', slot: 'cardio1', name: 'StairMaster + rower', machine: 'StairMaster + Rower', minutes: 30, goalKcal: 400,
    summary: '15 min StairMaster level 7-9, 10 x (30 s hard row + 30 s easy), 5 min easy row',
    settings: 'StairMaster level 7-9. Rower hard = 8/10 effort.',
    phases: [{ label: 'StairMaster', sec: 900, detail: 'Level 7-9' }, ...rep(10, [{ label: 'Row hard', sec: 30, detail: '8/10 effort', work: true }, { label: 'Row easy', sec: 30, detail: 'Easy strokes' }]), { label: 'Easy row', sec: 300, detail: 'Easy pace' }] },
  // ankle-safe: no running, jumping or cutting
  { id: 'c1d', slot: 'cardio1', name: 'Elliptical intervals (ankle-safe)', machine: 'Elliptical', minutes: 30, goalKcal: 330,
    summary: '5 min easy, 10 x (1 min hard + 1 min easy), 5 min cool-down. No running.',
    settings: 'Easy = resistance 6-8. Hard = resistance +4 and a faster stride, 8/10 effort. Smooth, flat-footed strides; stop if the ankle hurts.',
    phases: [{ label: 'Easy', sec: 300, detail: 'Resistance 6-8' }, ...rep(10, [{ label: 'Hard', sec: 60, detail: 'Resistance +4, 8/10 effort', work: true }, { label: 'Easy', sec: 60, detail: 'Back to 6-8' }]), { label: 'Cool-down', sec: 300, detail: 'Easy strides' }] },
];

export const CARDIO2: CardioOption[] = [
  { id: 'c2a', slot: 'cardio2', name: 'Incline treadmill walk', machine: 'Treadmill', minutes: 45, goalKcal: 450,
    summary: '45 min steady, talk only in short sentences', settings: '3.3-3.6 mph @ 10-12% incline, no holding the rails.',
    phases: [{ label: 'Steady walk', sec: 2700, detail: '3.3-3.6 mph, 10-12% incline, hands off rails', work: true }] },
  { id: 'c2b', slot: 'cardio2', name: 'Elliptical with surges', machine: 'Elliptical', minutes: 45, goalKcal: 450,
    summary: '45 min, +2 resistance for 1 min every 5 min', settings: 'Resistance + incline ~8-10 (1-20 scale), 140-160 strides/min.',
    phases: rep(9, [{ label: 'Steady', sec: 240, detail: 'Resistance 8-10, 140-160 spm' }, { label: 'Surge', sec: 60, detail: '+2 resistance', work: true }]) },
  { id: 'c2c', slot: 'cardio2', name: 'StairMaster + elliptical/bike', machine: 'StairMaster + Elliptical', minutes: 45, goalKcal: 450,
    summary: '20 min StairMaster level 6-8, then 25 min elliptical or bike', settings: 'StairMaster 6-8, then steady elliptical/bike.',
    phases: [{ label: 'StairMaster', sec: 1200, detail: 'Level 6-8', work: true }, { label: 'Elliptical / bike', sec: 1500, detail: 'Steady, short-sentence breathing', work: true }] },
  { id: 'c2d', slot: 'cardio2', name: 'Low-incline walk (ankle-safe)', machine: 'Treadmill', minutes: 45, goalKcal: 380,
    summary: '45 min brisk walk on a low incline', settings: '3.3-3.6 mph @ 3-5% incline. Low incline keeps stretch off the ankle. Switch to the elliptical if it aches.',
    phases: [{ label: 'Brisk walk', sec: 2700, detail: '3.3-3.6 mph, 3-5% incline', work: true }] },
];

export const CARDIO_CAP = { cardio1: 45, cardio2: 60 };
export const ALL_CARDIO = [...CARDIO1, ...CARDIO2];

/** Options for a slot. Ankle-safe mode keeps only no-impact choices (elliptical, walking). */
const ANKLE_SAFE: Record<'cardio1' | 'cardio2', string[]> = { cardio1: ['c1d'], cardio2: ['c2b', 'c2d'] };
const ANKLE_ONLY = ['c1d', 'c2d'];
export function cardioList(slot: 'cardio1' | 'cardio2', ankleSafe = false): CardioOption[] {
  const list = slot === 'cardio1' ? CARDIO1 : CARDIO2;
  return ankleSafe ? list.filter((x) => ANKLE_SAFE[slot].includes(x.id)) : list.filter((x) => !ANKLE_ONLY.includes(x.id));
}
