// Progress: body composition the way a Bod Pod report shows it, plus goals.
import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import type { Route } from '../lib/router';
import { Icon } from '../components/Icon';
import { NumInput, Seg, Sheet, Empty, LineChart } from '../components/ui';
import { TopBar } from '../components/nav';
import { PrimaryButton } from '../components/kit';
import { useToday, act } from '../lib/hooks';
import { fmtShort } from '../lib/dates';
import { bodyComp, type Test } from '../lib/bodycomp';

export function ProgressRouter(_: { route: Route }) { return <Progress />; }

const SOURCES = ['Bod Pod', 'DEXA', 'Smart scale', 'Calipers', 'Tape / estimate'];
type Metric = 'bf' | 'lean' | 'fat' | 'weight' | 'waist';

function Progress() {
  const today = useToday();
  const settings = useLiveQuery(() => db.settings.get('main'), []);
  const meas = useLiveQuery(() => db.measurements.orderBy('date').toArray(), []) ?? [];
  const weighIns = useLiveQuery(() => db.weighIns.orderBy('date').toArray(), []) ?? [];
  const [metric, setMetric] = useState<Metric>('bf');
  const [logOpen, setLogOpen] = useState(false);
  const [goalOpen, setGoalOpen] = useState(false);
  const tests = useMemo(() => bodyComp(meas, weighIns), [meas, weighIns]);
  if (!settings) return <TopBar title="Progress" />;
  const last = tests.at(-1), prev = tests.at(-2);
  const latestWeight = weighIns.at(-1)?.lb;
  const latestWaist = [...meas].reverse().find((m) => m.waist != null)?.waist;
  const goalBf = settings.goalBodyFat;
  const atGoal = last?.lean != null && goalBf ? last.lean / (1 - goalBf / 100) : null;
  const d = (a?: number | null, b?: number | null) => (a != null && b != null ? a - b : null);
  const delta = (v: number | null, goodWhenDown: boolean, unit: string) => v == null || Math.abs(v) < 0.05 ? null : <span style={{ color: (v < 0) === goodWhenDown ? 'var(--good)' : 'var(--bad)' }}>{v > 0 ? '+' : ''}{v.toFixed(1)}{unit}</span>;
  const series = (() => {
    if (metric === 'weight') return weighIns.map((w) => ({ x: w.date, y: w.lb }));
    if (metric === 'waist') return meas.filter((m) => m.waist != null).map((m) => ({ x: m.date, y: m.waist! }));
    return tests.filter((t) => (metric === 'bf' ? t.bf != null : metric === 'lean' ? t.lean != null : t.fat != null)).map((t) => ({ x: t.date, y: (metric === 'bf' ? t.bf : metric === 'lean' ? t.lean : t.fat)! }));
  })();

  return (
    <div>
      <TopBar title="Progress" right={<button className="icon-btn" onClick={() => setGoalOpen(true)} aria-label="Goals"><Icon name="goal" /></button>} />
      {last ? (
        <div className="card" data-testid="bodycomp">
          <div className="row between"><span className="sub">{last.source ?? 'Body composition'}, {fmtShort(last.date)}</span>{prev && <span className="sub">vs {fmtShort(prev.date)}</span>}</div>
          <div className="row" style={{ alignItems: 'flex-end', gap: 10 }}><div className="hero-num">{last.bf?.toFixed(1)}<small>%</small></div><div className="sub" style={{ paddingBottom: 10 }}>body fat {delta(d(last.bf, prev?.bf), true, '%')}</div></div>
          <div className="stat-grid">
            <div><b>{last.lean?.toFixed(1) ?? '--'}</b><span>Lean lb {delta(d(last.lean, prev?.lean), false, '')}</span></div>
            <div><b>{last.fat?.toFixed(1) ?? '--'}</b><span>Fat lb {delta(d(last.fat, prev?.fat), true, '')}</span></div>
            <div><b>{last.weight?.toFixed(1) ?? '--'}</b><span>Weight lb</span></div>
            <div><b>{last.rmr ?? '--'}</b><span>RMR cal/day</span></div>
          </div>
        </div>
      ) : (
        <div className="card"><h2>Log your first body comp test</h2><div className="sub mt">Bod Pod, DEXA, a smart scale or calipers: enter your weight and body fat %. Lean mass, fat mass and resting metabolism are worked out for you.</div></div>
      )}

      <section className="group">
        <div className="group-h"><span>Goals</span><button className="text-btn" onClick={() => setGoalOpen(true)}>Edit</button></div>
        <div className="group-body">
          <div className="row-item static"><div className="grow">Body fat</div><div className="num right">{goalBf ? `${goalBf}%` : 'Not set'}{goalBf && last?.bf != null && <div className="sub">{Math.max(0, last.bf - goalBf).toFixed(1)}% to go</div>}</div></div>
          {atGoal && <div className="row-item static"><div className="grow sub">Keeping your lean mass, {goalBf}% body fat is about <b style={{ color: 'var(--text)' }}>{Math.round(atGoal)} lb</b></div></div>}
          <div className="row-item static"><div className="grow">Weight</div><div className="num right">{latestWeight ?? '--'} lb<div className="sub">goal {settings.goalWeightLo}-{settings.goalWeightHi}</div></div></div>
          <div className="row-item static"><div className="grow">Waist</div><div className="num right">{latestWaist ?? '--'} in<div className="sub">goal {settings.waistTarget[0]}-{settings.waistTarget[1]}</div></div></div>
        </div>
      </section>

      <section className="group">
        <div className="group-h"><span>Trend</span></div>
        <div className="card" style={{ marginBottom: 0 }}>
          <Seg value={metric} onChange={setMetric} options={[{ v: 'bf', label: 'BF%' }, { v: 'lean', label: 'Lean' }, { v: 'fat', label: 'Fat' }, { v: 'weight', label: 'Weight' }, { v: 'waist', label: 'Waist' }]} />
          <div className="mt">{series.length > 1 ? <LineChart data={series} height={170} /> : <Empty>Log two or more entries to see a trend.</Empty>}</div>
        </div>
      </section>

      <section className="group">
        <div className="group-h"><span>History</span></div>
        <div className="group-body">
          {[...tests].reverse().map((t) => (
            <div key={t.date} className="row-item static">
              <div className="grow"><div>{fmtShort(t.date)}</div><div className="sub">{t.source ?? 'Measurement'}</div></div>
              <div className="num right">{t.bf != null ? `${t.bf.toFixed(1)}%` : '--'}<div className="sub">{t.lean != null ? `${t.lean.toFixed(0)} lean / ${t.fat!.toFixed(0)} fat` : t.weight ? `${t.weight} lb` : ''}</div></div>
              <button className="icon-btn plain" aria-label="Delete entry" onClick={() => act('Entry deleted', async () => { await db.measurements.delete(t.date); })}><Icon name="trash" size={16} /></button>
            </div>
          ))}
          {!tests.length && <Empty>No tests yet.</Empty>}
        </div>
      </section>

      <PrimaryButton icon="plus" testId="log-bodycomp" onClick={() => setLogOpen(true)}>Log body comp</PrimaryButton>
      <LogSheet open={logOpen} today={today} lastWeight={latestWeight} lastWaist={latestWaist} onClose={() => setLogOpen(false)} />
      <GoalSheet open={goalOpen} onClose={() => setGoalOpen(false)} />
    </div>
  );
}

function LogSheet({ open, today, lastWeight, lastWaist, onClose }: { open: boolean; today: string; lastWeight?: number; lastWaist?: number; onClose: () => void }) {
  const [date, setDate] = useState(today);
  const [w, setW] = useState<number | ''>('');
  const [bf, setBf] = useState<number | ''>('');
  const [waist, setWaist] = useState<number | ''>('');
  const [src, setSrc] = useState(SOURCES[0]);
  const save = async () => {
    await act('Body comp saved', async () => {
      if (w !== '') await db.weighIns.put({ date, lb: +w });
      if (bf !== '' || waist !== '') { const m = await db.measurements.get(date); await db.measurements.put({ ...(m ?? { date }), date, ...(bf !== '' ? { bodyFatPct: +bf, bfSource: src } : {}), ...(waist !== '' ? { waist: +waist } : {}) }); }
    });
    setW(''); setBf(''); setWaist(''); onClose();
  };
  return (
    <Sheet open={open} onClose={onClose} title="Log body comp">
      <div className="col">
        <label className="field">Date<input className="input" type="date" value={date} max={today} onChange={(e) => e.target.value && setDate(e.target.value)} /></label>
        <div className="grid3">
          <label className="field">Weight (lb)<NumInput value={w} onChange={setW} placeholder={lastWeight ? String(lastWeight) : ''} aria-label="Weight" /></label>
          <label className="field">Body fat %<NumInput value={bf} onChange={setBf} placeholder="e.g. 14.2" aria-label="Body fat" /></label>
          <label className="field">Waist (in)<NumInput value={waist} onChange={setWaist} placeholder={lastWaist ? String(lastWaist) : ''} aria-label="Waist" /></label>
        </div>
        {bf !== '' && <div className="row wrap" style={{ gap: 6 }}>{SOURCES.map((s) => <button key={s} className={`chip ${src === s ? 'on' : ''}`} onClick={() => setSrc(s)}>{s}</button>)}</div>}
        {w !== '' && bf !== '' && <div className="sub">Lean {(+w * (1 - +bf / 100)).toFixed(1)} lb, fat {(+w * +bf / 100).toFixed(1)} lb</div>}
        <button className="btn primary" disabled={w === '' && bf === '' && waist === ''} onClick={save}>Save</button>
      </div>
    </Sheet>
  );
}

function GoalSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const s = useLiveQuery(() => db.settings.get('main'), []);
  if (!s || !open) return null;
  const put = (p: Partial<typeof s>) => db.settings.put({ ...s, ...p });
  return (
    <Sheet open onClose={onClose} title="Goals">
      <div className="col">
        <label className="field">Goal body fat %<NumInput value={s.goalBodyFat ?? ''} onChange={(v) => put({ goalBodyFat: v === '' ? undefined : v })} placeholder="e.g. 12" /></label>
        <div className="grid2">
          <label className="field">Weight from (lb)<NumInput value={s.goalWeightLo} onChange={(v) => v !== '' && put({ goalWeightLo: v })} /></label>
          <label className="field">to (lb)<NumInput value={s.goalWeightHi} onChange={(v) => v !== '' && put({ goalWeightHi: v })} /></label>
        </div>
        <div className="grid2">
          <label className="field">Waist from (in)<NumInput value={s.waistTarget[0]} onChange={(v) => v !== '' && put({ waistTarget: [v, s.waistTarget[1]] })} /></label>
          <label className="field">to (in)<NumInput value={s.waistTarget[1]} onChange={(v) => v !== '' && put({ waistTarget: [s.waistTarget[0], v] })} /></label>
        </div>
        <button className="btn primary" onClick={onClose}>Done</button>
      </div>
    </Sheet>
  );
}
export type { Test };
