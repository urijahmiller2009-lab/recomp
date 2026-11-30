// End-to-end sync test: a "phone" and a "computer" (two separate browsers) syncing through the local
// mock Supabase (scripts/mock-supabase.mjs). Build the app pointed at the mock first:
//   VITE_SUPABASE_URL=http://localhost:54399 VITE_SUPABASE_KEY=test npx vite build --outDir dist-sync
//   npx vite preview --outDir dist-sync --port 4174
import { chromium } from 'playwright-core';
const BASE = process.argv[2] ?? 'http://localhost:4174/recomp/';
const MOCK = 'http://localhost:54399';
const SHOTS = process.env.SHOTS ?? '/tmp';
const EMAIL = 'phone-test@example.test', PASS = `t-${Math.random().toString(36).slice(2)}-Recomp9`; // throwaway, local mock only
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const phoneCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
const compCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const phone = await phoneCtx.newPage(), comp = await compCtx.newPage();
const errors = [];
for (const [n, p] of [['phone', phone], ['computer', comp]]) {
  p.on('pageerror', (e) => errors.push(`${n}: ${e.message}`));
  p.on('console', (m) => { if (m.type() === 'error' && !/websocket|realtime|Failed to load resource|ERR_INTERNET_DISCONNECTED|service ?worker/i.test(m.text())) errors.push(`${n}: ${m.text()}`); });
  p.on('dialog', (d) => { errors.push(`${n} unexpected dialog: ${d.message()}`); d.accept(); });
}
let failures = 0;
const log = (...a) => console.log(...a);
const check = (label, ok, extra = '') => { log(`${ok ? 'PASS' : 'FAIL'} ${label}${extra ? ' | ' + extra : ''}`); if (!ok) failures++; };
const server = async () => (await fetch(`${MOCK}/debug`)).json();
const until = async (fn, ms = 15000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { try { if (await fn()) return true; } catch { /* retry */ } await new Promise((r) => setTimeout(r, 300)); } return false; };
const closeSheets = async (p) => { for (let i = 0; i < 4 && (await p.locator('.sheet').count()); i++) { await p.keyboard.press('Escape'); await p.waitForTimeout(200); } };
const quickAdd = async (p, meal, name, protein) => {
  await p.locator(`#meal-${meal} button:has-text("Quick add")`).first().click();
  await p.fill('.sheet input[placeholder]', name); await p.fill('.sheet label:has-text("Protein g") input', String(protein));
  await p.click('.sheet button:text-is("Log")'); await p.waitForTimeout(500); await closeSheets(p);
};
const pullNow = (p) => p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));

// ---------- phone: has data before signing in ----------
await phone.goto(BASE); await phone.waitForSelector('.tabbar'); await phone.waitForTimeout(1500); await closeSheets(phone);
await phone.waitForFunction(() => !document.body.innerText.includes('Setting up the offline food database'), null, { timeout: 60000 });
check('signed out: banner "Sign in to sync with your computer"', await phone.locator('text=Sign in to sync with your computer').count() === 1);
await quickAdd(phone, 'breakfast', 'Eggs and toast', 32);
await phone.goto(BASE + '#/settings/account'); await phone.waitForSelector('[data-testid=sign-in]');
await phone.click('button:has-text("Create an account")');
await phone.fill('input[type=email]', EMAIL); await phone.fill('input[type=password]', PASS);
await phone.click('[data-testid=sign-in] button[type=submit]');
check('phone signs up and syncs', await until(async () => /Synced/.test(await phone.locator('[data-testid=sync-line]').innerText())), await phone.locator('main').innerText().then((t) => t.slice(0, 120).replace(/\n/g, ' ')));
let db = await server();
check('first upload sent existing phone data', (db.fit_food_log ?? []).some((r) => r.custom_name === 'Eggs and toast') && (db.fit_settings ?? []).length === 1 && (db.fit_foods ?? []).length > 50, `${(db.fit_foods ?? []).length} foods`);
check('API key never uploaded', !JSON.stringify(db).includes('apiKey'));
check('backup saved on the phone before upload', await phone.locator('text=Automatic backup before first upload').count() === 1);
await phone.screenshot({ path: `${SHOTS}/sync-1-account.png` });

// ---------- phone: log in airplane mode, then reconnect ----------
await phone.goto(BASE + '#/food'); await phone.waitForSelector('#meal-lunch');
await phoneCtx.setOffline(true); await phone.waitForTimeout(300);
await quickAdd(phone, 'lunch', 'Airplane mode wrap', 40);
check('offline status icon', await until(async () => (await phone.locator('[data-testid=sync-badge]').getAttribute('data-state')) === 'offline', 4000));
await phone.waitForTimeout(2500);
check('not uploaded while offline', !((await server()).fit_food_log ?? []).some((r) => r.custom_name === 'Airplane mode wrap'));
await phoneCtx.setOffline(false);
await phone.evaluate(() => dispatchEvent(new Event('online')));
check('uploads when back online', await until(async () => ((await server()).fit_food_log ?? []).some((r) => r.custom_name === 'Airplane mode wrap')));

// ---------- computer: new device downloads ----------
await comp.goto(BASE + '#/settings/account'); await comp.waitForSelector('[data-testid=sign-in]');
await comp.fill('input[type=email]', EMAIL); await comp.fill('input[type=password]', PASS);
await comp.keyboard.press('Enter'); // Enter submits on the computer
await comp.waitForTimeout(4000); // first sync downloads, then the app reloads on the downloaded data
await comp.goto(BASE + '#/food'); await comp.waitForSelector('#meal-lunch'); await comp.waitForTimeout(1200); await closeSheets(comp);
check('computer shows the phone\'s food (incl. the airplane-mode one)', await until(async () => /Airplane mode wrap/.test(await comp.locator('#meal-lunch').first().innerText()) && /Eggs and toast/.test(await comp.locator('#meal-breakfast').first().innerText())));
check('computer: two columns (meals left, rings + water right)', await comp.locator('.meals-wide > aside').isVisible());
await comp.screenshot({ path: `${SHOTS}/sync-2-computer.png` });

// ---------- edit on the computer -> phone updates ----------
await comp.locator('#meal-lunch .li:has-text("Airplane mode wrap")').first().click();
await comp.selectOption('.sheet select', 'dinner');
await comp.keyboard.press('Enter'); // Enter saves in a sheet
await comp.waitForTimeout(500);

check('computer edit uploads', await until(async () => ((await server()).fit_food_log ?? []).some((r) => r.custom_name === 'Airplane mode wrap' && r.meal === 'dinner')));
await pullNow(phone);
check('phone updates (moved to dinner)', await until(async () => /Airplane mode wrap/.test(await phone.locator('#meal-dinner').first().innerText())));

// ---------- undo a synced change ----------
await phone.click('[data-testid=water-16]');
check('water reaches the server', await until(async () => ((await server()).fit_water_log ?? []).filter((r) => !r.deleted_at).length === 1, 4500));
await phone.click('.toast .undo');
check('undo is synced as a delete', await until(async () => ((await server()).fit_water_log ?? []).every((r) => r.deleted_at)));
await pullNow(comp);
check('computer water back to 0', await until(async () => /Water 0 \//.test(await comp.locator('.meals-wide > aside').innerText())));

// ---------- sign out keeps working locally ----------
await phone.goto(BASE + '#/settings/account'); await phone.click('button:has-text("Sign out")');
await phone.goto(BASE + '#/food'); await phone.waitForSelector('#meal-dinner');
check('signed out: app still works with local data', /Airplane mode wrap/.test(await phone.locator('#meal-dinner').first().innerText()));

log('errors:', errors.length ? errors : 'none');
log(failures ? `${failures} FAILED` : 'ALL PASSED');
await browser.close();
process.exit(failures ? 1 : 0);
