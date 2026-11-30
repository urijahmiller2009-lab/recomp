// Builds test images for the receipt e2e: a photo of a printed receipt (with someone else's food on it),
// a screenshot of an online order confirmation, and a blurry photo.
import { chromium } from 'playwright-core';
const OUT = process.argv[2] ?? 'scripts/fixtures';
import { mkdirSync } from 'node:fs'; mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 900, height: 1300 } });
const receipt = `
<div id="r" style="width:360px;background:#fbfaf6;padding:26px 22px;font:17px/1.45 'Courier New',monospace;color:#1d1d1d;">
<div style="text-align:center;font-weight:bold;font-size:22px">VIVA CHICKEN</div>
<div style="text-align:center">1234 Park Rd Charlotte NC 28209</div>
<div style="text-align:center">(704) 555-0199</div><br>
<div>11/29/2026 6:42 PM &nbsp; Order #4471</div><div>Server: Maria</div><br>
<div style="display:flex;justify-content:space-between"><span>1 1/4 Chicken Dark</span><span>9.49</span></div>
<div>&nbsp;&nbsp;- Lomo Saltado Sauce</div>
<div style="display:flex;justify-content:space-between"><span>1 Yuca Fries</span><span>4.29</span></div>
<div style="display:flex;justify-content:space-between"><span>1 Rice and Beans</span><span>3.99</span></div>
<div style="display:flex;justify-content:space-between"><span>1 Kids Mac and Cheese</span><span>5.99</span></div>
<div style="display:flex;justify-content:space-between"><span>1 Chicha Morada</span><span>3.29</span></div><br>
<div style="display:flex;justify-content:space-between"><span>Subtotal</span><span>27.05</span></div>
<div style="display:flex;justify-content:space-between"><span>Sales Tax</span><span>1.99</span></div>
<div style="display:flex;justify-content:space-between;font-weight:bold"><span>TOTAL</span><span>29.04</span></div><br>
<div>VISA ************4421 &nbsp; 29.04</div><div>Viva Rewards: 290 points</div>
<div style="text-align:center;margin-top:10px">THANK YOU!</div></div>`;
// printed receipt "photo": paper on a dark table, slightly rotated, soft shadow, a bit of noise
await page.setContent(`<body style="margin:0;background:radial-gradient(#4a3b2e,#2a211a);width:900px;height:1300px;display:flex;align-items:center;justify-content:center">
<div style="transform:rotate(-2.2deg);box-shadow:0 12px 40px rgba(0,0,0,.6);filter:contrast(.92) brightness(.97)">${receipt}</div></body>`);
await page.screenshot({ path: `${OUT}/printed-receipt-photo.jpg`, type: 'jpeg', quality: 82 });
// blurry, cut-off photo
await page.setContent(`<body style="margin:0;background:#2a211a;width:900px;height:1300px;overflow:hidden"><div style="position:absolute;top:-500px;left:250px;filter:blur(7px);transform:rotate(9deg)">${receipt}</div></body>`);
await page.screenshot({ path: `${OUT}/blurry-photo.jpg`, type: 'jpeg', quality: 70 });
// online order confirmation (iPhone screenshot)
await page.setViewportSize({ width: 390, height: 844 });
await page.setContent(`<body style="margin:0;background:#fff;font:16px/1.4 -apple-system,Helvetica,Arial,sans-serif;color:#111;padding:22px">
<div style="font-size:24px;font-weight:700">Your order is confirmed!</div>
<div style="color:#555;margin:4px 0 18px">Viva Chicken - Park Road<br>Pickup at 12:15 PM</div>
<div style="border-top:1px solid #ddd;padding:12px 0;display:flex;justify-content:space-between"><b>2x Pollo Saltado Bowl</b><span>$25.98</span></div>
<div style="color:#555;margin-top:-8px;padding-bottom:10px">Add: Avocado</div>
<div style="border-top:1px solid #ddd;padding:12px 0;display:flex;justify-content:space-between"><b>1x Plantains</b><span>$3.99</span></div>
<div style="border-top:1px solid #ddd;padding:12px 0;display:flex;justify-content:space-between"><b>1x Chicken Quesadilla Kids</b><span>$6.49</span></div>
<div style="border-top:1px solid #ddd;padding:12px 0;display:flex;justify-content:space-between"><span>Subtotal</span><span>$36.46</span></div>
<div style="display:flex;justify-content:space-between"><span>Tax</span><span>$2.64</span></div>
<div style="display:flex;justify-content:space-between"><span>Tip</span><span>$4.50</span></div>
<div style="display:flex;justify-content:space-between;font-weight:700;margin-top:6px"><span>Total</span><span>$43.60</span></div>
<div style="color:#555;margin-top:18px">Paid with Apple Pay</div></body>`);
await page.screenshot({ path: `${OUT}/online-order-screenshot.png` });
await browser.close();
console.log('fixtures in', OUT);
