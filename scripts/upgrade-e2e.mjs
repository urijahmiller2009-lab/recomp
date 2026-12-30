// The upgrade, at iPhone and Mac size: rings, food log, workout, body, calorie goal switches, tap sizes.
//   npm run build && npx vite preview --port 4173, then: node scripts/upgrade-e2e.mjs [url]
import { chromium } from 'playwright-core';
const BASE = process.argv[2] ?? 'http://localhost:4173/recomp/';
const SHOTS = process.env.SHOTS ?? '/tmp';
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
let failures = 0;
const check = (label, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${label}${extra ? ' | ' + extra : ''}`); if (!ok) failures++; };
const put = (page, rows) => page.evaluate((rows) => new Promise((ok, no) => { const q = indexedDB.open('recomp'); q.onsuccess = () => { const db = q.result, names = Object.keys(rows), tx = db.transaction(names, 'readwrite'); for (const n of names) for (const r of rows[n]) tx.objectStore(n).put(r); tx.oncomplete = () => { db.close(); ok(1); }; tx.onerror = () => no(tx.error); }; }), rows);
const get = (page, t, k) => page.evaluate(([t, k]) => new Promise((ok) => { const q = indexedDB.open('recomp'); q.onsuccess = () => { const o = q.result.transaction(t).objectStore(t), g = k === undefined ? o.getAll() : o.get(k); g.onsuccess = () => { q.result.close(); ok(g.result); }; }; }), [t, k]);
const DAY = '2026-12-29'; // a Tuesday: split day 1
const iso = (n) => { const d = new Date(`${DAY}T12:00:00`); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const food = (date, meal, name, kcal, p) => ({ date, meal, name, servings: 1, macros: { kcal, p, c: 40, f: 10 }, ts: 1 });
const small = () => { const out = []; for (const e of document.querySelectorAll('button,a[href],input:not([type=file]),select,summary')) { const t = e.type === 'checkbox' ? e.closest('label') ?? e : e, r = t.getBoundingClientRect(); if (r.width && !e.closest('[inert]') && (r.height < 43.5 || r.width < 43.5)) out.push(`${Math.round(r.width)}x${Math.round(r.height)} ${e.getAttribute('aria-label') ?? e.textContent.slice(0, 20)}`); } if (document.documentElement.scrollWidth > innerWidth) out.push('scrolls sideways'); return out; };

async function run(name, opts) {
  const ctx = await browser.newContext(opts), page = await ctx.newPage(), errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.clock.install({ time: new Date(`${DAY}T18:00:00`) });
  const T = (x) => page.locator(`[data-testid=${x}]`), txt = async (x) => (await T(x).innerText()).replace(/\s+/g, ' ');
  const fits = async (where) => { const x = await page.evaluate(small); check(`${name}: ${where}: every control is 44 px or more, nothing scrolls sideways`, !x.length, x.join(', ')); };
  await page.goto(BASE + '#/log'); await T('remaining').waitFor();
  await put(page, { diary: [food(iso(0), 'breakfast', 'Oats', 400, 14), food(iso(0), 'breakfast', 'Eggs', 200, 18), food(iso(-1), 'dinner', 'Chicken and rice', 700, 50)],
    sessions: [{ date: iso(-7), kind: 'split', name: 'Old', status: 'done', relation: 'planned', exercises: [{ exId: 'chin-up', name: 'Chin-up', sets: [{ w: 10, r: 8, done: true }, { w: 10, r: 7, done: true }] }] }] });
  await page.reload(); await T('remaining').waitFor(); await page.waitForTimeout(900);

  // rings
  check(`${name}: mode and goal under the ring`, /Lean out · 3,100 today/.test(await txt('goal-mode')), await txt('goal-mode'));
  const spoken = async () => (await page.locator('[data-testid=remaining] .counter__sr').allInnerTexts()).join();
  check(`${name}: ring starts on "left"`, (await spoken()).startsWith('2500'), await spoken());
  await page.click('.rings-tap'); await page.waitForTimeout(300); check(`${name}: tap shows "done"`, (await spoken()).startsWith('600'), await spoken());
  await page.reload(); await T('remaining').waitFor(); check(`${name}: "done" is remembered`, (await T('remaining').getAttribute('data-view')) === 'done'); await page.click('.rings-tap');

  // food
  check(`${name}: meal subtotal`, /Breakfast 600 cal · 32 P/.test((await page.locator('#meal-breakfast').innerText()).replace(/\s+/g, ' ')));
  const bf = T('slot-breakfast'), shut = async () => (await bf.getAttribute('aria-expanded')) !== 'true'; if (!(await shut())) await bf.click();
  check(`${name}: a closed meal shows only its header`, (await page.locator('#meal-breakfast .group-body').count()) === 0 && (await page.locator('#meal-breakfast').boundingBox()).height < 60 && !/Eggs/.test(await page.locator('#meal-breakfast').innerText()));
  await bf.click(); check(`${name}: an open meal shows its foods`, /Eggs/.test(await page.locator('#meal-breakfast').innerText()));
  await page.click('.quick-chip:has-text("Chicken and rice")'); await page.waitForTimeout(400);
  check(`${name}: quick add is one tap`, (await get(page, 'diary')).filter((e) => e.date === DAY && e.name === 'Chicken and rice').length === 1);
  if (opts.hasTouch) {
    const row = page.locator('.swipe-row:has-text("Eggs")'); await row.evaluate((e) => e.scrollIntoView({ block: 'center' })); const bx = await row.boundingBox(), cdp = await ctx.newCDPSession(page), y = bx.y + 20;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 320, y }] });
    for (const x of [300, 260, 200, 150]) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await page.waitForTimeout(400);
    await page.click('[aria-label="Delete Eggs"]'); await page.waitForTimeout(400); const gone = !(await get(page, 'diary')).some((e) => e.name === 'Eggs');
    await page.click('.toast .undo'); await page.waitForTimeout(500);
    check(`${name}: swipe deletes, undo brings it back, day unchanged`, gone && (await get(page, 'diary')).some((e) => e.name === 'Eggs') && !(await page.evaluate(() => location.hash)).includes('date='));
  }
  await put(page, { diary: [food(iso(0), 'lunch', 'Feast', 2500, 200)] }); await page.reload(); await T('remaining').waitFor(); await page.waitForTimeout(700);
  check(`${name}: over the goal reads "+N over"`, /over/.test(await txt('remaining')) && !(await txt('remaining')).includes('-')); await fits('Log'); await page.screenshot({ path: `${SHOTS}/up-${name}-log.png` });

  // calorie goal: a new mode waits for tomorrow, your own number does not
  const kcal = async () => (await get(page, 'kv', 'caloriePlan')).value;
  await T('goal-mode').click(); await fits('Why this goal'); await page.click('.sheet .seg button:has-text("Build")'); await page.waitForTimeout(300); let p = await kcal();
  check(`${name}: changing mode never moves today's goal`, p.mode === 'build' && p.kcal === 3100);
  await T('in-season').check(); await page.waitForTimeout(300); check(`${name}: in season shows Maintain`, /Maintain · 3,100/.test(await txt('goal-mode')));
  await T('in-season').uncheck(); await T('manual').check(); await page.waitForTimeout(300); await page.fill('[aria-label="My calorie goal"]', '1500'); await page.click('.sheet button:has-text("Set 2,900")'); await page.waitForTimeout(300); p = await kcal();
  check(`${name}: my own number works now, but never under 2,900`, p.kcal === 2900 && /Your number · 2,900/.test(await txt('goal-mode')));
  await T('manual').uncheck(); await page.click('.sheet .seg button:has-text("Lean out")'); await page.waitForTimeout(200); await page.keyboard.press('Escape');

  // workout
  await page.click('.tab:has-text("Lift")'); await page.locator('.ex-card').waitFor(); await page.waitForTimeout(600);
  const names = await page.locator('[data-testid=exercise-list] .ellip:first-child').allInnerTexts();
  check(`${name}: back and side delts come first`, /chin|pull/i.test(names[0]) && /pulldown/i.test(names[1]) && /lateral/i.test(names[2]), names.slice(0, 3).join(', '));
  check(`${name}: card shows last time`, /Last time 10 x 8, 10 x 7/.test(await txt('exercise')));
  await page.evaluate(() => { const b = document.querySelector('[aria-label="lb up 5"]'), d = document.querySelector('[aria-label="lb down 5"]'); b.click(); setTimeout(() => d.click()); }); await page.waitForTimeout(700);
  check(`${name}: a second tap while the workout is being created is saved`, (await get(page, 'sessions')).filter((x) => x.date === DAY).map((x) => x.exercises[0].sets[0].w).join() === '10');
  await page.click('.set-done'); await page.waitForTimeout(300);
  check(`${name}: one tap logs the set and starts the rest ring`, /10 x 7/.test(await page.locator('.sets').innerText()) && /^1 of 26 sets/.test(await txt('sets-ring')) && /2:(30|29)/.test(await txt('rest')), await txt('rest'));
  await page.click('.toast .undo'); await page.waitForTimeout(300); check(`${name}: undo takes the set and the rest back`, /^0 of/.test(await txt('sets-ring')) && !(await T('rest').count()));
  await page.click('[aria-label="lb up 5"]'); await page.click('.set-done'); await page.waitForTimeout(600); await fits('Lift'); await page.screenshot({ path: `${SHOTS}/up-${name}-lift.png` });
  const [d, r] = [await page.locator('.set-done').boundingBox(), await T('rest').boundingBox()]; check(`${name}: rest bar does not cover Done`, d.y + d.height <= r.y + 1, `${Math.round(d.y + d.height)} vs ${Math.round(r.y)}`);
  await page.click('.set-done'); await page.waitForTimeout(900); check(`${name}: moves to the next exercise by itself`, (await page.locator('.ex-name').innerText()) === names[1]);
  await page.clock.runFor(151000); await page.waitForTimeout(200); check(`${name}: rest ends by itself`, !(await T('rest').count()));
  await page.click('button:has-text("Finish workout")'); await page.click('.save-workout'); await T('summary').waitFor();
  check(`${name}: summary: 2 sets, 210 lb, 1 PR (the equal second set is not another)`, /^2 sets 210 lb moved 1 PR/.test(await txt('summary')), await txt('summary'));
  check(`${name}: next targets were saved`, (await get(page, 'targets')).some((t) => t.exId === 'chin-up'));

  // body
  await page.goto(BASE + '#/progress'); await T('weight-card').waitFor();
  await put(page, { weighIns: Array.from({ length: 21 }, (_, i) => ({ date: iso(-i), lb: +(182.5 + i * 0.08).toFixed(2) })), measurements: [{ date: iso(-15), waist: 33.5 }, { date: iso(-1), waist: 33.2 }] });
  await page.reload(); await T('weight-card').waitFor(); await page.waitForTimeout(700);
  check(`${name}: a good week with two of three`, /A good week/i.test(await txt('week')));
  check(`${name}: checkpoint asks, with the trends on the same screen`, await T('notice-cp183').isVisible() && await T('trends').isVisible());
  await fits('Body'); await page.screenshot({ path: `${SHOTS}/up-${name}-body.png`, fullPage: true });
  await page.click('[data-testid=notice-cp183] button:has-text("Keep going")'); await page.waitForTimeout(400); check(`${name}: a checkpoint is asked once`, !(await T('notice-cp183').count()));
  await page.click('[aria-label="Goal weight"]'); await page.fill('[aria-label="Goal weight in pounds"]', '160'); await page.click('.sheet .btn.primary'); await page.waitForTimeout(300);
  check(`${name}: goal weight cannot go under 175`, (await kcal()).goalLb === 175);
  check(`${name}: no page errors`, !errors.length, errors.join(' / ')); await ctx.close();
}
await Promise.all([run('iphone', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }), run('mac', { viewport: { width: 1280, height: 860 } }), run('calm', { viewport: { width: 375, height: 667 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' })]);
console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
await browser.close(); process.exit(failures ? 1 : 0);
