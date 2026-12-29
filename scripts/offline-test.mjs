// Offline test at iPhone and Mac size: load online once, go offline, cold start, use every tab and the animated parts.
import { chromium } from 'playwright-core';
const URL = process.argv[2] ?? 'http://localhost:4173/recomp/';
const SHOTS = process.env.SHOTS ?? '/tmp';
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
let failures = 0;
const check = (label, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${label}${extra ? ' | ' + extra : ''}`); if (!ok) failures++; };
async function run(name, opts) {
  const ctx = await browser.newContext({ deviceScaleFactor: 2, ...opts });
  const page = await ctx.newPage();
  const errors = [], outside = new Set();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => { const u = r.url(); if (/^https?:/.test(u) && !u.startsWith(new globalThis.URL(URL).origin)) outside.add(new globalThis.URL(u).host); });
  await page.clock.setFixedTime(new Date('2026-12-29T18:00:00')); // a split day, so there is a workout to save
  await page.goto(URL); await page.evaluate(() => navigator.serviceWorker.ready.then(() => 1)); await page.reload();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 20000 });
  await ctx.setOffline(true); await page.goto('about:blank'); await page.goto(URL + '#/log');
  await page.waitForSelector('[data-testid=remaining] .counter', { timeout: 10000 }); check(`${name}: opens offline`, true);
  check(`${name}: header lines load offline`, await page.waitForSelector('.topographic-flow[data-ready=true]', { state: 'attached', timeout: 8000 }).then(() => true, () => false));
  const h = page.locator('[data-testid=slot-breakfast]'); if ((await h.getAttribute('aria-expanded')) !== 'true') await h.click();
  await page.fill('[data-testid=logtext-breakfast]', '1 scoop peanut butter protein powder'); await page.click('[data-testid=parse-breakfast]'); await page.click('[data-testid=save-breakfast]'); await page.waitForTimeout(600);
  check(`${name}: a meal logs offline`, /Peanut butter protein/.test(await page.locator('#meal-breakfast').innerText()));
  await page.screenshot({ path: `${SHOTS}/offline-${name}-log.png` });
  await page.click('.tab:has-text("Progress")'); await page.waitForTimeout(500); check(`${name}: Progress opens offline`, (await page.locator('main').innerText()).length > 60);
  await page.fill('[aria-label="Today\'s weight"]', '187.5'); await page.click('[data-testid=save-weight]'); await page.waitForTimeout(400); check(`${name}: a weigh-in saves offline`, /187\.5/.test(await page.locator('[data-testid=weight-card]').innerText()));
  await page.click('.tab:has-text("Lift")'); const ex = page.locator('.ex-card').first(); await ex.waitFor();
  check(`${name}: Start workout button shows offline`, (await page.locator('.start-workout').count()) === 1);
  await ex.locator('[aria-label=lb]').fill('100'); await ex.locator('[aria-label=reps]').fill('10'); await page.click('.set-done');
  await page.click('button:has-text("Finish workout")'); await page.click('.save-workout');
  check(`${name}: a workout saves offline`, await page.waitForSelector('text=Workout saved', { timeout: 5000 }).then(() => true, () => false));
  check(`${name}: nothing loaded from another site`, outside.size === 0, [...outside].join());
  check(`${name}: no page errors`, !errors.length, errors.join(' / '));
  await ctx.close();
}
await Promise.all([run('iphone', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }), run('mac', { viewport: { width: 1280, height: 860 } })]);
console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
await browser.close(); process.exit(failures ? 1 : 0);
