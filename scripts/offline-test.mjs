// Offline smoke test: load app online, wait for the service worker, go offline, reload, visit every tab.
import { chromium } from 'playwright-core';
const URL = process.argv[2] ?? 'http://localhost:4173/recomp/';
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
await page.goto(URL);
await page.waitForFunction(() => navigator.serviceWorker.ready.then(() => true), null, { timeout: 20000 });
await page.reload(); // let SW control the page
await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 20000 });
console.log('SW controlling:', await page.evaluate(() => !!navigator.serviceWorker.controller));
await ctx.setOffline(true);
await page.reload();
await page.waitForSelector('text=Today', { timeout: 10000 });
console.log('Offline reload OK');
for (const tab of ['Food', 'Lift', 'Goal', 'Coach', 'Today']) {
  await page.click(`.tab:has-text("${tab}")`);
  await page.waitForTimeout(600);
  const h = await page.locator('main').innerText();
  console.log(`[${tab}]`, h.slice(0, 90).replace(/\n/g, ' | '));
  await page.screenshot({ path: `${process.env.SHOTS ?? '/tmp'}/offline-${tab}.png` });
}
const fontOk = await page.evaluate(() => document.fonts.check('16px "Space Grotesk"') && document.fonts.check('16px Inter'));
console.log('Fonts available offline:', fontOk);
console.log('Errors:', errors.length ? errors : 'none');
await browser.close();
