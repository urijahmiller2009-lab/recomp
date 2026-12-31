// The floating bar at the bottom: Settings, then the four tabs. Icons only; the names are there for screen readers and on hover.
import { nav } from '../lib/router';
import { Icon } from './Icon';

export function Dock({ tabs, active }: { tabs: { id: string; label: string; icon: string }[]; active: string }) {
  return (
    <nav className="tabbar" aria-label="Main">
      <button className="dock-set" aria-label="Settings" title="Settings" aria-current={active === 'settings' ? 'page' : undefined} onClick={() => nav('/settings')}><Icon name="settings" size={20} /></button>
      {tabs.map((t) => <button key={t.id} className="tab" title={t.label} aria-current={t.id === active ? 'page' : undefined} onClick={() => nav('/' + t.id)}><Icon name={t.icon} size={22} /><span className="sr">{t.label}</span></button>)}
    </nav>
  );
}
