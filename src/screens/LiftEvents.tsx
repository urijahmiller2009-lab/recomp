import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { Icon } from '../components/Icon';
import { Sheet, SubHeader, Empty } from '../components/ui';
import { useToday, toast, act } from '../lib/hooks';
import { fmtShort } from '../lib/dates';
import { EVENT_LABEL } from '../data/schedule';
import type { CalEvent, EventType } from '../types';

export function EventsScreen() {
  const events = useLiveQuery(() => db.events.orderBy('start').toArray(), []) ?? [];
  const [open, setOpen] = useState(false);
  const [ev, setEv] = useState<CalEvent>({ type: 'game', title: 'Game', start: '', end: '' });
  const today = useToday();
  return (
    <div>
      <SubHeader title="Events" right={<button className="btn sm primary" onClick={() => { setEv({ type: 'game', title: 'Game', start: today, end: today }); setOpen(true); }}><Icon name="plus" size={16} />Add</button>} />
      <p className="small muted">Events rewrite that week automatically: no lower lift or hard cardio the day before games, no Friday intervals in game weeks, travel skips lifts (walking counts), and sushi mode reserves dinner macros.</p>
      {events.length === 0 && <Empty>No events.</Empty>}
      <div className="list card">
        {events.map((e) => (
          <div key={e.id} className="li">
            <div className="grow"><div className="b">{e.title}</div><div className="small muted">{EVENT_LABEL[e.type]} | {fmtShort(e.start)}{e.end !== e.start ? ` - ${fmtShort(e.end)}` : ''}</div></div>
            <button className="icon-btn plain" onClick={() => { setEv(e); setOpen(true); }}><Icon name="edit" size={18} /></button>
            <button className="icon-btn plain" onClick={() => act(`Removed ${e.title}`, () => db.events.delete(e.id!))}><Icon name="trash" size={18} /></button>
          </div>
        ))}
      </div>
      <Sheet open={open} onClose={() => setOpen(false)} title={ev.id ? 'Edit event' : 'New event'}>
        <div className="col">
          <label className="field">Type
            <select className="input" value={ev.type} onChange={(e) => { const t = e.target.value as EventType; setEv({ ...ev, type: t, title: ev.title && !Object.values(EVENT_LABEL).includes(ev.title) && ev.title !== 'Game' ? ev.title : EVENT_LABEL[t] }); }}>
              {(Object.keys(EVENT_LABEL) as EventType[]).map((t) => <option key={t} value={t}>{EVENT_LABEL[t]}</option>)}
            </select>
          </label>
          <label className="field">Title<input className="input" value={ev.title} onChange={(e) => setEv({ ...ev, title: e.target.value })} /></label>
          <div className="grid2">
            <label className="field">Start<input className="input" type="date" value={ev.start} onChange={(e) => setEv({ ...ev, start: e.target.value, end: ev.end < e.target.value ? e.target.value : ev.end })} /></label>
            <label className="field">End<input className="input" type="date" value={ev.end} onChange={(e) => setEv({ ...ev, end: e.target.value })} /></label>
          </div>
          <label className="field">Note<input className="input" value={ev.note ?? ''} onChange={(e) => setEv({ ...ev, note: e.target.value })} /></label>
          <button className="btn primary block" disabled={!ev.start || !ev.end} onClick={async () => { await db.events.put(ev); setOpen(false); toast('Event saved - schedule updated'); }}>Save</button>
        </div>
      </Sheet>
    </div>
  );
}

