// Daily supplement check-off on the Log tab. The list comes from Settings; each day's checks live in suppLog, which syncs.
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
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
    <section id="supplements" className="group" data-testid="supps">
      <div className="group-h"><span>Supplements</span><span className="num">{items.length - left.length} / {items.length}</span></div>
      <div className="group-body">
        {items.map((i) => { const on = taken.has(i.id); return (
          <button key={i.id} className="row-item" role="checkbox" aria-checked={on} aria-label={i.name}
            onClick={() => (on ? db.suppLog.delete(`${date}:${i.id}`) : db.suppLog.put(row(i.id)))}>
            <span className={`supp-box ${on ? 'on' : ''}`}>{on && <Icon name="check" size={18} stroke={3} />}</span>
            <span className={`grow ${on ? 'muted' : ''}`}>{i.name}</span>
          </button>); })}
        {left.length > 1 && <button className="row-item supp-all" onClick={() => act('Marked all supplements taken', () => db.suppLog.bulkPut(left.map((i) => row(i.id))))}>Mark all taken</button>}
      </div>
    </section>
  );
}
