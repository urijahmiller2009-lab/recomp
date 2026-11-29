import type { ISODate } from '../types';

export const pad = (n: number) => String(n).padStart(2, '0');
export function toISO(d: Date): ISODate { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
export function fromISO(s: ISODate): Date { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 12); }
export function today(): ISODate { return toISO(new Date()); }
export function addDays(s: ISODate, n: number): ISODate { const d = fromISO(s); d.setDate(d.getDate() + n); return toISO(d); }
export function dow(s: ISODate): number { return fromISO(s).getDay(); }
/** Monday-start week. */
export function weekStart(s: ISODate): ISODate { const w = dow(s); return addDays(s, w === 0 ? -6 : 1 - w); }
export function weekDates(s: ISODate): ISODate[] { const ws = weekStart(s); return Array.from({ length: 7 }, (_, i) => addDays(ws, i)); }
export function daysBetween(a: ISODate, b: ISODate): number { return Math.round((fromISO(b).getTime() - fromISO(a).getTime()) / 86400000); }
export function inRange(d: ISODate, a: ISODate, b: ISODate) { return d >= a && d <= b; }
export const DOW_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const DOW_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export function fmtShort(s: ISODate) { const d = fromISO(s); return `${MONTHS[d.getMonth()]} ${d.getDate()}`; }
export function fmtLong(s: ISODate) { const d = fromISO(s); return `${DOW_LONG[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}`; }
export function fmtDow(s: ISODate) { return DOW_SHORT[dow(s)]; }
export function monthGrid(year: number, month: number): ISODate[] {
  const first = toISO(new Date(year, month, 1, 12));
  const start = weekStart(first);
  return Array.from({ length: 42 }, (_, i) => addDays(start, i));
}
