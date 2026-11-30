// Undo instead of "Are you sure?": every everyday action runs inside undoable(), which records the inverse
// of each database write it makes (via Dexie hooks). Undo replays those inverses newest-first, so derived
// things (rings, streaks, 5 checkmarks) go back exactly as they were.
import type { Dexie, Table } from 'dexie';
import { isRemote } from './sync/track';

type Op = { table: string; kind: 'delete'; key: any } | { table: string; kind: 'put'; obj: any };
export interface UndoEntry { id: number; label: string; ops: Op[]; at: number }

const SKIP = new Set(['usda', 'tombstones', 'backups']); // bulk reference data, never undone
let recording: Op[] | null = null;
let replaying = false;
const stack: UndoEntry[] = [];
let seq = 0;
let installed: Dexie | null = null;
let lastId = 0;
const listeners = new Set<(e: UndoEntry | null) => void>();
const clone = (o: any) => { try { return structuredClone(o); } catch { return JSON.parse(JSON.stringify(o)); } };

export function installUndo(db: Dexie) {
  if (installed === db) return;
  installed = db;
  for (const t of db.tables as Table<any, any>[]) {
    if (SKIP.has(t.name)) continue;
    const name = t.name;
    t.hook('creating', function (this: any, pk: any, _obj: any, tx: any) {
      if (!recording || replaying || isRemote(tx)) return;
      const rec = recording;
      if (pk !== undefined) rec.push({ table: name, kind: 'delete', key: pk });
      else this.onsuccess = (key: any) => rec.push({ table: name, kind: 'delete', key });
    });
    t.hook('updating', function (_mods: any, _pk: any, obj: any, tx: any) { if (recording && !replaying && !isRemote(tx)) recording.push({ table: name, kind: 'put', obj: clone(obj) }); });
    t.hook('deleting', function (_pk: any, obj: any, tx: any) { if (recording && !replaying && !isRemote(tx)) recording.push({ table: name, kind: 'put', obj: clone(obj) }); });
  }
}

/** Run an action; its writes can be undone with undoLast(). Returns the action's result. */
export async function undoable<T>(label: string, fn: () => Promise<T>): Promise<T> {
  if (recording) return fn(); // nested: belongs to the outer action
  lastId = 0;
  const ops: Op[] = [];
  recording = ops;
  let out: T;
  try { out = await fn(); } finally { recording = null; }
  if (ops.length) {
    const e: UndoEntry = { id: ++seq, label, ops, at: Date.now() };
    stack.push(e); if (stack.length > 30) stack.shift();
    lastId = e.id;
    listeners.forEach((l) => l(e));
  }
  return out;
}

export async function undoEntry(id?: number): Promise<boolean> {
  const i = id == null ? stack.length - 1 : stack.findIndex((e) => e.id === id);
  if (i < 0 || !installed) return false;
  const [e] = stack.splice(i, 1);
  const db = installed;
  const tables = [...new Set(e.ops.map((o) => o.table))].map((n) => db.table(n));
  replaying = true;
  try {
    await db.transaction('rw', tables, async () => {
      for (const op of [...e.ops].reverse()) {
        const t = db.table(op.table);
        if (op.kind === 'delete') await t.delete(op.key); else await t.put(op.obj);
      }
    });
  } finally { replaying = false; }
  listeners.forEach((l) => l(null));
  return true;
}
export const undoLast = () => undoEntry();
/** id of the entry the most recent undoable() created (0 if it wrote nothing) */
export const lastUndoId = () => lastId;
export function undoDepth() { return stack.length; }
export function onUndoable(l: (e: UndoEntry | null) => void) { listeners.add(l); return () => { listeners.delete(l); }; }
/** test helper */
export function _resetUndo() { stack.length = 0; recording = null; replaying = false; }
