import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import type { Route } from '../lib/router';
import { nav } from '../lib/router';
import { Icon } from '../components/Icon';
import { NumInput, SubHeader, Empty, Bar, LineChart, Stepper, Seg } from '../components/ui';
import { PhysiqueCard, useProteinStreak } from '../components/shared';
import { useToday, useCtx, useEngine, toast } from '../lib/hooks';
import { addDays, weekStart, fmtShort, weekDates } from '../lib/dates';
import { rollingAvg, weeklyRate, dailyTotals } from '../lib/macros';
import { buildPlans } from '../lib/schedule';
import { exerciseHistory, allLoggedExercises } from '../lib/analysis';
import { bestE1rm } from '../lib/progression';
import type { Photo } from '../types';

export function GoalRouter({ route }: { route: Route }) {
  switch (route.parts[1]) {
    case 'measure': return <MeasureScreen />;
    case 'checkin': return <CheckinScreen />;
    case 'photos': return <PhotosScreen />;
    default: return <GoalHome />;
  }
}

function progress(first: number | undefined, cur: number | undefined, target: number) {
  if (first == null || cur == null) return 0;
  if (first === target) return 1;
  return Math.max(0, Math.min(1, (first - cur) / (first - target)));
}

function GoalHome() {
  const today = useToday();
  const settings = useLiveQuery(() => db.settings.get('main'), []);
  const meas = useLiveQuery(() => db.measurements.orderBy('date').toArray(), []) ?? [];
  const weighIns = useLiveQuery(() => db.weighIns.orderBy('date').toArray(), []) ?? [];
  const sessions = useLiveQuery(() => db.sessions.toArray(), []) ?? [];
  const [lift, setLift] = useState('bench');
  const [wIn, setWIn] = useState<number | ''>('');
  if (!settings) return null;
  const waist = meas.filter((m) => m.waist), sh = meas.filter((m) => m.shoulders), both = meas.filter((m) => m.waist && m.shoulders);
  const w0 = waist[0]?.waist, w1 = waist.at(-1)?.waist;
  const s0 = sh[0]?.shoulders, s1 = sh.at(-1)?.shoulders;
  const ratio = both.at(-1) ? both.at(-1)!.shoulders! / both.at(-1)!.waist! : undefined;
  const ratio0 = both[0] ? both[0].shoulders! / both[0].waist! : undefined;
  const avgSeries = weighIns.map((w) => ({ x: w.date, y: Math.round(rollingAvg(weighIns, w.date)! * 10) / 10 }));
  const avg = rollingAvg(weighIns, today);
  const rate = weeklyRate(weighIns, today);
  const shoulderTarget = settings.waistTarget[1] * settings.ratioTarget[0];
  const logged = allLoggedExercises(sessions);
  const liftOpts = [...new Map([['bench', 'Bench'], ['back-squat', 'Squat'], ['power-clean', 'Clean'], ...logged.map((e) => [e.exId, e.name] as [string, string])]).entries()];
  const h = exerciseHistory(sessions, lift);
  return (
    <div>
      <div className="header"><div><div className="small muted">Visible abs + athletic V-taper, natural</div><h1>Goal</h1></div><button className="btn sm primary" onClick={() => nav('/goal/measure')}><Icon name="ruler" size={16} />Measure</button></div>
      <div className="card accent">
        <div className="row between"><div><div className="small muted">Waist (navel, morning, relaxed)</div><div className="big-num num">{w1 ?? '--'}<span className="small muted"> in</span></div></div><div className="right small muted">Target<br /><b className="num" style={{ color: 'var(--text)' }}>{settings.waistTarget[0]}-{settings.waistTarget[1]} in</b></div></div>
        <div className="mt"><Bar value={progress(w0, w1, settings.waistTarget[1])} goal={1} color="var(--good)" /></div>
        <div className="tiny muted mt">{w0 != null ? `Started at ${w0} in` : 'Add your first measurement to start the bar.'}</div>
        {waist.length > 1 && <div className="mt"><LineChart data={waist.map((m) => ({ x: m.date, y: m.waist! }))} band={[settings.waistTarget[0], settings.waistTarget[1]]} /></div>}
      </div>
      <PhysiqueCard today={today} />
      <div className="card">
        <div className="row between"><div><div className="small muted">Shoulder-to-waist ratio</div><div className="big-num num">{ratio ? ratio.toFixed(2) : '--'}</div></div><div className="right small muted">Target<br /><b style={{ color: 'var(--text)' }}>{settings.ratioTarget[0]}-{settings.ratioTarget[1]}</b></div></div>
        {ratio != null && ratio0 != null && <div className="mt"><Bar value={Math.max(0, ratio - ratio0)} goal={Math.max(0.01, settings.ratioTarget[0] - ratio0)} color="var(--good)" /></div>}
        {both.length > 1 && <div className="mt"><LineChart data={both.map((m) => ({ x: m.date, y: +(m.shoulders! / m.waist!).toFixed(3) }))} band={settings.ratioTarget} yFmt={(n) => n.toFixed(2)} /></div>}
      </div>
      <div className="card">
        <div className="row between"><div><div className="small muted">Shoulders (widest point of delts)</div><div className="big-num num">{s1 ?? '--'}<span className="small muted"> in</span></div></div><div className="right small muted">For 1.55 at {settings.waistTarget[1]}"<br /><b style={{ color: 'var(--text)' }}>{shoulderTarget.toFixed(1)} in</b></div></div>
        {s0 != null && s1 != null && <div className="mt"><Bar value={Math.max(0, s1 - s0)} goal={Math.max(0.5, shoulderTarget - s0)} color="var(--good)" /></div>}
        {sh.length > 1 && <div className="mt"><LineChart data={sh.map((m) => ({ x: m.date, y: m.shoulders! }))} /></div>}
      </div>
      <div className="card">
        <div className="row between"><div><div className="small muted">Weekly average weight (7-day)</div><div className="big-num num">{avg ? avg.toFixed(1) : '--'}<span className="small muted"> lb</span></div></div><div className="right small muted">Band<br /><b style={{ color: 'var(--text)' }}>{settings.goalWeightLo}-{settings.goalWeightHi}</b>{rate != null && <div className="tiny">{rate > 0 ? '+' : ''}{rate.toFixed(2)} lb/wk</div>}</div></div>
        {avgSeries.length > 0 && <div className="mt"><LineChart data={avgSeries} band={[settings.goalWeightLo, settings.goalWeightHi]} /></div>}
        <div className="row mt"><NumInput value={wIn} onChange={setWIn} placeholder="Today's weight" /><button className="btn" disabled={!wIn} onClick={() => { db.weighIns.put({ date: today, lb: +wIn }); setWIn(''); toast('Saved'); }}>Log</button></div>
        <div className="tiny muted mt">Weight is not the main metric. Single weigh-ins are never shown as progress; only the 7-day average (from the days you weighed in).</div>
      </div>
      <button className="card row between" style={{ width: '100%', textAlign: 'left' }} onClick={() => nav('/goal/photos')}><div className="row"><Icon name="camera" /><div><div className="b">Progress photos</div><div className="small muted">Weekly front + side, stored only on this phone</div></div></div><Icon name="right" /></button>
      <h2 className="mt2 mb">Progress</h2>
      <div className="card">
        <div className="pill-nav">{liftOpts.slice(0, 12).map(([id, n]) => <button key={id} className={`chip ${lift === id ? 'on' : ''}`} onClick={() => setLift(id)}>{n}</button>)}</div>
        <div className="small muted mb">Estimated 1-rep max</div>
        <LineChart data={h.map((s) => ({ x: s.date, y: bestE1rm(s.sets) }))} />
        <div className="small muted mt mb">Best set weight</div>
        <LineChart data={h.map((s) => ({ x: s.date, y: Math.max(...s.sets.map((x) => x.w)) }))} color="var(--carbs)" />
      </div>
      <WeeklySummary today={today} />
    </div>
  );
}

function WeeklySummary({ today }: { today: string }) {
  const ctx = useCtx(today);
  const diary = useLiveQuery(() => db.diary.where('date').aboveOrEqual(weekStart(today)).toArray(), [today]) ?? [];
  if (!ctx) return null;
  const dates = weekDates(today).filter((d) => d <= today);
  const plans = buildPlans(ctx, dates);
  const tot = dailyTotals(diary);
  const logged = dates.filter((d) => tot[d]?.kcal > 0);
  const avgP = logged.length ? logged.reduce((a, d) => a + tot[d].p, 0) / logged.length : 0;
  const done = dates.filter((d) => plans[d].status === 'done' || plans[d].status === 'replaced').length;
  const planned = dates.filter((d) => plans[d].isLift || plans[d].cardio).length;
  const rest = dates.filter((d) => plans[d].restDay).length;
  return (
    <div className="card">
      <h3 className="mb">This week so far</h3>
      <div className="grid2 small">
        <div>Avg protein <b className="num">{Math.round(avgP)} g</b></div>
        <div>Days on target <b className="num">{logged.filter((d) => tot[d].p >= 160).length}/{logged.length}</b></div>
        <div>Workouts done <b className="num">{done}/{planned}</b></div>
        <div>Rest days taken <b className="num">{rest}</b></div>
      </div>
    </div>
  );
}

// ---------------- Sunday measurements ----------------
function MeasureScreen() {
  const today = useToday();
  const existing = useLiveQuery(() => db.measurements.get(today), [today]);
  const [w, setW] = useState<[number | '', number | '']>(['', '']);
  const [s, setS] = useState<[number | '', number | '']>(['', '']);
  useEffect(() => { if (existing) { setW([existing.waist ?? '', '']); setS([existing.shoulders ?? '', '']); } }, [existing]);
  const avg = (xs: (number | '')[]) => { const v = xs.filter((x) => x !== '') as number[]; return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 100) / 100 : undefined; };
  return (
    <div>
      <SubHeader title="Measurements" />
      <div className="card small">
        <b>Measure the same way every time:</b>
        <div className="muted mt">- Sunday morning, after the bathroom, before eating.</div>
        <div className="muted">- Waist: tape around the navel, level all the way around, relaxed (don't suck in), measure at the end of a normal breath out.</div>
        <div className="muted">- Shoulders: arms relaxed at your sides, tape around the widest point of the delts. Easier with a parent's help.</div>
        <div className="muted">- Snug, not squeezing. Take two readings; the app averages them.</div>
      </div>
      <div className="card col">
        <div className="b">Waist (in)</div>
        <div className="grid2"><NumInput value={w[0]} onChange={(v) => setW([v, w[1]])} placeholder="Reading 1" /><NumInput value={w[1]} onChange={(v) => setW([w[0], v])} placeholder="Reading 2" /></div>
        <div className="b mt">Shoulders (in)</div>
        <div className="grid2"><NumInput value={s[0]} onChange={(v) => setS([v, s[1]])} placeholder="Reading 1" /><NumInput value={s[1]} onChange={(v) => setS([s[0], v])} placeholder="Reading 2" /></div>
        {(avg(w) || avg(s)) && <div className="small muted">Saving: waist {avg(w) ?? '-'} in, shoulders {avg(s) ?? '-'} in{avg(w) && avg(s) ? `, ratio ${(avg(s)! / avg(w)!).toFixed(2)}` : ''}</div>}
        <button className="btn primary" disabled={!avg(w) && !avg(s)} onClick={async () => { await db.measurements.put({ date: today, waist: avg(w), shoulders: avg(s) }); toast('Measurements saved'); nav('/goal/photos', true); }}>Save, then photos</button>
        <button className="btn ghost" disabled={!avg(w) && !avg(s)} onClick={async () => { await db.measurements.put({ date: today, waist: avg(w), shoulders: avg(s) }); toast('Saved'); nav('/goal', true); }}>Save without photos</button>
      </div>
    </div>
  );
}

// ---------------- photos ----------------
async function compress(file: Blob, max = 1100): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const k = Math.min(1, max / Math.max(img.width, img.height));
    const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    return await new Promise<Blob>((res) => c.toBlob((b) => res(b!), 'image/jpeg', 0.82));
  } finally { URL.revokeObjectURL(url); }
}

function PhotosScreen() {
  const today = useToday();
  const photos = useLiveQuery(() => db.photos.orderBy('date').toArray(), []) ?? [];
  const settings = useLiveQuery(() => db.settings.get('main'), []);
  const [pose, setPose] = useState<'front' | 'side'>('front');
  const [cam, setCam] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const mine = photos.filter((p) => p.pose === pose);
  const last = [...mine].reverse().find((p) => p.date < today) ?? mine.at(-1);
  const urls = useMemo(() => Object.fromEntries(photos.map((p) => [p.id!, URL.createObjectURL(p.blob)])), [photos]);
  useEffect(() => () => Object.values(urls).forEach((u) => URL.revokeObjectURL(u)), [urls]);
  useEffect(() => () => stream.current?.getTracks().forEach((t) => t.stop()), []);
  const save = async (b: Blob) => { const blob = await compress(b); const old = photos.find((p) => p.date === today && p.pose === pose); await db.photos.put({ ...(old ? { id: old.id } : {}), date: today, pose, blob } as Photo); toast(`${pose} photo saved`); };
  const startCam = async () => {
    try { stream.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false }); setCam(true); setTimeout(() => { if (video.current) { video.current.srcObject = stream.current; video.current.play(); } }, 50); }
    catch { fileRef.current?.click(); }
  };
  const snap = async () => {
    const v = video.current!; const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight;
    const ctx = c.getContext('2d')!; ctx.translate(c.width, 0); ctx.scale(-1, 1); ctx.drawImage(v, 0, 0);
    c.toBlob(async (b) => { if (b) await save(b); }, 'image/jpeg', 0.9);
    stream.current?.getTracks().forEach((t) => t.stop()); setCam(false);
  };
  const dates = [...new Set(photos.map((p) => p.date))].reverse();
  return (
    <div>
      <SubHeader title="Progress photos" />
      <p className="small muted">Same spot, same lighting, same time each week. Last week's photo shows faintly so you can line up. Photos stay on this phone and are left out of exports unless you tick "include photos".</p>
      <Seg value={pose} onChange={setPose} options={[{ v: 'front', label: 'Front' }, { v: 'side', label: 'Side' }]} />
      <div className="photo-box mt">
        {cam ? <video ref={video} playsInline muted style={{ transform: 'scaleX(-1)' }} /> : mine.at(-1) && <img src={urls[mine.at(-1)!.id!]} alt="" />}
        {last && cam && <img className="overlay" src={urls[last.id!]} alt="" />}
        {!cam && !mine.length && <div className="center muted small" style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>No {pose} photo yet</div>}
      </div>
      <div className="row mt">
        {cam ? <button className="btn primary grow" onClick={snap}><Icon name="camera" size={18} />Take photo</button> : <button className="btn primary grow" onClick={startCam}><Icon name="camera" size={18} />Camera with overlay</button>}
        <button className="btn grow" onClick={() => fileRef.current?.click()}>From library</button>
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) save(f); e.target.value = ''; }} />
      </div>
      {settings && <label className="card row between mt"><span className="small">Let Coach see my progress photos</span><input type="checkbox" checked={settings.coachSeesPhotos} onChange={(e) => db.settings.put({ ...settings, coachSeesPhotos: e.target.checked })} style={{ width: 24, height: 24 }} /></label>}
      <h3 className="mt2 mb">History</h3>
      {!dates.length && <Empty>No photos yet.</Empty>}
      {dates.map((d) => (
        <div key={d} className="card">
          <div className="row between mb"><b>{fmtShort(d)}</b></div>
          <div className="grid2">{photos.filter((p) => p.date === d).map((p) => <div key={p.id} className="photo-box"><img src={urls[p.id!]} alt={p.pose} /><button className="icon-btn" style={{ position: 'absolute', right: 6, top: 6 }} onClick={() => db.photos.delete(p.id!)}><Icon name="trash" size={16} /></button></div>)}</div>
        </div>
      ))}
    </div>
  );
}

// ---------------- weekly check-in + 4-week macro review ----------------
function CheckinScreen() {
  const today = useToday();
  const ws = weekStart(today);
  const ctx = useCtx(today);
  const engine = useEngine(today);
  const existing = useLiveQuery(() => db.checkins.get(ws), [ws]);
  const data = useLiveQuery(async () => {
    const diary = await db.diary.where('date').aboveOrEqual(addDays(ws, -28)).toArray();
    const weighIns = await db.weighIns.toArray();
    const prs = await db.prs.where('date').aboveOrEqual(ws).toArray();
    const plan = await db.plans.where('weekStart').equals(ws).last();
    const checkins = await db.checkins.toArray();
    const meas = await db.measurements.orderBy('date').toArray();
    const changes = await db.macroChanges.toArray();
    return { diary, weighIns, prs, plan, checkins, meas, changes };
  }, [ws]);
  const st = useProteinStreak(today);
  const [a, setA] = useState<{ energy?: number; hunger?: number; sleep?: number; waist: number | '' }>({ waist: '' });
  useEffect(() => { if (existing) setA({ energy: existing.energy, hunger: existing.hunger, sleep: existing.sleep, waist: existing.waist ?? '' }); }, [existing]);
  if (!ctx || !data) return null;
  const dates = weekDates(today);
  const plans = buildPlans(ctx, dates);
  const tot = dailyTotals(data.diary.filter((e) => e.date >= ws));
  const logged = dates.filter((d) => tot[d]?.kcal > 0);
  const avgP = logged.length ? logged.reduce((x, d) => x + tot[d].p, 0) / logged.length : 0;
  const avg = rollingAvg(data.weighIns, today), prev = rollingAvg(data.weighIns, addDays(today, -7));
  const statuses = dates.map((d) => plans[d]);
  const planned = statuses.filter((p) => p.isLift || p.cardio || p.status === 'replaced');
  const cnt = (s: string) => statuses.filter((p) => p.status === s).length;
  const extra = statuses.reduce((x, p) => x + p.sessions.filter((s) => s.relation === 'extra' && s.status === 'done').length, 0);
  const planSlots = data.plan ? data.plan.days.reduce((x, d) => x + 2 + d.snacks.length, 0) : 0;
  const planEaten = data.plan ? data.plan.days.reduce((x, d) => x + Object.values(d.logged).filter(Boolean).length, 0) : 0;
  // 4-week macro review
  const weekNum = Math.floor((new Date(ws).getTime() - new Date(ctx.settings.rotationStart).getTime()) / (7 * 86400000));
  const reviewDue = weekNum > 0 && weekNum % 4 === 0;
  const review = macroReview(data, today, ctx.settings, !!engine?.guard.active);
  const save = async () => {
    await db.checkins.put({ weekStart: ws, energy: a.energy, hunger: a.hunger, sleep: a.sleep, waist: a.waist === '' ? undefined : +a.waist, done: true, ts: Date.now() });
    if (a.waist !== '') { const m = await db.measurements.get(today); await db.measurements.put({ ...(m ?? { date: today }), waist: +a.waist }); }
    toast('Check-in saved');
  };
  return (
    <div>
      <SubHeader title="Weekly check-in" />
      <div className="card">
        <h3 className="mb">Week of {fmtShort(ws)}</h3>
        <div className="col small" style={{ gap: 6 }}>
          <div className="row between"><span>Avg weight</span><b className="num">{avg ? avg.toFixed(1) : '--'} lb {avg && prev ? `(${avg - prev >= 0 ? '+' : ''}${(avg - prev).toFixed(1)} vs last week)` : ''}</b></div>
          <div className="row between"><span>Avg protein</span><b className="num">{Math.round(avgP)} g</b></div>
          <div className="row between"><span>Days logged</span><b className="num">{logged.length}/7</b></div>
          <div className="row between"><span>Protein streak</span><b className="num">{st?.protein.current ?? 0} days</b></div>
          <div className="row between"><span>Workouts</span><b className="num">{cnt('done')} done / {cnt('replaced')} replaced / {cnt('missed')} missed / {extra} extra (of {planned.length})</b></div>
          <div className="row between"><span>PRs</span><b className="num">{data.prs.length}</b></div>
          {data.plan && <div className="row between"><span>Meal plan eaten</span><b className="num">{planEaten}/{planSlots} ({planSlots ? Math.round((planEaten / planSlots) * 100) : 0}%)</b></div>}
        </div>
      </div>
      <div className="card col">
        <div className="field">Energy at practice<Stepper value={a.energy} onChange={(v) => setA({ ...a, energy: v })} labels={['Dead', 'Great']} /></div>
        <div className="field">Hunger<Stepper value={a.hunger} onChange={(v) => setA({ ...a, hunger: v })} labels={['Never hungry', 'Always hungry']} /></div>
        <div className="field">Sleep<Stepper value={a.sleep} onChange={(v) => setA({ ...a, sleep: v })} labels={['Bad', 'Great']} /></div>
        <label className="field">Waist (optional, in)<NumInput value={a.waist} onChange={(v) => setA({ ...a, waist: v })} /></label>
        <button className="btn primary" onClick={save}>{existing?.done ? 'Update check-in' : 'Save check-in'}</button>
      </div>
      <div className="card row between"><span className="small">Weekly backup: export your data.</span><button className="btn sm" onClick={() => nav('/settings/data')}>Export</button></div>
      <div className={`card ${reviewDue ? 'accent' : ''}`}>
        <h3 className="mb">4-week macro review{reviewDue ? ' (due this week)' : ''}</h3>
        <div className="small">{review.text}</div>
        {review.delta !== 0 && (
          <div className="mt">
            <div className="small b">Suggested change: {review.delta > 0 ? '+' : ''}{review.delta} kcal/day ({review.from})</div>
            <div className="row mt"><button className="btn sm primary" onClick={async () => { await db.settings.put({ ...ctx.settings, calorieAdjust: ctx.settings.calorieAdjust + review.delta }); await db.macroChanges.add({ date: today, from: ctx.settings.calorieAdjust, to: ctx.settings.calorieAdjust + review.delta, reason: review.text, approved: true }); toast('Targets updated'); }}>Approve</button><button className="btn sm ghost" onClick={() => toast('No change made')}>Not now</button></div>
          </div>
        )}
        <div className="tiny muted mt">Calories never go below 2,500 and protein never goes down. Check changes with your athletic trainer or a sports dietitian. Nothing changes until you approve it.</div>
      </div>
    </div>
  );
}

function macroReview(data: { weighIns: { date: string; lb: number }[]; checkins: { weekStart: string; energy?: number }[]; meas: { date: string; waist?: number }[] }, today: string, s: { calorieAdjust: number }, guard: boolean) {
  const rate4 = weeklyRate(data.weighIns, today, 4);
  const w = data.meas.filter((m) => m.waist && m.date >= addDays(today, -35));
  const waistDelta = w.length > 1 ? w.at(-1)!.waist! - w[0].waist! : null;
  const lowEnergy = data.checkins.filter((c) => c.weekStart >= addDays(today, -28)).some((c) => (c.energy ?? 5) <= 2);
  if (rate4 == null) return { delta: 0, from: '', text: 'Not enough weigh-ins yet (need about 4 weeks of 7-day averages). Keep weighing in 3-4 mornings a week.' };
  if (rate4 < -1 || lowEnergy) return { delta: 200, from: 'carbs', text: `Losing ${Math.abs(rate4).toFixed(2)} lb/week${lowEnergy ? ' and energy at practice was low' : ''}. Add ~200 kcal from carbs.` };
  if (rate4 <= -0.25 && rate4 >= -0.5) return { delta: 0, from: '', text: `Weight drifting down ${Math.abs(rate4).toFixed(2)} lb/week - right where it should be. Keep targets.` };
  if (Math.abs(rate4) < 0.15 && waistDelta != null && waistDelta < -0.2) return { delta: 0, from: '', text: 'Weight flat while your waist is shrinking - that is recomposition working. Keep targets.' };
  if (Math.abs(rate4) < 0.15 && (waistDelta == null || Math.abs(waistDelta) < 0.2)) {
    if (guard) return { delta: 0, from: '', text: 'No change in weight or waist, but a guardrail is active, so calories cannot be lowered right now.' };
    return { delta: -200, from: 'carbs and fat (protein stays)', text: 'No change in weight or waist for 4 weeks. Trim ~200 kcal from carbs and fat.' };
  }
  return { delta: 0, from: '', text: `Weight trend ${rate4 > 0 ? '+' : ''}${rate4.toFixed(2)} lb/week. Keep targets and re-check next month.` };
}
