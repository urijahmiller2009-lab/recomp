// End-to-end test for Easy mode: 5 checkmarks, Gym mode, undo toasts, smart defaults, main-button dock, full-screen cardio.
import { chromium } from 'playwright-core';
const BASE = process.argv[2] ?? 'http://localhost:4173/recomp/';
const SHOTS = process.env.SHOTS ?? '/tmp';
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
const page = await ctx.newPage();
await page.clock.install({ time: new Date('2026-12-01T07:30:00') }); // Tue: Day 1 Upper
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' && !/service ?worker|sw\.js|Failed to load resource/i.test(m.text())) errors.push(m.text()); });
page.on('dialog', (d) => { errors.push('unexpected dialog: ' + d.message()); d.accept(); });
let failures = 0;
const log = (...a) => console.log(...a);
const check = (label, ok, extra = '') => { log(`${ok ? 'PASS' : 'FAIL'} ${label}${extra ? ' | ' + extra : ''}`); if (!ok) failures++; };
const shot = (n) => page.screenshot({ path: `${SHOTS}/easy-${n}.png` });
let n = 0;
const go = async (h) => { await page.goto(BASE + '#' + h + (h.includes('?') ? '&' : '?') + `n=${++n}`); await page.waitForTimeout(700); };
const db = (fn, arg) => page.evaluate(async ([src, a]) => {
  const idb = await new Promise((res, rej) => { const r = indexedDB.open('recomp'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const all = (t) => new Promise((res) => { const q = idb.transaction(t).objectStore(t).getAll(); q.onsuccess = () => res(q.result); });
  const put = (t, v) => new Promise((res) => { const tx = idb.transaction(t, 'readwrite'); tx.objectStore(t).put(v); tx.oncomplete = res; });
  const out = await eval(src)({ all, put }, a); idb.close(); return out;
}, [fn.toString(), arg]);
const toastText = async () => (await page.locator('.toast').first().innerText().catch(() => '')).replace(/\n/g, ' ');

await page.goto(BASE); await page.waitForSelector('.tabbar');
await page.waitForFunction(() => !!document.querySelector('[data-testid=five-checks]'), null, { timeout: 60000 });
await page.waitForFunction(() => !document.body.innerText.includes('Setting up the offline food database'), null, { timeout: 60000 });

// ---------- sleep check-in (asked once in the morning) ----------
check('morning sleep picker opens by itself', !!(await page.waitForSelector('.sheet:has-text("How long did you sleep")', { timeout: 5000 }).catch(() => null)));
const opts = await page.locator('.sheet .grid4 button').allInnerTexts();
check('5 to 10 hours in 0.5 steps', opts.join(',') === '5,5.5,6,6.5,7,7.5,8,8.5,9,9.5,10', opts.join(','));
await page.click('.sheet button:text-is("8")');
await page.waitForTimeout(400);
check('sleep logs with undo toast', /Sleep logged: 8 h/.test(await toastText()) && /Undo/.test(await toastText()));

// ---------- 5 checkmarks ----------
const five = async () => page.locator('[data-testid=five-checks]:visible .five button').evaluateAll((bs) => bs.map((b) => `${b.innerText.trim()}:${b.classList.contains('done') ? 'Y' : 'n'}`));
check('5 circles with labels, sleep checked', (await five()).join(' ') === 'Workout:n Protein:n Water:n Food:n Sleep:Y', (await five()).join(' '));
check('main button "Add food" docked at the bottom', await page.locator('.primary-dock button:has-text("Add food")').count() === 1);
await page.click('[data-testid=add-food]');
await page.waitForTimeout(500);
check('Add food picks breakfast at 7:30 am', /Add to Breakfast/.test(await page.locator('main').innerText()));
await go('/food');

// water: +16 biggest, undo
const firstWater = await page.locator('#water .grid4 button').first().innerText();
check('+16 oz is first/biggest', firstWater.includes('16'));
await page.click('[data-testid=water-16]'); await page.waitForTimeout(300);
check('water toast with Undo', /Added 16 oz water/.test(await toastText()));
await page.click('.toast .undo'); await page.waitForTimeout(400);
check('undo removes the water', (await db(async ({ all }) => (await all('waterLog')).length)) === 0);
for (let i = 0; i < 2; i++) { await page.click('[data-testid=water-24]'); await page.waitForTimeout(250); }
for (let i = 0; i < 3; i++) { await page.click('[data-testid=water-24]'); await page.waitForTimeout(250); }
await go('/food');
check('most-used water button moves first', (await page.locator('#water .grid4 button').first().innerText()).includes('24'));

// food: quick add 3 meals with 165 g protein, then remove one with undo
const quick = async (meal, p) => { await page.locator(`#meal-${meal} button:has-text("Quick add")`).click(); await page.fill('.sheet label:has-text("Protein g") input', String(p)); await page.fill('.sheet label:has-text("Carbs g") input', '40'); await page.click('.sheet button:text-is("Log")'); await page.waitForTimeout(500); while (await page.locator('.sheet').count()) { await page.keyboard.press('Escape'); await page.waitForTimeout(200); } };
await quick('breakfast', 55); await quick('lunch', 55); await quick('dinner', 55);
check('food + protein circles checked', (await five()).join(' ').includes('Protein:Y Water:Y Food:Y'), (await five()).join(' '));
await page.locator('#meal-lunch .li').first().click();
await page.click('.sheet button:has-text("Remove")'); await page.waitForTimeout(400);
check('remove = no "are you sure", toast with Undo', /Removed/.test(await toastText()) && (await page.locator('#meal-lunch .li').count()) === 0);
await page.click('.toast .undo'); await page.waitForTimeout(500);
check('undo restores the food and the rings', (await page.locator('#meal-lunch .li').count()) === 1 && (await five()).join(' ').includes('Protein:Y'));
await shot('1-meals');

// ---------- Gym mode ----------
await page.click('.tab:has-text("Lift")'); await page.waitForTimeout(900);
check('Lift Day shows the same 5 checkmarks', await page.locator('[data-testid=five-checks]').count() === 1);
check('Start workout docked', await page.locator('[data-testid=start-workout]').count() === 1);
await page.click('[data-testid=start-workout]');
await page.waitForSelector('[data-testid=gym]');
const ready = page.locator('.sheet:has-text("Quick readiness check")');
if (await ready.count()) { check('readiness prefilled with the morning sleep', (await ready.locator('label:has-text("Sleep (hours)") input').inputValue()) === '8'); await ready.locator('button:has-text("Save and keep lifting")').click(); await page.waitForTimeout(300); }
const gymText = async () => (await page.locator('[data-testid=gym]').innerText()).replace(/\n/g, ' | ');
log('gym:', (await gymText()).slice(0, 160));
check('exercise 1 of 11, set 1 of 2', /Exercise 1 of 11/.test(await gymText()) && /Set 1 of 2/.test(await gymText()));
const nameSize = await page.locator('.gym-name').evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
const doneH = await page.locator('[data-testid=gym-done]').evaluate((el) => el.getBoundingClientRect().height);
check('name 28px+, Done 72px+', nameSize >= 28 && doneH >= 72, `${nameSize}px / ${doneH}px`);
const wake = await page.evaluate(() => typeof navigator.wakeLock?.request);
log('wake lock API available in this browser:', wake);
// weight +/- by step, reps from target low end
await page.fill('input[aria-label=Weight]', '100');
await page.click('button[aria-label^="Plus"]'); await page.click('button[aria-label^="Plus"]');
const wv = await page.inputValue('input[aria-label=Weight]');
check('+ uses the weight step', +wv > 100, wv);
await page.fill('input[aria-label=Reps]', '10');
await shot('2-gym');
await page.click('[data-testid=gym-done]');
await page.waitForSelector('[data-testid=gym-rest]');
const rest = (await page.locator('[data-testid=gym-rest]').innerText()).replace(/\n/g, ' ');
check('rest timer full screen 2:30 with up next', /2:(30|29)/.test(rest) && /Up next/.test(rest) && new RegExp(`Set 2 - ${wv} lb`).test(rest), rest);
await shot('3-rest');
await page.click('button:has-text("+30s")');
check('+30s works', /3:0\d|2:59/.test(await page.locator('[data-testid=gym-rest] .big').innerText()));
// let the timer run out (fast-forward the clock)
await page.clock.runFor(185000); await page.waitForTimeout(600);
check('timer ends -> next set filled with the same weight', /Set 2 of 2/.test(await gymText()) && (await page.inputValue('input[aria-label=Weight]')) === wv);
// keyboard: Enter = Done
await page.fill('input[aria-label=Reps]', '9');
await page.keyboard.press('Enter'); await page.waitForTimeout(400);
check('Enter saves the set', await page.locator('[data-testid=gym-rest]').count() === 1);
await page.click('button:has-text("Skip")'); await page.waitForTimeout(300);
check('slides to exercise 2 after the last set', /Exercise 2 of 11/.test(await gymText()), (await gymText()).slice(0, 80));
// undo the last set from the toast
// swipe left/right via the list
await page.click('.gym-progress'); await page.waitForTimeout(300);
await page.locator('.sheet .li').nth(4).click(); await page.waitForTimeout(300);
check('pick any exercise from the list', /Exercise 5 of 11/.test(await gymText()));
// leave and come back: progress saved
await page.keyboard.press('Escape'); await page.waitForTimeout(600);
const saved = await db(async ({ all }) => (await all('sessions')).map((s) => s.exercises[0].sets.map((x) => `${x.w}x${x.r}${x.done ? '' : '?'}`).join(',')));
check('progress saved on exit', saved.some((x) => x === `${wv}x10,${wv}x9`), saved.join(' '));
check('Resume workout on the Day view', await page.locator('[data-testid=start-workout]:has-text("Resume workout")').count() === 1);
await page.click('[data-testid=start-workout]'); await page.waitForSelector('[data-testid=gym]');
check('resumes at the first unfinished set', /Exercise 2 of 11/.test(await gymText()) && /Set 1 of 2/.test(await gymText()));
// do one set of ex 2, then finish early
await page.fill('input[aria-label=Reps]', '8'); await page.click('[data-testid=gym-done]'); await page.waitForTimeout(300);
await page.click('button:has-text("Skip")');
await page.click('.gym-progress'); await page.click('.sheet button:has-text("Finish early")');
await page.waitForSelector('[data-testid=gym-finish]');
const fin = (await page.locator('[data-testid=gym-finish]').innerText()).replace(/\n/g, ' ');
check('finish screen: exercises, sets, time', /2 exercises/.test(fin) && /3 sets/.test(fin) && /min/.test(fin), fin.slice(0, 140));
await page.click('button:has-text("Finish workout")'); await page.waitForSelector('text=Next time', { timeout: 10000 });
check('finish runs auto-progression', /Next time/.test(await page.locator('[data-testid=gym-finish]').innerText()));
await shot('4-finish');
await page.click('.gym-done:has-text("Done")'); await page.waitForTimeout(700);
check('workout circle checked', (await five()).join(' ').includes('Workout:Y'), (await five()).join(' '));
check('perfect day: all 5 checked', (await five()).every((x) => x.endsWith(':Y')));
await go('/goal/streak');
check('gold flame + perfect days count on streak page', await page.locator('.streak-dot.perfect').count() >= 1 && /1 perfect day/.test(await page.locator('[data-testid=perfect-days]').innerText()));
await shot('5-streak');

// ---------- same as yesterday ----------
await page.clock.setSystemTime(new Date('2026-12-02T12:30:00'));
await go('/food');
check('"Same as yesterday" chip on empty lunch', await page.locator('[data-testid=same-lunch]').count() === 1);
await page.click('[data-testid=same-lunch]'); await page.waitForTimeout(400);
check('copied with undo', (await page.locator('#meal-lunch .li').count()) === 1 && /Copied yesterday/.test(await toastText()));
check('Add food picks lunch at 12:30', await page.evaluate(() => 1) && (await (async () => { await page.click('[data-testid=add-food]'); await page.waitForTimeout(400); return /Add to Lunch/.test(await page.locator('main').innerText()); })()));

// ---------- full-screen cardio ----------
await go('/lift/cardio?date=2026-12-18');
await page.click('.card button:has-text("Start")'); await page.waitForTimeout(500);
const cf = (await page.locator('[data-testid=cardio-full]').innerText().catch(() => '')).replace(/\n/g, ' | ');
check('cardio timer goes full screen with giant instruction', /STAIRMASTER|WARM|RUN|EASY/i.test(cf), cf.slice(0, 100));
await shot('6-cardio');

// ---------- wide screen ----------
await page.setViewportSize({ width: 1280, height: 900 });
await go('/food');
const colW = await page.locator('main.app').evaluate((el) => el.getBoundingClientRect().width);
check('laptop: Meals in two columns, centered', colW <= 1000 && await page.locator('.meals-wide > aside').isVisible(), `${colW}px`);
await go('/goal');
const goalW = await page.locator('main.app').evaluate((el) => el.getBoundingClientRect().width);
check('laptop: other screens in a ~540 px column', goalW <= 560, `${goalW}px`);

log('errors:', errors.length ? errors : 'none');
log(failures ? `${failures} FAILED` : 'ALL PASSED');
await browser.close();
process.exit(failures ? 1 : 0);
