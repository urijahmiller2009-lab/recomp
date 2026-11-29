// WHOOP data layer. Today the values are typed in by hand; a real WHOOP API sync can implement
// WhoopProvider later (OAuth + /v1/recovery) and the rest of the app will not need to change.
import { getKV, setKV } from '../db';
import type { ISODate } from '../types';

export interface WhoopDay { recovery?: number; sleepHours?: number; strainKcal?: number; source: 'manual' | 'api' }
export interface WhoopProvider { name: string; get(date: ISODate): Promise<WhoopDay | null>; set?(date: ISODate, v: Partial<WhoopDay>): Promise<void> }

export const manualWhoop: WhoopProvider = {
  name: 'Manual entry',
  async get(date) { return getKV<WhoopDay | null>(`whoop:${date}`, null); },
  async set(date, v) { const cur = (await getKV<WhoopDay | null>(`whoop:${date}`, null)) ?? { source: 'manual' as const }; await setKV(`whoop:${date}`, { ...cur, ...v, source: 'manual' }); },
};
export let whoop: WhoopProvider = manualWhoop;
export function setWhoopProvider(p: WhoopProvider) { whoop = p; }

export type Zone = 'green' | 'yellow' | 'red';
export function recoveryZone(pct?: number): Zone | null { if (pct == null || isNaN(pct)) return null; return pct < 34 ? 'red' : pct < 67 ? 'yellow' : 'green'; }
