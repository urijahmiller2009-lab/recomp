// End-to-end test of the rebuilt app: Food diary + Add Food (search, restaurants, barcode, photo), Lift, Progress.
// Claude and Open Food Facts are mocked (no key, no money, no network dependency).
import { chromium } from 'playwright-core';
const BASE = process.argv[2] ?? 'http://localhost:4173/recomp/';
const SHOTS = process.env.SHOTS ?? '/tmp';
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
const page = await ctx.newPage();
await page.clock.install({ time: new Date('2026-12-01T12:30:00') });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' && !/service ?worker|Failed to load resource|websocket/i.test(m.text())) errors.push(m.text()); });
page.on('dialog', (d) => { errors.push('dialog: ' + d.message()); d.accept(); });
let failures = 0, n = 0;
const log = (...a) => console.log(...a);
const check = (label, ok, extra = '') => { log(`${ok ? 'PASS' : 'FAIL'} ${label}${extra ? ' | ' + extra : ''}`); if (!ok) failures++; };
const shot = (x) => page.screenshot({ path: `${SHOTS}/app-${x}.png` });
const go = async (h) => { await page.goto(BASE + '#' + h + (h.includes('?') ? '&' : '?') + `n=${++n}`); await page.waitForTimeout(600); };
const text = (sel) => page.locator(sel).first().innerText().catch(() => '');
// mocks
await page.route('https://api.anthropic.com/v1/messages', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ content: [{ type: 'text', text: JSON.stringify({ readable: true, restaurant: '', date: null, items: [
  { name: 'Grilled chicken breast', quantity: 1, serving: 'about 6 oz', kcal: 280, protein_g: 52, carbs_g: 0, fat_g: 6, confidence: 'medium', assumes: 'palm-sized x2' },
  { name: 'White rice', quantity: 1, serving: 'about 1 cup', kcal: 205, protein_g: 4, carbs_g: 45, fat_g: 0.4, confidence: 'medium', assumes: 'one cup' }] }) }] }) }));
await page.route(/openfoodfacts\.org\/api/, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ status: 1, code: '0818290012345', product: { product_name: 'Chobani Greek Yogurt Drink', brands: 'Chobani', serving_size: '1 bottle (207 ml)', serving_quantity: 207, nutriments: { 'energy-kcal_serving': 140, proteins_serving: 15, carbohydrates_serving: 16, fat_serving: 2 } } }) }));

await page.goto(BASE); await page.waitForSelector('.tabbar');
const tabs = await page.locator('.tab').allInnerTexts();
check('4 tabs: Today, Log, Lift, Progress', tabs.map((t) => t.trim()).join(',') === 'Today,Log,Lift,Progress', tabs.join(','));
check('first open lands on Today', page.url().endsWith('#/today')); await page.click('.tab:has-text("Log")'); await page.waitForSelector('[data-testid=remaining]'); await page.waitForTimeout(600);
check('log: rings (cal, protein, carbs, fat)', /cal left[\s\S]*protein left[\s\S]*carbs left[\s\S]*fat left/.test(await text('[data-testid=remaining]')));
await go('/log/add?meal=lunch');
check('no streaks, checkmarks, coach or receipts', !/streak|Scan receipt|Coach|of 5/i.test(await page.locator('body').innerText()));
await shot('1-diary');

// search: generic + restaurant
await page.waitForSelector('.search input');
await page.waitForFunction(async () => true);
await page.fill('.search input', 'chipotle chicken'); await page.waitForTimeout(900);
const rows = await page.locator('.row-item').allInnerTexts();
check('search finds restaurant items ("chipotle chicken")', rows.some((r) => /Chicken/.test(r) && /Chipotle/.test(r)), rows.slice(0, 3).join(' / ').replace(/\n/g, ' '));
await page.locator('.row-item:has-text("Chipotle")').first().click();
await page.waitForSelector('.sheet');
check('food sheet: amount + macros + Add', /Add to Lunch/.test(await text('.sheet')));
await page.click('.sheet button:has-text("Add to Lunch")'); await page.waitForTimeout(600);
check('logged to lunch, back on diary', /Chipotle|Chicken/.test(await text('#meal-lunch')));
await page.waitForSelector('[data-testid=remaining]');

// USDA generic (offline database finishes loading in the background)
await page.waitForTimeout(1000);
await go('/log/add?meal=dinner');
await page.fill('.search input', 'chicken breast'); await page.locator('.row-item:has-text("Generic")').first().waitFor({ timeout: 20000 }).catch(() => {});
check('generic foods (USDA, offline)', (await page.locator('.row-item:has-text("Generic")').count()) > 0);

// restaurants tab
await page.fill('.search input', '');
await page.click('.seg button:has-text("Restaurants")'); await page.waitForTimeout(500);
const rests = await page.locator('.row-item').allInnerTexts();
check('restaurants list (local + chains)', ['Viva Chicken', 'Ilios Noche', 'Ilios Crafted Greek', 'The Greek Grill', 'Chipotle', 'MOD Pizza', 'Chick-fil-A'].every((r) => rests.some((x) => x.includes(r))), `${rests.length} restaurants`);
await page.locator('.row-item:has-text("Viva Chicken")').first().click(); await page.waitForTimeout(400);
const viva = await page.locator('main').innerText();
check('menu grouped by category, estimates marked', /ROTISSERIE CHICKEN/i.test(viva) && /skin on/.test(viva) && /estimate/.test(viva));
await shot('2-restaurant');

// quick add + undo remove
await go('/log/add?meal=snack');
await page.fill('.search input', 'zzz'); await page.waitForTimeout(400);
await page.click('.row-item:has-text("Quick add calories")');
await page.fill('.sheet label:has-text("Protein g") input', '30'); await page.fill('.sheet label:has-text("Carbs g") input', '20');
await page.keyboard.press('Enter'); await page.waitForTimeout(600);
const openSlot = async (m) => { const h = page.locator(`[data-testid=slot-${m}]`); if ((await h.getAttribute('aria-expanded')) !== 'true') await h.click(); await page.waitForTimeout(200); };
await openSlot('snack');
check('quick add (Enter saves)', /Quick add/.test(await text('#meal-snack')));
await page.locator('#meal-snack .row-item').first().click(); await page.click('.sheet button:has-text("Remove")'); await page.waitForTimeout(300);
check('remove -> undo toast', /Removed/.test(await text('.toast')));
await page.click('.toast .undo'); await page.waitForTimeout(500);
await openSlot('snack');
check('undo brings it back', /Quick add/.test(await text('#meal-snack')));

// water
await page.click('[data-testid=water-16]'); await page.waitForTimeout(300);
check('water +16', /16 of \d+ oz/.test(await text('#water')));

// barcode (typed number, mocked Open Food Facts) -> straight to Add
await go('/log/scan?meal=breakfast');
await page.fill('input[placeholder^="Or type the barcode"]', '0818290012345'); await page.click('button:has-text("Look up")');
await page.waitForSelector('.sheet:has-text("Chobani")', { timeout: 8000 });
await page.click('.sheet button:has-text("Add to Breakfast")'); await page.waitForTimeout(600);
await openSlot('breakfast');
check('barcode -> one tap to log', /Chobani/.test(await text('#meal-breakfast')));

// photo estimate (mocked Claude)
await page.evaluate(async () => { const idb = await new Promise((res) => { const r = indexedDB.open('recomp'); r.onsuccess = () => res(r.result); }); const tx = idb.transaction('settings', 'readwrite'); const st = tx.objectStore('settings'); const g = st.get('main'); g.onsuccess = () => st.put({ ...g.result, apiKey: 'sk-ant-test-not-real' }); await new Promise((r) => (tx.oncomplete = r)); });
await go('/log/photo?meal=dinner');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEklEQVR4nGP4z8CAFWEXHbQSACj/D/H4TdkkAAAAAElFTkSuQmCC', 'base64');
await page.setInputFiles('[data-testid=photo-library]', { name: 'plate.png', mimeType: 'image/png', buffer: png });
await page.click('button:has-text("Estimate macros")');
await page.waitForSelector('[data-testid=photo-item]', { timeout: 8000 });
check('photo -> foods with macros', (await page.locator('[data-testid=photo-item]').count()) === 2 && /485/.test(await text('[data-testid=photo-totals]')));
await page.click('button:has-text("Log 485 cal")'); await page.waitForTimeout(600);
await openSlot('dinner');
check('photo items logged to dinner', /Grilled chicken breast/.test(await text('#meal-dinner')));
await shot('3-diary-after');

// Lift
await page.click('.tab:has-text("Lift")'); await page.waitForTimeout(900);
check('Lift: today\'s workout + 5 tabs', (await page.locator('.ex-card').count()) === 1 && (await page.locator('[data-testid=exercise-list] .row-item').count()) > 5 && (await page.locator('.lift-tabs button').allInnerTexts()).join() === 'Workout,Week,Calendar,Muscles,History');
check('no readiness pop-ups', !/readiness/i.test(await page.locator('main').innerText()) && (await page.locator('.sheet').count()) === 0);
await page.fill('.ex-card [aria-label=lb]', '100'); await page.fill('.ex-card [aria-label=reps]', '10');
await page.click('.set-done'); await page.waitForTimeout(400);
check('set logged, rest ring starts, no pop-ups', /100 x 10/.test(await text('.ex-card .sets')) && (await page.locator('.sheet').count()) === 0 && (await page.locator('[data-testid=rest]').count()) === 1);
await page.click('button:has-text("Add exercise")');
await page.fill('.sheet .search input', 'hammer'); await page.waitForTimeout(300);
const ex = await page.locator('.sheet .row-item').allInnerTexts();
check('exercise library (Crunch): search "hammer"', ex.length >= 3, ex.slice(0, 3).join(' / ').replace(/\n/g, ' '));
await page.click('.sheet .chip:has-text("Cardio")'); await page.fill('.sheet .search input', '');
check('library has cardio machines', (await page.locator('.sheet .row-item:has-text("StairMaster")').count()) > 0);
await page.keyboard.press('Escape');
await shot('4-lift');

// Progress
await page.click('.tab:has-text("Progress")'); await page.waitForTimeout(600);
await page.fill('[aria-label="Today\'s weight"]', '186'); await page.click('[data-testid=save-weight]'); await page.waitForTimeout(500);
check('weigh-in saves', /186\.0/.test(await text('[data-testid=weight-card]')));
check('no body-fat number on the Body screen', !/body fat|%/i.test((await page.locator('main').innerText()).replace(/Bod Pod and DEXA tests/, '')));
await page.click('[data-testid=tests] summary'); await page.click('[data-testid=add-test]');
await page.fill('input[aria-label="Test weight"]', '186'); await page.fill('input[aria-label="Body fat"]', '15'); await page.click('.sheet .btn.primary'); await page.waitForTimeout(500);
check('a real Bod Pod test can still be saved', /15\.0%/.test(await text('[data-testid=tests]')) && /158 lb lean/.test(await text('[data-testid=tests]')));
await shot('5-progress');

// Settings
await page.click('button[aria-label=Settings]'); await page.waitForTimeout(500);
const st = await page.locator('.toptabs').innerText();
check('Settings trimmed (no Coach / Meds tabs)', !/Coach|Meds/.test(st) && /AI photos/.test(st), st.replace(/\n/g, ' '));

// laptop width
await page.setViewportSize({ width: 1280, height: 900 }); await go('/log');
const w = await page.locator('main.app').evaluate((el) => el.getBoundingClientRect().width);
check('laptop: uses the wide layout', w >= 1200, `${w}px`);

log('errors:', errors.length ? errors : 'none');
log(failures ? `${failures} FAILED` : 'ALL PASSED');
await browser.close();
process.exit(failures ? 1 : 0);
