import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, getKV, setKV } from '../db';
import type { Route } from '../lib/router';
import { nav } from '../lib/router';
import { Icon } from '../components/Icon';
import { NumInput, SubHeader, Seg } from '../components/ui';
import { useToday, useEngine, toast } from '../lib/hooks';
import { DOW_LONG } from '../lib/dates';
import type { Settings, SlotKind, MacroTier } from '../types';
import { EXERCISES, EX_BY_ID } from '../data/exercises';
import { defaultStep } from '../lib/progression';
import { exportData, importData } from '../lib/backup';

export function SettingsScreen({ route }: { route: Route }) {
  const sec = route.parts[1];
  const s = useLiveQuery(() => db.settings.get('main'), []);
  if (!s) return null;
  const put = (patch: Partial<Settings>) => db.settings.put({ ...s, ...patch });
  switch (sec) {
    case 'targets': return <Targets s={s} put={put} />;
    case 'schedule': return <Schedule s={s} put={put} />;
    case 'lifting': return <Lifting s={s} put={put} />;
    case 'coach': return <CoachSettings s={s} put={put} />;
    case 'data': return <DataSettings s={s} />;
  }
  const items = [
    ['targets', 'Targets + maintenance', 'Protein, fat, calories, water'],
    ['schedule', 'Weekly schedule', 'What happens each day'],
    ['lifting', 'Lifting', 'Rest timer, weight steps, rotation'],
    ['coach', 'AI coach', 'API key, model, photos'],
    ['likes', 'Likes & dislikes', 'Foods the planner and coach must follow'],
    ['data', 'Backup', 'Export / import all data'],
  ];
  return (
    <div>
      <SubHeader title="Settings" onBack={() => nav('/today')} />
      <div className="card list">
        {items.map(([id, t, sub]) => (
          <button key={id} className="li" style={{ width: '100%', background: 'none', border: 0, textAlign: 'left' }} onClick={() => nav(id === 'likes' ? '/food/likes' : `/settings/${id}`)}>
            <div className="grow"><div className="b">{t}</div><div className="small muted">{sub}</div></div><Icon name="right" size={18} />
          </button>
        ))}
      </div>
      <p className="tiny muted center">Recomp v{__APP_VERSION__} | all data stays on this phone</p>
    </div>
  );
}

function Row({ label, children, sub }: { label: string; children: React.ReactNode; sub?: string }) {
  return <div className="li"><div className="grow"><div className="small">{label}</div>{sub && <div className="tiny muted">{sub}</div>}</div><div style={{ width: 110 }}>{children}</div></div>;
}

function Targets({ s, put }: { s: Settings; put: (p: Partial<Settings>) => void }) {
  const today = useToday();
  const engine = useEngine(today);
  const [mom, setMom] = useState<{ kcal: number; p: number; c: number; f: number } | null>(null);
  useEffect(() => { getKV('momDinner', { kcal: 850, p: 50, c: 70, f: 32 }).then(setMom); }, []);
  const maint = s.maintenanceOverride ?? engine?.tdee ?? s.maintenanceStart;
  return (
    <div>
      <SubHeader title="Targets" />
      <div className="card">
        <div className="small muted">Estimated maintenance</div>
        <div className="big-num num">{maint} kcal</div>
        <div className="tiny muted">{s.maintenanceOverride ? 'Manual override' : engine?.tdee ? 'Adaptive: last 2-3 weeks of intake + 7-day average weight change (~3,500 kcal/lb)' : 'Starting estimate - becomes adaptive after ~2 weeks of logging and weigh-ins'}</div>
        {s.calorieAdjust !== 0 && <div className="tiny muted">Approved macro-review change: {s.calorieAdjust > 0 ? '+' : ''}{s.calorieAdjust} kcal</div>}
        {engine?.guard.active && <div className="tiny" style={{ color: 'var(--fat)' }}>Guardrail active: +{s.guardrailBoost} kcal ({engine.guard.reason})</div>}
        <div className="mt small">Practice days (Mon, Tue, Thu) = maintenance. Every other day = maintenance - 250. Never below {s.floor}.</div>
      </div>
      <div className="card list">
        <Row label="Protein target (g)" sub="160-185 g, top priority"><NumInput value={s.proteinTarget} onChange={(v) => v !== '' && put({ proteinTarget: Math.max(160, Math.min(185, v)) })} /></Row>
        <Row label="Fat (g)"><NumInput value={s.fatTarget} onChange={(v) => v !== '' && put({ fatTarget: v })} /></Row>
        <Row label="Starting maintenance"><NumInput value={s.maintenanceStart} onChange={(v) => v !== '' && put({ maintenanceStart: v })} /></Row>
        <Row label="Override maintenance" sub="Leave blank for adaptive"><NumInput value={s.maintenanceOverride ?? ''} onChange={(v) => put({ maintenanceOverride: v === '' ? null : v })} /></Row>
        <Row label="Guardrail boost (kcal)" sub="150-200 from carbs"><NumInput value={s.guardrailBoost} onChange={(v) => v !== '' && put({ guardrailBoost: Math.max(150, Math.min(200, v)) })} /></Row>
        <Row label="Water goal (oz)"><NumInput value={s.waterGoal} onChange={(v) => v !== '' && put({ waterGoal: v })} /></Row>
        <Row label="Water goal, practice days"><NumInput value={s.waterGoalPractice} onChange={(v) => v !== '' && put({ waterGoalPractice: v })} /></Row>
      </div>
      {mom && <div className="card list">
        <div className="small muted">Mom's dinner estimate (the planner reserves this)</div>
        <Row label="Protein (g)"><NumInput value={mom.p} onChange={(v) => { const m = { ...mom, p: +v || 0 }; m.kcal = m.p * 4 + m.c * 4 + m.f * 9; setMom(m); setKV('momDinner', m); }} /></Row>
        <Row label="Carbs (g)"><NumInput value={mom.c} onChange={(v) => { const m = { ...mom, c: +v || 0 }; m.kcal = m.p * 4 + m.c * 4 + m.f * 9; setMom(m); setKV('momDinner', m); }} /></Row>
        <Row label="Fat (g)"><NumInput value={mom.f} onChange={(v) => { const m = { ...mom, f: +v || 0 }; m.kcal = m.p * 4 + m.c * 4 + m.f * 9; setMom(m); setKV('momDinner', m); }} /></Row>
        <div className="tiny muted">= {mom.kcal} kcal</div>
      </div>}
    </div>
  );
}

const SLOTS: { v: SlotKind; label: string }[] = [{ v: 'school', label: 'School lift' }, { v: 'upper', label: 'Upper split' }, { v: 'lower', label: 'Lower split' }, { v: 'cardio1', label: 'Cardio 1 (intervals)' }, { v: 'cardio2', label: 'Cardio 2 (steady)' }, { v: 'rest', label: 'Rest' }];
function Schedule({ s, put }: { s: Settings; put: (p: Partial<Settings>) => void }) {
  const order = [1, 2, 3, 4, 5, 6, 0];
  const cardioDays = order.filter((d) => s.schedule[d].slot.startsWith('cardio'));
  const b2b = cardioDays.some((d) => cardioDays.includes((d + 1) % 7));
  const lifts = order.filter((d) => ['school', 'upper', 'lower'].includes(s.schedule[d].slot)).length;
  return (
    <div>
      <SubHeader title="Weekly schedule" />
      {b2b && <div className="card warn small">Two cardio days are back to back. Keep them apart (e.g. Friday and Sunday).</div>}
      {lifts > 5 && <div className="card warn small">More than 5 lift days planned.</div>}
      {order.map((d) => {
        const t = s.schedule[d];
        const set = (patch: Partial<typeof t>) => put({ schedule: { ...s.schedule, [d]: { ...t, ...patch } } });
        return (
          <div key={d} className="card col">
            <div className="b">{DOW_LONG[d]}</div>
            <select className="input" value={t.slot} onChange={(e) => set({ slot: e.target.value as SlotKind })}>{SLOTS.map((x) => <option key={x.v} value={x.v}>{x.label}</option>)}</select>
            <input className="input" value={t.label} onChange={(e) => set({ label: e.target.value })} />
            <div className="grid2">
              <Seg value={t.practice ? 'y' : 'n'} onChange={(v) => set({ practice: v === 'y' })} options={[{ v: 'n', label: 'No practice' }, { v: 'y', label: 'Practice' }]} />
              <Seg value={t.tier} onChange={(v: MacroTier) => set({ tier: v })} options={[{ v: 'practice', label: 'Maint.' }, { v: 'base', label: '-250' }]} />
            </div>
            {t.practice && <input className="input" placeholder="Practice note" value={t.practiceNote ?? ''} onChange={(e) => set({ practiceNote: e.target.value })} />}
          </div>
        );
      })}
    </div>
  );
}

function Lifting({ s, put }: { s: Settings; put: (p: Partial<Settings>) => void }) {
  const [q, setQ] = useState('');
  const custom = useLiveQuery(() => db.customExercises.toArray(), []) ?? [];
  const all = [...EXERCISES, ...custom].filter((e) => e.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <div>
      <SubHeader title="Lifting" />
      <div className="card list">
        <Row label="Rest timer (seconds)" sub="Default 2:30"><NumInput value={s.restTimerSec} onChange={(v) => v !== '' && put({ restTimerSec: v })} /></Row>
        <div className="li"><div className="grow"><div className="small">Rotation start</div><div className="tiny muted">Week A = Day 1 + Day 2</div></div><input type="date" className="input" style={{ width: 160 }} value={s.rotationStart} onChange={(e) => put({ rotationStart: e.target.value })} /></div>
      </div>
      <h3 className="mb">Weight steps per exercise</h3>
      <p className="small muted">Default +5 lb (upper body, cables, small-plate machines, next dumbbell pair), +10 lb for hack squat, leg press and RDL.</p>
      <input className="input mb" placeholder="Search exercises" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="card list">
        {all.slice(0, 60).map((e) => (
          <Row key={e.id} label={e.name} sub={s.weightSteps[e.id] != null ? 'custom' : 'default'}>
            <NumInput value={defaultStep(e, s.weightSteps)} onChange={(v) => { const w = { ...s.weightSteps }; if (v === '' || v === defaultStep(EX_BY_ID[e.id] ?? e, {})) delete w[e.id]; else w[e.id] = v; put({ weightSteps: w }); }} />
          </Row>
        ))}
      </div>
    </div>
  );
}

function CoachSettings({ s, put }: { s: Settings; put: (p: Partial<Settings>) => void }) {
  const [key, setKey] = useState(s.apiKey ?? '');
  const [show, setShow] = useState(false);
  return (
    <div>
      <SubHeader title="AI coach" />
      <div className="card col">
        <div className="b">Mode A: Ask Claude (free)</div>
        <div className="small muted">No setup. The Coach tab copies a prompt for the Claude app and imports the answer.</div>
      </div>
      <div className="card col">
        <div className="b">Mode B: Built-in (API key)</div>
        <div className="small muted">Your key is stored only in this phone's IndexedDB. It is never in the code or the repo and is sent only to api.anthropic.com. Exports leave it out.</div>
        <div className="row"><input className="input" type={show ? 'text' : 'password'} placeholder="sk-ant-..." value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" /><button className="btn sm" onClick={() => setShow(!show)}>{show ? 'Hide' : 'Show'}</button></div>
        <div className="row"><button className="btn primary grow" onClick={() => { put({ apiKey: key.trim() || undefined }); toast('Saved'); }}>Save key</button>{s.apiKey && <button className="btn ghost danger" onClick={() => { setKey(''); put({ apiKey: undefined }); }}>Remove</button>}</div>
        <label className="field">Model<input className="input" value={s.model} onChange={(e) => put({ model: e.target.value })} /></label>
      </div>
      <label className="card row between"><span className="small">Let Coach see my progress photos</span><input type="checkbox" checked={s.coachSeesPhotos} onChange={(e) => put({ coachSeesPhotos: e.target.checked })} style={{ width: 24, height: 24 }} /></label>
    </div>
  );
}

function DataSettings({ s }: { s: Settings }) {
  const [photos, setPhotos] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div>
      <SubHeader title="Backup" />
      <div className="card col">
        <div className="small">Everything lives on this phone. Export weekly so you never lose your history.</div>
        <div className="tiny muted">Last export: {s.lastExport ? new Date(s.lastExport).toLocaleString() : 'never'}</div>
        <label className="row"><input type="checkbox" checked={photos} onChange={(e) => setPhotos(e.target.checked)} style={{ width: 22, height: 22 }} /><span className="small">Include photos (bigger file)</span></label>
        <button className="btn primary" disabled={busy} onClick={async () => { setBusy(true); try { await exportData(photos); toast('Exported'); } catch (e: any) { if (e?.name !== 'AbortError') toast('Export failed'); } setBusy(false); }}><Icon name="download" size={18} />Export JSON</button>
      </div>
      <div className="card col">
        <div className="small">Import replaces all data on this phone with the file's contents. Your API key stays.</div>
        <input ref={file} type="file" accept="application/json,.json" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; if (!confirm('Replace all data on this phone with this backup?')) return; try { await importData(await f.text()); toast('Imported'); nav('/today'); } catch (err: any) { toast(`Import failed: ${err.message}`); } }} />
        <button className="btn" onClick={() => file.current?.click()}><Icon name="upload" size={18} />Import JSON</button>
      </div>
    </div>
  );
}
