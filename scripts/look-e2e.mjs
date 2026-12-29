// Look-and-feel test: the animated parts show the right values, stay out of the way and respect Reduce Motion.
//   npm run build && npx vite preview --port 4173, then: node scripts/look-e2e.mjs [url]
import { chromium } from 'playwright-core';
const BASE = process.argv[2] ?? 'http://localhost:4173/recomp/';
const SHOTS = process.env.SHOTS ?? '/tmp';
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
let failures = 0;
const check = (label, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${label}${extra ? ' | ' + extra : ''}`); if (!ok) failures++; };

/** What the rolling digits show: the numeral sitting at offset 0 in each window. */
const shown = (page) => page.locator('[data-testid=remaining] .counter').evaluateAll((els) => els.map((el) => [...el.querySelectorAll('[data-slot]')].map((s) => {
  const w = s.getBoundingClientRect(); const n = [...s.querySelectorAll('[data-numeral]')].find((x) => Math.abs(x.getBoundingClientRect().top + x.getBoundingClientRect().height / 2 - w.top - w.height / 2) < 1.5);
  return n ? n.textContent : '?';
}).join('')));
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
  check(`${name}: no sideways scroll`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  check(`${name}: no page errors`, !errors.length, errors.join(' / '));
  await ctx.close();
}
await run('iphone', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await run('mac', { viewport: { width: 1280, height: 860 }, deviceScaleFactor: 2 });
await run('reduced', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, reducedMotion: 'reduce' });
console.log(failures ? `${failures} FAILED` : 'ALL PASSED');
await browser.close(); process.exit(failures ? 1 : 0);
