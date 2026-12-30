// Daily supplement check-off on the Log tab. The list comes from Settings; each day's checks live in suppLog, which syncs.
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { Pill } from './dash';
import { Icon } from './Icon';
import { dailySupps, suppItems } from '../lib/daydata';
import { act } from '../lib/hooks';

export function SuppCheck({ date }: { date: string }) {
  const items = dailySupps(useLiveQuery(() => suppItems(), []) ?? []);
  const log = useLiveQuery(() => db.suppLog.where('date').equals(date).toArray(), [date]);
  if (!items.length || !log) return null;
  const taken = new Set(log.map((x) => x.itemId));
  const left = items.filter((i) => !taken.has(i.id));
  const row = (id: string) => ({ key: `${date}:${id}`, date, itemId: id, takenAt: Date.now() });
  return (
    <section id="supplements" className="card g-ice wide" data-testid="supps">
      <div className="dash-h"><span>Supplements</span><span className="num" data-testid="supps-count">{items.length - left.length} / {items.length}</span></div>
      <div className="supp-tiles">
        {items.map((i, k) => { const on = taken.has(i.id); return (
          <button key={i.id} className="supp-tile" role="checkbox" aria-checked={on} aria-label={i.name}
            onClick={() => (on ? db.suppLog.delete(`${date}:${i.id}`) : db.suppLog.put(row(i.id)))}>
            <span className="tick">{on && <Icon name="check" size={15} stroke={3} />}</span><Pill i={k} /><span>{i.name}</span>
          </button>); })}
      </div>
      {left.length > 1 && <button className="text-btn supp-all" onClick={() => act('Marked all supplements taken', () => db.suppLog.bulkPut(left.map((i) => row(i.id))))}>Mark all taken</button>}
    </section>
  );
}
