# Review: the money logic of deals

What this checks: who owes whom at the end of a deal (`src/domain/deals.ts`, the deals part of `src/domain/stakes.ts`, `decodeDeal` in `src/domain/decode.ts`), against docs/SPEC.md §12. Started December 21, 2026. One entry per thing checked, added as soon as it is known: what, real or not, how it is known, the fix.

## Plan

1. **Independent evaluator** (outside the repo, `/tmp/claude-0/s/750438979767/scratchpad/deals-money/`), written from the spec text only, before reading `deals.ts`: its own time zone arithmetic, its own week and month scoring, its own membership history (the real one, not only the last leave time), and an event-by-event simulation of a deal (locks, final times, taps, leaves in the order they happen).
2. **Fuzz comparison** with `dealState`, `dealPeriodsToLoad`, `weekDealPeriod`, `monthDealPeriod`, `firstPeriodAfter`, `dealDebtLines` on random space histories: weeks and months, lengths 1 to 12, pauses, excused weeks, weeks without a doc, judged weeks, nothing planned, missed reviews, monthly lists, the person or friends leaving, rejoining, joining late, late Agrees around the 24-hour notice, Call Off taps before and after a miss, several time zones, both daylight-saving changes, custom week times and changes of them.
3. **Properties** on the same histories: a confirmed outcome never changes later; one run at a time ends where all at once ends; never more passes than the length, never two outcomes; nobody owes the same thing twice; provisional equals confirmed on the same data.
4. **The switch from the old monthly stakes**, first deal on Dec 22, Dec 25 23:59, Dec 26 00:01 and in January, in several zones and with several spaces: the month in progress keeps its stakes, no month has both kinds, none silently loses its stakes.
5. **Decoding**: malformed or crafted deal docs can't change who owes what.

## Findings

### 1. Leaving right after the last Agree escaped the penalty — REAL (money), FIXED
- What: friends agree, the person leaves the space before the job's next run (1–4 hours). `computedAgreedAt` returned null
  for anyone no longer a member, so the deal read "waiting" and the job withdrew it: nothing owed.
- Why it's wrong: §12.2 and §12.13 say an agreed deal is lost by leaving, and the app itself warns "Leaving counts as a
  miss: you'd owe Sam and Kim your penalty". Only §12.8's formula ("null unless the person is a current member") says
  otherwise.
- How I know: 5 of 3,600 random histories on the old code, 0 on the new (same histories); a test in `deals.test.ts` fails
  on the old code. Through the real job on the emulator: the old code writes "withdrawn", the new one "lost", and tells both
  friends "Lena owes you: Coffee".
- Fix (`computedAgreedAt`): once its person has left, what stood as they left counts. Agreed by then: it stays agreed, and
  is lost at the next lock. Still waiting then: withdrawn, as before.

### 2. A deal could start with a week that locked before everyone agreed — REAL (money), FIXED
- What: Sam agrees Saturday, Kim agrees Tuesday 10:00 (lists locked at 00:00) and leaves at 11:00, before the job's run.
  The old code forgot Kim's Agree once Kim had left, dated the deal to Saturday, and started it with the week already
  locked: a week the person may not have planned (0%, a miss, the penalty owed to Sam).
- How I know: 11 of the same 3,600 histories on the old code, 0 on the new; two tests in `deals.test.ts`. Through the real
  job: the old code starts it with the week that had locked and has the person pay; the new one starts it a week later.
- Same root: agreed at a moment when nobody else (or not the person) was in the space, so a friend's return days later
  ended the deal "alone" at once instead of starting it.
- Fix (`computedAgreedAt`): every Agree counts, also of a friend who left since, and it is agreed only from the first
  moment its person and a friend who agreed are both in the space.

### 3. Call Off dated wrong when someone leaves and comes back — REAL (rare), FIXED
- What: (a) the person's lone tap, made while no friend was in the space, counted from that tap once a friend came back,
  which wiped out a miss in between; (b) a Call Off completed by the last untapped friend leaving was undone when they
  came back before the job's run; (c) before the start, it was dated to the last tap, not to that friend's leave.
- How I know: 3 of the same 3,600 histories on the old code, 0 on the new; two tests in `deals.test.ts`.
- Fix (`callOffOf`): off at the first moment its person and every party in the space then have tapped, with at least one
  party there; nothing later undoes it.

### 4. A friend who wasn't in a deal could end up owed (or owing) long after it ended — REAL (money, rare), FIXED
- What: Kim agrees, leaves before the start's lock (so isn't in the deal), comes back, and leaves again weeks later. The
  space doc keeps only the last leave, so Kim then looks as if they had been there at the start: "Lena owes Kim: Lunch"
  appears on a deal that ended 12 days before. The same makes a deal "won" that should have ended "alone".
- How I know: the wrong friends in 46 of the same 3,600 histories, and in 28 of them who owes whom changed after the end;
  reproduced by hand; test in `deals.test.ts`.
- Fix, domain half (done): the deal doc may carry `parties`, who was in it at the start's lock; `decodeDeal` reads it
  (friends of the deal only) and `dealState` uses it. With the stamp simulated, none of the 3,600 changes its debts after
  the end. The job's half (done in cf0264f, `scripts/reminders.ts`): its first run after that lock writes `parties`.
- The rules review found the same from its side, with the real job (`deals-rules.md`, finding 2 b–d). Its (a), a friend who
  was out at a week's lock costing points for a missed review once they leave again, is fixed in the same commit.

### 5. The switch from month stakes, first deal on Dec 22, Dec 25 23:59, Dec 26 00:01, Jan 5 — was REAL, FIXED by c2b7b69
Checked hour by hour from the deploy to Feb 10, in Berlin, New York, Auckland and Pago Pago, one space and several.
- **Before c2b7b69** (the first deal records the month): only a first deal on Dec 22 was fine. At Dec 25 23:59 January got
  month stakes at midnight and lost them at the job's next run. At Dec 26 00:01 it recorded February: January kept its month
  stakes although the app says "From January, stakes don't renew", and a months deal agreed that weekend started in January
  too, so January had both kinds. No deal by New Year: the same broken promise.
- **Since c2b7b69** (the ship records `2027-01`, deal or not): all four dates are fine in every zone, for a ship on Dec 22
  or 23. December keeps its stakes, January has none, no months deal can start in a month with month stakes.
- The domain functions (`dealsFromAt`, `cutoverAt`, `monthHasStakes`) needed no change; what was wrong was when the month got
  recorded. Pinned by a test in `stakes.test.ts` (the four dates, six zones). **The ship date still matters**: see "For others".

### 6. Can a malformed or crafted deal doc change who owes what? — NO
- 3,000 random deals (2,538 of them ended) written as Firestore holds them decode back to exactly themselves.
- 30,456 damaged versions of the ended ones (wrong types, odd keys such as `__proto__`, bad times in `off`, `settled`,
  `checkedAt`, unknown fields): all still readable, the same debts every time, nothing throws.
- A won or lost deal with nobody left in it gives no debt line, not an empty one.

### Checked, not bugs
- **Everything else in the walk and the scores**: after fixes 1–4 no unexplained difference in 315,000 evaluations of
  12,230 histories (weeks and months, 1–12, 16 time zones with their daylight-saving changes, own week times), nor in
  191,000 evaluations of 7,426 histories where nobody leaves (before the fixes).
- **The real job writes what the evaluator says**: `runReminders` on the emulator, with docs as the app writes them, over 126
  random histories (95 weeks deals, 31 months deals; run 1 minute to 4 hours after most locks, deadlines, taps and leaves):
  0 differences in 2,702 comparisons, no error, and the same as the copy of the job used in the larger runs every time.
- **4 loads a run ends in the same place as everything at once**: 0 differences in 270,000 comparisons from the same doc.
- **What a phone shows as provisional is what the job then writes** (same data): 0 differences.
- **Never more passes than the length, no gap or repeat in the track, no pair owing twice**: 0 violations.
- **A missing week after a change of times**: a week nobody opened is dated on the space's new times, so only the moment
  its skip shows up moves by hours. Never the outcome.
- **A start picked on another lock**: only when a week between the change and its first week has no doc; `setSchedule`
  makes both docs first, so it can't happen.
- **The job down for a day or more while people leave twice, or while every friend leaves**: can still read differently.
  Covered by §12.16 ("if the job is down, nothing is decided"); needs an outage and those leaves together.

## For others

### The ship date (finding 5)
With the usual week times, for `DEALS_SHIPPED_AT` as c2b7b69 uses it:
- **Safe in every time zone: before Friday Dec 25, 10:00 UTC, or after Monday Dec 28, 11:00 UTC.**
- **Not in between, above all not from Saturday Dec 26 00:00 UTC**: it would record February, so January keeps its month
  stakes, and a months deal agreed that weekend starts in January: both kinds. (Between Dec 25 10:00 and midnight only spaces
  far east of Europe are affected: January's stakes, a few hours old there, go again.) If it has to go out that weekend, set
  the constant to an hour on Dec 24 instead of the real time.
- The next window like that is Jan 30 to Feb 1.
- **Spaces with their own week times whose reviews are due early in the week** (before the ship: by Wednesday noon UTC for a
  ship on Dec 23 at 12:00 UTC) have finished December by then: January's stakes, agreed in the old app since, go when `2027-01`
  is recorded. Worth a look at the live spaces before the deploy.
- A typo in `DEALS_SHIPPED_AT` reads as "not shipped" without a word (`Date.parse` gives NaN). After the job's first run,
  `public/config` should say `dealsFrom: '2027-01'`.
- Suggestion: raise `DEALS_FROM_MONTH` (the floor, and what a phone assumes until it has read `public/config`) to `2027-01`
  in the ship's commit. Until then a phone that hasn't read it, or is offline without a copy, shows December without its
  stakes (§12.16 lists this for November). I left it: tests pin it, and it only makes sense once the ship date is certain.

### `docs/SPEC.md`
Nothing left: §12.2, §12.4 and §12.8 describe the new `agreedAt`, `callOff` and `parties` since cf0264f, and say what the code
does (compared line by line).
