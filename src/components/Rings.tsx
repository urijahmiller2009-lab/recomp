// Today at a glance: one big calorie ring and three macro rings. Tap to flip between "left" and "done".
import { useState } from 'react';
import Counter from './reactbits/Counter';
import { Icon } from './Icon';
import { ProgressRing } from './ui';
import { MODE_LABEL } from '../config/plan';
import type { ISODate, Macros } from '../types';
import { effectiveMode, type PlanState } from '../lib/calorieGoal';

const KEY = 'recomp.rings';
type View = 'left' | 'done';
const readView = (): View => { try { return localStorage.getItem(KEY) === 'done' ? 'done' : 'left'; } catch { return 'left'; } };
const PLAIN = { useGrouping: false };
const Num = ({ n, unit = '', plus }: { n: number; unit?: string; plus?: boolean }) => <>{plus && '+'}<Counter value={n} suffix={unit} format={PLAIN} fontSize="inherit" intro={false} motionBlur={false} duration={0.5} stagger={0.02} /></>;

export function Rings({ eaten, target, plan, date, today, onWhy }: { eaten: Macros; target: Macros; plan: PlanState; date: ISODate; today: ISODate; onWhy: () => void }) {
  const [view, setView] = useState<View>(readView);
  const flip = () => { const v = view === 'left' ? 'done' : 'left'; setView(v); try { localStorage.setItem(KEY, v); } catch { /* private mode */ } };
  const cell = (k: keyof Macros) => {
    const left = Math.round(target[k] - eaten[k]), over = left < 0;
    return { over, n: over ? -left : view === 'left' ? left : Math.round(eaten[k]), word: over ? 'over' : view };
  };
  const cal = cell('kcal');
  const macro = (k: 'p' | 'c' | 'f', label: string, color: string) => {
    const m = cell(k);
    return (
      <div className="ring-macro">
        <ProgressRing value={eaten[k]} goal={target[k]} color={color} size={44} stroke={6} />
        <div><b className={`num ${m.over ? 'over' : ''}`}><Num n={m.n} unit="g" plus={m.over} /></b><span className="lbl">{label} {m.word}</span></div>
      </div>
    );
  };
  return (
    <section className="rings" data-testid="remaining" data-view={view}>
      <button className="rings-tap" onClick={flip} aria-label={`Showing what is ${view}. Tap to show what is ${view === 'left' ? 'done' : 'left'}.`}>
        <ProgressRing value={eaten.kcal} goal={target.kcal} color="var(--good)" size={152} stroke={14}>
          <div className="ring-mid num"><b className={cal.over ? 'over' : ''}><Num n={cal.n} plus={cal.over} /></b><span>cal {cal.word}</span></div>
        </ProgressRing>
        <div className="ring-macros">{macro('p', 'protein', 'var(--protein)')}{macro('c', 'carbs', 'var(--carbs)')}{macro('f', 'fat', 'var(--fat)')}</div>
      </button>
      {date === today
        ? <button className="rings-mode" onClick={onWhy} data-testid="goal-mode"><span className="num">{plan.manual != null ? 'Your number' : MODE_LABEL[effectiveMode(plan)]} · {target.kcal.toLocaleString('en-US')} today</span><span className="sub">Why this goal?<Icon name="right" size={16} /></span></button>
        : <div className="rings-mode"><span className="num">Goal {target.kcal.toLocaleString('en-US')}</span></div>}
    </section>
  );
}
