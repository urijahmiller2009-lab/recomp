// A gray body with the worked muscles lit up. Drag sideways to turn it, tap a muscle if onPick is set.
import { useEffect, useRef, useState } from 'react';
import type { BodyEngine, RGB, View } from '../lib/bodyEngine';
import type { Muscle } from '../types';
import type { Fresh, Levels } from '../lib/muscles';
import { MUSCLE_LABEL } from '../data/exercises';
import { Icon } from './Icon';
import still from '../assets/body/still.png';

export type BodyColors = Partial<Record<Muscle, RGB>>;
const GRAY: RGB = [128, 130, 134], ACCENT: RGB = [40, 190, 255];
export const FRESH_RGB: Record<Fresh['state'], RGB> = { worked: [255, 122, 107], recovering: [255, 206, 112], rested: [70, 205, 225] };
const mix = (a: RGB, b: RGB, t: number): RGB => [0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * t) as RGB;
export const workColors = (l: Levels): BodyColors => Object.fromEntries(Object.entries(l).map(([m, t]) => [m, mix(GRAY, ACCENT, t!)]));
export const freshColors = (f: Record<string, Fresh>): BodyColors => Object.fromEntries(Object.entries(f).map(([m, x]) => [m, FRESH_RGB[x.state]]));

const FULL = { y: 0.87, h: 1.84 };
export const BOTH_SIDES: View[] = [{ az: -8, ...FULL }, { az: 172, ...FULL }];
const SPOT: Record<string, [number, number]> = { // turned to, height
  chest: [-18, 1.2], upperChest: [-18, 1.25], frontDelts: [-32, 1.25], sideDelts: [-62, 1.22], rearDelts: [205, 1.25], biceps: [-22, 1.12], triceps: [215, 1.15], forearms: [-25, 0.98],
  lats: [200, 1.12], upperBack: [186, 1.22], lowerBack: [184, 1.02], abs: [-10, 1.05], obliques: [-38, 1.03], glutes: [205, 0.88], abductors: [-75, 0.85], adductors: [-6, 0.66], quads: [-24, 0.62], hams: [196, 0.62], calves: [200, 0.42],
};
/** Turned and zoomed to a muscle. */
export function viewOf(m: Muscle | undefined, h = 1.15): View { const s = m && SPOT[m]; return s ? { az: s[0], y: s[1], h } : { az: -12, ...FULL }; }

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
/** The engine, once loaded. false = this device or connection can't show it now. */
export function useBody(): BodyEngine | null | false {
  const [e, setE] = useState<BodyEngine | null | false>(null);
  useEffect(() => {
    let on = true;
    const go = () => import('../lib/bodyEngine').then((m) => m.bodyEngine()).then((x) => on && setE(x), () => on && setE(false));
    go(); addEventListener('online', go);
    return () => { on = false; removeEventListener('online', go); };
  }, []);
  return e;
}

interface Props { colors: BodyColors; views: View[]; height: number; label: string; onPick?: (m: Muscle) => void; controls?: boolean; fixed?: boolean; className?: string }
export function MuscleBody({ colors, views, height, label, onPick, controls = false, fixed = false, className = '' }: Props) {
  const engine = useBody();
  const box = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null);
  const [turned, setTurned] = useState(false), [near, setNear] = useState(false);
  const key = JSON.stringify(views);
  // what is drawn now, moving toward what is wanted
  const st = useRef({ views, colors: {} as BodyColors, spin: 0, zoom: 1, raf: 0, first: true });
  const want = useRef({ views, colors, spin: 0, zoom: 1 });
  const size = () => { const r = canvas.current!.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1); return { w: Math.round(canvas.current!.offsetWidth * d), h: Math.round(height * d), d, r }; };
  const shown = () => st.current.views.map((v) => ({ ...v, az: v.az + st.current.spin, h: v.h / st.current.zoom }));
  const paint = () => { if (!engine || !canvas.current) return; const { w, h } = size(); engine.draw(canvas.current, w, h, shown(), st.current.colors); };

  const run = (ms = 420) => {
    const s = st.current; cancelAnimationFrame(s.raf);
    if (!engine) return;
    const a = { views: s.views, colors: s.colors, spin: s.spin, zoom: s.zoom }, b = { ...want.current }, t0 = performance.now(), jump = s.first || fixed || calm();
    s.first = false;
    const step = (now: number) => {
      const k = jump ? 1 : Math.min(1, Math.max(0, (now - t0) / ms)), t = 1 - (1 - k) ** 3, f = (x: number, y: number) => x + (y - x) * t;
      s.views = b.views.map((v, i) => { const o = a.views[i] ?? v; return { az: f(o.az, v.az), y: f(o.y, v.y), h: f(o.h, v.h) }; });
      s.spin = f(a.spin, b.spin); s.zoom = f(a.zoom, b.zoom);
      s.colors = Object.fromEntries([...new Set([...Object.keys(a.colors), ...Object.keys(b.colors)])].map((m) => [m, mix(a.colors[m as Muscle] ?? GRAY, b.colors[m as Muscle] ?? GRAY, t)]));
      paint();
      if (k < 1) s.raf = requestAnimationFrame(step);
    };
    if (jump) step(t0); else s.raf = requestAnimationFrame(step);
  };
  useEffect(() => { want.current = { views, colors, spin: 0, zoom: 1 }; setTurned(false); setNear(false); run(); return () => cancelAnimationFrame(st.current.raf); }, [engine, key]);
  useEffect(() => { want.current.colors = colors; run(); }, [JSON.stringify(colors)]);
  useEffect(() => {
    if (!engine || !box.current) return;
    const again = () => paint(), ro = new ResizeObserver(again); ro.observe(box.current); addEventListener('body-redraw', again);
    return () => { ro.disconnect(); removeEventListener('body-redraw', again); };
  }, [engine, height]);

  const drag = useRef<{ id: number; x: number; y: number; spin: number; moved: boolean } | null>(null);
  const turn = fixed ? {} : {
    onPointerDown: (e: React.PointerEvent) => { if (!e.isPrimary) return; cancelAnimationFrame(st.current.raf); drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, spin: st.current.spin, moved: false }; },
    onPointerMove: (e: React.PointerEvent) => {
      const d = drag.current; if (!d || d.id !== e.pointerId) return;
      const dx = e.clientX - d.x; if (!d.moved && Math.abs(dx) < 6) return;
      if (!d.moved) { d.moved = true; try { canvas.current!.setPointerCapture(e.pointerId); } catch { /* already gone */ } }
      st.current.spin = want.current.spin = d.spin - dx * 0.6;
      cancelAnimationFrame(st.current.raf); st.current.raf = requestAnimationFrame(paint);
    },
    onPointerUp: (e: React.PointerEvent) => {
      const d = drag.current; drag.current = null; if (!d || d.moved || !engine || !onPick || Math.abs(e.clientY - d.y) > 8) return;
      const { w, h, d: dpr, r } = size(), m = engine.pick(w, h, shown(), (e.clientX - r.left) * dpr, (e.clientY - r.top) * dpr); if (m) onPick(m);
    },
    onPointerCancel: () => { drag.current = null; },
    // a sideways drag turns the body, not the day
    onTouchStart: (e: React.TouchEvent) => e.stopPropagation(),
  };
  return (
    <div ref={box} className={`body3d ${className}`} style={{ height }} data-ready={engine ? 'yes' : engine === false ? 'no' : 'loading'}>
      {!engine && <img src={still} alt="" draggable={false} />}
      <canvas ref={canvas} role="img" aria-label={label} style={{ height, cursor: fixed ? undefined : 'grab', visibility: engine ? 'visible' : 'hidden' }} {...turn} />
      {engine === false && !fixed && <span className="body3d-note small muted">The 3D body can't load right now.</span>}
      {controls && engine && <div className="body3d-btns">
        <button className="icon-btn" aria-label={turned ? 'Turn back' : 'See the other side'} onClick={() => { want.current.spin = Math.round(st.current.spin / 180) * 180 + 180; setTurned(!turned); run(600); }}><Icon name="swap" size={20} /></button>
        <button className="icon-btn" aria-label={near ? 'Zoom out' : 'Zoom in'} onClick={() => { want.current.zoom = near ? 1 : 1.28; want.current.spin = st.current.spin; setNear(!near); run(); }}><Icon name={near ? 'minus' : 'plus'} size={20} /></button>
      </div>}
    </div>
  );
}

/** The same muscles as words. Tapping one opens it, so nothing depends on seeing or hitting the 3D body. */
export function MuscleChips({ list, soft, onPick }: { list: Muscle[]; soft?: boolean; onPick?: (m: Muscle) => void }) {
  return <>{list.map((m) => onPick ? <button key={m} className={`chip ${soft ? 'help' : 'on'}`} onClick={() => onPick(m)}>{MUSCLE_LABEL[m]}</button> : <span key={m} className={`chip ${soft ? 'help' : 'on'}`}>{MUSCLE_LABEL[m]}</span>)}</>;
}
