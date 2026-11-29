import { useRoute, nav } from './lib/router';
import { Icon } from './components/Icon';
import { UpdateBanner } from './components/UpdateBanner';
import { useToast } from './lib/hooks';
import { RatingHost } from './components/RateMeal';
import { TodayScreen } from './screens/Today';
import { FoodRouter } from './screens/Food';
import { LiftRouter } from './screens/Lift';
import { GoalRouter } from './screens/Goal';
import { CoachScreen } from './screens/Coach';
import { SettingsScreen } from './screens/Settings';

const TABS = [
  { id: 'today', label: 'Today', icon: 'today' },
  { id: 'food', label: 'Food', icon: 'food' },
  { id: 'lift', label: 'Lift', icon: 'lift' },
  { id: 'goal', label: 'Goal', icon: 'goal' },
  { id: 'coach', label: 'Coach', icon: 'coach' },
];

export function App() {
  const route = useRoute();
  const msg = useToast();
  const top = route.parts[0] ?? 'today';
  let screen;
  switch (top) {
    case 'food': screen = <FoodRouter route={route} />; break;
    case 'lift': screen = <LiftRouter route={route} />; break;
    case 'goal': screen = <GoalRouter route={route} />; break;
    case 'coach': screen = <CoachScreen route={route} />; break;
    case 'settings': screen = <SettingsScreen route={route} />; break;
    default: screen = <TodayScreen />;
  }
  return (
    <>
      <UpdateBanner />
      <main className="app">{screen}</main>
      <nav className="tabbar">
        <div className="tabbar-inner">
          {TABS.map((t) => (
            <button key={t.id} className={`tab ${top === t.id || (top === 'settings' && t.id === 'today') ? 'on' : ''}`} onClick={() => nav('/' + t.id)}>
              <Icon name={t.icon} size={24} />{t.label}
            </button>
          ))}
        </div>
      </nav>
      <RatingHost />
      {msg && <div className="toast">{msg}</div>}
    </>
  );
}
