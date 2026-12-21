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
  on the old code.
- Fix (`computedAgreedAt`): once its person has left, what stood as they left counts. Agreed by then: it stays agreed, and
  is lost at the next lock. Still waiting then: withdrawn, as before.

### 2. A deal could start with a week that locked before everyone agreed — REAL (money), FIXED
- What: Sam agrees Saturday, Kim agrees Tuesday 10:00 (lists locked at 00:00) and leaves at 11:00, before the job's run.
  The old code forgot Kim's Agree once Kim had left, dated the deal to Saturday, and started it with the week already
  locked: a week the person may not have planned (0%, a miss, the penalty owed to Sam).
- How I know: 11 of the same 3,600 histories on the old code, 0 on the new; two tests in `deals.test.ts`.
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

### 4. A friend who wasn't in a deal could end up owed (or owing) long after it ended — REAL (money, rare), HALF FIXED
- What: Kim agrees, leaves before the start's lock (so isn't in the deal), comes back, and leaves again weeks later. The
  space doc keeps only the last leave, so Kim then looks as if they had been there at the start: "Lena owes Kim: Lunch"
  appears on a deal that ended 12 days before. The same makes a deal "won" that should have ended "alone".
- How I know: the wrong friends in 46 of the same 3,600 histories, and in 28 of them who owes whom changed after the end;
  reproduced by hand; test in `deals.test.ts`.
- Fix, domain half (done): the deal doc may carry `parties`, who was in it at the start's lock; `decodeDeal` reads it
  (friends of the deal only) and `dealState` uses it. The job's half is under "For others": **until it stamps the
  field, this bug is still there**. With the stamp simulated, none of the 3,600 changes its debts after the end.

### Checked, not bugs
- **Everything else in the walk and the scores**: after fixes 1–4 no unexplained difference in 315,000 evaluations of
  12,230 histories (weeks and months, 1–12, 16 time zones with their daylight-saving changes, own week times), nor in
  191,000 evaluations of 7,426 histories where nobody leaves (before the fixes).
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

### The job must stamp who is in a deal (`scripts/reminders.ts`, `dealPatch`) — needed to finish finding 4
After the `start` stamp, before the track:
```ts
// Who is in it, once its first lists locked: the space doc forgets an earlier leave when someone leaves again.
if (deal.parties === undefined && state.start !== null && nowMs >= clock.lockOf(state.start)) {
  patch.parties = state.parties
  next.parties = state.parties
}
```
One more write per deal, once. No rules change: every client update of a deal checks only the keys it changes, and a new
deal has exactly its 15 keys, so nobody but the job can write it.

### `docs/SPEC.md` texts that say what the old code did
- §12.2 and §12.8, `agreedAt`: "null unless the person is a current member" and "the latest of their Agrees" → see
  findings 1 and 2. §12.8 `callOff.completeAt` → finding 3. §12.4: the new job-written field `parties`.
