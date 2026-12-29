// Every number behind the body goal and the calorie goal lives here. Change it here and the whole app follows.
export const PLAN = {
  body: {
    startLb: 188,
    goalLb: 175,
    /** A goal below this can never be saved. */
    minGoalLb: 175,
    paceLbPerWeek: 0.5,
    /** Weight is always judged on this many days averaged together. */
    avgDays: 7,
    /** Weigh-ins needed inside one average before a rule may use it. */
    minWeighIns: 3,
    checkpointsLb: [183, 179],
    measureEveryDays: 14,
    photoEveryDays: 30,
    /** "A good week" = this many of weight, waist and strength on track. */
    goodWeekNeeds: 2,
    /** On track: Lean out loses between these (lb a week); Maintain and Build stay inside theirs. */
    onTrack: { lean: [-1, -0.1], maintain: [-0.5, 0.5], build: [0, 0.75] } as Record<'lean' | 'maintain' | 'build', [number, number]>,
    /** Waist is on track if it has not grown by more than this (in). */
    waistSlackIn: 0.1,
    /** Strength is on track if the best estimated max has not dropped by more than this share. */
    strengthSlack: 0.02,
    /** Strength compares the best of the last strengthDays with the best of the strengthBeforeDays before that. */
    strengthDays: 14,
    strengthBeforeDays: 28,
    /** How far back the trend charts go. */
    trendDays: 84,
  },
  calories: {
    start: 3100,
    offset: { lean: -200, maintain: 0, build: 200 } as Record<'lean' | 'maintain' | 'build', number>,
    kjPerKcal: 4.184,
    /** WHOOP: average this many days, and only when at least minGoodDays of them are finished and scored. */
    windowDays: 14,
    minGoodDays: 7,
    /** Used as Maintain when the WHOOP average is below `min`, which is too low to be a real daily burn. */
    lowWhoopMaintain: 3100,
    roundTo: 50,
    min: 2900,
    max: 3700,
    maxChangePerDay: 100,
    fastLossLbPerWeek: 1,
    fastLossRaise: 150,
    /** Days to wait after a raise before raising again (the 7-day average needs a week to catch up). */
    raiseEveryDays: 7,
    stallWeeks: 3,
    /** "No change" = lost less than this over those weeks (lb). */
    stallLb: 0.5,
    stallDrop: 100,
    /** Food logging counts as complete when this share of days has at least fullDayKcal logged. */
    loggedShare: 0.8,
    fullDayKcal: 1500,
    strengthDropWeeks: 2,
    leanWeeks: 8,
    breakWeeks: 2,
    /** "Not now" hides a suggestion for this many days. */
    snoozeDays: 7,
  },
};
export type Mode = 'lean' | 'maintain' | 'build';
export const MODE_LABEL: Record<Mode, string> = { lean: 'Lean out', maintain: 'Maintain', build: 'Build' };
/** The lifts that count as "strength" for the goal. */
export const MAIN_LIFTS = [{ id: 'bench', label: 'Bench' }, { id: 'back-squat', label: 'Squat' }, { id: 'power-clean', label: 'Clean' }];
