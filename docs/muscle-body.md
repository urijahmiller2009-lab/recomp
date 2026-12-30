# 3D muscle body

A gray human body on the Lift tab. The muscles you work light up.

| Where | What it shows |
|---|---|
| Today's workout | Front and back. Planned muscles are faint and fill in with each set. |
| Exercise card | Small body. Tap it for the big one, with main and helping muscles. |
| Muscles tab, This week | Sets this week against the weekly goal. |
| Muscles tab, Freshness | An estimate from logged sets: 6 main sets is a full load, fading over 3 days. |
| Tap any muscle | Sets this week, freshness, your best lifts, exercises. |
| Finish screen | What you worked. |

## How it fits together

- `src/lib/muscles.ts`: main and helping muscles for each exercise, and every "how lit up" number. Helpers are for the picture only. Weekly set counts work as before.
- `src/lib/bodyEngine.ts`: three.js. One hidden renderer draws all views, only when something changes. Loaded only when a body is on screen.
- `src/components/MuscleBody.tsx` and `MuscleViews.tsx`: the views.
- `src/data/bodyMap.json`: which piece of the model is which muscle. Made by `scripts/build-body-map.mjs`.
- Model (2.0 MB) downloads the first time and is kept on the device. With no 3D or no download, a still picture shows.
- Nothing new is saved, and no database tables changed.

## Model

[human-muscle-rig 1.2.0](https://github.com/robin38n/human-muscle-rig), CC BY 4.0. The credit is in Settings under Credits and has to stay. File is unedited, SHA-256 `a41891629234240cd418a8c48e0d4a25ba03b93dc39bacaf3af12647ea91faf0`.

## Undo

Revert the commit "Lift: 3D muscle body". Logged workouts are not touched.
