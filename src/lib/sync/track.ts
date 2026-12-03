// Local change tracking. Every synced row carries uid (stored tables), mAt (edit time on this device),
// dirty (1 = not uploaded yet). Deletes leave a tombstone so they sync too.
// Writes that come FROM the server run in a transaction marked remote, so they don't bounce back.
import type { Dexie, Table, Transaction } from 'dexie';
import { uuid } from './ids';

/** Tables whose rows carry their own random uid. */
export const STORED = ['foods', 'diary', 'sessions', 'ratings', 'savedMeals', 'groceryItems', 'waterLog', 'events', 'resolutions', 'prs', 'templates', 'macroChanges', 'photos', 'coach'] as const;
/** Tables whose id comes from a natural key (date, slug, name...). */
export const NATURAL = ['settings', 'kv', 'dayChecks', 'checkins', 'weighIns', 'measurements', 'overrides', 'targets', 'maxes', 'maxHistory', 'suppLog', 'recipePlans', 'recipes', 'customExercises', 'pantry', 'groceryChecks', 'savedDishes'] as const;
export const SYNCED: string[] = [...STORED, ...NATURAL];
/** kv keys that stay on this device. */
export const DEVICE_KV = new Set(['seedVersion', 'sleepAsked']);

export function markRemote(tx: any) { if (tx) tx.__remote = true; }
export function isRemote(tx: any): boolean { for (let t = tx; t; t = t.parent) if (t.__remote) return true; return false; }

let onChange: () => void = () => {};
export function onLocalChange(f: () => void) { onChange = f; }

export function installTracking(db: Dexie) {
  for (const name of SYNCED) {
    const t = db.table(name) as Table<any, any>;
    const stored = (STORED as readonly string[]).includes(name);
    t.hook('creating', function (_pk: any, obj: any, tx: Transaction) {
      if (isRemote(tx)) return;
      if (name === 'kv' && DEVICE_KV.has(obj.key)) return;
      if (stored && !obj.uid) obj.uid = uuid();
      obj.mAt = Date.now(); obj.dirty = 1;
      tx.on('complete', () => onChange());
    });
    t.hook('updating', function (mods: any, _pk: any, obj: any, tx: Transaction) {
      if (isRemote(tx)) return;
      if (name === 'kv' && DEVICE_KV.has(obj.key)) return;
      const keys = Object.keys(mods);
      if (keys.length && keys.every((k) => k === 'dirty' || k.startsWith('_'))) return;
      tx.on('complete', () => onChange());
      return { mAt: Date.now(), dirty: 1, ...(stored && !obj.uid ? { uid: uuid() } : {}) };
    });
    t.hook('deleting', function (_pk: any, obj: any, tx: Transaction) {
      if (isRemote(tx) || !obj) return;
      if (name === 'kv' && DEVICE_KV.has(obj.key)) return;
      const row = structuredCloneSafe(obj);
      tx.on('complete', () => { db.table('tombstones').add({ table: name, row, at: Date.now() }).then(() => onChange()); });
    });
  }
}
function structuredCloneSafe(o: any) { try { const { blob, ...rest } = o; return structuredClone(rest); } catch { return JSON.parse(JSON.stringify(o)); } }
