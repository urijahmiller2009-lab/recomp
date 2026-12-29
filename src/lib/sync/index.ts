// Live sync: Supabase client + auth, background push/pull, Realtime, and a tiny status store for the UI.
// Never blocks the UI: everything runs in the background and the app keeps working offline.
import { createClient, type SupabaseClient, type Session as AuthSession } from '@supabase/supabase-js';
import { useEffect, useState } from 'react';
import { db } from '../../db';
import { SUPABASE_URL, SUPABASE_KEY } from '../../config/supabase';
import { SyncCore, type Remote } from './core';
import { onLocalChange } from './track';
import { clearWhoopCache } from '../whoop';

export type SyncState = 'signedOut' | 'synced' | 'syncing' | 'offline' | 'error';
export interface SyncStatus { state: SyncState; email?: string; lastSync?: number; error?: string; progress?: { pct: number; label: string };
  /** false until we know whether someone is signed in on this device */
  ready?: boolean }

let status: SyncStatus = { state: 'signedOut' };
const subs = new Set<(s: SyncStatus) => void>();
function set(p: Partial<SyncStatus>) { status = { ...status, ...p }; subs.forEach((f) => f(status)); }
export function useSyncStatus() { const [s, setS] = useState(status); useEffect(() => { subs.add(setS); setS(status); return () => { subs.delete(setS); }; }, []); return s; }
export const getSyncStatus = () => status;

let sb: SupabaseClient | null = null;
export function supabase() {
  sb ??= createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'recomp-auth' } });
  return sb;
}
let session: AuthSession | null = null;

const CHUNK = 400;
function supabaseRemote(): Remote {
  const c = supabase();
  const chk = <T>(r: { data: T; error: any }) => { if (r.error) throw new Error(r.error.message); return r.data; };
  return {
    user: () => session?.user.id ?? null,
    async upsert(table, rows) { for (let i = 0; i < rows.length; i += CHUNK) chk(await c.from(table).upsert(rows.slice(i, i + CHUNK), { onConflict: 'id' })); },
    async softDelete(table, ids, at) { for (let i = 0; i < ids.length; i += 100) chk(await c.from(table).update({ deleted_at: at, modified_at: at }).in('id', ids.slice(i, i + 100))); },
    async since(table, after) {
      const out: any[] = [];
      for (let from = 0; ; from += 1000) {
        const rows = chk(await c.from(table).select('*').gt('updated_at', after).order('updated_at').order('id').range(from, from + 999)) as any[];
        out.push(...rows); if (rows.length < 1000) break;
      }
      return out;
    },
    async byIds(table, col, ids) { const out: any[] = []; for (let i = 0; i < ids.length; i += 100) out.push(...(chk(await c.from(table).select('*').in(col, ids.slice(i, i + 100))) as any[])); return out; },
    async count(table) { const r = await c.from(table).select('id', { count: 'exact', head: true }).is('deleted_at', null); if (r.error) throw new Error(r.error.message); return r.count ?? 0; },
    async uploadPhoto(path, blob) { chk(await c.storage.from('fit-photos').upload(path, blob, { upsert: true, contentType: blob.type || 'image/jpeg' })); },
    async downloadPhoto(path) { const r = await c.storage.from('fit-photos').download(path); return r.error ? null : r.data; },
  };
}
const store = { get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };
let core: SyncCore | null = null;
const getCore = () => (core ??= new SyncCore(db, supabaseRemote(), store));

// ---------------- running ----------------
let busy = false, again = false, pushTimer: any = null, pullTimer: any = null, interval: any = null, channel: any = null;

async function run(kind: 'push' | 'pull' | 'both') {
  if (!session) return;
  if (!navigator.onLine) { set({ state: 'offline' }); return; }
  if (busy) { again = true; return; }
  busy = true; set({ state: 'syncing' });
  try {
    const c = getCore();
    if (!c.firstDone()) {
      const { buildBackup } = await import('../backup');
      const mode = await c.firstSync(() => buildBackup(false), (pct, label) => set({ progress: { pct, label } }));
      set({ progress: undefined });
      if (mode === 'download') location.reload(); // fresh start on the downloaded data
    } else {
      if (kind !== 'pull') await c.push();
      if (kind !== 'push') await c.pull();
      if (kind === 'both') await c.push();
    }
    set({ state: 'synced', lastSync: Date.now(), error: undefined });
    store.set('recomp.lastSync', String(Date.now()));
  } catch (e: any) {
    set({ state: navigator.onLine ? 'error' : 'offline', error: e?.message ?? String(e), progress: undefined });
  } finally {
    busy = false;
    if (again) { again = false; setTimeout(() => run('both'), 300); }
  }
}
export const syncNow = () => run('both');
const schedulePush = () => { clearTimeout(pushTimer); pushTimer = setTimeout(() => run('push'), 2000); };
const schedulePull = (ms = 600) => { clearTimeout(pullTimer); pullTimer = setTimeout(() => run('pull'), ms); };

function startLive() {
  stopLive();
  interval = setInterval(() => { if (document.visibilityState === 'visible') run('pull'); }, 120000);
  channel = supabase().channel('recomp-fit')
    .on('postgres_changes', { event: '*', schema: 'public' }, (p: any) => { if (String(p.table).startsWith('fit_')) schedulePull(); })
    .subscribe();
}
function stopLive() { clearInterval(interval); interval = null; if (channel) { supabase().removeChannel(channel); channel = null; } }

/** Called once on app start. */
export async function initSync() {
  const last = store.get('recomp.lastSync'); if (last) set({ lastSync: +last });
  onLocalChange(() => { if (session) schedulePush(); });
  const c = supabase();
  const { data } = await c.auth.getSession();
  session = data.session;
  c.auth.onAuthStateChange((ev, s) => {
    if (ev === 'SIGNED_OUT') clearWhoopCache();
    const was = session?.user.id; session = s;
    if (!s) { stopLive(); set({ state: 'signedOut', email: undefined }); return; }
    set({ email: s.user.email ?? undefined });
    if (was !== s.user.id) { core = null; startLive(); run('both'); }
  });
  if (session) { set({ state: navigator.onLine ? 'syncing' : 'offline', email: session.user.email ?? undefined }); startLive(); run('both'); }
  set({ ready: true });
  addEventListener('online', () => run('both'));
  addEventListener('offline', () => session && set({ state: 'offline' }));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') run('both'); });
}

export async function signIn(email: string, password: string) {
  const r = await supabase().auth.signInWithPassword({ email: email.trim(), password });
  if (r.error) throw new Error(friendly(r.error.message));
}
export async function signUp(email: string, password: string): Promise<'signedIn' | 'confirm'> {
  const r = await supabase().auth.signUp({ email: email.trim(), password });
  if (r.error) throw new Error(friendly(r.error.message));
  return r.data.session ? 'signedIn' : 'confirm';
}
export async function signOut() { await supabase().auth.signOut(); }
function friendly(m: string) {
  if (/invalid login/i.test(m)) return 'Wrong email or password.';
  if (/email not confirmed/i.test(m)) return 'Confirm your email first (check your inbox), then sign in here.';
  if (/already registered/i.test(m)) return 'That email already has an account. Sign in instead.';
  if (/fetch/i.test(m)) return "Can't reach the server. Check your connection.";
  return m;
}
