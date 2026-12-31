// Look-and-feel test: the animated parts show the right values, stay out of the way and respect Reduce Motion.
//   npm run build && npx vite preview --port 4173, then: node scripts/look-e2e.mjs [url]
import { chromium } from 'playwright-core';
const BASE = process.argv[2] ?? 'http://localhost:4173/recomp/';
const SHOTS = process.env.SHOTS ?? '/tmp';
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
let failures = 0;
const check = (label, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${label}${extra ? ' | ' + extra : ''}`); if (!ok) failures++; };

/** What the rolling digits show: the numeral sitting at offset 0 in each window. */
const read = (page) => page.locator('[data-testid=remaining] .counter').evaluateAll((els) => els.map((el) => [...el.querySelectorAll('[data-slot]')].map((s) => {
  const w = s.getBoundingClientRect(); const n = [...s.querySelectorAll('[data-numeral]')].find((x) => Math.abs(x.getBoundingClientRect().top + x.getBoundingClientRect().height / 2 - w.top - w.height / 2) < 1.5);
  return n ? n.textContent : '?';
}).join('')));
/** Reads once the roll has stopped (slow frames stretch it); still rolling after 6 s is a failure. */
const shown = async (page) => { let v; for (let i = 0; i < 30; i++) { v = await read(page); if (!v.join().includes('?')) break; await page.waitForTimeout(200); } return v; };
const spoken = (page) => page.locator('[data-testid=remaining] .counter__sr').allInnerTexts().then((x) => x.map((t) => t.replace(/\D/g, '')));

async function run(name, opts) {
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(BASE + '#/log'); await page.waitForSelector('[data-testid=remaining] .counter'); await page.waitForTimeout(300);
  const a = await shown(page);
  check(`${name}: remaining digits match on open`, a.join() === (await spoken(page)).join() && a.length === 4, a.join(' '));
  await page.screenshot({ path: `${SHOTS}/look-${name}-log.png` });

  // log a meal the usual way; the numbers must land on the right values
  const h = page.locator('[data-testid=slot-breakfast]'); if ((await h.getAttribute('aria-expanded')) !== 'true') await h.click();
  await page.fill('[data-testid=logtext-breakfast]', '1 scoop peanut butter protein powder'); await page.click('[data-testid=parse-breakfast]');
  await page.click('[data-testid=save-breakfast]'); await page.waitForTimeout(1500);
  const b = await shown(page);
  check(`${name}: digits right after logging (-130 cal, -24 P, -5 C, -2 F)`, b.join() === (await spoken(page)).join() && [130, 24, 5, 2].every((x, i) => +a[i] - +b[i] === x), b.join(' '));
  await page.click('[aria-label="Next day"]'); await page.waitForTimeout(1200);
  const c = await shown(page); check(`${name}: digits right after changing the day`, c.join() === (await spoken(page)).join(), c.join(' '));
  await page.click('.datenav .label'); await page.waitForTimeout(800);
  // tab bar: every tab opens with one tap, right away; tapping the open tab goes back to its first screen
  const on = () => page.locator('.tab[aria-current=page]').allInnerTexts().then((x) => x.join().trim());
  const pill = () => page.locator('.tab[aria-current=page]').evaluateAll((e) => e.length === 1 && getComputedStyle(e[0]).backgroundColor === 'rgb(255, 255, 255)');
  for (const t of ['Today', 'Lift', 'Progress', 'Log']) {
    await page.click(`.tab:has-text("${t}")`); await page.waitForTimeout(60);
    const h = await page.evaluate(() => location.hash); check(`${name}: ${t} opens on the tap`, h === '#/' + t.toLowerCase() && (await on()) === t, h);
    if (t === 'Lift') {  }
    await page.waitForTimeout(900);
  }
  check(`${name}: highlight is drawn`, await pill());
  await page.locator('.tabbar').screenshot({ path: `${SHOTS}/look-${name}-tabbar.png` });
  await page.goto(BASE + '#/log/add?meal=lunch'); await page.waitForTimeout(400); await page.click('.tab:has-text("Log")'); await page.waitForTimeout(200);
  check(`${name}: tapping the open tab goes back to its first screen`, (await page.evaluate(() => location.hash)) === '#/log');
  await page.goto(BASE + '#/settings'); await page.waitForTimeout(400);
  check(`${name}: Settings highlights no tab`, (await on()) === '' && !(await pill()));
  await page.click('.tab:has-text("Log")'); await page.waitForTimeout(600); check(`${name}: highlight comes back`, (await on()) === 'Log' && (await pill()));
  const tall = await page.locator('.tab').evaluateAll((e) => e.map((x) => Math.round(x.getBoundingClientRect().height)));
  check(`${name}: tabs are at least 44 px`, tall.length === 4 && tall.every((x) => x >= 44), tall.join());
  check(`${name}: no sideways scroll`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  check(`${name}: no page errors`, !errors.length, errors.join(' / '));
  await ctx.close();
}
/** A workout: the Start button is optional and goes away; Save is big enough and saves on the first tap. */
async function finish(name, opts) {
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.clock.setFixedTime(new Date('2026-12-29T18:00:00')); // a split day with exercises
  await page.goto(BASE + '#/lift'); const ex = page.locator('.ex-card').first(); await ex.waitFor();
  const st = page.locator('.start-workout'); await st.waitFor(); await page.waitForTimeout(700); const sb = await st.boundingBox();
  check(`${name}: Start workout is full width and at least 44 px`, sb.height >= 44 && sb.width > 250, `${Math.round(sb.width)}x${Math.round(sb.height)}`);
  await st.screenshot({ path: `${SHOTS}/look-${name}-start.png` }); await st.click(); await page.waitForTimeout(300);
  check(`${name}: Start workout goes away`, (await page.locator('.start-workout').count()) === 0);
  await ex.locator('[aria-label=lb]').fill('100'); await ex.locator('[aria-label=reps]').fill('10'); await page.click('.set-done');
  await page.click('button:has-text("Finish workout")');
  const b = page.locator('.save-workout'); await b.waitFor(); await page.waitForTimeout(700);
  const box = await b.boundingBox();
  check(`${name}: Save workout is full width and at least 44 px`, box.height >= 44 && box.width > 250, `${Math.round(box.width)}x${Math.round(box.height)}`);
  await b.scrollIntoViewIfNeeded(); await b.screenshot({ path: `${SHOTS}/look-${name}-save.png` }); await page.screenshot({ path: `${SHOTS}/look-${name}-finish.png` });
  await b.click(); await page.waitForSelector('text=Workout saved');
  check(`${name}: one tap saves the workout`, true);
  check(`${name}: no page errors while finishing`, !errors.length, errors.join(' / '));
  await ctx.close();
}
await Promise.all([
  run('iphone', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }),
  finish('iphone', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }),
  run('mac', { viewport: { width: 1280, height: 860 }, deviceScaleFactor: 2 }),
  finish('mac', { viewport: { width: 1280, height: 860 }, deviceScaleFactor: 2 }),
  run('reduced', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, reducedMotion: 'reduce' }),
  finish('reduced', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, reducedMotion: 'reduce' }),
]);
console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
await browser.close(); process.exit(failures ? 1 : 0);
