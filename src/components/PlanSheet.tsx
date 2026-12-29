// "Why this goal?": the math behind today's calories, and the switches that change it. Also the suggestion card.
import { useEffect, useState } from 'react';
import { MODE_LABEL, PLAN, type Mode } from '../config/plan';
import type { ISODate } from '../types';
import { NumInput, Seg, Sheet } from './ui';
import { answerNotice, clampKcal, notices, setInSeason, setManual, setMode, whyLines } from '../lib/calorieGoal';
import { changePlan, usePlan } from '../lib/plan';
import { nav } from '../lib/router';

const MODES = (['lean', 'maintain', 'build'] as Mode[]).map((v) => ({ v, label: MODE_LABEL[v] }));
const C = PLAN.calories;

/** Moves on the tap itself; the saved value catches up a moment later. */
function Check({ on, onChange, id }: { on: boolean; onChange: (on: boolean) => void; id: string }) {
  const [shown, setShown] = useState(on);
  useEffect(() => setShown(on), [on]);
  return <input type="checkbox" checked={shown} onChange={(e) => { setShown(e.target.checked); onChange(e.target.checked); }} style={{ width: 24, height: 24, flex: 'none' }} data-testid={id} />;
}

export function PlanControls({ today }: { today: ISODate }) {
  const data = usePlan(today);
  const [num, setNum] = useState<number | ''>('');
  if (!data) return null;
  const { plan } = data;
  const save = (fn: Parameters<typeof changePlan>[1]) => changePlan(today, fn);
  const waiting = plan.manual == null && plan.target !== plan.kcal;
  return (
    <div className="col" data-testid="plan-controls" style={{ gap: 16 }}>
      <div>{whyLines(plan).map((l, i) => (
        <div key={i} className={`why-line ${l.total ? 'total' : ''}`}><div><div>{l.label}</div>{l.note && <div className="sub">{l.note}</div>}</div><div className="num b" style={{ whiteSpace: 'nowrap' }}>{l.value}</div></div>
      ))}</div>
      <div className="col">
        <Seg value={plan.mode} options={MODES} onChange={(m) => save((p) => setMode(p, m, today))} />
        <div className="small muted">{waiting ? `Today stays at ${plan.kcal.toLocaleString('en-US')}. It starts moving tomorrow morning.` : 'A new mode starts tomorrow morning.'}</div>
      </div>
      <label className="row between" style={{ minHeight: 44 }}><span>In season<br /><span className="sub">Holds Maintain until you turn it off.</span></span>
        <Check id="in-season" on={plan.inSeason} onChange={(on) => save((p) => setInSeason(p, on, today))} /></label>
      <label className="row between" style={{ minHeight: 44 }}><span>Set my own number<br /><span className="sub">Between {C.min.toLocaleString('en-US')} and {C.max.toLocaleString('en-US')}. Works right away.</span></span>
        <Check id="manual" on={plan.manual != null} onChange={(on) => { setNum(''); save((p) => setManual(p, on ? p.kcal : null)); }} /></label>
      {plan.manual != null && <div className="row"><NumInput value={num === '' ? plan.manual : num} onChange={setNum} inputMode="numeric" aria-label="My calorie goal" /><button className="btn" disabled={num === '' || clampKcal(num) === plan.manual} onClick={() => { const n = num as number; setNum(''); save((p) => setManual(p, n)); }}>Set {num === '' ? '' : clampKcal(num).toLocaleString('en-US')}</button></div>}
    </div>
  );
}

export function PlanSheet({ open, today, onClose }: { open: boolean; today: ISODate; onClose: () => void }) {
  return <Sheet open={open} onClose={onClose} title="Why this goal?"><PlanControls today={today} /></Sheet>;
}

/** One suggestion at a time. Nothing changes until a button is tapped. */
export function PlanNotice({ today, onBody = false }: { today: ISODate; onBody?: boolean }) {
  const data = usePlan(today);
  const n = data && notices(data.plan, data.input)[0];
  if (!n) return null;
  // a checkpoint is answered on the Body screen, next to the trends it asks about
  const look = n.checkpoint != null && !onBody;
  return (
    <div className="notice" data-testid={`notice-${n.id}`}>
      <div className="b">{n.title}</div>
      <div className="small muted">{n.body}</div>
      <div className="row">{look ? <button className="btn" onClick={() => nav('/progress')}>See my trends</button>
        : n.actions.map((a) => <button key={a.label} className="btn" onClick={() => changePlan(today, (p) => answerNotice(p, n, a.act, today))}>{a.label}</button>)}</div>
    </div>
  );
}
