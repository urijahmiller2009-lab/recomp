import { useEffect, useState } from 'react';
import { db } from '../db';
import { Sheet } from './ui';
import { RATING_TAGS } from '../lib/food';
import { toast } from '../lib/hooks';

type Req = { key: string; name: string; date: string };
const subs = new Set<(r: Req) => void>();
export function askRating(r: Req) { subs.forEach((f) => f(r)); }

export function RatingHost() {
  const [req, setReq] = useState<Req | null>(null);
  const [rating, setRating] = useState(0);
  const [tags, setTags] = useState<string[]>([]);
  useEffect(() => { const f = (r: Req) => { setReq(r); setRating(0); setTags([]); }; subs.add(f); return () => { subs.delete(f); }; }, []);
  if (!req) return null;
  const save = async () => {
    if (rating) { await db.ratings.add({ date: req.date, key: req.key, name: req.name, rating, tags }); toast('Thanks - the planner will use that'); }
    setReq(null);
  };
  return (
    <Sheet open onClose={() => setReq(null)} title="Rate this meal">
      <div className="b mb">{req.name}</div>
      <div className="row" style={{ gap: 6 }}>
        {[1, 2, 3, 4, 5].map((n) => <button key={n} className={`btn grow ${rating === n ? 'primary' : ''}`} onClick={() => setRating(n)}>{n}</button>)}
      </div>
      <div className="row between tiny muted" style={{ marginTop: 4 }}><span>Never again</span><span>Loved it</span></div>
      <div className="row wrap mt" style={{ gap: 6 }}>
        {RATING_TAGS.map((t) => <button key={t} className={`chip ${tags.includes(t) ? 'on' : ''}`} onClick={() => setTags(tags.includes(t) ? tags.filter((x) => x !== t) : [...tags, t])}>{t}</button>)}
      </div>
      <div className="row mt2"><button className="btn ghost grow" onClick={() => setReq(null)}>Skip</button><button className="btn primary grow" disabled={!rating} onClick={save}>Save</button></div>
    </Sheet>
  );
}
