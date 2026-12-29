// Monthly front and side photos. Saved in this browser's own storage only; nothing here talks to a server.
import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { PLAN } from '../config/plan';
import type { ISODate, Photo } from '../types';
import { Icon } from './Icon';
import { Seg } from './ui';
import { act, toast } from '../lib/hooks';
import { fmtShort } from '../lib/dates';
import { isDue } from '../lib/body';

/** Smaller copy, so a year of photos doesn't fill the phone. */
async function shrink(file: Blob, max = 1400): Promise<Blob> {
  const img = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const k = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height); img.close();
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('no image'))), 'image/jpeg', 0.85));
}

function Shot({ p, label }: { p?: Photo; label: string }) {
  const [url, setUrl] = useState('');
  useEffect(() => { if (!p) return; const u = URL.createObjectURL(p.blob); setUrl(u); return () => URL.revokeObjectURL(u); }, [p?.id]);
  return (
    <div>
      <div className="photo-box">{p && url && <img src={url} alt={`${p.pose} photo, ${fmtShort(p.date)}`} />}</div>
      <div className="row between small" style={{ minHeight: 44 }}><span className="muted">{p ? `${label}, ${fmtShort(p.date)}` : label}</span>
        {p && <button className="icon-btn plain" aria-label={`Delete ${label.toLowerCase()} photo`} onClick={() => act('Photo deleted', () => db.photos.delete(p.id!))}><Icon name="trash" size={16} /></button>}</div>
    </div>
  );
}

export function BodyPhotos({ today }: { today: ISODate }) {
  const [pose, setPose] = useState<Photo['pose']>('front');
  const all = useLiveQuery(() => db.photos.orderBy('date').toArray(), []);
  const input = useRef<HTMLInputElement>(null);
  if (!all) return null;
  const xs = all.filter((p) => p.pose === pose), first = xs[0], last = xs.at(-1);
  const add = async (f?: File) => {
    if (!f) return;
    try { const blob = await shrink(f); await act('Photo saved on this device', () => db.photos.add({ date: today, pose, blob })); }
    catch { toast("That picture couldn't be read. Try another one."); }
  };
  return (
    <section className="group" data-testid="photos">
      <div className="group-h"><span>Monthly photos</span>{all.length > 0 && isDue(all.at(-1)!.date, today, PLAN.body.photoEveryDays) && <span className="chip">New month</span>}</div>
      <div className="card col" style={{ marginBottom: 0 }}>
        <Seg value={pose} onChange={setPose} options={[{ v: 'front', label: 'Front' }, { v: 'side', label: 'Side' }]} />
        {last && <div className="grid2">{first !== last ? <><Shot p={first} label="First" /><Shot p={last} label="Latest" /></> : <Shot p={last} label="First" />}</div>}
        <button className="btn" onClick={() => input.current?.click()}><Icon name="camera" size={18} />Add a {pose} photo</button>
        <input ref={input} type="file" accept="image/*" hidden onChange={(e) => { add(e.target.files?.[0]); e.target.value = ''; }} />
        <div className="small muted">Optional. Photos stay on this device and are never uploaded.</div>
      </div>
    </section>
  );
}
