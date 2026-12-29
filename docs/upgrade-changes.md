# Upgrade: what changed and how to undo it

Branch `recomp-upgrade`. The app before it is saved as the tag `before-recomp-upgrade`.

## What changed

| Part | What is new | Commit |
|---|---|---|
| Calorie goal | Worked out from WHOOP burn each morning. Every number is in `src/config/plan.ts` | `4dcd673` |
| Log | Progress rings, "left" or "done", "Why this goal?" | `ea2a8fd` |
| Food | Meal cards with subtotals, swipe to edit or delete with undo, quick add | `09b02e2` |
| Workout | One card per exercise, one-tap sets, rest ring, end summary. Back and side delts first on split days | `f4ecb38` |
| Body | 175 lb goal, checkpoints at 183 and 179, trends, good week, measurements, photos on this device only | `defe337` |
| Finish | 44 px tap targets, switches that move on the tap, a fix for taps lost while a new workout is being created, tests | the commit that added this file |

No Supabase table was added or changed, and the WHOOP login is untouched. School lifts are unchanged.

## How to undo

- **One number** (calorie limits, pace, checkpoints): edit `src/config/plan.ts`.
- **The automatic calorie goal**: turn on "Set my own number" in "Why this goal?".
- **One part**: `git revert <commit>`. Later parts build on earlier ones, so undo from the bottom of the table up.
- **Everything, before it goes live**: stay on `main`. It does not have any of this.
- **Everything, after it goes live**: `git revert -m 1 <merge commit>` on `main`, then push. This needs the branch to be merged with `--no-ff`.

Going back does not delete food, workouts or weigh-ins. A copy of the Supabase data from before the upgrade is in `backups/2026-12-28-before-upgrade/`, next to the project folder. It does not include anything that was only on a phone.
