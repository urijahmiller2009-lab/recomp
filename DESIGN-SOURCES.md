# Design sources

Where Recomp's animated parts come from. All of it is copied into this project and bundled, so it works offline. Nothing loads from another site. Six components is the limit, and all six are used. The progress rings are our own plain SVG (`src/components/ui.tsx`).

| Component | Where it is used | From | License | Our copy |
|---|---|---|---|---|
| Counter | Log: rolling digits inside the rings | [React Bits](https://reactbits.dev/components/counter) | MIT + Commons Clause | `src/components/reactbits/Counter.*` |
| Spotlight Card | Log: glow on the WHOOP card, in the recovery color | [React Bits](https://reactbits.dev/components/spotlight-card) | MIT + Commons Clause | `src/components/reactbits/SpotlightCard.*` |
| Lake Zurich photo | Background of every screen, darkened in CSS | [Daniel Lerman on Unsplash](https://unsplash.com/photos/a-body-of-water-with-trees-and-mountains-in-the-background-_OGXPAB7nbo) | Unsplash License | `src/assets/zurich.jpg` |
| Stepper | Lift: the numbered row that moves between exercises | [React Bits](https://reactbits.dev/components/stepper) | MIT + Commons Clause | `src/components/reactbits/Stepper.*` |

## Licenses

Full texts: `src/components/reactbits/LICENSE.md` and `src/components/reactdrops/LICENSE.txt`. Keep both files.

- Both allow use inside an app, including a paid one.
- Neither allows selling or sharing the components themselves, or a kit or template made from them.

## What was changed

- **Stepper**: its icon package is replaced by three inline SVG paths, and screen readers no longer read the whole card out on every tap.
- The other four are unedited. Their colors, sizes and speed are set where they are used and in `src/styles.css`.

## Rules they follow

- Reduce Motion turns the movement off.
- The Log header lines are drawn once, after the app is idle, and never move.
- The only thing that keeps moving is the Start workout button, and it goes away once the workout starts.

## Other tools

- Skills used: none.
- Motion, GSAP and Anime.js: not used. No new packages were added.
- Fonts: still the system font.

## Tests

`scripts/upgrade-e2e.mjs`, `scripts/look-e2e.mjs`, `scripts/offline-test.mjs`, `scripts/whoop-e2e.mjs`.
