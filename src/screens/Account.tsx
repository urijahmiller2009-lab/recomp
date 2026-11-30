// Settings > Account: email + password sign-in (no magic links), sync status, Sync now, sign out.
import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import type { Settings } from '../types';
import { Icon } from '../components/Icon';
import { Bar } from '../components/ui';
import { nav } from '../lib/router';
import { useSyncStatus, signIn, signUp, signOut, syncNow, type SyncStatus } from '../lib/sync';

const ago = (t?: number) => { if (!t) return 'never'; const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(t).toLocaleDateString(); };

export function AccountSettings({ s, put }: { s: Settings; put: (p: Partial<Settings>) => void }) {
  const st = useSyncStatus();
  const backups = useLiveQuery(() => db.backups.orderBy('id').reverse().toArray(), []) ?? [];
  if (st.state === 'signedOut') return <SignIn />;
  return (
    <div>
      <div className="card col">
        <div className="small muted">Signed in as</div>
        <div className="b" style={{ fontSize: 18 }} data-testid="account-email">{st.email}</div>
        <StatusLine st={st} />
        {st.progress && <><div className="small">{st.progress.label}</div><Bar value={st.progress.pct} goal={100} color="var(--good)" /></>}
        <button className="btn primary" onClick={() => syncNow()} disabled={st.state === 'syncing'}><Icon name="swap" size={18} />Sync now</button>
      </div>
      <label className="card row between"><span className="small">Sync progress photos<br /><span className="muted">Off: photos stay only on this device. On: stored in your private photo folder.</span></span>
        <input type="checkbox" checked={!!s.syncPhotos} onChange={(e) => put({ syncPhotos: e.target.checked })} style={{ width: 24, height: 24, flex: 'none' }} aria-label="Sync progress photos" /></label>
      {backups.length > 0 && (
        <div className="card">
          <div className="b mb">Backups kept on this device</div>
          {backups.map((b) => <div key={b.id} className="li"><div className="grow"><div className="small">{b.reason}</div><div className="tiny muted">{new Date(b.at).toLocaleString()}</div></div>
            <button className="btn sm" onClick={() => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([b.json], { type: 'application/json' })); a.download = `recomp-backup-${new Date(b.at).toISOString().slice(0, 10)}.json`; a.click(); }}><Icon name="download" size={16} />Save</button></div>)}
        </div>
      )}
      <div className="card small muted">Your phone and computer stay in sync through your own Supabase account. Everything still works with no signal; changes upload when you're back online. Your Anthropic API key never leaves this device.</div>
      <button className="btn ghost danger block" onClick={() => signOut()}>Sign out</button>
    </div>
  );
}

export function StatusLine({ st }: { st: SyncStatus }) {
  const map = { synced: ['check', 'var(--good)', `Synced ${ago(st.lastSync)}`], syncing: ['swap', 'var(--warn)', 'Syncing...'], offline: ['cloudOff', 'var(--muted)', `Offline - changes are saved and will sync. Last synced ${ago(st.lastSync)}`], error: ['alert', 'var(--bad)', `Sync problem: ${st.error ?? 'unknown'}`], signedOut: ['cloud', 'var(--muted)', 'Not signed in'] } as const;
  const [icon, color, text] = map[st.state];
  return <div className="row small" style={{ color }} data-testid="sync-line"><Icon name={icon} size={18} />{text}{st.state === 'error' && <button className="btn sm" onClick={() => syncNow()}>Try again</button>}</div>;
}

function SignIn() {
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(''); setNote(''); setBusy(true);
    try {
      if (mode === 'in') await signIn(email, pw);
      else if ((await signUp(email, pw)) === 'confirm') { setNote('Account created. Open the confirmation email, tap the link, then come back here and sign in.'); setMode('in'); }
    } catch (x: any) { setErr(x.message); } finally { setBusy(false); }
  };
  return (
    <form className="card col" onSubmit={submit} data-testid="sign-in">
      <h2>{mode === 'in' ? 'Sign in to sync' : 'Create your account'}</h2>
      <div className="small muted">Sign in once on each device (your phone and your computer) to keep them in sync. The app works fully without signing in.</div>
      <label className="field">Email<input className="input" type="email" autoComplete="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
      <label className="field">Password<input className="input" type="password" autoComplete={mode === 'in' ? 'current-password' : 'new-password'} minLength={8} value={pw} onChange={(e) => setPw(e.target.value)} required /></label>
      {err && <div className="small" style={{ color: 'var(--bad)' }}>{err}</div>}
      {note && <div className="small" style={{ color: 'var(--good)' }}>{note}</div>}
      <button className="btn primary" type="submit" disabled={busy || !email || pw.length < 8}>{busy ? 'One moment...' : mode === 'in' ? 'Sign in' : 'Create account'}</button>
      <button className="btn ghost" type="button" onClick={() => { setMode(mode === 'in' ? 'up' : 'in'); setErr(''); }}>{mode === 'in' ? 'New here? Create an account' : 'Have an account? Sign in'}</button>
    </form>
  );
}

/** Tiny status icon for the header (synced / syncing / offline / error). */
export function SyncBadge() {
  const st = useSyncStatus();
  if (st.state === 'signedOut') return null;
  const icon = { synced: 'check', syncing: 'swap', offline: 'cloudOff', error: 'alert' }[st.state];
  const color = { synced: 'var(--good)', syncing: 'var(--warn)', offline: 'var(--muted)', error: 'var(--bad)' }[st.state];
  return <button className="icon-btn plain" onClick={() => nav('/settings/account')} aria-label={`Sync: ${st.state}`} data-testid="sync-badge" data-state={st.state} style={{ color }}><Icon name={icon} size={20} className={st.state === 'syncing' ? 'spin' : undefined} /></button>;
}

/** Shown on Food and Lift while signed out. */
export function SignInBanner() {
  const st = useSyncStatus();
  const [hide, setHide] = useState(() => { try { return localStorage.getItem('recomp.hideSyncBanner') === '1'; } catch { return false; } });
  if (st.state !== 'signedOut' || hide) return null;
  return (
    <div className="card row small" style={{ padding: '10px 12px' }}>
      <Icon name="cloud" size={20} />
      <button className="grow" style={{ background: 'none', border: 0, color: 'var(--text)', textAlign: 'left', padding: 0 }} onClick={() => nav('/settings/account')}>Sign in to sync with your computer.</button>
      <button className="icon-btn plain" aria-label="Hide" onClick={() => { setHide(true); try { localStorage.setItem('recomp.hideSyncBanner', '1'); } catch { /* ignore */ } }}><Icon name="x" size={16} /></button>
    </div>
  );
}
