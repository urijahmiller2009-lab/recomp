// Local stand-in for Supabase (auth + the PostgREST calls Recomp uses), for end-to-end sync tests.
// Same rules as the real project: rows are per user, updated_at is set by the server, and an upsert
// with an older modified_at than the stored row is ignored (fit_last_write_wins).
import http from 'node:http';
import { randomUUID } from 'node:crypto';
const PORT = +(process.argv[2] ?? 54399);
const users = new Map(); // email -> { id, password }
const tables = new Map(); // table -> Map(id -> row)
let clock = Date.now();
const tick = () => new Date(++clock).toISOString();
const T = (n) => tables.get(n) ?? tables.set(n, new Map()).get(n);
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (u) => `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: u.id, email: u.email, role: 'authenticated', aud: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600 })}.sig`;
const userOf = (req) => { const t = (req.headers.authorization ?? '').replace('Bearer ', ''); try { const p = JSON.parse(Buffer.from(t.split('.')[1], 'base64url').toString()); return p.sub; } catch { return null; } };
const sessionFor = (u) => ({ access_token: jwt(u), token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: 'r-' + u.id,
  user: { id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email, email_confirmed_at: new Date().toISOString(), app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() } });
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': 'content-range' };
const send = (res, code, body, extra = {}) => { res.writeHead(code, { 'content-type': 'application/json', ...cors, ...extra }); res.end(body === undefined ? '' : JSON.stringify(body)); };
const parseVal = (v) => (v === 'null' ? null : v.replace(/^"|"$/g, ''));
function filters(q) {
  const fs = [];
  for (const [k, raw] of q) {
    if (['select', 'order', 'offset', 'limit', 'on_conflict', 'columns'].includes(k)) continue;
    const m = raw.match(/^(eq|gt|gte|lt|is|in)\.(.*)$/); if (!m) continue;
    const [, op, v] = m;
    if (op === 'in') { const vals = v.replace(/^\(|\)$/g, '').split(',').map(parseVal); fs.push((r) => vals.includes(r[k])); }
    else if (op === 'is') fs.push((r) => (r[k] ?? null) === null);
    else if (op === 'eq') fs.push((r) => String(r[k]) === parseVal(v));
    else if (op === 'gt') fs.push((r) => r[k] > parseVal(v));
    else if (op === 'gte') fs.push((r) => r[k] >= parseVal(v));
    else if (op === 'lt') fs.push((r) => r[k] < parseVal(v));
  }
  return (r) => fs.every((f) => f(r));
}
const body = (req) => new Promise((ok) => { let d = ''; req.on('data', (c) => (d += c)); req.on('end', () => ok(d ? JSON.parse(d) : null)); });

http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') return send(res, 204);
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const p = url.pathname;
  if (p === '/debug') return send(res, 200, Object.fromEntries([...tables].map(([k, v]) => [k, [...v.values()]])));
  // ---- auth ----
  if (p === '/auth/v1/signup') { const { email, password } = await body(req); if (users.has(email)) return send(res, 422, { code: 422, msg: 'User already registered', error_code: 'user_already_exists' }); const u = { id: randomUUID(), email, password }; users.set(email, u); return send(res, 200, sessionFor(u)); }
  if (p === '/auth/v1/token') {
    const b = await body(req);
    if (url.searchParams.get('grant_type') === 'refresh_token') { const u = [...users.values()].find((x) => 'r-' + x.id === b.refresh_token); return u ? send(res, 200, sessionFor(u)) : send(res, 400, { error: 'invalid_grant' }); }
    const u = users.get(b.email); if (!u || u.password !== b.password) return send(res, 400, { error: 'invalid_grant', error_description: 'Invalid login credentials', msg: 'Invalid login credentials' });
    return send(res, 200, sessionFor(u));
  }
  if (p === '/auth/v1/user') { const id = userOf(req); const u = [...users.values()].find((x) => x.id === id); return u ? send(res, 200, sessionFor(u).user) : send(res, 401, { msg: 'no user' }); }
  if (p === '/auth/v1/logout') return send(res, 204);
  // ---- rest ----
  const m = p.match(/^\/rest\/v1\/(fit_[a-z_]+)$/);
  if (!m) return send(res, 404, { message: 'not found' });
  const uid = userOf(req); if (!uid) return send(res, 401, { message: 'JWT required' });
  const table = T(m[1]);
  const mine = (r) => r.user_id === uid;
  if (req.method === 'POST') {
    const rows = [].concat(await body(req));
    for (const r of rows) {
      const ex = table.get(r.id);
      if (ex && !mine(ex)) return send(res, 403, { message: 'row-level security' });
      if (ex?.modified_at && r.modified_at && r.modified_at < ex.modified_at) { table.set(r.id, { ...ex, updated_at: tick() }); continue; }
      table.set(r.id, { created_at: tick(), ...ex, ...r, user_id: uid, updated_at: tick() });
    }
    return send(res, 201, undefined);
  }
  if (req.method === 'PATCH') {
    const patch = await body(req); const f = filters(url.searchParams);
    for (const r of table.values()) if (mine(r) && f(r)) { if (r.modified_at && patch.modified_at && patch.modified_at < r.modified_at) continue; table.set(r.id, { ...r, ...patch, updated_at: tick() }); }
    return send(res, 204);
  }
  if (req.method === 'GET' || req.method === 'HEAD') {
    const f = filters(url.searchParams);
    let rows = [...table.values()].filter((r) => mine(r) && f(r));
    if (url.searchParams.get('order')?.startsWith('updated_at')) rows.sort((a, b) => a.updated_at.localeCompare(b.updated_at) || a.id.localeCompare(b.id));
    const off = +(url.searchParams.get('offset') ?? 0), lim = +(url.searchParams.get('limit') ?? 1e9);
    const total = rows.length; rows = rows.slice(off, off + lim);
    const range = { 'content-range': `${off}-${off + rows.length - 1}/${total}` };
    return req.method === 'HEAD' ? send(res, 200, undefined, range) : send(res, 200, rows, range);
  }
  send(res, 405, { message: 'method' });
}).listen(PORT, () => console.log(`mock supabase on ${PORT}`));
