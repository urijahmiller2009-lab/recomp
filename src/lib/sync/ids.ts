// Ids for synced rows: random v4 for new rows, and stable name-based ids (SHA-1, v5 layout)
// for things that have a natural key (a date, an exercise slug, a seeded food), so two devices
// always produce the same id for the same thing and never create duplicates.
export function uuid(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  const b = new Uint8Array(16); crypto.getRandomValues(b);
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  return fmt(b);
}
const fmt = (b: Uint8Array) => { const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join(''); return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`; };
const cache = new Map<string, string>();
export async function nameId(name: string): Promise<string> {
  const hit = cache.get(name); if (hit) return hit;
  const d = new Uint8Array(await crypto.subtle.digest('SHA-1', new TextEncoder().encode('recomp:' + name))).slice(0, 16);
  d[6] = (d[6] & 0x0f) | 0x50; d[8] = (d[8] & 0x3f) | 0x80;
  const id = fmt(d); cache.set(name, id); return id;
}
