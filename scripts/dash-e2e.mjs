// The dashboard cards: Today, the check-in cards on Log, Training and Calendar on Lift. Made-up rows and the local mock Supabase only.
// Setup is the same as whoop-e2e.mjs (mock on 54399, dist-sync on 4174), then: node scripts/dash-e2e.mjs [url]
import { chromium } from 'playwright-core';
const BASE = process.argv[2] ?? 'http://localhost:4174/recomp/', SHOTS = process.env.SHOTS ?? '/tmp';
const PASS = `t-${Math.random().toString(36).slice(2)}-Recomp9`; // throwaway, local mock only
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--use-angle=metal'] });
let failures = 0;
const NOW = new Date('2026-12-29T16:00:00'); // a split day
const iso = (n) => { const d = new Date(NOW); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const rows = Array.from({ length: 60 }, (_, i) => i).filter((i) => i !== 9).map((i) => ({ cycle_id: 900 - i, day: iso(-i), recovery_score: i ? 45 + (i * 17) % 40 : 82, resting_hr: i ? 52 + (i * 7) % 9 : 49, hrv_ms: i ? 66 + (i * 13) % 22 : 91.4, strain: 8 + (i * 3) % 9, calories_burned: 2300 + (i * 97) % 700, asleep_minutes: i ? 390 + (i * 31) % 110 : 476, sleep_performance_pct: i ? 70 + (i * 11) % 24 : 88, in_progress: i === 0 }));
const ex = (exId, name, w, n = 4) => ({ exId, name, sets: Array.from({ length: n }, () => ({ w, r: 8, done: true })) });
const sessions = [1, 3, 5, 8, 10, 12, 15, 17, 19, 22, 24, 26, 29, 31, 33].map((ago, i) => ({ date: iso(-ago), kind: 'custom', name: i % 2 ? 'Upper' : 'Lower', status: 'done', relation: 'extra', exercises: i % 2 ? [ex('bench', 'Bench press', 185), ex('pull-up', 'Pull-up', 0)] : [ex('back-squat', 'Back squat', 245), ex('rdl', 'Romanian deadlift', 205, 3)], startedAt: 1e12, finishedAt: 1e12 + 52 * 60000 }));

async function run(name, opts) {
  const c = (l, ok, x = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}: ${l}${x !== '' ? ' | ' + x : ''}`); if (!ok) failures++; };
  const ctx = await browser.newContext(opts), page = await ctx.newPage(), errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await ctx.route(/\/rest\/v1\/whoop_/, (r) => r.request().method() === 'OPTIONS' ? r.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } }) : r.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json', body: JSON.stringify(rows) }));
  await page.clock.setFixedTime(NOW);
  const wait = (n = 500) => page.waitForTimeout(n), t = (s) => page.locator(s).innerText().then((x) => x.replace(/\s+/g, ' '));
  const go = async (h) => { await page.goto(BASE + '#' + h); await wait(900); };
  const shot = async (n) => { await wait(900); await page.screenshot({ path: `${SHOTS}/dash-${name}-${n}.png`, fullPage: true }); };
  const wide = async (n) => c(`${n}: nothing scrolls sideways`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const small = async (n, sel) => { const x = await page.locator(sel).evaluateAll((e) => e.filter((b) => b.offsetParent).map((b) => { const r = b.getBoundingClientRect(); return [b.getAttribute('aria-label') || b.innerText, Math.round(r.width), Math.round(r.height)]; }).filter((b) => b[1] < 40 || b[2] < 44)); c(`${n}: buttons are big enough`, !x.length, JSON.stringify(x.slice(0, 4))); };

  await page.goto(BASE); await page.waitForSelector('[data-testid=recovery]');
  c('first open lands on Today', page.url().endsWith('#/today')); c('signed out: offers sign-in, still shows workout and food', /Sign in/.test(await t('[data-testid=recovery]')) && await page.locator('[data-testid=today-work]').count() === 1 && await page.locator('[data-testid=today-food]').count() === 1);
  await go('/settings/account'); await page.click('button:has-text("Create an account")');
  await page.fill('input[type=email]', `dash-${name}-${process.hrtime.bigint()}@example.test`); await page.fill('input[type=password]', PASS); await page.click('[data-testid=sign-in] button[type=submit]');
  await page.waitForSelector('[data-testid=sync-line]'); await wait(2500);
  await page.evaluate(async (xs) => { const idb = await new Promise((ok) => { const r = indexedDB.open('recomp'); r.onsuccess = () => ok(r.result); }); const tx = idb.transaction('sessions', 'readwrite'); xs.forEach((x) => tx.objectStore('sessions').add(x)); await new Promise((ok) => (tx.oncomplete = ok)); idb.close(); }, sessions);

  await go('/today'); await page.reload(); await page.waitForSelector('[data-testid=ranges]'); await wait(900);
  c('recovery and the line above it', /82/.test(await t('[data-testid=recovery]')) && /Ready to push\. \d+ points? above your normal/.test(await t('[data-testid=day-line]')), await t('[data-testid=day-line]'));
  c('ranges compare with your normal', /HRV Above your normal of \d+ 91 ms/.test(await t('[data-testid=ranges]')) && /Resting HR Below your normal of \d+ 49 bpm/.test(await t('[data-testid=ranges]')), await t('[data-testid=ranges]'));
  await page.click('.range:has-text("Resting HR")'); c('tapping a range charts it', /Resting heart rate/.test(await t('[data-testid=history]')) && /Your normal is \d+ to \d+/.test(await t('[data-testid=history]')));
  await page.click('[data-testid=history] button:has-text("14 d")'); await page.click('[data-testid=history] button:has-text("Table")'); c('table lists the days, skips the missing one', await page.locator('[data-testid=history] tr').count() === 13);
  await page.click('[data-testid=history] button:has-text("Chart")'); await page.click('[data-testid=history] button:has-text("30 d")'); await page.click('.range:has-text("HRV")');
  c('sleep: last night and the week', /score 88% 7h 56m/.test(await t('[data-testid=sleep]')) && /7-day average/.test(await t('[data-testid=sleep]')), await t('[data-testid=sleep]'));
  c('workout and food', /Not started yet/.test(await t('[data-testid=today-work]')) && /left/.test(await t('[data-testid=today-food]')), await t('[data-testid=today-work]'));
  c('week, checklist and countdown', /Week of Dec 28/.test(await t('[data-testid=week]')) && /0 of \d/.test(await t('[data-testid=checklist]')) && /Add one/.test(await t('[data-testid=countdown]')), await t('[data-testid=checklist]'));
  await wide('Today'); await small('Today', 'main button'); await shot('today');
  await page.click('[data-testid=today-work]'); await wait(); c('workout card opens Lift', page.url().includes('#/lift'));

  await go('/log'); await page.click('[data-testid=water-16]'); await wait(300); c('water adds', /16 of \d+ oz/.test(await t('#water')));
  await page.click('[aria-label="Take off the last water"]'); await wait(300); c('water comes off', /^Water 0 of/.test(await t('#water'))); await page.click('[data-testid=water-16]');
  await page.click('[aria-label^="Add 30 grams of protein"]'); await wait(300); c('protein adds to a meal and the total', /30 of \d+ g/.test(await t('[data-testid=protein]')) && await page.evaluate(() => new Promise((ok) => { const r = indexedDB.open('recomp'); r.onsuccess = () => { const q = r.result.transaction('diary').objectStore('diary').getAll(); q.onsuccess = () => { r.result.close(); ok(q.result.length === 1); }; }; })));
  c('energy starts unset', /Slide to set/.test(await t('[data-testid=energy]'))); await page.locator('[data-testid=energy] input').fill('5'); await wait(400); await page.reload(); await page.waitForSelector('[data-testid=energy]'); await wait(); c('energy is saved', /Great/.test(await t('[data-testid=energy]')));
  await wide('Log'); await small('Log', '.checkin button'); await shot('log');

  await go('/today'); await wait(600); c('checklist ticks itself', /Energy check-in, done/.test(await page.locator('[data-testid=checklist] button').evaluateAll((b) => b.map((x) => x.getAttribute('aria-label')).join('; '))) && /1 of \d/.test(await t('[data-testid=checklist]')), await t('[data-testid=checklist]'));
  await go('/lift?tab=muscles'); await page.waitForSelector('[data-testid=recovered]'); await wait(1200);
  await page.click('[data-testid=recovered] button:has-text("Chest")'); c('tapping an area charts its sets', /^Chest/.test(await t('[data-testid=weeks]')) && await page.locator('[data-testid=weeks] svg g').count() === 8, await t('[data-testid=recovered]'));
  c('training load against usual', /x usual/.test(await t('[data-testid=load]')), await t('[data-testid=load]')); await wide('Muscles'); await small('Muscles', '[data-testid=recovered] button'); await shot('muscles');

  await go('/lift?tab=calendar'); await page.waitForSelector('[data-testid=calendar]'); c('month opens with today picked', /December 2026/.test(await t('[data-testid=calendar]')) && await page.locator('.month button.today.sel').count() === 1, await t('[data-testid=month-count]'));
  const marks = await page.locator('.month button.done:not(.out)').count(); c('the total matches the check marks', marks > 0 && (await t('[data-testid=month-count]')).includes(` ${marks} workouts done`), marks);
  const cut = await page.locator('.month .kind .ellip').evaluateAll((x) => x.filter((e) => e.scrollWidth > e.clientWidth).map((e) => e.textContent)); c('no cut-off words', !cut.length, [...new Set(cut)].join());
  await page.locator(`.month button[aria-label*="done"]`).last().click(); await wait(); c('a done day shows its sets', /Best set/i.test(await t('[data-testid=cal-day]')) && /lb lifted/.test(await t('[data-testid=cal-day]')), (await t('[data-testid=cal-day]')).slice(0, 90)); await wide('Calendar'); await small('Calendar', '.calendar button'); await shot('calendar');
  await page.click('[aria-label="Previous month"]'); await wait(); c('previous month', /November 2026/.test(await t('[data-testid=calendar]')));
  if (name === 'mac') for (const w of [900, 1280]) { // every tab fills the window, down to the smallest the Mac app allows
    await page.setViewportSize({ width: w, height: 860 });
    for (const h of ['/today', '/log', '/lift', '/lift?tab=week', '/lift?tab=calendar', '/lift?tab=muscles', '/lift?tab=history', '/progress']) { await go(h); const m = await page.evaluate(() => [document.querySelector('.app').getBoundingClientRect().width, document.documentElement.scrollWidth, innerWidth]); c(`${w}: ${h} fills the window`, m[0] >= Math.min(1240, w) - 1 && m[1] <= m[2], m.join()); }
    await go('/lift?tab=week'); await shot(`week-${w}`); await go('/log'); await shot(`log-${w}`); await go('/today'); await shot(`today-${w}`);
  }
  await go('/lift'); await shot('workout'); await go('/progress'); await wide('Progress'); await shot('progress'); await go('/settings'); await shot('settings');
  c('no page errors', !errors.length, errors.join(' / ')); await ctx.close();
}
await Promise.all([run('iphone', { viewport: { width: 375, height: 812 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }),
run('mac', { viewport: { width: 1280, height: 860 }, deviceScaleFactor: 1 })]);
console.log(failures ? `${failures} FAILED` : 'ALL PASSED'); await browser.close(); process.exit(failures ? 1 : 0);
