// The rest ring. Lives in the app shell so it still beeps when you switch to Log between sets.
import { useEffect, useState } from 'react';
import { ProgressRing } from './ui';
import { addRest, stopRest, useRest } from '../lib/rest';
import { beep } from '../lib/hooks';
import { fmtClock } from '../lib/cardioBlocks';

export function RestTimer({ show }: { show: boolean }) {
  const rest = useRest();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!rest) return;
    const tick = () => {
      const t = Date.now(); setNow(t);
      if (t < rest.end) return;
      if (t - rest.end < 3000) { beep(3); navigator.vibrate?.([200, 100, 200]); } // ended while the phone slept: stay quiet
      stopRest();
    };
    tick();
    const i = setInterval(tick, 250);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(i); document.removeEventListener('visibilitychange', tick); };
  }, [rest]);
  const on = !!rest && show;
  useEffect(() => { document.documentElement.classList.toggle('resting', on); return () => document.documentElement.classList.remove('resting'); }, [on]);
  if (!rest || !show) return null;
  const left = Math.max(0, Math.ceil((rest.end - now) / 1000));
  return (
    <div className="rest-float" role="timer" aria-label="Rest" data-testid="rest">
      <ProgressRing value={(rest.end - now) / 1000} goal={rest.total} color="var(--water)" size={56} stroke={6}><b className="num rest-num">{fmtClock(left)}</b></ProgressRing>
      <span className="grow b">Rest</span>
      <button className="rest-btn num" onClick={() => addRest(-15)} aria-label="15 seconds less">-15</button>
      <button className="rest-btn num" onClick={() => addRest(15)} aria-label="15 seconds more">+15</button>
      <button className="rest-btn" onClick={stopRest}>Skip</button>
    </div>
  );
}
