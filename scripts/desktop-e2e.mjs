// Drives the packaged Mac app against a URL and checks it writes today.json for the widget.
import { _electron as electron } from 'playwright-core';
import fs from 'fs'; import os from 'os'; import path from 'path'; import { fileURLToPath } from 'url';
const url = process.argv[2] || 'http://localhost:4173/recomp/';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'recomp-desktop-'));
const exe = fileURLToPath(new URL('../desktop/out/Recomp-darwin-arm64/Recomp.app/Contents/MacOS/Recomp', import.meta.url));
const app = await electron.launch({ executablePath: exe, env: { ...process.env, RECOMP_URL: url, RECOMP_TEST_DIR: dir } });
const page = await app.firstWindow();
const file = path.join(dir, 'today.json');
const read = () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };
const wait = async (ok, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { const j = read(); if (j && ok(j)) return j; await new Promise((r) => setTimeout(r, 300)); } return read(); };
let fail = 0; const check = (name, ok, info = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${info ? ' | ' + info : ''}`); if (!ok) fail++; };
// first run may show onboarding; the bridge runs regardless once settings exist
const first = await wait((j) => j.target.kcal > 0);
check('writes today.json on launch', !!first && first.target.kcal > 0, JSON.stringify(first));
await page.locator('.tab:has-text("Log")').click(); await page.locator('[data-testid=water]').waitFor();
const btn = page.locator('[data-testid^="water-"]').first();
if (await btn.count()) {
  const id = await btn.getAttribute('data-testid'); const n = Number(id.split('-')[1]);
  await btn.click();
  const after = await wait((j) => j.water.oz >= (first?.water.oz ?? 0) + n);
  check(`water +${n} reaches the file`, after.water.oz === (first?.water.oz ?? 0) + n, `${after.water.oz} / ${after.water.goal} oz`);
} else check('water button visible', false, await page.url());
check('date is today', first?.date === new Date().toLocaleDateString('en-CA'), first?.date);
check('page has no desktop bridge leak of node', await page.evaluate(() => typeof window.require === 'undefined' && typeof window.process === 'undefined'));
const size = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds());
const b = await size(); check('opens wide', b.width >= 1200 || b.width >= await page.evaluate(() => screen.availWidth) - 5, `${b.width}x${b.height}`);
check('Log is side by side', await page.evaluate(() => { const c = document.querySelector('.checkin')?.getBoundingClientRect(), m = document.querySelector('[data-testid=remaining]')?.getBoundingClientRect(); return !!c && !!m && c.left > m.right && c.top < m.bottom; }));
await page.screenshot({ path: `${process.env.SHOTS ?? os.tmpdir()}/desktop-log.png` });
await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1000, 700));
await app.close();
const again = await electron.launch({ executablePath: exe, env: { ...process.env, RECOMP_URL: url, RECOMP_TEST_DIR: dir } }); await again.firstWindow();
const c = await again.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds()); check('reopens at the size you left it', c.width === 1000 && c.height === 700, `${c.width}x${c.height}`);
await again.close(); fs.rmSync(dir, { recursive: true, force: true });
console.log(fail ? `${fail} FAILED` : 'ALL PASSED'); process.exit(fail ? 1 : 0);
