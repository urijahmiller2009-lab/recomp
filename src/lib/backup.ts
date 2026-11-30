import { db } from '../db';
import { today } from './dates';

const TABLES = ['settings', 'kv', 'events', 'overrides', 'sessions', 'resolutions', 'targets', 'maxHistory', 'maxes', 'prs', 'templates', 'customExercises', 'foods', 'diary', 'ratings', 'savedMeals', 'plans', 'swaps', 'pantry', 'groceryChecks', 'weighIns', 'measurements', 'checkins', 'macroChanges', 'water', 'coach', 'recipes', 'waterLog', 'suppLog', 'dayChecks', 'groceryItems', 'recipePlans'] as const;

async function b64(blob: Blob) { const buf = new Uint8Array(await blob.arrayBuffer()); let s = ''; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000)); return btoa(s); }

/** The whole backup as JSON (also used for the automatic backup before the first upload). */
export async function buildBackup(includePhotos: boolean): Promise<string> {
  const out: Record<string, any> = { app: 'recomp', version: 1, exported: new Date().toISOString() };
  for (const t of TABLES) out[t] = await (db as any)[t].toArray();
  out.settings = out.settings.map((s: any) => ({ ...s, apiKey: undefined }));
  if (includePhotos) out.photos = await Promise.all((await db.photos.toArray()).map(async (p) => ({ ...p, blob: undefined, type: p.blob.type, data: await b64(p.blob) })));
  return JSON.stringify(out);
}

export async function exportData(includePhotos: boolean) {
  const json = await buildBackup(includePhotos);
  const name = `recomp-backup-${today()}.json`;
  const file = new File([json], name, { type: 'application/json' });
  const s = await db.settings.get('main');
  if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: 'Recomp backup' });
  else { const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); }
  if (s) await db.settings.put({ ...s, lastExport: Date.now() });
}

export async function importData(text: string) {
  const data = JSON.parse(text);
  if (data.app !== 'recomp') throw new Error('Not a Recomp backup file');
  const keep = await db.settings.get('main');
  await db.transaction('rw', [...TABLES.map((t) => (db as any)[t]), db.photos], async () => {
    for (const t of TABLES) if (Array.isArray(data[t])) { await (db as any)[t].clear(); await (db as any)[t].bulkPut(data[t]); }
    if (Array.isArray(data.photos)) {
      await db.photos.clear();
      for (const p of data.photos) { const bin = atob(p.data); const arr = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i); await db.photos.put({ id: p.id, date: p.date, pose: p.pose, blob: new Blob([arr], { type: p.type || 'image/jpeg' }) }); }
    }
  });
  const s = await db.settings.get('main');
  if (s && keep?.apiKey) await db.settings.put({ ...s, apiKey: keep.apiKey });
}
