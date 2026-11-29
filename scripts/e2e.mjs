// End-to-end smoke test of the main flows against `npm run preview`.
import { chromium } from 'playwright-core';
const BASE = process.argv[2] ?? 'http://localhost:4173/recomp/';
const SHOTS = process.env.SHOTS ?? '/tmp';
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
await ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' && !/service ?worker|sw\.js/i.test(m.text())) errors.push(m.text()); });
const go = async (h) => { await page.goto(BASE + '#' + h); await page.waitForTimeout(700); };
const shot = (n) => page.screenshot({ path: `${SHOTS}/e2e-${n}.png`, fullPage: false });
const log = (...a) => console.log(...a);

// --- Lift: start Day 1, log first exercise, finish
await go('/lift/start?date=2026-12-01');
await page.click('text=Start workout');
await page.waitForURL(/session/);
await page.waitForTimeout(500);
const card = page.locator('.card').filter({ hasText: 'Plate-loaded chest press' }).first();
const inputs = card.locator('input');
await inputs.nth(0).fill('100'); await inputs.nth(1).fill('10');
await inputs.nth(2).fill('100'); await inputs.nth(3).fill('11');
await card.locator('button.check').nth(0).click();
await page.waitForTimeout(300);
log('rest timer shown:', await page.locator('.rest-float').isVisible());
await page.click('.rest-float >> text=Skip');
await card.locator('button.check').nth(1).click();
await page.click('.rest-float >> text=Skip');
const fly = page.locator('.card').filter({ hasText: 'Upper chest fly' }).first();
await fly.locator('input').nth(0).fill('30'); await fly.locator('input').nth(1).fill('8');
await fly.locator('button.check').nth(0).click();
await shot('logger');
await page.click('button:has-text("Finish")');
await page.click('text=Save workout');
await page.waitForSelector('text=Next time');
await page.waitForTimeout(500);
await shot('finish');
log('finish sheet:', (await page.locator('.sheet').innerText()).split('\n').slice(0, 14).join(' | '));
await page.click('.sheet >> text=Done');

// --- Today after: targets visible? (Dec 1 is future; check lift home week list)
await go('/lift');
log('lift header:', (await page.locator('h1').innerText()));
await page.click('text=Month'); await page.waitForTimeout(300); await shot('calendar');

// --- Food: quick add Mom's dinner, log a suggestion, diary totals
await go('/food/add?meal=dinner&tab=quick');
const q = page.locator('.card').filter({ hasText: 'Protein g' });
await q.locator('input').nth(1).fill('50'); await q.locator('input').nth(2).fill('70'); await q.locator('input').nth(3).fill('30');
await page.click('button:has-text("Log")');
await page.waitForTimeout(500);
if (await page.locator('.sheet >> text=Rate this meal').isVisible()) { await page.click('.sheet button:has-text("4")'); await page.click('.sheet >> text=Save'); }
await go('/today');
const sugg = page.locator('.card').filter({ hasText: 'Suggested meals' });
await sugg.locator('button[aria-label="Swap"]').first().click(); await page.waitForTimeout(500);
await sugg.locator('button[aria-label="Log"]').first().click(); await page.waitForTimeout(600);
if (await page.locator('.sheet >> text=Rate this meal').isVisible()) { await page.click('.sheet button:has-text("5")'); await page.click('.sheet >> text=loved it'); await page.click('.sheet >> text=Save'); }
await page.waitForTimeout(400);
await shot('today-logged');
log('today rings:', (await page.locator('.card').filter({ hasText: 'of 175 g protein' }).innerText()).replace(/\n/g, ' '));
await go('/food');
log('diary header:', (await page.locator('.card').first().innerText()).replace(/\n/g, ' '));

// --- Food search + detail log
await go('/food/add?meal=snack');
await page.fill('input[placeholder="Search foods"]', 'Fairlife');
await page.click('text=Fairlife Nutrition Plan shake');
await page.waitForSelector('text=Nutrition Facts');
await shot('food-detail');
await page.click('button:has-text("Log to Snack")');
await page.waitForTimeout(400);
if (await page.locator('.sheet >> text=Rate this meal').isVisible()) await page.click('.sheet >> text=Skip');

// --- Planner -> lock -> grocery -> prep
await go('/food/plan?week=next');
await page.click('text=Plan this week'); await page.waitForSelector('text=Lock plan', { timeout: 10000 });
await page.click('text=Lock plan'); await page.waitForTimeout(300);
await shot('planner');
await go('/food/grocery?week=next'); await page.waitForTimeout(500);
await page.click('.seg >> text=Next week'); await page.waitForTimeout(400);
log('grocery stores:', await page.locator('h2').allInnerTexts());
await shot('grocery');
await go('/food/prep?week=next'); await page.click('.seg >> text=Next week'); await page.waitForTimeout(400);
log('prep:', (await page.locator('.card.accent').first().innerText()).replace(/\n/g, ' '));
await shot('prep');

// --- Sushi
await go('/food/sushi');
await page.click('button:has-text("Sushi tonight")'); await page.waitForTimeout(300);
const plus = page.locator('.li').filter({ hasText: 'Salmon avocado roll' }).locator('button').nth(1);
await plus.click(); await plus.click();
await shot('sushi');
log('sushi:', (await page.locator('.card').nth(1).innerText()).replace(/\n/g, ' '));

// --- Goal: measure + weigh-in
await go('/goal/measure');
const mi = page.locator('input');
await mi.nth(0).fill('33.5'); await mi.nth(1).fill('33.7'); await mi.nth(2).fill('47'); await mi.nth(3).fill('47.4');
await page.click('text=Save without photos'); await page.waitForTimeout(400);
await go('/goal'); await shot('goal');
log('goal waist:', (await page.locator('.card.accent').first().innerText()).replace(/\n/g, ' ').slice(0, 120));

// --- Coach Mode A import (valid + disliked + invalid)
await go('/coach');
await page.click('text=Copy prompt'); await page.waitForTimeout(300);
const prompt = await page.evaluate(() => navigator.clipboard.readText());
log('prompt length:', prompt.length, prompt.includes('MY CONTEXT'));
await page.fill('textarea[placeholder="Paste Claude\'s answer here"]', 'Here you go\n```json\n{"type":"meals","message":"Two options","meals":[{"meal":"lunch","name":"Chicken rice bowl","kcal":650,"protein_g":50,"carbs_g":70,"fat_g":15},{"meal":"snack","name":"Shrimp skewers","kcal":200,"protein_g":30,"carbs_g":2,"fat_g":5}]}\n```');
await page.click('text=Import answer'); await page.waitForTimeout(300);
log('coach result:', (await page.locator('.card').last().innerText()).replace(/\n/g, ' '));
await page.fill('textarea[placeholder="Paste Claude\'s answer here"]', 'not json');
await page.click('text=Import answer'); await page.waitForTimeout(200);
log('coach bad json:', await page.locator('text=Couldn').first().innerText().catch(() => 'NO ERROR SHOWN'));

// --- Rest today + events + check-in + settings
await go('/today');
await page.click('button:has-text("Rest today")'); await page.waitForTimeout(500);
log('after rest:', (await page.locator('.chip').first().innerText()));
await go('/goal/checkin'); await shot('checkin');
await go('/settings/targets'); await shot('settings');
log('JS errors:', errors.length ? errors : 'none');
await browser.close();
