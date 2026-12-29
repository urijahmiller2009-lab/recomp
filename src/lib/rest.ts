// Rest clock. It keeps an end time, not a countdown, so it stays right when the phone locks or you change tabs.
import { useSyncExternalStore } from 'react';

export interface Rest { end: number; total: number }
const KEY = 'recomp.rest';
const read = (): Rest | null => { try { const r = JSON.parse(localStorage.getItem(KEY) ?? 'null'); return r?.end > Date.now() ? r : null; } catch { return null; } };
let cur = read();
const subs = new Set<() => void>();
const set = (r: Rest | null) => { cur = r; try { r ? localStorage.setItem(KEY, JSON.stringify(r)) : localStorage.removeItem(KEY); } catch { /* private mode */ } subs.forEach((f) => f()); };

export const startRest = (sec: number) => { if (sec > 0) set({ end: Date.now() + sec * 1000, total: sec }); };
export const stopRest = () => set(null);
export const addRest = (sec: number) => {
  if (!cur) return;
  const left = (cur.end - Date.now()) / 1000 + sec;
  if (left <= 0) stopRest(); else set({ end: Date.now() + left * 1000, total: Math.max(cur.total, Math.ceil(left)) });
};
export const useRest = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => cur);
