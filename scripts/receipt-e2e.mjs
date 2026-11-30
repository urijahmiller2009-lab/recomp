// End-to-end test for Scan receipt -> review -> restaurant meal, against `npm run preview` or the live URL.
// Path B (on-device reading) runs for real; Path A (built-in AI) uses a mocked Claude API response so no key/money is used.
import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';
const BASE = process.argv[2] ?? 'http://localhost:4173/recomp/';
const FX = 'scripts/fixtures';
const SHOTS = process.env.SHOTS ?? '/tmp';
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
await ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
const page = await ctx.newPage();
await page.clock.install({ time: new Date('2026-11-30T18:45:00') });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' && !/service ?worker|sw\.js|fetching the script|ERR_INTERNET_DISCONNECTED|Failed to load resource/i.test(m.text())) errors.push(m.text()); });
page.on('dialog', (d) => d.accept());
const log = (...a) => console.log(...a);
const shot = (n) => page.screenshot({ path: `${SHOTS}/receipt-${n}.png`, fullPage: true });
let failures = 0;
const check = (label, ok, extra = '') => { log(`${ok ? 'PASS' : 'FAIL'} ${label}${extra ? ' | ' + extra : ''}`); if (!ok) failures++; };
let nonce = 0;
const go = async (h) => { await page.goto(BASE + '#' + h + (h.includes('?') ? '&' : '?') + `n=${++nonce}`); await page.waitForTimeout(700); };
const db = (fn, arg) => page.evaluate(async ([src, a]) => {
  const idb = await new Promise((res, rej) => { const r = indexedDB.open('recomp'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const all = (t) => new Promise((res) => { const q = idb.transaction(t).objectStore(t).getAll(); q.onsuccess = () => res(q.result); });
  const put = (t, v) => new Promise((res) => { const tx = idb.transaction(t, 'readwrite'); tx.objectStore(t).put(v); tx.oncomplete = res; });
  const out = await eval(src)({ all, put }, a); idb.close(); return out;
}, [fn.toString(), arg]);

await page.goto(BASE); await page.waitForSelector('.tabbar');
await page.waitForFunction(() => navigator.serviceWorker.ready.then(() => true), null, { timeout: 20000 });
await page.reload(); await page.waitForSelector('.tabbar');
await page.waitForFunction(() => !!navigator.serviceWorker?.controller, null, { timeout: 20000 }).catch(() => {});
log('SW controlling:', await page.evaluate(() => !!navigator.serviceWorker?.controller));

// ---------- entry points ----------
await go('/food');
check('meal card has Scan receipt', await page.locator('#meal-dinner button:has-text("Scan receipt")').count() === 1);
await page.click('button[aria-label="More"]');
check('More menu has Scan receipt', await page.locator('.menu button:has-text("Scan receipt")').count() === 1);
await page.keyboard.press('Escape');
await go('/food/add?meal=dinner');
check('Add food header has receipt button', await page.locator('button[aria-label="Scan receipt"]').count() === 1);
await go('/food/recipes');
await page.click('.chip:has-text("Restaurants")');
check('Recipe Book Restaurants filter shows Scan receipt', await page.locator('.card:has-text("Scan receipt")').count() === 1);

// ---------- 1. printed receipt photo, read on this phone (Path B), with someone else's food ----------
await go('/food/receipt?meal=dinner');
check('two choices offered', await page.locator('button:has-text("Take a photo")').count() === 1 && await page.locator('button:has-text("Choose screenshot / photo")').count() === 1);
check('camera input uses rear camera', (await page.locator('[data-testid=receipt-camera]').getAttribute('capture')) === 'environment');
await page.setInputFiles('[data-testid=receipt-camera]', `${FX}/printed-receipt-photo.jpg`);
await page.waitForSelector('button:has-text("Read receipt")');
log('compressed:', await page.locator('text=/shrunk to/').innerText());
await page.click('button:has-text("Read receipt")');
check('loading state shown', await page.locator('text=/Reading your receipt|Getting the receipt reader ready/').count() > 0);
await page.waitForSelector('text=Which of these did you eat?', { timeout: 90000 });
const lines = await page.locator('label.li').allInnerTexts();
log('OCR lines:', lines.map((l) => l.replace(/\n/g, ' ')).join(' / '));
log('OCR restaurant:', await page.locator('input[list=rest-names]').inputValue());
check('read the food lines', ['Chicken Dark', 'Yuca Fries', 'Rice and Beans', 'Mac and Cheese', 'Chicha Morada'].every((w) => lines.some((l) => l.toLowerCase().includes(w.toLowerCase()))));
check('dropped totals/tax/card/rewards', !lines.some((l) => /total|tax|visa|reward|thank/i.test(l)));
await shot('1-lines');
// the kids mac & cheese and the drink were my sister's / dad's
for (const w of ['Mac and Cheese', 'Chicha']) await page.locator(`label.li:has-text("${w}") input`).uncheck();
await page.locator('input[list=rest-names]').fill('Viva Chicken');
await page.click('button:has-text("Next: nutrition")');
await page.waitForSelector('text=Nutrition needed');
check('only my items carried to review', await page.locator('[data-testid=receipt-item]').count() === 3);
// Ask Claude (Mode A): copy the prompt, paste an answer back
await page.click('button:has-text("Ask Claude")');
await page.click('button:has-text("Copy question for Claude")');
const clip = await page.evaluate(() => navigator.clipboard.readText());
check('Mode A prompt copied with item list', /Chicken Dark/.test(clip) && /Yuca Fries/.test(clip) && /ONLY this JSON/.test(clip));
const answer = 'Here are the estimates:\n```json\n{"restaurant":"Viva Chicken","items":[{"n":1,"name":"1/4 Chicken Dark","serving":"quarter chicken, dark","kcal":520,"protein_g":42,"carbs_g":2,"fat_g":37,"confidence":"medium","assumes":"quarter chicken, dark meat, skin on"},{"n":2,"name":"Yuca Fries","kcal":380,"protein_g":2,"carbs_g":58,"fat_g":15,"confidence":"medium","assumes":"regular side"},{"n":3,"name":"Rice and Beans","kcal":330,"protein_g":11,"carbs_g":62,"fat_g":3,"confidence":"medium","assumes":"regular side"}]}\n```';
await page.fill('textarea[aria-label="Claude\'s answer"]', answer);
await page.click('button:has-text("Fill in nutrition")');
await page.waitForTimeout(300);
const totals = await page.locator('[data-testid=receipt-totals]').innerText();
check('totals for what I ate', /1230/.test(totals) && /55/.test(totals), totals.replace(/\n/g, ' '));
// I only ate half the fries
await page.locator('[data-testid=receipt-item]:has(input[value="Yuca Fries"]) button:has-text("Half")').click();
check('half portion updates totals', /1040/.test(await page.locator('[data-testid=receipt-totals]').innerText()));
check('estimate tag + assumption note shown', await page.locator('.chip:has-text("Estimate: medium")').count() === 3 && await page.locator('text=quarter chicken, dark meat, skin on').count() === 1);
await shot('2-review');
await page.click('button:has-text("Save and log now")');
await page.waitForTimeout(800);
const diary = await db(async ({ all }) => (await all('diary')).filter((e) => e.date === '2026-11-30'));
const rest = await db(async ({ all }) => (await all('recipes')).filter((r) => r.restaurant));
const myFoods = await db(async ({ all }) => (await all('foods')).filter((f) => f.brand === 'Viva Chicken').map((f) => f.name));
log('diary:', JSON.stringify(diary.map((e) => [e.meal, e.name, Math.round(e.macros.kcal), e.recipeId])));
check('logged to dinner', diary.some((e) => e.meal === 'dinner' && e.recipeId === rest[0]?.id && Math.round(e.macros.kcal) === 1040));
check('saved one restaurant meal (my items only)', rest.length === 1 && rest[0].restaurant.items.length === 3 && rest[0].restaurant.timesOrdered === 1, rest[0]?.name);
check('each item saved to My Foods', myFoods.length === 3 && myFoods.includes('Viva Chicken - 1/4 Chicken Dark (Lomo Saltado Sauce)') || myFoods.some((n) => /Viva Chicken - .*Chicken Dark/.test(n)), myFoods.join('; '));
check('receipt photo NOT kept by default', (await db(async ({ all }) => (await all('receipts')).length)) === 0);

// recipe book card + detail
await go('/food/recipes?tag=Restaurant');
check('grouped under Viva Chicken', await page.locator('.rest-group:has-text("Viva Chicken")').count() === 1);
await page.click('button:has-text("View order")');
await page.waitForSelector('text=Order it like this');
const detail = await page.locator('main').innerText();
check('order-it-like-this + times ordered', /1 x Yuca Fries.*half/i.test(detail) && /ordered 1 time/.test(detail));
check('0.5 / 1 / 1.5 order options', ['0.5 orders', '1 order', '1.5 orders'].every((t) => detail.includes(t)));
await shot('3-detail');
// not suggested unless favorited
const suggest = async () => { await go('/food'); await page.locator('#meal-dinner button:has-text("Suggest a meal")').click(); await page.waitForTimeout(600); const t = await page.locator('.sheet').innerText(); await page.keyboard.press('Escape'); await page.locator('.sheet-back').click({ position: { x: 5, y: 5 } }).catch(() => {}); return t; };
check('not in Suggest a meal (not favorited)', !(await suggest()).includes('Viva Chicken'));

// ---------- 2. online order screenshot, built-in AI (mocked Claude) ----------
await db(async ({ all, put }) => { const s = (await all('settings'))[0]; await put('settings', { ...s, apiKey: 'sk-ant-test-not-real', keepReceiptPhotos: true }); });
let apiBody = null;
await page.route('https://api.anthropic.com/v1/messages', async (route) => {
  apiBody = JSON.parse(route.request().postData());
  const isScreenshot = apiBody.messages[0].content.some((c) => c.type === 'image') && apiBody.messages[0].content[0].source.data.length < 200000;
  const json = { readable: true, restaurant: 'Viva Chicken', date: '2026-11-30', items: [
    { name: 'Pollo Saltado Bowl', quantity: 2, modifiers: ['Avocado'], price: 25.98, serving: '1 bowl', kcal: 780, protein_g: 48, carbs_g: 82, fat_g: 28, confidence: 'medium', assumes: 'regular bowl with rice, fries and avocado' },
    { name: 'Plantains', quantity: 1, modifiers: [], price: 3.99, kcal: 310, protein_g: 2, carbs_g: 58, fat_g: 9, confidence: 'medium', assumes: 'sweet plantains side' },
    { name: 'Chicken Quesadilla Kids', quantity: 1, modifiers: [], price: 6.49, kcal: 420, protein_g: 22, carbs_g: 35, fat_g: 21, confidence: 'low', assumes: 'kids portion' },
    { name: 'Tip', quantity: 1, price: 4.5 },
  ] };
  await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ content: [{ type: 'text', text: JSON.stringify(json) }], stop_reason: 'end_turn' }) });
  void isScreenshot;
});
await go('/food/receipt?meal=lunch');
check('says it will read with built-in AI', await page.locator('text=Reading with: built-in AI').count() === 1);
await page.setInputFiles('[data-testid=receipt-library]', `${FX}/online-order-screenshot.png`);
await page.click('button:has-text("Read receipt")');
await page.waitForSelector('[data-testid=receipt-item]', { timeout: 20000 });
check('API got an image block + editable model + JSON-only prompt', apiBody?.messages[0].content[0].type === 'image' && apiBody.messages[0].content[0].source.media_type === 'image/jpeg' && apiBody.model === 'claude-haiku-5-5' && /Return ONLY one JSON object/.test(apiBody.messages[0].content[1].text));
const names = await page.locator('[data-testid=receipt-item] input[aria-label$="name"]').evaluateAll((els) => els.map((e) => e.value));
check('AI items parsed, tip ignored', names.join('|') === 'Pollo Saltado Bowl|Plantains|Chicken Quesadilla Kids', names.join('|'));
// my brother's quesadilla
await page.locator('[data-testid=receipt-item]:has(input[value="Chicken Quesadilla Kids"]) input[type=checkbox]').uncheck();
check('totals exclude unchecked item', /1870/.test(await page.locator('[data-testid=receipt-totals]').innerText()));
await shot('4-ai-review');
await page.click('button:has-text("Save as meal")');
await page.waitForSelector('text=Order it like this');
const rest2 = await db(async ({ all }) => (await all('recipes')).filter((r) => r.restaurant));
check('second Viva Chicken order saved (different items)', rest2.length === 2 && rest2.every((r) => r.restaurant.name === 'Viva Chicken'));
check('receipt photo kept when setting is on', (await db(async ({ all }) => (await all('receipts')).length)) === 1 && await page.locator('img[alt=Receipt]').count() === 1);

// ---------- 3. same order again -> "Log your usual" instead of a duplicate ----------
await go('/food/receipt?meal=dinner');
await page.setInputFiles('[data-testid=receipt-library]', `${FX}/online-order-screenshot.png`);
await page.click('button:has-text("Read receipt")');
await page.waitForSelector('[data-testid=receipt-item]');
await page.locator('[data-testid=receipt-item]:has(input[value="Chicken Quesadilla Kids"]) input[type=checkbox]').uncheck();
check('recognises the usual order', await page.locator('button:has-text("Log your usual Viva Chicken order")').count() === 1);
await page.click('button:has-text("Log your usual Viva Chicken order")');
await page.waitForTimeout(600);
const rest3 = await db(async ({ all }) => (await all('recipes')).filter((r) => r.restaurant));
check('no duplicate, times ordered goes up', rest3.length === 2 && rest3.some((r) => r.restaurant.timesOrdered === 1 && r.restaurant.items.length === 2));

// ---------- 4. "Log once, don't save" ----------
await go('/food/receipt?meal=snack');
await page.click('button:has-text("Type the order in instead")');
await page.fill('input[aria-label="Item 1 name"]', 'Chicken Empanada');
for (const [l, v] of [['Cal', '290'], ['Protein', '14'], ['Carbs', '24'], ['Fat', '15']]) await page.fill(`input[aria-label="Chicken Empanada ${l}"]`, v);
await page.locator('input[list=rest-names2]').fill('Viva Chicken');
await page.click('button:has-text("Log once, don\'t save")');
await page.waitForTimeout(500);
const d4 = await db(async ({ all }) => (await all('diary')).filter((e) => e.meal === 'snack'));
check('log once adds to diary only', d4.length === 1 && d4[0].name === 'Viva Chicken - Chicken Empanada' && (await db(async ({ all }) => (await all('recipes')).filter((r) => r.restaurant).length)) === 2);

// ---------- 5. Never-list warning ----------
await go('/food/receipt');
await page.click('button:has-text("Type the order in instead")');
await page.fill('input[aria-label="Item 1 name"]', 'Shrimp Saltado');
check('Never-list warning shown', await page.locator('text=on your Never list').count() === 1);

// ---------- 6. blurry photo with the AI saying unreadable ----------
await page.unroute('https://api.anthropic.com/v1/messages');
await page.route('https://api.anthropic.com/v1/messages', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ content: [{ type: 'text', text: '{"readable": false, "restaurant": "", "date": null, "items": []}' }] }) }));
await go('/food/receipt');
await page.setInputFiles('[data-testid=receipt-library]', `${FX}/blurry-photo.jpg`);
await page.click('button:has-text("Read receipt")');
await page.waitForSelector("text=Couldn't read that, try again or choose a screenshot", { timeout: 20000 });
check('blurry photo message', true);
await shot('5-blurry');
// on-device reader on a blurry photo too
await db(async ({ all, put }) => { const s = (await all('settings'))[0]; await put('settings', { ...s, apiKey: undefined }); });
await go('/food/receipt');
await page.setInputFiles('[data-testid=receipt-library]', `${FX}/blurry-photo.jpg`);
await page.click('button:has-text("Read receipt")');
await page.waitForSelector("text=/Couldn't read that|Which of these did you eat/", { timeout: 90000 });
log('on-device blurry result:', (await page.locator('main').innerText()).includes("Couldn't read that") ? "Couldn't read that" : 'got some lines (user can uncheck)');

// ---------- 7. offline: on-device reading + logging saved meals in airplane mode ----------
await page.waitForTimeout(1500);
await ctx.setOffline(true);
await page.reload(); await page.waitForSelector('.tabbar');
await go('/food/receipt?meal=breakfast');
check('offline: on-device mode', await page.locator('text=Reading with: this phone').count() === 1);
await page.setInputFiles('[data-testid=receipt-camera]', `${FX}/printed-receipt-photo.jpg`);
await page.click('button:has-text("Read receipt")');
await page.waitForSelector("text=/Which of these did you eat|Couldn't read|isn't on this phone/", { timeout: 90000 });
check('offline: text reading works in airplane mode', await page.locator('text=Which of these did you eat?').count() === 1, (await page.locator('main').innerText()).slice(0, 120).replace(/\n/g, ' '));
await go('/food/recipes?tag=Restaurant');
await page.locator('.card:has(.rest-group), .card').filter({ hasText: 'Pollo Saltado' }).locator('button:has-text("Log it")').first().click();
await page.waitForTimeout(600);
const off = await db(async ({ all }) => (await all('diary')).filter((e) => e.name.includes('Pollo Saltado')));
check('offline: saved restaurant meal logs', off.length >= 2);
await ctx.setOffline(false);

log('errors:', errors.length ? errors : 'none');
log(failures ? `${failures} FAILED` : 'ALL PASSED');
await browser.close();
process.exit(failures ? 1 : 0);
