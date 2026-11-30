// End-to-end smoke test (v2 layout) against `npm run preview` or the live URL.
import { chromium } from 'playwright-core';
const BASE = process.argv[2] ?? 'http://localhost:4173/recomp/';
const SHOTS = process.env.SHOTS ?? '/tmp';
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
await ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
const page = await ctx.newPage();
await page.clock.install({ time: new Date('2026-12-01T07:30:00') }); // Tuesday morning (Day 1 Upper + travel practice)
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' && !/service ?worker|sw\.js|fetching the script/i.test(m.text())) errors.push(m.text()); });
const go = async (h) => { await page.goto(BASE + '#' + h); await page.waitForTimeout(900); };
const shot = (n) => page.screenshot({ path: `${SHOTS}/v2-${n}.png` });
const log = (...a) => console.log(...a);
const skipSheets = async () => { for (let i = 0; i < 3; i++) { const s = page.locator('.sheet'); if (await s.count() && await s.isVisible()) { const b = s.locator('button:has-text("Skip")'); if (await b.count()) await b.first().click(); else await page.keyboard.press('Escape'); await page.waitForTimeout(200); } } };

// cold start -> Food (first time), on today
await page.goto(BASE); await page.waitForTimeout(1500);
// morning sleep check-in (asked once): answer it
if (await page.waitForSelector('.sheet:has-text("How long did you sleep")', { timeout: 5000 }).catch(() => null)) { await page.click('.sheet button:text-is("8")'); await page.waitForTimeout(300); log('sleep check-in answered'); }
log('cold start route:', page.url().split('#')[1], '|', await page.locator('.datenav .label').first().innerText());
// wait for USDA load
await page.waitForFunction(() => !document.body.innerText.includes('Setting up the offline food database'), null, { timeout: 60000 });
await shot('meals');

// Lift Day view: prebuilt Day 1
await page.click('.tab:has-text("Lift")'); await page.waitForTimeout(1200);
log('lift day:', (await page.locator('.card.accent').first().innerText()).split('\n').slice(0, 3).join(' | '));
const names = await page.locator('.ex-card .ex-name').allInnerTexts();
log('exercises:', names.length, names.join(', '));
const first = page.locator('.ex-card').first();
log('first card:', (await first.innerText()).split('\n').slice(0, 6).join(' | '));
await shot('lift-day');
const inputs = first.locator('input');
await inputs.nth(0).fill('100'); await page.waitForTimeout(400);
const ready = page.locator('.sheet:has-text("Quick readiness check")');
log('readiness sheet on first edit:', await ready.isVisible());
if (await ready.isVisible()) { await ready.locator('button:has-text("Save and keep lifting")').click(); await page.waitForTimeout(300); }
await inputs.nth(1).fill('10'); await inputs.nth(2).fill('100'); await inputs.nth(3).fill('11');
await first.locator('button.check').nth(0).click(); await page.click('.rest-float >> text=Skip');
await first.locator('button.check').nth(1).click(); await page.click('.rest-float >> text=Skip');
await page.waitForTimeout(600);
log('collapsed after done:', (await page.locator('.badge-num.done').count()) > 0, '| progress:', await page.locator('text=/of \\d+ exercises done/').first().innerText());
await page.click('button:has-text("Finish workout")'); await page.click('text=Save workout');
await page.waitForSelector('text=Next time'); log('next target:', (await page.locator('.sheet').innerText()).match(/Plate-loaded chest press[\s\S]*?\d+ x [\d-+]+/)?.[0]?.replace(/\n/g, ' '));
await page.click('.sheet >> text=Done'); await page.waitForTimeout(500);

// Week + Month
await go('/lift?view=week'); log('week:', (await page.locator('.card.row').allInnerTexts()).slice(0, 7).map((x) => x.replace(/\n/g, ' ')).join(' || '));
await shot('lift-week');
await go('/lift?view=month'); await shot('lift-month'); log('month summary:', (await page.locator('.grid2').last().innerText()).replace(/\n/g, ' '));

// Cardio Friday
await go('/lift?view=day&date=2026-12-04'); log('Fri Dec 4 (Ursinus):', (await page.locator('.card.accent').first().innerText()).replace(/\n/g, ' ').slice(0, 120));
await go('/lift?view=day&date=2026-12-18'); log('Fri Dec 18 cardio:', (await page.locator('.card.accent').first().innerText()).replace(/\n/g, ' ').slice(0, 160)); await shot('cardio');

// Food: search generic (USDA) + log, quick add, water, supplements, suggest
await go('/food/add?meal=breakfast&date=2026-12-01');
await page.fill('input[placeholder="Search any food"]', 'egg whole raw'); await page.waitForTimeout(800);
log('usda results:', (await page.locator('.card.list').nth(1).locator('.li').count()));
await page.locator('.card.list').nth(1).locator('.li').first().click(); await page.waitForSelector('text=Nutrition Facts');
await page.click('button:has-text("Log to Breakfast")'); await page.waitForTimeout(400); await skipSheets();
await go('/food');
const lunch = page.locator('#meal-lunch');
await lunch.locator('button:has-text("Suggest a meal")').click(); await page.waitForTimeout(800);
log('suggestions:', (await page.locator('.sheet .card .b').allInnerTexts()).filter((x) => !/protein|cal/.test(x)).join(' | '));
await page.locator('.sheet button:has-text("View recipe")').first().click(); await page.waitForTimeout(800);
log('recipe page:', (await page.locator('h2').first().innerText()), '|', (await page.locator('.card.accent .b').first().innerText()));
await shot('recipe');
await page.click('button:has-text("Log a serving")'); await page.locator('.sheet select').selectOption('lunch'); await page.click('.sheet button:has-text("Log to Lunch")'); await page.waitForTimeout(400); await skipSheets();
await go('/food');
await page.locator('#water:visible button:has-text("+16")').click(); await page.locator('#water:visible button:has-text("+24")').click(); await page.waitForTimeout(300);
log('water:', (await page.locator('#water:visible').innerText()).split('\n').slice(1, 4).join(' | '));
const supp = page.locator('.card:visible:has-text("Supplements & Meds")'); await supp.locator('.li').first().click(); await page.waitForTimeout(300);
log('supp:', (await supp.locator('.li').first().innerText()).replace(/\n/g, ' '));
await page.locator('#meal-dinner button:has-text("Quick add")').click(); await page.locator('.sheet .chip:has-text("Typical")').click(); await page.click('.sheet button:has-text("Log")'); await page.waitForTimeout(300); await skipSheets();
await shot('meals-logged');
log('meals rings:', (await page.locator('.card').first().innerText()).replace(/\n/g, ' ').slice(0, 160));

// Recipe book + grocery
await page.click('.toptabs button:has-text("Recipe Book")'); await page.waitForTimeout(600); log('recipes:', await page.locator('.card .b[style]').count());
await shot('recipe-book');
await go('/food/recipe/l-beef-rice-bowl'); await page.click('button:has-text("Add ingredients to grocery list")'); await page.waitForTimeout(500);
await go('/food/grocery'); log('grocery:', (await page.locator('.card .li').allInnerTexts()).slice(0, 6).map((x) => x.replace(/\n/g, ' ')).join(' | '));
await shot('grocery');

// Goal + streak + coach + settings
await go('/goal'); await shot('goal'); log('goal:', (await page.locator('main').innerText()).split('\n').slice(0, 10).join(' | '));
await go('/goal/streak'); await shot('streak');
await go('/coach'); await shot('coach');
await go('/settings/meds'); await shot('settings-meds');

// New day: move the clock past midnight and return to the app -> lands on the new day
await go('/food?date=2026-11-25');
await page.clock.setSystemTime(new Date('2026-12-02T06:00:00'));
await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => false }); document.dispatchEvent(new Event('visibilitychange')); });
await page.waitForTimeout(1500);
log('after new day (Food):', page.url().split('#')[1], '|', await page.locator('.datenav .label').first().innerText());
log('sleep asked again on the new day:', !!(await page.waitForSelector('.sheet:has-text("How long did you sleep")', { timeout: 4000 }).catch(() => null))); await page.keyboard.press('Escape'); await page.waitForTimeout(200);
await page.click('.tab:has-text("Lift")'); await page.waitForTimeout(1000);
log('after new day (Lift):', await page.locator('.datenav .label').first().innerText());

// Offline: log food and a workout set with no network
await ctx.setOffline(true);
await go('/food/add?meal=snack'); await page.fill('input[placeholder="Search any food"]', 'banana raw'); await page.waitForTimeout(800);
await page.locator('.card.list').nth(1).locator('.li').first().click(); await page.click('button:has-text("Log to Snack")'); await page.waitForTimeout(400); await skipSheets();
await go('/food'); log('offline snack logged:', (await page.locator('#meal-snack').innerText()).includes('Banana'));
await ctx.setOffline(false);
log('JS errors:', errors.length ? errors : 'none');
await browser.close();
