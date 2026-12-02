// Turns a cardio plan's phase list into workout-style blocks: warm-up, "10 rounds of hard + easy", cool-down.
import type { CardioOption, Phase } from '../data/cardio';

export interface CardioBlock {
  name: string;           // e.g. "Intervals" or "Warm-up walk"
  rounds: number;         // 1 for a single steady phase
  round: Phase[];         // one round's phases, labels without "1/10"
  totalSec: number;
}

const ROUND = /\s+(\d+)\/(\d+)$/;

export function cardioBlocks(opt: CardioOption): CardioBlock[] {
  const out: CardioBlock[] = [];
  const ps = opt.phases;
  for (let i = 0; i < ps.length; ) {
    const m = ps[i].label.match(ROUND);
    if (!m) { out.push({ name: ps[i].label, rounds: 1, round: [ps[i]], totalSec: ps[i].sec }); i++; continue; }
    const n = +m[2];
    // phases of round 1 = every phase labelled "… 1/n" in a row
    const round: Phase[] = [];
    let j = i;
    while (j < ps.length && ps[j].label.endsWith(` 1/${n}`)) { round.push({ ...ps[j], label: ps[j].label.replace(ROUND, '') }); j++; }
    const len = round.length * n;
    const totalSec = ps.slice(i, i + len).reduce((a, p) => a + p.sec, 0);
    const work = round.find((p) => p.work)?.label;
    out.push({ name: work ? `${work} intervals` : 'Intervals', rounds: n, round, totalSec });
    i += len;
  }
  return out;
}

/** 300 -> "5 min", 90 -> "1:30", 60 -> "1 min" */
export function fmtSec(sec: number): string {
  if (sec % 60 === 0) return `${sec / 60} min`;
  const m = Math.floor(sec / 60), s = sec % 60;
  return m ? `${m}:${String(s).padStart(2, '0')}` : `${s} s`;
}

/** 60 -> "1:00", 90 -> "1:30" */
export const fmtClock = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
