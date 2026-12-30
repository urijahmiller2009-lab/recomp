// The 3D muscle body on Lift, at iPhone, Mac and Reduce Motion. npm run build && npx vite preview --port 4173, then: node scripts/body-e2e.mjs [url]
import { chromium } from 'playwright-core';
const BASE = process.argv[2] ?? 'http://localhost:4173/recomp/', SHOTS = process.env.SHOTS ?? '/tmp';
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--use-angle=metal'] });
let failures = 0;
const check = (l, ok, x = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${l}${x !== '' ? ' | ' + x : ''}`); if (!ok) failures++; };
const NOW = new Date('2026-12-29T16:00:00'); // a split day
const orange = (loc) => loc.evaluate((c) => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0, all = 0; for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 200) continue; all++; if (d[i] - d[i + 2] > 90) n++; } return { n, all }; });
async function open(opts, init) {
  const ctx = await browser.newContext(opts), page = await ctx.newPage(), errors = [], glb = [];
  page.on('pageerror', (e) => errors.push(e.message)); page.on('request', (r) => r.url().includes('.glb') && glb.push(r.url()));
  if (init) await page.addInitScript(init);
  await page.clock.setFixedTime(NOW); await page.goto(BASE + '#/lift'); await page.waitForSelector('[data-testid=today-body]');
  return { ctx, page, errors, glb };
}
async function run(name, opts) {
  const { ctx, page, errors, glb } = await open(opts), c = (l, ok, x) => check(`${name}: ${l}`, ok, x), wait = (n = 750) => page.waitForTimeout(n);
  const today = page.locator('[data-testid=today-body] canvas'), sheet = page.locator('.sheet');
  await page.waitForSelector('[data-testid=today-body] [data-ready=yes]'); await wait();
  const a = await orange(today); c('body is drawn, planned muscles only faint', a.all > 5000 && a.n < a.all * 0.05, JSON.stringify(a));
  c('says its muscles out loud', /front and back: .*lats/.test(await today.getAttribute('aria-label')));
  await page.locator('button:has-text("Done, set 1")').click(); await wait(); await page.locator('button:has-text("Done, set 2")').click(); await wait(900);
  const b = await orange(today); c('fills in as sets are checked', b.n > a.n + 500, `${a.n} to ${b.n}`);
  await page.click('.toast .undo'); await wait(); const u = await orange(today); c('undo takes the color back', u.n < b.n, u.n); await page.locator('button:has-text("Done, set 2")').click(); await wait(900);
  // turning it must not change the day
  await today.scrollIntoViewIfNeeded(); const box = await today.boundingBox(), before = await today.evaluate((x) => x.toDataURL().length + x.toDataURL().slice(2000, 9000));
  await page.mouse.move(box.x + 60, box.y + 100); await page.mouse.down(); await page.mouse.move(box.x + 200, box.y + 104, { steps: 6 }); await page.mouse.up(); await wait();
  c('dragging turns it, same day', before !== await today.evaluate((x) => x.toDataURL().length + x.toDataURL().slice(2000, 9000)) && !(await sheet.count()) && !page.url().includes('date='));
  // exercise view
  await page.locator('.body-thumb').scrollIntoViewIfNeeded(); await page.locator('.body-thumb').click(); await page.waitForSelector('[data-testid=exercise-view] [data-ready=yes]'); await wait(900);
  const ev = sheet.locator('canvas'); c('exercise view: main and helping muscles', (await sheet.locator('.mus-row').count()) >= 1 && (await orange(ev)).n > 1000, (await sheet.locator('.mus-row').allInnerTexts()).join(' / ').replace(/\n/g, ' '));
  c('44 px buttons', (await sheet.locator('button').evaluateAll((x) => x.map((e) => Math.round(e.getBoundingClientRect().height)))).every((h) => h >= 44));
  await page.screenshot({ path: `${SHOTS}/body-${name}-exercise.png` });
  await sheet.locator('[aria-label="See the other side"]').click(); await wait(900); c('other side', await sheet.locator('[aria-label="Turn back"]').count() === 1); await sheet.locator('[aria-label="Turn back"]').click(); await wait(900);
  await sheet.locator('[aria-label="Zoom in"]').click(); await wait(); await sheet.locator('[aria-label="Zoom out"]').click(); await wait();
  // tap the brightest muscle on the body itself
  const hit = await ev.evaluate((x) => { const w = x.width, h = x.height, d = x.getContext('2d').getImageData(0, 0, w, h).data; let sx = 0, sy = 0, n = 0; for (let y = 0; y < h; y += 3) for (let X = 0; X < w / 2; X += 3) { const i = (y * w + X) * 4; if (d[i + 3] > 200 && d[i] - d[i + 2] > 120) { sx += X; sy += y; n++; } } const r = x.getBoundingClientRect(); return { x: r.left + (sx / n) * r.width / w, y: r.top + (sy / n) * r.height / h }; });
  const main = (await sheet.locator('.mus-row .chip.on').allInnerTexts()); await page.mouse.click(hit.x, hit.y); await page.waitForSelector('[data-testid=muscle-view]'); await wait(900);
  const title = (await sheet.locator('h2').innerText()).trim(); c('tapping a lit muscle opens it', main.includes(title), title);
  c('muscle view: sets, freshness, exercises', /sets this week/.test(await sheet.innerText()) && /Trained today/.test(await sheet.innerText()) && (await sheet.locator('.group-body .row-item').count()) >= 5);
  await page.screenshot({ path: `${SHOTS}/body-${name}-muscle.png` });
  await sheet.locator('[aria-label=Back]').click(); await wait(400); c('back goes to the exercise', await page.locator('[data-testid=exercise-view]').count() === 1); await sheet.locator('[aria-label=Close]').click();
  // map
  const kept = await orange(today); await page.click('.lift-tabs button:has-text("Muscles")'); const mapBox = page.locator('[data-testid=muscle-map]'); await mapBox.scrollIntoViewIfNeeded(); await mapBox.locator('summary').click(); await wait(400);
  const rows = await mapBox.locator('.row-item').allInnerTexts(); c('weekly map counts the sets', rows.length === 19 && rows.some((r) => /^Lats\n2 of 8 sets/.test(r)), rows[0].replace('\n', ' '));
  await mapBox.locator('text=Freshness').click(); await wait(); const fr = await mapBox.locator('.row-item').allInnerTexts(); c('freshness lists every muscle', fr.length === 19 && fr.some((r) => /Recovering|Just worked/.test(r)) && fr.some((r) => /Quads\nRested/.test(r)), fr[0].replace('\n', ' '));
  await page.screenshot({ path: `${SHOTS}/body-${name}-map.png` });
  // the other tabs, then back to the same workout
  await page.click('.lift-tabs button:has-text("Week")'); c('week tab lists 7 days', await page.locator('.group:has-text("This week") .row-item').count() === 7);
  await page.click('.lift-tabs button:has-text("History")'); c('history tab', /Recent workouts/i.test(await page.locator('main').innerText()) && !(await page.locator('.ex-card').isVisible()));
  await page.click('.lift-tabs button:has-text("Workout")'); await wait(); c('workout kept its place and its picture', JSON.stringify(await orange(today)) === JSON.stringify(kept) && kept.n > 0 && await page.locator('.ex-card').isVisible());
  // finish
  await page.locator('button:has-text("Finish workout")').click(); await page.locator('button:has-text("Save workout")').click(); await page.waitForSelector('[data-testid=done-body] [data-ready=yes]'); await wait(900);
  c('finish screen shows what was worked', (await orange(page.locator('[data-testid=done-body] canvas'))).n > 300); await page.screenshot({ path: `${SHOTS}/body-${name}-finish.png` });
  c('no AI review', !/AI (session )?review/i.test(await sheet.innerText())); await page.locator('.sheet [aria-label=Close]').click(); c('nothing scrolls sideways', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  c('model downloaded once', glb.length === 1, glb.length);
  // no connection
  await page.evaluate(() => navigator.serviceWorker.ready); await page.reload(); await page.waitForTimeout(2500); await ctx.setOffline(true); await page.reload(); await page.waitForSelector('[data-testid=today-body] [data-ready=yes]', { timeout: 15000 }); await wait();
  c('works offline', (await orange(today)).all > 5000);
  c('no page errors', !errors.length, errors.join()); await ctx.close();
}
async function noGl() {
  const { ctx, page, errors } = await open({ viewport: { width: 390, height: 844 } }, () => { const g = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (t, ...a) { return /webgl/.test(t) ? null : g.call(this, t, ...a); }; });
  await page.waitForSelector('[data-testid=today-body] [data-ready=no]'); check('no 3D: still picture instead', await page.locator('[data-testid=today-body] img').evaluate(async (i) => { await i.decode(); return i.naturalWidth > 100; }));
  await page.locator('.body-thumb').click(); await page.locator('.sheet .chip').first().click(); await page.waitForSelector('[data-testid=muscle-view]'); check('no 3D: muscles still open by name', true); check('no 3D: no page errors', !errors.length, errors.join()); await ctx.close();
}
const phone = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
const jobs = [['iphone', () => run('iphone', phone)], ['mac', () => run('mac', { viewport: { width: 1280, height: 860 } })], ['calm', () => run('calm', { ...phone, reducedMotion: 'reduce' })], ['no 3D', noGl]];
await Promise.all(jobs.map(([n, f]) => f().catch((e) => check(`${n}: finished`, false, e.message.split('\n').slice(0, 3).join(' ')))));
console.log(failures ? `${failures} FAILED` : 'ALL PASSED'); await browser.close(); process.exit(failures ? 1 : 0);
