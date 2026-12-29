// Big weight and rep buttons for one set. "Done" logs exactly what is showing, so a set at target is one tap.
import { useState } from 'react';
import { Icon } from './Icon';
import { NumInput } from './ui';

function Dial({ label, value, step, onChange, whole }: { label: string; value: number | ''; step: number; onChange: (v: number | '') => void; whole?: boolean }) {
  const n = value === '' ? 0 : value;
  // from an odd weight, the first tap lands on the next real step
  const go = (d: 1 | -1) => onChange(Math.max(0, +(d > 0 ? (Math.floor(n / step + 1e-9) + 1) * step : (Math.ceil(n / step - 1e-9) - 1) * step).toFixed(2)));
  return (
    <div className="dial">
      <button className="dial-btn" onClick={() => go(-1)} aria-label={`${label} down ${step}`}><Icon name="minus" size={24} stroke={2.6} /></button>
      <label className="dial-num"><NumInput value={value} onChange={onChange} inputMode={whole ? 'numeric' : 'decimal'} aria-label={label} style={{ width: `${Math.max(2, String(value).length) + 0.4}ch` }} /><span className="small muted">{label}</span></label>
      <button className="dial-btn" onClick={() => go(1)} aria-label={`${label} up ${step}`}><Icon name="plus" size={24} stroke={2.6} /></button>
    </div>
  );
}

/** Give it a new key per set, so its numbers start over. */
export function SetPad({ n, start, step, done, onEdit, onDone }: { n: number; start: { w: number; r: number }; step: number; done: boolean; onEdit: (v: { w: number; r: number }) => void; onDone: (v: { w: number; r: number }) => void }) {
  const [v, setV] = useState<{ w: number | ''; r: number | '' }>(start);
  const nums = (x: typeof v) => ({ w: +x.w || 0, r: +x.r || 0 });
  const edit = (p: Partial<typeof v>) => { const x = { ...v, ...p }; setV(x); onEdit(nums(x)); };
  return (
    <div className="setpad">
      <Dial label="lb" value={v.w} step={step} onChange={(w) => edit({ w })} />
      <Dial label="reps" value={v.r} step={1} whole onChange={(r) => edit({ r })} />
      {done
        ? <button className="btn block set-done" onClick={() => onDone(nums(v))}>Mark set {n} not done</button>
        : <button className="btn primary block set-done" disabled={!nums(v).r} onClick={() => onDone(nums(v))}><Icon name="check" size={22} stroke={3} />Done, set {n}</button>}
    </div>
  );
}
