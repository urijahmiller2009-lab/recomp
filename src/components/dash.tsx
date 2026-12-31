// Drawings used by the dashboard cards. Plain SVG, no data of their own.
import { fmtShort } from '../lib/dates';

/** Rounded bars across the card; the bright one is today. `null` = no reading. Captions are spread evenly underneath. */
export function BarRow({ rows, max, height, color, on, caps, label }: { rows: { key: string; v: number | null }[]; max: number; height: number; color: string; on: (i: number) => boolean; caps: string[]; label: string }) {
  const each = caps.length === rows.length;
  return (
    <div className="barrow" role="img" aria-label={label}>
      <div className="bars" style={{ height }}>{rows.map((r, i) => <i key={r.key} style={r.v ? { height: `${Math.max(5, Math.min(100, (r.v / max) * 100))}%`, background: color, opacity: on(i) ? 1 : 0.55 } : { height: 3 }} />)}</div>
      <div className={`caps num ${each ? 'each' : ''}`}>{caps.map((c, i) => <span key={i}>{c}</span>)}</div>
    </div>
  );
}

/** A line over time with your normal range shaded. Days with no reading leave a gap. */
export function BandChart({ rows, band, label }: { rows: { day: string; v: number | null }[]; band: { lo: number; hi: number } | null; label: string }) {
  const have = rows.filter((r) => r.v != null).map((r) => r.v!);
  if (!have.length) return <div className="small muted center" style={{ padding: '40px 0' }}>No readings yet.</div>;
  const W = 340, H = 170, L = 30, B = H - 22;
  let lo = Math.min(...have, band?.lo ?? Infinity), hi = Math.max(...have, band?.hi ?? -Infinity);
  const pad = Math.max(1, (hi - lo) * 0.12); lo -= pad; hi += pad;
  const X = (i: number) => L + (i / Math.max(1, rows.length - 1)) * (W - L - 8), Y = (v: number) => 8 + (1 - (v - lo) / (hi - lo)) * (B - 8);
  let d = '', pen = false;
  rows.forEach((r, i) => { if (r.v == null) { pen = false; return; } d += `${pen ? 'L' : 'M'}${X(i).toFixed(1)},${Y(r.v).toFixed(1)}`; pen = true; });
  const last = rows.findLastIndex((r) => r.v != null);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} fontSize="11" className="num">
      {band && <rect x={L} width={W - L - 8} y={Y(band.hi)} height={Math.max(1, Y(band.lo) - Y(band.hi))} rx={3} fill="rgba(107,147,255,0.2)" />}
      {[lo + pad, (lo + hi) / 2, hi - pad].map((t, i) => <g key={i}><line x1={L} x2={W - 8} y1={Y(t)} y2={Y(t)} stroke="rgba(255,255,255,0.12)" /><text x={L - 5} y={Y(t) + 4} textAnchor="end" fill="var(--muted)">{Math.round(t)}</text></g>)}
      <path d={d} fill="none" stroke="#A9C0FF" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" />
      {rows.map((r, i) => r.v != null && rows[i - 1]?.v == null && rows[i + 1]?.v == null && <circle key={i} cx={X(i)} cy={Y(r.v)} r="1.8" fill="#A9C0FF" />)}
      <circle cx={X(last)} cy={Y(rows[last].v!)} r="4" fill="#14171A" stroke="#fff" strokeWidth="2" />
      {[0, Math.floor((rows.length - 1) / 2), rows.length - 1].map((i, k) => <text key={k} x={X(i)} y={H - 4} textAnchor={k === 0 ? 'start' : k === 1 ? 'middle' : 'end'} fill="var(--muted)">{fmtShort(rows[i].day)}</text>)}
    </svg>
  );
}

/** Upright bars with a caption under each. `null` = no reading. */
export function Bars({ rows, max, label, height = 130, bright = () => true }: { rows: { key: string; cap: string; v: number | null }[]; max: number; label: string; height?: number; bright?: (i: number) => boolean }) {
  const W = 320, step = W / rows.length, w = Math.min(20, step * 0.66), B = height - 18;
  return (
    <svg viewBox={`0 0 ${W} ${height}`} role="img" aria-label={label} fontSize="11.5" textAnchor="middle" style={{ display: 'block', width: '100%' }}>
      {rows.map((r, i) => { const h = r.v ? Math.max(3, (Math.min(r.v, max) / max) * (B - 4)) : 2, x = i * step + step / 2; return (
        <g key={r.key}><rect x={x - w / 2} y={B - h} width={w} height={h} rx={Math.min(4, h / 2)} fill="currentColor" opacity={r.v ? (bright(i) ? 0.92 : 0.45) : 0.25} />
          {r.cap && <text x={x} y={height - 4} fill="var(--muted)">{r.cap}</text>}</g>); })}
    </svg>
  );
}

/** A tumbler that fills. */
export function Tumbler({ share }: { share: number }) {
  const s = Math.max(0, Math.min(1, share));
  return (
    <svg className="vessel" viewBox="0 0 120 132" aria-hidden="true">
      <defs>
        <clipPath id="tumbler"><path d="M27 12H93L86 118Q85 124 79 124H41Q35 124 34 118Z" /></clipPath>
        <linearGradient id="tumbler-w" x2="0" y2="1"><stop stopColor="#8FE9FF" /><stop offset="1" stopColor="#1E8FD8" /></linearGradient>
      </defs>
      <g clipPath="url(#tumbler)">
        <rect width="120" height="132" fill="rgba(200,240,255,0.12)" />
        <g className="fill" style={{ transform: `translateY(${112 * (1 - s)}px)` }}><rect y="14" width="120" height="124" fill="url(#tumbler-w)" /><ellipse cx="60" cy="14" rx="34" ry="4.5" fill="#D6F8FF" opacity={s ? 0.9 : 0} /></g>
      </g>
      <path d="M24 8H96L88.5 119Q87.5 127 79.5 127H40.5Q32.5 127 31.5 119Z" fill="none" stroke="rgba(225,247,255,0.75)" strokeWidth="2.2" strokeLinejoin="round" />
      <path d="M35 22L40 108" stroke="#fff" strokeWidth="4" strokeLinecap="round" opacity="0.28" />
    </svg>
  );
}

/** A shaker bottle that fills, marked in grams. */
export function Shaker({ grams, goal }: { grams: number; goal: number }) {
  const s = goal > 0 ? Math.max(0, Math.min(1, grams / goal)) : 0;
  return (
    <svg className="vessel" viewBox="0 0 120 132" aria-hidden="true">
      <defs>
        <clipPath id="shaker"><path d="M33 36H87L83 120Q82 126 76 126H44Q38 126 37 120Z" /></clipPath>
        <linearGradient id="shaker-l" x2="1"><stop stopColor="#1F6FD6" /><stop offset=".5" stopColor="#4C9BFF" /><stop offset="1" stopColor="#1B5BB8" /></linearGradient>
        <linearGradient id="shaker-p" x2="0" y2="1"><stop stopColor="#FFFFFF" /><stop offset="1" stopColor="#C9DDF6" /></linearGradient>
      </defs>
      <g clipPath="url(#shaker)">
        <rect width="120" height="132" fill="rgba(200,225,255,0.16)" />
        <g className="fill" style={{ transform: `translateY(${90 * (1 - s)}px)` }}><rect y="36" width="120" height="100" fill="url(#shaker-p)" /></g>
      </g>
      <path d="M33 36L37 120Q38 126 44 126H76Q82 126 83 120L87 36" fill="none" stroke="rgba(225,240,255,0.6)" strokeWidth="2" />
      {[0.25, 0.5, 0.75].map((k) => <g key={k} stroke="#7FA6D6" strokeWidth="1.6"><line x1="68" x2="80" y1={126 - 90 * k} y2={126 - 90 * k} /></g>)}
      <rect x="28" y="22" width="64" height="15" rx="4" fill="url(#shaker-l)" /><rect x="35" y="12" width="50" height="12" rx="4" fill="url(#shaker-l)" /><rect x="42" y="4" width="22" height="9" rx="3.5" fill="#EAF3FF" />
    </svg>
  );
}

/** Capsule, tablet or softgel, picked by position so neighbors differ. */
export function Pill({ i }: { i: number }) {
  const k = i % 3;
  return (
    <svg width="46" height="40" viewBox="0 0 46 40" aria-hidden="true">
      {k === 0 && <g transform="rotate(38 23 20)"><path d="M13 12H23V28H13A8 8 0 0 1 13 12Z" fill="#1C5FA8" /><path d="M23 12H33A8 8 0 0 1 33 28H23Z" fill="#F4FAFF" /><path d="M12 15.5H33" stroke="#fff" strokeWidth="2" opacity=".5" strokeLinecap="round" /></g>}
      {k === 1 && <g><circle cx="23" cy="20" r="14" fill="#EEF3F7" /><circle cx="23" cy="20" r="14" fill="none" stroke="#AFC2CF" strokeWidth="1.5" /><path d="M14 27L32 13" stroke="#AFC2CF" strokeWidth="2" /></g>}
      {k === 2 && <g transform="rotate(-28 23 20)"><rect x="7" y="11" width="32" height="18" rx="9" fill="#12B5BF" /><path d="M14 15.5H29" stroke="#fff" strokeWidth="3" opacity=".6" strokeLinecap="round" /></g>}
    </svg>
  );
}
