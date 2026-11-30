import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import type { Route } from '../lib/router';
import { nav } from '../lib/router';
import { Icon } from '../components/Icon';
import { NumInput, SubHeader, Empty, Bar, LineChart, Stepper, Seg } from '../components/ui';
import { useProteinStreak } from '../components/shared';
import { TopBar } from '../components/nav';
import { StreakScreen, useStreak } from './Streak';
import { physiqueScore } from '../lib/analysis';
import { Sheet } from '../components/ui';
import { useToday, useCtx, useEngine, toast } from '../lib/hooks';
import { addDays, weekStart, fmtShort, weekDates, dow } from '../lib/dates';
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
    case 'streak': return <StreakScreen />;
    default: return <GoalHome />;
  }
}

function progress(first: number | undefined, cur: number | undefined, target: number) {
  if (first == null || cur == null) return 0;
  if (first === target) return 1;
  return Math.max(0, Math.min(1, (first - cur) / (first - target)));
}
const signed = (n: number, d = 1) => `${n > 0 ? '+' : n < 0 ? '-' : ''}${Math.abs(n).toFixed(d)}`;
const dirColor = (good: boolean | null) => (good == null ? 'var(--muted)' : good ? 'var(--good)' : 'var(--bad)');

function GoalHome() {
  const today = useToday();
  const ctx = useCtx(today);
  const engine = useEngine(today);
  const settings = useLiveQuery(() => db.settings.get('main'), []);
  const meas = useLiveQuery(() => db.measurements.orderBy('date').toArray(), []) ?? [];
  const weighIns = useLiveQuery(() => db.weighIns.orderBy('date').toArray(), []) ?? [];
  const sessions = useLiveQuery(() => db.sessions.toArray(), []) ?? [];
  const maxes = useLiveQuery(() => db.maxes.toArray(), []) ?? [];
  const prs = useLiveQuery(() => db.prs.toArray(), []) ?? [];
  const photos = useLiveQuery(() => db.photos.orderBy('date').toArray(), []) ?? [];
  const st = useProteinStreak(today);
  const diary = useLiveQuery(() => db.diary.where('date').aboveOrEqual(addDays(today, -6)).toArray(), [today]) ?? [];
  const [chart, setChart] = useState<'waist' | 'ratio' | 'weight' | 'lifts'>('waist');
  const [lift, setLift] = useState('bench');
  const [wIn, setWIn] = useState<number | ''>('');
  const [scoreOpen, setScoreOpen] = useState(false);
  const urls = useMemo(() => Object.fromEntries(photos.map((p) => [p.id!, URL.createObjectURL(p.blob)])), [photos]);
  useEffect(() => () => Object.values(urls).forEach((u) => URL.revokeObjectURL(u)), [urls]);
  if (!settings || !st) return null;
  const waist = meas.filter((m) => m.waist), sh = meas.filter((m) => m.shoulders), both = meas.filter((m) => m.waist && m.shoulders);
  const w0 = waist[0]?.waist, w1 = waist.at(-1)?.waist;
  const wPrevWeek = [...waist].reverse().find((m) => m.date <= addDays(today, -6))?.waist;
  const wMonth = [...waist].reverse().find((m) => m.date <= addDays(today, -28))?.waist;
  const ratio = both.at(-1) ? both.at(-1)!.shoulders! / both.at(-1)!.waist! : undefined;
  const ratio0 = both[0] ? both[0].shoulders! / both[0].waist! : undefined;
  const avg = rollingAvg(weighIns, today);
  const rate = weeklyRate(weighIns, today);
  const { score, parts } = physiqueScore(meas, st.protein.current, prs, today);
  const tot = dailyTotals(diary);
  const loggedDays = Object.values(tot).filter((m) => m.kcal > 0);
  const pDays = loggedDays.filter((m) => m.p >= 160).length;
  const summary = [
    w1 != null && wMonth != null ? `Waist ${w1 <= wMonth ? 'down' : 'up'} ${Math.abs(w1 - wMonth).toFixed(1)} in this month.` : w1 != null && w0 != null && w1 !== w0 ? `Waist ${signed(w1 - w0)} in since you started.` : 'Log your waist on Sunday to start the trend.',
    loggedDays.length ? `Protein on target ${pDays} of ${loggedDays.length} logged days.` : '',
  ].filter(Boolean).join(' ');
  const monthPrs = prs.filter((p) => p.date >= addDays(today, -30)).length;
  const isSunday = dow(today) === 0;
  const latestDate = photos.at(-1)?.date;
  const latest = photos.filter((p) => p.date === latestDate);
  const compareDate = latestDate ? ([...photos].reverse().find((p) => p.date <= addDays(latestDate, -28))?.date ?? photos[0]?.date) : undefined;
  const compare = compareDate && compareDate !== latestDate ? photos.filter((p) => p.date === compareDate) : [];
  const logged = allLoggedExercises(sessions);
  const liftOpts = [...new Map([['bench', 'Bench'], ['back-squat', 'Squat'], ['power-clean', 'Clean'], ...logged.map((e) => [e.exId, e.name] as [string, string])]).entries()];
  const h = exerciseHistory(sessions, lift);
  const series = chart === 'waist' ? waist.map((m) => ({ x: m.date, y: m.waist! })) : chart === 'ratio' ? both.map((m) => ({ x: m.date, y: +(m.shoulders! / m.waist!).toFixed(3) })) : chart === 'weight' ? weighIns.map((w) => ({ x: w.date, y: Math.round(rollingAvg(weighIns, w.date)! * 10) / 10 })) : h.map((x) => ({ x: x.date, y: bestE1rm(x.sets) }));
  const band: [number, number] | undefined = chart === 'waist' ? settings.waistTarget : chart === 'ratio' ? settings.ratioTarget : chart === 'weight' ? [settings.goalWeightLo, settings.goalWeightHi] : undefined;
  return (
    <div>
      <TopBar title="Goal" sub="Visible abs + athletic V-taper, natural" />
      <button className={`btn block mb ${isSunday ? 'primary' : ''}`} onClick={() => nav('/goal/measure')}><Icon name="ruler" size={18} />Log measurements{isSunday ? ' (Sunday)' : ''}</button>
      {isSunday && <button className="card row" style={{ width: '100%', textAlign: 'left' }} onClick={() => nav('/goal/checkin')}><Icon name="list" /><div className="grow"><div className="b">Weekly check-in</div><div className="small muted">Review the week, 3 quick questions, backup</div></div><Icon name="right" /></button>}

      <button className="card" style={{ width: '100%', textAlign: 'left' }} onClick={() => setScoreOpen(true)}>
        <div className="row between"><div className="small muted">Physique score</div><Icon name="info" size={20} /></div>
        <div className="big-key" style={{ fontSize: 56 }}>{score ?? '--'}<span className="small muted" style={{ fontSize: 18 }}> / 100</span></div>
        <div style={{ fontSize: 16 }}>{summary}</div>
      </button>

      <div className="card accent">
        <div className="small muted">Waist - the main goal</div>
        <div className="row between" style={{ alignItems: 'flex-end' }}><div className="big-key" style={{ fontSize: 52 }}>{w1 != null ? w1.toFixed(1) : '--'}<span className="muted" style={{ fontSize: 20 }}> in</span></div><div className="right"><div className="small muted">Goal</div><div className="b" style={{ fontSize: 18 }}>{settings.waistTarget[0]}-{settings.waistTarget[1]} in</div></div></div>
        <div className="mt"><Bar value={progress(w0, w1, settings.waistTarget[1])} goal={1} color="var(--good)" /></div>
        <div className="row between small mt">
          <span>This week: <b style={{ color: dirColor(w1 != null && wPrevWeek != null ? w1 <= wPrevWeek : null) }}>{w1 != null && wPrevWeek != null ? `${signed(w1 - wPrevWeek)} in` : '--'}</b></span>
          <span>Since start: <b style={{ color: dirColor(w1 != null && w0 != null && w1 !== w0 ? w1 < w0 : null) }}>{w1 != null && w0 != null ? `${signed(w1 - w0)} in` : '--'}</b></span>
        </div>
      </div>

      <div className="card">
        <div className="small muted">Shoulder-to-waist ratio</div>
        <div className="row between" style={{ alignItems: 'flex-end' }}><div className="big-key" style={{ fontSize: 46 }}>{ratio ? ratio.toFixed(2) : '--'}</div><div className="right"><div className="small muted">Goal</div><div className="b" style={{ fontSize: 18 }}>{settings.ratioTarget[0]}-{settings.ratioTarget[1]}</div></div></div>
        {ratio != null && ratio0 != null && <div className="mt"><Bar value={Math.max(0, ratio - ratio0)} goal={Math.max(0.01, settings.ratioTarget[0] - ratio0)} color="var(--good)" /></div>}
        <div className="small muted mt">Shoulders {sh.at(-1)?.shoulders?.toFixed(1) ?? '--'} in | Waist {w1?.toFixed(1) ?? '--'} in</div>
      </div>

      <div className="card">
        <div className="small muted">Weight (7-day average)</div>
        <div className="row between" style={{ alignItems: 'flex-end' }}><div className="big-key" style={{ fontSize: 46 }}>{avg ? avg.toFixed(1) : '--'}<span className="muted" style={{ fontSize: 20 }}> lb</span></div><div className="right"><div className="small muted">Goal band</div><div className="b" style={{ fontSize: 18 }}>{settings.goalWeightLo}-{settings.goalWeightHi} lb</div></div></div>
        <div className="small mt">Weekly change: <b>{rate != null ? `${signed(rate, 2)} lb/week` : '--'}</b></div>
        {engine?.guard.active && <div className="card warn small mt" style={{ marginBottom: 0 }}><b>Eat more - you're cutting too fast.</b> {engine.guard.reason}</div>}
        <div className="row mt"><NumInput value={wIn} onChange={setWIn} placeholder="Today's weight" /><button className="btn" disabled={!wIn} onClick={() => { db.weighIns.put({ date: today, lb: +wIn }); setWIn(''); toast('Saved'); }}>Log</button></div>
      </div>

      <button className="card" style={{ width: '100%', textAlign: 'left' }} onClick={() => nav('/lift/maxes')}>
        <div className="row between"><div className="small muted">Lifts</div><span className="small muted">{monthPrs} PR{monthPrs === 1 ? '' : 's'} this month</span></div>
        <div className="grid3 mt">{['bench', 'back-squat', 'power-clean'].map((id) => { const m = maxes.find((x) => x.exId === id); return <div key={id}><div className="small muted">{m?.name.replace(' press', '').replace('Back ', '') ?? id}</div><div className="big-key" style={{ fontSize: 30 }}>{m?.current ?? '--'}</div><div className="small muted">Goal {m?.goal ?? '--'}</div></div>; })}</div>
      </button>

      <div className="card">
        <div className="row between mb"><div className="small muted">Photos</div><button className="btn sm" onClick={() => nav('/goal/photos')}><Icon name="camera" size={16} />Take this week's photos</button></div>
        {latest.length ? <div className="grid2">{[...latest, ...compare].slice(0, 4).map((p) => <div key={p.id}><div className="photo-box"><img src={urls[p.id!]} alt={p.pose} /></div><div className="small muted center">{p.pose} | {fmtShort(p.date)}</div></div>)}</div> : <div className="small muted">No photos yet.</div>}
      </div>

      <div className="card">
        <div className="toptabs" style={{ position: 'static', margin: '0 0 10px', padding: 0 }}>{(['waist', 'ratio', 'weight', 'lifts'] as const).map((c) => <button key={c} className={chart === c ? 'on' : ''} onClick={() => setChart(c)}>{c[0].toUpperCase() + c.slice(1)}</button>)}</div>
        {chart === 'lifts' && <div className="pill-nav">{liftOpts.slice(0, 10).map(([id, n]) => <button key={id} className={`chip ${lift === id ? 'on' : ''}`} onClick={() => setLift(id)}>{n}</button>)}</div>}
        {series.length > 1 ? <LineChart data={series} band={band} height={180} yFmt={chart === 'ratio' ? (n) => n.toFixed(2) : undefined} /> : <Empty>Not enough data yet.</Empty>}
      </div>

      <Sheet open={scoreOpen} onClose={() => setScoreOpen(false)} title="How the score works">
        <p className="small muted">Four parts, 25 points each. It only compares you to your own past numbers.</p>
        <div className="list">{parts.map((p) => <div key={p.key} className="li" style={{ alignItems: 'flex-start' }}><div className="grow"><div className="b">{p.label}: {p.value} ({Math.round(p.points)}/25)</div><div className="small muted">{p.explain}</div></div></div>)}</div>
        <p className="small muted">Parts with no data yet count as 12.5 (neutral).</p>
      </Sheet>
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
  const streakS = useStreak(ctx);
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
          <div className="row between"><span>On-plan streak</span><b className="num">{streakS?.main.current ?? 0} days</b></div>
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
