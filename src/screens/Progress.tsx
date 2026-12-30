// Body: weight, waist and strength next to each other, so no single number tells the whole story.
import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import type { ISODate, Measurement } from '../types';
import type { Route } from '../lib/router';
import { MAIN_LIFTS, MODE_LABEL, PLAN } from '../config/plan';
import { Icon } from '../components/Icon';
import { NumInput, Sheet, Empty, LineChart } from '../components/ui';
import { TopBar } from '../components/nav';
import { PlanNotice } from '../components/PlanSheet';
import { BodyPhotos } from '../components/BodyPhotos';
import { useToday, act } from '../lib/hooks';
import { fmtShort } from '../lib/dates';
import { bodyComp } from '../lib/bodycomp';
import { avgWeight, clampGoalLb, effectiveMode, type PlanState } from '../lib/calorieGoal';
import { changePlan, goalLbOf, usePlan } from '../lib/plan';
import { goodWeek, isDue, liftSeries, strengthCheck, waistCheck, waistSeries, weightCheck, weightSeries, type Point } from '../lib/body';

export function ProgressRouter(_: { route: Route }) { return <Body />; }

const B = PLAN.body;

function Body() {
  const today = useToday();
  const meas = useLiveQuery(() => db.measurements.orderBy('date').toArray(), []);
  const weighIns = useLiveQuery(() => db.weighIns.orderBy('date').toArray(), []);
  const sessions = useLiveQuery(() => db.sessions.toArray(), []);
  const data = usePlan(today);
  const [goalOpen, setGoalOpen] = useState(false);
  if (!meas || !weighIns || !sessions || !data) return <TopBar title="Progress" />;
  const mode = effectiveMode(data.plan);
  const checks = [weightCheck(weighIns, today, mode), waistCheck(meas, today), strengthCheck(sessions, today)];
  const good = goodWeek(checks);
  return (
    <div>
      <TopBar title="Progress" right={<button className="icon-btn" onClick={() => setGoalOpen(true)} aria-label="Goal weight"><Icon name="goal" /></button>} />
      <PlanNotice today={today} onBody />
      <div className="two-up"><div>
      <WeightCard today={today} weighIns={weighIns} plan={data.plan} onGoal={() => setGoalOpen(true)} />

      <section className="group" data-testid="week">
        <div className="group-h"><span>This week</span>{good != null && <span className={`chip ${good ? 'good' : ''}`}>{good ? <><Icon name="check" size={14} />A good week</> : 'Mixed week'}</span>}</div>
        <div className="group-body">
          {checks.map((c) => (
            <div key={c.key} className="row-item static">
              <span className={`trk ${c.ok == null ? '' : c.ok ? 'ok' : 'off'}`}>{c.ok ? <Icon name="check" size={14} stroke={3} /> : null}</span>
              <div className="grow"><div>{c.label}</div><div className="sub">{c.text}</div></div>
              <span className="small muted">{c.ok == null ? '' : c.ok ? 'On track' : 'Off track'}</span>
            </div>))}
        </div>
        <div className="small muted" style={{ padding: '8px 4px 0' }}>Two of three on track is a good week.</div>
      </section>

      </div><div>
      <Trends today={today} weight={weightSeries(weighIns, today)} waist={waistSeries(meas, today)} lifts={MAIN_LIFTS.map((l) => ({ ...l, data: liftSeries(sessions, l.id, today) }))} />
      <Measure today={today} meas={meas} />
      </div><div>
      <BodyPhotos today={today} />
      </div><div>
      <Tests today={today} meas={meas} weighIns={weighIns} />
      </div></div>
      <GoalSheet open={goalOpen} today={today} plan={data.plan} onClose={() => setGoalOpen(false)} />
    </div>
  );
}

// ---------------- weight, the goal and today's weigh-in ----------------
function WeightCard({ today, weighIns, plan, onGoal }: { today: ISODate; weighIns: { date: string; lb: number }[]; plan: PlanState; onGoal: () => void }) {
  const [lb, setLb] = useState<number | ''>('');
  const goal = goalLbOf(plan), mode = effectiveMode(plan), avg = avgWeight(weighIns, today), last = weighIns.at(-1);
  const now = avg ?? last?.lb;
  const at = (x: number) => Math.min(100, Math.max(0, ((B.startLb - x) / (B.startLb - goal)) * 100));
  const ok = lb !== '' && lb >= 90 && lb <= 400;
  const save = async () => { if (!ok) return; await act(`Weight saved: ${lb} lb`, () => db.weighIns.put({ date: today, lb: +lb })); setLb(''); };
  return (
    <div className="card" data-testid="weight-card">
      <div className="row between" style={{ alignItems: 'flex-end' }}>
        <div><div className="small muted">{avg != null ? `${B.avgDays}-day average` : last ? `Last weigh-in, ${fmtShort(last.date)}` : 'Weight'}</div><div className="hero-num num">{now != null ? now.toFixed(1) : '--'}<small> lb</small></div></div>
        <button className="goal-btn" onClick={onGoal}><span className="small muted">Goal</span><b className="num">{goal} lb</b></button>
      </div>
      {mode === 'lean' && goal < B.startLb && <div className="lb-track" aria-hidden="true">
        <div className="lb-line"><i style={{ width: `${now != null ? at(now) : 0}%` }} /></div>
        {[B.startLb, ...B.checkpointsLb.filter((c) => c > goal), goal].map((x) => <span key={x} className="num" style={{ left: `${at(x)}%` }}>{x}</span>)}
      </div>}
      <div className="small muted">{MODE_LABEL[mode]}{mode === 'lean' ? `, about ${B.paceLbPerWeek} lb a week. ${goal < B.startLb ? 'You look things over at each checkpoint.' : ''}` : '.'}{avg == null ? ` The average starts at ${B.minWeighIns} weigh-ins in ${B.avgDays} days.` : ''}</div>
      <form className="row mt" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <NumInput value={lb} onChange={setLb} placeholder={last ? String(last.lb) : String(B.startLb)} aria-label="Today's weight" className="grow" />
        <button className="btn primary" disabled={!ok} data-testid="save-weight">{last?.date === today ? 'Update today' : 'Save weight'}</button>
      </form>
    </div>
  );
}

// ---------------- the trends, side by side ----------------
function Spark({ data, color }: { data: Point[]; color: string }) {
  if (data.length < 2) return <div className="spark" />;
  const xs = data.map((p) => Date.parse(p.x)), ys = data.map((p) => p.y);
  const x0 = Math.min(...xs), dx = Math.max(...xs) - x0 || 1, y0 = Math.min(...ys), dy = Math.max(...ys) - y0;
  const pt = data.map((p, i) => `${(((xs[i] - x0) / dx) * 96 + 2).toFixed(1)},${(dy ? 34 - ((p.y - y0) / dy) * 28 : 20).toFixed(1)}`);
  return <svg className="spark" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true"><polyline points={pt.join(' ')} fill="none" stroke={color} strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" /></svg>;
}
function Trends({ today, weight, waist, lifts }: { today: ISODate; weight: Point[]; waist: Point[]; lifts: { id: string; label: string; data: Point[] }[] }) {
  const [pick, setPick] = useState<string | null>(null);
  const all = [{ id: 'weight', label: 'Weight', unit: 'lb', data: weight, color: 'var(--carbs)', note: `${B.avgDays}-day average` }, { id: 'waist', label: 'Waist', unit: 'in', data: waist, color: 'var(--water)', note: 'Tape' },
    ...lifts.map((l) => ({ ...l, unit: 'lb', color: 'var(--accent)', note: 'Best estimated max per workout' }))];
  const open = all.find((x) => x.id === pick);
  return (
    <section className="group" data-testid="trends">
      <div className="group-h"><span>Trends</span><span className="small muted" style={{ textTransform: 'none', letterSpacing: 0 }}>Last {Math.round(B.trendDays / 7)} weeks</span></div>
      <div className="trend-grid">
        {all.map((t) => { const a = t.data[0], z = t.data.at(-1), d = a && z && a !== z ? z.y - a.y : null; return (
          <button key={t.id} className={`trend ${pick === t.id ? 'on' : ''}`} aria-expanded={pick === t.id} onClick={() => setPick(pick === t.id ? null : t.id)}>
            <span className="small muted">{t.label}</span>
            <b className="num">{z ? z.y : '--'}<small> {z ? t.unit : ''}</small></b>
            <Spark data={t.data} color={t.color} />
            <span className="small muted num">{d == null ? (z ? 'One entry' : 'No entries') : Math.abs(d) < 0.05 ? 'No change' : `${d > 0 ? '+' : '-'}${Math.abs(d).toFixed(t.unit === 'in' || t.id === 'weight' ? 1 : 0)} ${t.unit}`}</span>
          </button>); })}
      </div>
      {open && <div className="card" style={{ margin: '8px 0 0' }}><div className="small muted">{open.label}: {open.note.toLowerCase()}</div>{open.data.length > 1 ? <LineChart data={open.data} color={open.color} height={170} /> : <Empty>Log two or more to see a line.</Empty>}</div>}
    </section>
  );
}

// ---------------- waist and shoulders, every two weeks, optional ----------------
function Measure({ today, meas }: { today: ISODate; meas: Measurement[] }) {
  const [open, setOpen] = useState(false);
  const [waist, setWaist] = useState<number | ''>('');
  const [sh, setSh] = useState<number | ''>('');
  const xs = meas.filter((m) => m.waist != null || m.shoulders != null), last = xs.at(-1);
  const lastOf = (k: 'waist' | 'shoulders') => [...xs].reverse().find((m) => m[k] != null)?.[k];
  const save = async () => {
    await act('Measurements saved', async () => { const m = await db.measurements.get(today); await db.measurements.put({ ...(m ?? {}), date: today, ...(waist !== '' ? { waist: +waist } : {}), ...(sh !== '' ? { shoulders: +sh } : {}) }); });
    setWaist(''); setSh(''); setOpen(false);
  };
  return (
    <section className="group" data-testid="measure">
      <div className="group-h"><span>Measurements</span>{last && isDue(last.date, today, B.measureEveryDays) && <span className="chip">Time for new ones</span>}</div>
      <div className="group-body">
        <div className="row-item static"><div className="grow">Waist</div><div className="num">{lastOf('waist') ?? '--'} in</div></div>
        <div className="row-item static"><div className="grow">Shoulders</div><div className="num">{lastOf('shoulders') ?? '--'} in</div></div>
        <button className="row-item" onClick={() => setOpen(true)} data-testid="measure-open"><Icon name="ruler" size={18} /><div className="grow">Measure<div className="sub">{last ? `Last: ${fmtShort(last.date)}. ` : ''}Optional, every 2 weeks</div></div><Icon name="right" size={18} /></button>
      </div>
      <Sheet open={open} onClose={() => setOpen(false)} title="Measurements">
        <div className="col">
          <div className="small muted">Same time of day, relaxed, tape level. Waist at the belly button, shoulders at the widest point. Fill in one or both.</div>
          <div className="grid2">
            <label className="field">Waist (in)<NumInput value={waist} onChange={setWaist} placeholder={String(lastOf('waist') ?? '')} aria-label="Waist" /></label>
            <label className="field">Shoulders (in)<NumInput value={sh} onChange={setSh} placeholder={String(lastOf('shoulders') ?? '')} aria-label="Shoulders" /></label>
          </div>
          <button className="btn primary" disabled={!waist && !sh} onClick={save}>Save</button>
        </div>
      </Sheet>
    </section>
  );
}

// ---------------- real lab tests only (no estimates), folded away ----------------
function Tests({ today, meas, weighIns }: { today: ISODate; meas: Measurement[]; weighIns: { date: string; lb: number }[] }) {
  const tests = useMemo(() => bodyComp(meas, weighIns).filter((t) => t.bf != null).reverse(), [meas, weighIns]);
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(today);
  const [w, setW] = useState<number | ''>('');
  const [bf, setBf] = useState<number | ''>('');
  const [src, setSrc] = useState('Bod Pod');
  const save = async () => {
    await act('Test saved', async () => { if (w !== '') await db.weighIns.put({ date, lb: +w }); const m = await db.measurements.get(date); await db.measurements.put({ ...(m ?? {}), date, bodyFatPct: +bf, bfSource: src }); });
    setW(''); setBf(''); setOpen(false);
  };
  // takes the test off a day but keeps that day's tape measurements
  const remove = (d: string) => act('Test deleted', async () => { const m = await db.measurements.get(d); if (!m) return; const { bodyFatPct: _b, bfSource: _s, ...rest } = m; if (rest.waist != null || rest.shoulders != null) await db.measurements.put(rest as Measurement); else await db.measurements.delete(d); });
  return (
    <details className="card collapsible" data-testid="tests">
      <summary>Bod Pod and DEXA tests<span className="chev"><Icon name="down" size={18} /></span></summary>
      {tests.map((t) => (
        <div key={t.date} className="row-item static" style={{ padding: '8px 0' }}>
          <div className="grow"><div>{fmtShort(t.date)}</div><div className="sub">{t.source ?? 'Test'}</div></div>
          <div className="num right">{t.bf!.toFixed(1)}%{t.lean != null && <div className="sub">{t.lean.toFixed(0)} lb lean</div>}</div>
          <button className="icon-btn plain" aria-label={`Delete test from ${fmtShort(t.date)}`} onClick={() => remove(t.date)}><Icon name="trash" size={16} /></button>
        </div>))}
      {!tests.length && <div className="small muted">Only for a real test. The app never guesses body fat.</div>}
      <button className="btn block mt" onClick={() => setOpen(true)} data-testid="add-test">Add a test</button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Add a test">
        <div className="col">
          <label className="field">Date<input className="input" type="date" value={date} max={today} onChange={(e) => e.target.value && setDate(e.target.value)} /></label>
          <div className="row" style={{ gap: 6 }}>{['Bod Pod', 'DEXA'].map((x) => <button key={x} className={`chip ${src === x ? 'on' : ''}`} onClick={() => setSrc(x)}>{x}</button>)}</div>
          <div className="grid2">
            <label className="field">Weight (lb)<NumInput value={w} onChange={setW} aria-label="Test weight" /></label>
            <label className="field">Body fat %<NumInput value={bf} onChange={setBf} aria-label="Body fat" /></label>
          </div>
          <button className="btn primary" disabled={!bf} onClick={save}>Save</button>
        </div>
      </Sheet>
    </details>
  );
}

function GoalSheet({ open, today, plan, onClose }: { open: boolean; today: ISODate; plan: PlanState; onClose: () => void }) {
  const [v, setV] = useState<number | ''>('');
  const goal = goalLbOf(plan), low = v !== '' && v < B.minGoalLb;
  const save = async () => { if (v !== '') await changePlan(today, (p) => { p.goalLb = clampGoalLb(Math.round(+v)); }); setV(''); onClose(); };
  return (
    <Sheet open={open} onClose={onClose} title="Goal weight">
      <div className="col">
        <label className="field">Goal (lb)<NumInput value={v === '' ? goal : v} onChange={setV} inputMode="numeric" aria-label="Goal weight in pounds" /></label>
        <div className="small" style={{ color: low ? 'var(--warn)' : 'var(--muted)' }}>{low ? `The lowest goal here is ${B.minGoalLb} lb, so it will be saved as ${B.minGoalLb}.` : `When your ${B.avgDays}-day average gets there, Maintain switches on by itself.`}</div>
        <button className="btn primary" onClick={save}>Save</button>
      </div>
    </Sheet>
  );
}
