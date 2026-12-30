// Supplement check-off on Log, at iPhone and Mac size. npm run build && npx vite preview --port 4173, then: node scripts/supps-e2e.mjs [url]
import { chromium } from 'playwright-core';
const BASE = process.argv[2] ?? 'http://localhost:4173/recomp/', SHOTS = process.env.SHOTS ?? '/tmp';
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
let failures = 0;
const check = (l, ok, x = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${l}${x ? ' | ' + x : ''}`); if (!ok) failures++; };
const idb = (page, t, row) => page.evaluate(([t, row]) => new Promise((ok) => { const q = indexedDB.open('recomp'); q.onsuccess = () => { const o = q.result.transaction(t, 'readwrite').objectStore(t), g = row ? o.put(row) : o.getAll(); g.onsuccess = () => { q.result.close(); ok(g.result); }; }; }), [t, row]);
const supp = (id, name, p = {}) => ({ id, name, kind: 'supp', when: 'daily', on: true, ...p });
async function run(name, opts) {
  const ctx = await browser.newContext(opts), page = await ctx.newPage(), errors = []; page.on('pageerror', (e) => errors.push(e.message));
  const box = page.locator('[data-testid=supps]'), head = async () => (await box.locator('[data-testid=supps-count]').innerText()).trim(), wait = () => page.waitForTimeout(350);
  await page.goto(BASE + '#/log'); await page.waitForSelector('[data-testid=remaining]'); await page.waitForTimeout(800);
  check(`${name}: hidden when no daily supplements are set`, !(await box.count()));
  await idb(page, 'kv', { key: 'supps', value: [supp('med', 'A medicine', { kind: 'med' }), supp('pp', 'Protein powder', { when: 'needProtein' }), supp('off', 'Switched off', { on: false }), supp('mg', 'Magnesium L-threonate 145 mg'), supp('o3', 'Fish oil 1000 mg'), supp('d3', 'Vitamin D3 125 mcg (5000 IU)')] });
  await page.reload(); await box.waitFor();
  check(`${name}: only the three daily supplements`, (await box.locator('[role=checkbox]').allInnerTexts()).join() === 'Magnesium L-threonate 145 mg,Fish oil 1000 mg,Vitamin D3 125 mcg (5000 IU)' && (await head()) === '0 / 3', await head());
  const sizes = await box.locator('button').evaluateAll((x) => x.map((b) => b.getBoundingClientRect().height)); check(`${name}: 44 px or more, nothing scrolls sideways`, sizes.every((h) => h >= 44) && await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const fish = box.locator('[role=checkbox]', { hasText: 'Fish oil' });
  await fish.click(); await wait(); check(`${name}: one tap checks it`, (await head()) === '1 / 3' && (await fish.getAttribute('aria-checked')) === 'true');
  await box.scrollIntoViewIfNeeded(); await box.screenshot({ path: `${SHOTS}/supps-${name}.png` });
  await page.reload(); await box.waitFor(); await wait(); check(`${name}: still checked after reopening`, (await head()) === '1 / 3');
  await fish.click(); await wait(); check(`${name}: a second tap takes it off`, (await head()) === '0 / 3' && !(await idb(page, 'suppLog')).length);
  await fish.click(); await wait(); await box.locator('text=Mark all taken').click(); await wait(); check(`${name}: mark all`, (await head()) === '3 / 3' && !(await box.locator('text=Mark all taken').count()));
  await page.click('.toast .undo'); await wait(); check(`${name}: undo keeps the one checked before`, (await head()) === '1 / 3');
  await page.click('[aria-label="Previous day"]'); await page.waitForTimeout(500); check(`${name}: yesterday starts empty`, (await head()) === '0 / 3');
  await fish.click(); await wait(); const log = await idb(page, 'suppLog'); check(`${name}: yesterday is saved on its own day, ready to sync`, log.length === 2 && new Set(log.map((x) => x.date)).size === 2 && log.every((x) => x.dirty === 1));
  await page.click('[aria-label="Next day"]'); await wait(); await page.click('[aria-label="Next day"]'); await page.waitForTimeout(500); check(`${name}: not on future days`, !(await box.count()));
  if (!process.argv[3]) { await page.goto(BASE + '#/log'); await page.evaluate(() => navigator.serviceWorker.ready); await page.reload(); await page.waitForTimeout(2500); await ctx.setOffline(true); await page.reload(); await box.waitFor(); await box.locator('[role=checkbox]').first().click(); await wait(); check(`${name}: works offline`, (await head()) === '2 / 3'); }
  check(`${name}: no page errors`, !errors.length, errors.join()); await ctx.close();
}
await Promise.all([run('iphone', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }), run('mac', { viewport: { width: 1280, height: 860 } })]);
console.log(failures ? `${failures} FAILED` : 'ALL PASSED'); await browser.close(); process.exit(failures ? 1 : 0);
