// Swipe a row left for Edit and Delete. Tapping the row still opens it, which is the way in for a mouse or keyboard.
import { useRef, useState, type ReactNode } from 'react';
import { Icon } from './Icon';

const OPEN = 144; // two 72 px buttons

export function SwipeRow({ children, onOpen, onDelete, label }: { children: ReactNode; onOpen: () => void; onDelete: () => void; label: string }) {
  const [x, setX] = useState(0);
  const [drag, setDrag] = useState(false);
  const t = useRef<{ x: number; y: number; from: number; mode: '' | 'swipe' | 'scroll' } | null>(null);
  const shut = () => setX(0);
  return (
    // data-swiped stops the day-change swipe on the same touch (components/nav.tsx)
    <div className="swipe-row" data-swiped={x !== 0 || drag || undefined}
      onTouchStart={(e) => { const p = e.touches[0]; t.current = { x: p.clientX, y: p.clientY, from: x, mode: '' }; }}
      onTouchMove={(e) => {
        const s = t.current; if (!s || s.mode === 'scroll') return;
        const p = e.touches[0], dx = p.clientX - s.x, dy = p.clientY - s.y;
        if (!s.mode) { if (Math.hypot(dx, dy) < 8) return; s.mode = Math.abs(dx) > Math.abs(dy) * 1.2 && (dx < 0 || s.from < 0) ? 'swipe' : 'scroll'; if (s.mode === 'scroll') return; setDrag(true); }
        setX(Math.max(-OPEN - 24, Math.min(0, s.from + dx)));
      }}
      onTouchEnd={() => { const s = t.current; t.current = null; if (s?.mode !== 'swipe') return; setX(x < (s.from < 0 ? -OPEN * 0.7 : -OPEN * 0.35) ? -OPEN : 0); setTimeout(() => setDrag(false)); }}
      onTouchCancel={() => { t.current = null; setDrag(false); shut(); }}>
      <div className="swipe-acts" {...(x === 0 ? { inert: '' } as object : {})}>
        <button onClick={() => { shut(); onOpen(); }} aria-label={`Edit ${label}`}><Icon name="edit" size={20} />Edit</button>
        <button className="del" onClick={() => { shut(); onDelete(); }} aria-label={`Delete ${label}`}><Icon name="trash" size={20} />Delete</button>
      </div>
      <button className="row-item" style={{ transform: x ? `translateX(${x}px)` : undefined, transition: drag ? 'none' : undefined }} onClick={() => { if (drag) return; if (x) shut(); else onOpen(); }}>{children}</button>
    </div>
  );
}
