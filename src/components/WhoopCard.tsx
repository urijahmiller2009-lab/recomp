// WHOOP card on the Log tab: recovery, sleep, strain, HRV and resting HR. Tap for the 14-day trend.
// Read-only: the whoop_ tables are filled by the server, and this never changes targets or lifts.
import { useEffect, useState } from 'react';
import { Icon } from './Icon';
import { Sheet } from './ui';
import SpotlightCard from './reactbits/SpotlightCard';
import { nav } from '../lib/router';
import { useOnline } from '../lib/hooks';
import { fmtDow, fmtShort } from '../lib/dates';
import { supabase, useSyncStatus } from '../lib/sync';
import { WHOOP_COLS, dayToShow, fmtSleep, readWhoopCache, recoveryColor, trend, writeWhoopCache, type WhoopCache, type WhoopDay } from '../lib/whoop';

/** Saved copy right away, then fresh rows on open, on sign-in, when back online and when the app is reopened. */
function useWhoop(today: string) {
  const signedIn = useSyncStatus().state !== 'signedOut';
  const online = useOnline();
  const [data, setData] = useState<WhoopCache | null>(readWhoopCache);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!signedIn) { setData(readWhoopCache()); return; }
    if (!online) return;
    let on = true;
    const load = async () => {
      // newest 40 rows: enough for 14 days, plus a fallback day if the band was off for a while
      const r = await supabase().from('whoop_daily').select(WHOOP_COLS).order('day', { ascending: false }).order('cycle_id', { ascending: false }).limit(40);
      if (!on) return;
      setFailed(!!r.error);
      if (r.error) return;
      const c = { at: Date.now(), rows: r.data as unknown as WhoopDay[] };
      writeWhoopCache(c); setData(c);
    };
    const visible = () => { if (document.visibilityState === 'visible') load(); };
    load();
    document.addEventListener('visibilitychange', visible);
    return () => { on = false; document.removeEventListener('visibilitychange', visible); };
  }, [signedIn, online, today]);
  return { data, signedIn, stale: !online || failed, failed };
}

const r0 = (n: number | null) => (n == null ? '--' : String(Math.round(n)));
const savedAt = (t: number) => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export function WhoopCard({ today }: { today: string }) {
  const { data, signedIn, stale, failed } = useWhoop(today);
  const [open, setOpen] = useState(false);
  const day = data && dayToShow(data.rows, today);
  if (!day) {
    if (!signedIn) return <button className="slot-h whoop-empty" onClick={() => nav('/settings/account')} data-testid="whoop"><span className="b">WHOOP</span><span className="sub muted grow right">Sign in to see it</span><Icon name="right" size={18} /></button>;
    const why = data ? 'No recovery data yet' : failed ? "Couldn't load" : stale ? "You're offline" : 'Loading...';
    return <div className="slot-h whoop-empty" data-testid="whoop"><span className="b">WHOOP</span><span className="sub muted grow right">{why}</span></div>;
  }
  const isToday = day.day === today;
  const cell = (label: string, v: string) => <div><b>{v}</b><span>{label}</span></div>;
  return (
    <>
      {/* a soft glow in the recovery color follows the cursor, or a finger while it is down */}
      <SpotlightCard className="whoop-card" spotlightColor={recoveryColor(day.recovery_score!)} proximity={0} spotlightSize={220} intensity={0.16}>
      <button className="whoop" onClick={() => setOpen(true)} data-testid="whoop" aria-label="WHOOP, open 14-day trend">
        <div className="row between small muted">
          <span>WHOOP{isToday ? '' : <> · <span className="whoop-old">Latest: {fmtDow(day.day)}, {fmtShort(day.day)}</span></>}</span>
          <span className="row" style={{ gap: 4 }}>{stale && data ? `Saved ${savedAt(data.at)}` : ''}<Icon name="right" size={16} /></span>
        </div>
        <div className="eq num">
          <div><b style={{ color: recoveryColor(day.recovery_score!) }}>{r0(day.recovery_score)}%</b><span>recovery</span></div>
          {cell('sleep', fmtSleep(day.asleep_minutes))}
          {cell(day.in_progress ? 'strain so far' : 'strain', day.strain == null ? '--' : day.strain.toFixed(1))}
          {cell('HRV ms', r0(day.hrv_ms))}
          {cell('resting HR', r0(day.resting_hr))}
        </div>
      </button>
      </SpotlightCard>
      <Sheet open={open} onClose={() => setOpen(false)} title="WHOOP, last 14 days">
        <TrendBars title="Recovery" unit="%" rows={trend(data.rows, today).map((t) => ({ day: t.day, v: t.row?.recovery_score ?? null }))} max={100} color={recoveryColor} fmt={(n) => String(Math.round(n))} />
        <TrendBars title="Strain" unit=" of 21" rows={trend(data.rows, today).map((t) => ({ day: t.day, v: t.row?.strain ?? null }))} max={21} color={() => 'var(--carbs)'} fmt={(n) => n.toFixed(1)} />
      </Sheet>
    </>
  );
}

/** One bar per day with its value on top; a day with no reading shows a dash. */
function TrendBars({ title, unit, rows, max, color, fmt }: { title: string; unit: string; rows: { day: string; v: number | null }[]; max: number; color: (n: number) => string; fmt: (n: number) => string }) {
  const W = 350, H = 150, top = 16, base = H - 32, step = W / rows.length;
  const have = rows.filter((r) => r.v != null).map((r) => r.v!);
  const avg = have.length ? have.reduce((a, b) => a + b, 0) / have.length : null;
  return (
    <div className="card" data-testid={`whoop-${title.toLowerCase()}`}>
      <div className="row between small mb"><span className="b">{title}</span><span className="muted num">{avg == null ? 'No data' : `Average ${fmt(avg)}${unit}`}</span></div>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" style={{ display: 'block' }} role="img" aria-label={`${title}: ${rows.map((r) => `${fmtShort(r.day)} ${r.v == null ? 'no data' : fmt(r.v)}`).join(', ')}`}>
        <line x1={0} x2={W} y1={base} y2={base} stroke="var(--border)" />
        {rows.map((r, i) => {
          const x = i * step + step / 2, h = r.v == null ? 0 : Math.max(2, (Math.min(r.v, max) / max) * (base - top));
          return (
            <g key={r.day} fontSize="10" textAnchor="middle" className="num">
              {r.v != null && <rect x={x - 7} y={base - h} width={14} height={h} rx={3} fill={color(r.v)} />}
              <text x={x} y={base - h - 4} fill={r.v == null ? 'var(--muted)' : 'var(--text)'}>{r.v == null ? '-' : fmt(r.v)}</text>
              <text x={x} y={H - 18} fill="var(--muted)">{fmtDow(r.day)[0]}</text>
              <text x={x} y={H - 5} fill="var(--muted)">{+r.day.slice(8)}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
