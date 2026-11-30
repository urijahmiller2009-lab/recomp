# Recomp

Personal offline-first fitness + nutrition PWA (lifting program, food diary, meal planner, AI coach). Vite + React + TypeScript, Dexie (IndexedDB), vite-plugin-pwa. No backend: all data stays on the device.

```bash
npm install
npm run dev        # local dev
npm test           # unit tests (progression, schedule, planner)
npm run build      # production build (BASE_PATH defaults to /recomp/)
npm run preview    # serve the build at http://localhost:4173/recomp/
node scripts/offline-test.mjs   # headless Chrome: service worker + airplane-mode check
node scripts/e2e.mjs            # headless Chrome: main flows
```

Offline generic foods: `public/data/usda.json` is built from USDA FoodData Central SR Legacy + Foundation Foods (public domain) with `node scripts/build-usda.mjs <dir-with-unzipped-json>`.

Pushing to `main` deploys to GitHub Pages via `.github/workflows/deploy.yml`.
The Anthropic API key (optional) is entered in Settings and stored only in the phone's IndexedDB.
