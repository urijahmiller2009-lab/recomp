import { warmOcr, ocrWarmed } from '../lib/receipt';
import { mealTimes } from '../lib/defaults';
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
import { SubTabs } from '../components/nav';
import { AccountSettings } from './Account';
import { suppItems, suppWarning } from '../lib/daydata';
import type { SuppItem } from '../types';

export function SettingsScreen({ route }: { route: Route }) {
  const sec = route.parts[1];
  const s = useLiveQuery(() => db.settings.get('main'), []);
  if (!s) return null;
  const put = (patch: Partial<Settings>) => db.settings.put({ ...s, ...patch });
  const TABS = [['account', 'Account'], ['targets', 'Targets'], ['schedule', 'Schedule'], ['lifting', 'Lifting'], ['food', 'Food'], ['meds', 'Meds & supplements'], ['coach', 'Coach'], ['data', 'Backup']].map(([id, label]) => ({ id, label, path: `/settings/${id}` }));
  const cur = sec ?? 'targets';
  let body;
  switch (cur) {
    case 'schedule': body = <Schedule s={s} put={put} />; break;
    case 'lifting': body = <Lifting s={s} put={put} />; break;
    case 'food': body = <FoodSettings s={s} put={put} />; break;
    case 'meds': body = <MedsSettings />; break;
    case 'coach': body = <CoachSettings s={s} put={put} />; break;
    case 'data': body = <DataSettings s={s} />; break;
    case 'account': body = <AccountSettings s={s} put={put} />; break;
    default: body = <Targets s={s} put={put} />;
  }
  return (
    <div>
      <div className="topbar"><div className="row"><button className="icon-btn plain" onClick={() => history.length > 1 ? history.back() : nav('/food')} aria-label="Back"><Icon name="left" /></button><h1>Settings</h1></div></div>
      <SubTabs tabs={TABS} active={cur} />
      {body}
      <p className="small muted center mt2">Recomp v{__APP_VERSION__} | works offline; syncs when you're signed in</p>
    </div>
  );
}

function FoodSettings({ s, put }: { s: Settings; put: (p: Partial<Settings>) => void }) {
  const [phone, setPhone] = useState(s.momPhone ?? '');
  const [key, setKey] = useState(s.usdaApiKey ?? '');
  return (
    <div>
      <div className="card col">
        <div className="b">Mom's phone</div>
        <div className="small muted">Used by "Send to Mom" on the Grocery List. Stored only on this phone.</div>
        <input className="input" type="tel" inputMode="tel" placeholder="(555) 555-5555" value={phone} onChange={(e) => setPhone(e.target.value)} />
        <button className="btn primary" onClick={() => { put({ momPhone: phone.trim() || undefined }); toast('Saved'); }}>Save</button>
      </div>
      <div className="card col">
        <div className="b">USDA branded food search (optional)</div>
        <div className="small muted">Add a free api.data.gov key to also search USDA's branded foods. Generic foods already work offline without it.</div>
        <input className="input" placeholder="api.data.gov key" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" />
        <button className="btn" onClick={() => { put({ usdaApiKey: key.trim() || undefined }); toast('Saved'); }}>Save key</button>
      </div>
      <div className="card col">
        <div className="b">Meal times</div>
        <div className="small muted">Add food picks the meal by the time of day.</div>
        <div className="grid3">
          {(['lunch', 'snack', 'dinner'] as const).map((k) => <label key={k} className="field">{k === 'lunch' ? 'Lunch from' : k === 'snack' ? 'Snack from' : 'Dinner from'}<input className="input" type="time" value={mealTimes(s)[k]} onChange={(e) => e.target.value && put({ mealTimes: { ...mealTimes(s), [k]: e.target.value } })} /></label>)}
        </div>
      </div>
      <div className="card col">
        <div className="b">Receipts</div>
        <label className="row between"><span className="small">Keep receipt photos<br /><span className="muted">Off: only the items are saved, the photo is thrown away after review.</span></span><input type="checkbox" checked={!!s.keepReceiptPhotos} onChange={(e) => put({ keepReceiptPhotos: e.target.checked })} style={{ width: 24, height: 24, flex: 'none' }} /></label>
        <OcrStatus />
      </div>
      <div className="card list">
        <Row label="Water goal (oz)"><NumInput value={s.waterGoal} onChange={(v) => v !== '' && put({ waterGoal: v })} /></Row>
        <Row label="Water goal, practice days"><NumInput value={s.waterGoalPractice} onChange={(v) => v !== '' && put({ waterGoalPractice: v })} /></Row>
      </div>
      <button className="card row between" style={{ width: '100%', textAlign: 'left' }} onClick={() => nav('/food/likes')}><div><div className="b">Likes & dislikes</div><div className="small muted">Foods the suggestions and Coach must follow</div></div><Icon name="right" /></button>
    </div>
  );
}

function OcrStatus() {
  const [ready, setReady] = useState(ocrWarmed());
  const [busy, setBusy] = useState(false);
  return (
    <div className="row between">
      <span className="small">Receipt reader on this phone<br /><span className="muted">{ready ? 'Ready, works in airplane mode.' : 'Downloads once (about 7 MB), then works offline.'}</span></span>
      {!ready && <button className="btn sm" disabled={busy || !navigator.onLine} onClick={async () => { setBusy(true); setReady(await warmOcr()); setBusy(false); }}>{busy ? 'Getting it...' : 'Get it now'}</button>}
    </div>
  );
}

function MedsSettings() {
  const items = useLiveQuery(() => suppItems(), []) ?? [];
  const [name, setName] = useState('');
  const save = (xs: SuppItem[]) => setKV('supps', xs);
  const warn = name ? suppWarning(name) : null;
  return (
    <div>
      <p className="small muted">Your daily checklist in Food &gt; Meals. The app never suggests changing medication - your doctor has the final say.</p>
      {items.map((i, k) => (
        <div key={i.id} className="card col">
          <div className="row between"><input className="input" value={i.name} onChange={(e) => save(items.map((x, j) => (j === k ? { ...x, name: e.target.value } : x)))} />
            <button className="icon-btn plain" onClick={() => save(items.filter((_, j) => j !== k))} aria-label="Remove"><Icon name="trash" size={18} /></button></div>
          <label className="row small"><input type="checkbox" checked={i.on} onChange={(e) => save(items.map((x, j) => (j === k ? { ...x, on: e.target.checked } : x)))} style={{ width: 22, height: 22 }} />Show on my checklist</label>
          {i.kind === 'med' && <label className="field">Dose (optional, only stored here)<input className="input" value={i.dose ?? ''} onChange={(e) => save(items.map((x, j) => (j === k ? { ...x, dose: e.target.value } : x)))} /></label>}
          {i.note && <div className="small muted">{i.note}</div>}
        </div>
      ))}
      <div className="card col">
        <div className="b">Add an item</div>
        <input className="input" placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} />
        {warn && <div className="small" style={{ color: 'var(--fat)' }}>{warn}</div>}
        <button className="btn" disabled={!name || !!(warn && !/creatine/i.test(name))} onClick={() => { save([...items, { id: `s-${Date.now()}`, name, kind: 'supp', when: 'daily', on: true, note: /creatine/i.test(name) ? 'Check with your doctor and parents first.' : undefined }]); setName(''); }}>Add</button>
      </div>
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
      <div className="card list">
        <Row label="Rest timer (seconds)" sub="Default 2:30"><NumInput value={s.restTimerSec} onChange={(v) => v !== '' && put({ restTimerSec: v })} /></Row>
        <Row label="Sound" sub="Short beep when the rest timer ends"><input type="checkbox" checked={s.soundOn !== false} onChange={(e) => put({ soundOn: e.target.checked })} style={{ width: 24, height: 24 }} aria-label="Sound on" /></Row>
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

export function CoachSettings({ s, put }: { s: Settings; put: (p: Partial<Settings>) => void }) {
  const [key, setKey] = useState(s.apiKey ?? '');
  const [show, setShow] = useState(false);
  return (
    <div>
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
      <div className="card col">
        <div className="small">Everything lives on this phone. Export weekly so you never lose your history.</div>
        <div className="tiny muted">Last export: {s.lastExport ? new Date(s.lastExport).toLocaleString() : 'never'}</div>
        <label className="row"><input type="checkbox" checked={photos} onChange={(e) => setPhotos(e.target.checked)} style={{ width: 22, height: 22 }} /><span className="small">Include photos (bigger file)</span></label>
        <button className="btn primary" disabled={busy} onClick={async () => { setBusy(true); try { await exportData(photos); toast('Exported'); } catch (e: any) { if (e?.name !== 'AbortError') toast('Export failed'); } setBusy(false); }}><Icon name="download" size={18} />Export JSON</button>
      </div>
      <div className="card col">
        <div className="small">Import replaces all data on this phone with the file's contents. Your API key stays.</div>
        <input ref={file} type="file" accept="application/json,.json" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; if (!confirm('Replace all data on this phone with this backup?')) return; try { await importData(await f.text()); toast('Imported'); nav('/food'); } catch (err: any) { toast(`Import failed: ${err.message}`); } }} />
        <button className="btn" onClick={() => file.current?.click()}><Icon name="upload" size={18} />Import JSON</button>
      </div>
    </div>
  );
}
