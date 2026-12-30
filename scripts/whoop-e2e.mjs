// WHOOP card test, with made-up rows and the local mock Supabase (never the real project). Setup:
//   node scripts/mock-supabase.mjs
//   VITE_SUPABASE_URL=http://localhost:54399 VITE_SUPABASE_KEY=test npx vite build --outDir dist-sync
//   npx vite preview --outDir dist-sync --port 4174
import { chromium } from 'playwright-core';
const BASE = process.argv[2] ?? 'http://localhost:4174/recomp/';
const SHOTS = process.env.SHOTS ?? '/tmp';
const PASS = `t-${Math.random().toString(36).slice(2)}-Recomp9`; // throwaway, local mock only
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 2 });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
let failures = 0;
const check = (label, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${label}${extra ? ' | ' + extra : ''}`); if (!ok) failures++; };
const iso = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const row = (n, cycle_id, recovery_score, p = {}) => ({ cycle_id, day: iso(n), recovery_score, resting_hr: 71, hrv_ms: 36.1, strain: 11.595, calories_burned: 2400, asleep_minutes: 476, sleep_performance_pct: 80, in_progress: n === 0, ...p });
const older = Array.from({ length: 12 }, (_, i) => row(-13 + i, 100 + i, [20, 45, 80][i % 3])); // day -1 added per case
let rows = [], fail = false; rows = [...older, row(0, 202, 90)];
const reqs = [];
await ctx.route(/\/rest\/v1\/whoop_/, (r) => {
  if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } });
  reqs.push(`${r.request().method()} ${new URL(r.request().url()).pathname}`);
  return r.fulfill({ status: fail ? 500 : 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify(fail ? { message: 'down' } : rows) });
});
const card = page.locator('[data-testid=whoop]');
const text = async () => (await card.innerText()).replace(/\s+/g, ' ');
const load = async (r) => { rows = r; await page.goto(BASE + '#/log'); await page.reload(); await card.waitFor(); await page.waitForTimeout(1200); return text(); };
const color = () => card.locator('.eq b').first().evaluate((e) => getComputedStyle(e).color);

check('signed out: points to sign-in', /Sign in/.test(await load([])));
await page.goto(BASE + '#/settings/account'); await page.waitForSelector('[data-testid=sign-in]');
await page.click('button:has-text("Create an account")');
await page.fill('input[type=email]', `whoop-${Date.now()}@example.test`); await page.fill('input[type=password]', PASS);
await page.click('[data-testid=sign-in] button[type=submit]');
await page.waitForSelector('[data-testid=sync-line]'); await page.waitForTimeout(3000);

let t = await load([...older, row(-1, 200, 57), row(0, 201, 68)]);
check('today: recovery, sleep, strain, HRV, resting HR', /68%.*7h 56m.*11\.6.*36.*71/.test(t) && !/Latest/.test(t), t);
check('68% is green', (await color()) === 'rgb(124, 235, 195)', await color());
await page.screenshot({ path: `${SHOTS}/whoop-1-card.png` });
const glow = () => page.locator('.whoop-card .spotlight-card__light').evaluate((e) => +getComputedStyle(e).opacity);
await page.mouse.move(5, 5); await page.waitForTimeout(1200); const g0 = await glow();
await card.hover(); await page.waitForFunction(() => +getComputedStyle(document.querySelector('.whoop-card .spotlight-card__light')).opacity > 0.15, null, { timeout: 5000 }).catch(() => {}); const g1 = await glow(); await page.screenshot({ path: `${SHOTS}/whoop-1b-glow.png` });
await page.mouse.move(5, 5); await page.waitForFunction(() => +getComputedStyle(document.querySelector('.whoop-card .spotlight-card__light')).opacity < 0.01, null, { timeout: 5000 }).catch(() => {}); const g2 = await glow();
check('glow: off, on under the pointer, off again', g0 === 0 && g1 > 0.1 && g1 < 0.3 && g2 < 0.01, `${g0} ${g1} ${g2}`);
await card.click(); await page.waitForSelector('[data-testid=whoop-strain]');
check('tap opens 14 days of recovery and strain', (await page.locator('[data-testid=whoop-recovery] svg g').count()) === 14 && (await page.locator('[data-testid=whoop-strain] svg g').count()) === 14);
await page.waitForTimeout(300); await page.screenshot({ path: `${SHOTS}/whoop-2-trend.png` });
await page.keyboard.press('Escape');
await load([...older, row(-1, 200, 57), row(0, 201, 50)]); check('50% is yellow', (await color()) === 'rgb(255, 210, 122)');
await load([...older, row(-1, 200, 57), row(0, 201, 33)]); check('33% is red', (await color()) === 'rgb(255, 142, 142)');
t = await load([...older, row(-1, 200, 57)]); check('no row today: latest day, labeled', /Latest: /.test(t) && /57%/.test(t), t);
t = await load([...older, row(-1, 200, 57), row(0, 201, null)]); check('null recovery today: latest day, labeled', /Latest: /.test(t) && /57%/.test(t), t);
await page.screenshot({ path: `${SHOTS}/whoop-3-latest.png` });
t = await load([...older, row(0, 202, 90), row(0, 201, 12)]); check('two rows in a day: highest cycle_id', /90%/.test(t), t);

fail = true; t = await load([]); check('server error: keeps the saved numbers', /90%/.test(t) && /Saved/.test(t), t); fail = false; rows = [...older, row(0, 202, 90)];
await page.evaluate(() => navigator.serviceWorker.ready); await page.reload(); await page.waitForTimeout(3000);
await ctx.setOffline(true); await page.reload(); await card.waitFor(); await page.waitForTimeout(800);
t = await text(); check('offline cold start: shows the saved numbers', /Saved/.test(t) && /%/.test(t), t);
await ctx.setOffline(false);
await page.goto(BASE + `#/log?date=${iso(-1)}`); await page.waitForTimeout(500);
check('hidden when viewing another day', (await card.count()) === 0);
await page.goto(BASE + '#/settings/account'); await page.click('button:has-text("Sign out")'); await page.waitForTimeout(800);
check('sign out removes the saved copy', (await page.evaluate(() => localStorage.getItem('recomp.whoop'))) === null);
check('only reads whoop_daily', reqs.length > 0 && reqs.every((r) => r === 'GET /rest/v1/whoop_daily'));
check('no page errors', !errors.length, errors.join(' / '));
console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
await browser.close(); process.exit(failures ? 1 : 0);
