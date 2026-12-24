# Health: draft contract (agreed on December 24, 2026, with changes; being turned into SPEC §13)

**The owner's answers, December 24, 2026** ("For all health questions yes except the sugar limit, lower the limit to around
20g and push for a low processed sugar diet. Also privacy, you can share your health data only with friends you approve to
see it"):

1. Private by default. A person can share their health data, only with friends they approve one by one.
2. Training, water and low sugar may tick tasks, task by task. Calories never.
3. A built-in food list plus own foods. No barcode scanner yet.
4. Only added sugar counts. The limit starts at **20 g** a day (not 25), and the app pushes a diet low in processed sugar.

## 0. What the owner asked for, and the four answers this draft assumes

Asked: training goals, a checklist of what was trained that day, water, calories, sugar (a minimum-sugar diet), a very
friendly UI in the app's own design language.

| # | Question | Assumed here | If the answer is the other one |
|---|---|---|---|
| 1 | Private, or do friends see training? | Private: only you | A fifth showcase switch, "Training this week" (days only) |
| 2 | May water, sugar and training tick tasks in Spaces? | Yes, task by task; calories never | Drop §6 and `links` |
| 3 | How is food entered? | A built-in list plus your own foods | Barcodes: an outside service (Open Food Facts) and a bundled scanner, as a later update |
| 4 | Which sugar counts? | Added or free sugar, as the WHO counts it | Count `total` instead of `counted`: both are stored |

Settled without asking: metric only (kg, km, ml); no nudges through the day (the job runs every 6 to 9 hours, sometimes only
once a day, and it would have to read private data); no Apple Health (a web app can't); one workout a day, with room for extra
exercises.

## 1. Data: owner only, like money (SPEC §6.3)

```
users/{uid}/health/targets      { water: ml, glass: ml, sugar: g, kcal: int, countKcal: bool, train: 1..7, updatedAt }
users/{uid}/healthDays/{date}   { water: ml, eaten: { [key]: Entry } (≤ 60), workout: Workout | null, rest: bool,
                                  t: { water, sugar, kcal | null }, updatedAt }          # date: the device's 'YYYY-MM-DD'
users/{uid}/foods/{id}          { name, portion, kcal, total, counted, createdAt }       # your own foods (≤ 200)
users/{uid}/workouts/{id}       { name, exercises: Exercise[] (1..25), createdAt, updatedAt }   # ≤ 20
users/{uid}/aims/{id}           { name, unit: 'kg' | 'km', from, target, log: { [date]: { v, note } } (≤ 400), createdAt }
users/{uid}/links/{spaceId}_{weekId}_{taskId}
                                { spaceId, weekId, taskId, title, kind: 'train' | 'water' | 'sugar', days: 1..7,
                                  tickedAt: ts | null, createdAt }

Entry    = { f: foodId, n: name, p: portion, k: kcal, s: counted sugar, g: total sugar, q: 0.25..20, at: 'HH:MM' }
Workout  = { from: workoutId | null, name, exercises: Exercise[], done: { [exerciseId]: true } }
Exercise = { id, name, sets?, reps?, kg?, min?, km?, on?: date }     # in `workouts`: what you did last, and when
```

- An entry copies the food's name and numbers, so editing a food later never rewrites a past day. Its key is the log time in
  base 36 plus two random characters: unique across devices, and it sorts by when it was logged.
- Water is stored as the new total, never as an increment: Firestore resends a write whose answer was lost, and an
  increment would then count twice. Quick taps read the device's own latest copy.
- `eaten` and `workout.done` are maps, so two devices (or one that was offline) add and remove without overwriting.
- `t` is that day's targets, written with every change of the day: raising the sugar limit in March doesn't repaint January.
- Starting a workout copies its exercises into the day. Ticking one writes its numbers and the date back to the workout, and
  to the training goal on the same exercise, in one batch. "Last time" is the copy made at the start, so it stays the
  previous one all day. Unticking takes that date's goal entry away again.
- Reads: the targets, 7 days, the workouts, the goals and this week's links on opening the tab (about 25 at most, then only
  what changed). Your own foods load with the Add Food sheet. Usuals come from the days already loaded, so they cost nothing.
- Writes: one per tap (two with a goal). No job work, no new index.

## 2. Rules

`allow read, delete: if isUser(uid)` on all six; create and update also check exact keys, types and ranges on the top level
(`water` 0..20,000 int, `eaten` a map of at most 60, `exercises` a list of at most 25, `kcal` 1,200..6,000, ids and dates by
pattern, `updatedAt == request.time`). Entries inside the maps aren't checked one by one (rules can't loop); only their owner
ever reads them and the decoder drops anything malformed. No other rule changes, so old apps are unaffected.

## 3. Domain (`src/domain/health.ts`, pure)

- `dayTotals(day)`: ml, kcal, counted sugar, exercises done of all.
- `dayValue(day)`: the ring, equal shares of water, sugar (full while under the limit and something was eaten), training (the
  share ticked, or full on a rest day) and, if counted, calories (full from 80% to 105% of the target, half above: eating too
  little never earns a full ring). A day without anything logged has no ring.
- `aimNow(aim)` / `aimShare(aim)`: the best value so far; a target below the start counts downwards.
- `daysReached(kind, days, window)` for §6. `exerciseLine`, `cubes(g)` (4 g each), `litres`.
- Decoders for all six docs; property tests on random days (sums, rings within 0..100, undo returns to the same state).

## 4. Foods (`src/data/foods.json`, loaded only by Add Food)

About 300 everyday foods in household portions from USDA FoodData Central (FNDDS, public domain), with calories, total and
counted sugar per portion, and search words. Counted sugar: added sugars from the USDA's Food Patterns Equivalents Database
2021-2023, which covers the same foods (`ADD_SUGARS`, teaspoon equivalents per 100 g, 4.2 g each; honey and syrups are in
it), plus all the sugar of 100% juice, which it lists as fruit but the WHO counts. Whole fruit, vegetables, plain milk and
yogurt come out as none. Files: https://www.ars.usda.gov/Services/docs.htm?docid=24615 (its pages state no licence; works of
the US government are generally in the public domain, to be confirmed before shipping).
Spot-checked by hand against labels: 30 foods, differences listed in the review note.

## 5. Screens

As in the preview: a fifth tab between Overview and Goals (`heart`), the week strip with a ring a day, Water, Food, Training,
Aiming For, and "Only you see this. Friends never do." On top of the preview:
- `‹ This Week ›` above the strip (the month switch's pattern) for earlier weeks. Past days can be edited, future ones can't.
- First open: one card, "Start with these", with the default targets (2 L, 25 g of sugar, 2,000 kcal, 4 training days) and
  **Looks Good** / **Change**. Calories are a switch right there, since not everyone should count them.
- Editing and deleting a workout or an own food (long lists: swipe).
- Never red, never a warning: over the limit reads "8 g over 25" in gray. The prism only for a full day or a finished target.
- Below 1,200 kcal can't be set ("one for a doctor").

## 6. Ticking tasks

- In a task's own sheet, under "Generates revenue": **Ticks Itself From Health** → Off, Training, Water, Low Sugar, and "On N
  days this week". Only plain tasks (no steps), only your own, only the weekly list. The same switches are listed in Your
  Targets for the week in progress.
- A day counts when its target was met. A sugar day only once it's over (the next local midnight) and only if something was
  logged that day: an empty day isn't a sugar-free day.
- Days counted: the space's own week, from its start to its deadline (Monday to Friday with the usual times).
- Your phone ticks the task (`setTaskDone`) when the count is reached, once: `tickedAt` is set with it. After that the tick is
  yours; taking it back by hand is never overruled. Crossed-out tasks and closed weeks are left alone.
- Friends see the tick, as today, never a number. They still review on Friday: the tick is a claim, not a score.
- Next week, a task with the same title is linked again by itself.
- Calories can't be linked: nobody should owe a friend for eating.

## 7. Elsewhere

- `deleteMyAccount` deletes all six collections with the money, first.
- Health has its own help page; the main Help is at its word limit and gets no new text.
- Deploy: the owner publishes the rules, then the app deploys. No change to the reminders job.

## 8. Tests

Rules (owner only, every key, type and range, both ways), data (two devices, offline taps, a lost answer resent, a tick that
moves a goal, links ticking once, account deletion), domain (above), end to end (log a day, last week, a workout twice so
"last time" shows, a linked task that friends then review), and screenshots at 375 and 430 in light and dark.

## 9. Known limits

- The numbers are only as good as what gets logged, and a portion is an estimate.
- Two devices changing the same day's water at the same moment, both offline: the last one to reconnect wins.
- A day is the device's local day; crossing time zones can make one shorter.

## 10. Apple Health, looked into on December 22, 2026 (nothing decided)

- **What it would add**: Apple Health knows workouts, steps, weight and sleep. Water, calories and sugar are only in it when
  another app logs them, so of the four things asked for it could fill in training.
- **An iPhone app**: 99 USD a year for the Apple Developer Program, for as long as the app should exist. No Mac: GitHub's
  macOS runners are free for public repositories. The work: a native shell around this build (Capacitor), a Health reader
  (`@capgo/capacitor-health` 8.7 reads workouts, steps, weight, sleep and calories burned, but not water, calories eaten or
  sugar), notifications through APNs (Web Push doesn't work inside an app) with the job sending both kinds, and links that
  open the app. TestFlight: up to 10,000 people by link, a review of the first build, and every build ends after 90 days. The
  App Store also asks for report, block and a contact (guideline 1.2, for what users post), a privacy policy, and more than a
  "repackaged website" (4.2). Android friends stay on the web app.
- **Without an app**: Apple's Shortcuts can read Health samples and POST them as JSON ("Find Health Samples", "Get Contents of
  URL"); Intervals.icu users do this today. It needs an inbox document only the holder of a long random code can write, and a
  settings screen with the steps. To test on a real phone first: whether it runs while the iPhone is locked (Health data is
  encrypted then), and whether it asks before each run.
