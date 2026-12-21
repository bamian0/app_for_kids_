# Review: the hourly job and the deal screens

What this checks: that the reminders job treats spaces without deals exactly as before, what it pushes and when, that the
app's provisional words agree with the job's result, and every deal screen at phone widths. Started December 21, 2026.
One entry per thing checked, added as soon as it is known.

## Checked

1. **Spaces without deals, in the job**: unchanged. Read line by line against the version before deals (`4387b10`): with no
   `hasDeals` the only new work is a flag check; the cutover is never recorded; the two deal queries, the sent-log keys and
   the profile reads are all behind that flag. It is also what production runs: the job takes this branch's head, so
   this code has run every hour on real data since `8412ae8` (Nov 1), with no failed run (checked Dec 21).
2. **One bad deal can't stop the others**: each deal, each space's deals, and the recording of the cutover catch their own
   errors, count them and go on. At most 4 period loads per space and 16 per run; the rest waits for the next run.
3. **The deal pushes**: only 09:00–21:00 in the space's zone; keyed per deal, person and kind, so none goes twice; a friend
   who has agreed, and a deal that no longer waits, are logged as final and never asked again. Names of people who left
   are still loaded, so nobody reads "a former member" for a friend they made a deal with.

4. **Every deal screen**: looked at all 60 (the e2e suites' own screenshots) at 375 in light and dark and at 430 in light,
   a sample at 430 in dark, and the worst case with long texts at 375×667. Nothing cut off, nothing overlapping, no wrong names, no red before a result is
   final. The 14 deal tests behind them pass.
5. **Provisional against confirmed**: the card says a miss "ends your deal once it’s confirmed" and drops "all 90%+ so
   far" beside it; Call Off disappears then; "running late" shows only after a day. The deal screen, the card and Past
   Deals take the same state (`dealNow`), so they can't disagree.
6. **The code behind the screens** (`StakesCard`, `StakesScreen`, `DealScreen`, `DealEditorSheet`, `DealHistoryScreen`,
   `dealActions`, `deals.ts`): read in full. Every action has its confirm, its failure message and a guard against a
   second tap; a deal that isn't in the loaded lists is looked up in the whole history before "This deal is gone"; the
   editor asks before throwing changes away; nothing on the card waits for a load.

## Findings

1. **An ended deal's date was a day late (wording), fixed.** Reviews are due Friday at midnight, stored as Saturday
   00:00, so Past Deals said "Nov 9 – Nov 21" and the deal screen "Ended Nov 21." for a week that closed on Friday the
   20th. `endDay` reads the moment before.
2. **One-week and one-month deals read oddly (wording), fixed.** "1 week, each at 90%+." and "Week 1 of 1 · every week
   needs 90%+" now say "1 week at 90%+." and "Week 1 of 1 · needs 90%+".
3. **"Nothing at stake after December" could turn out false — REAL (money), fixed.** The month deals take over was
   recorded only from the first deal anyone made. Until then it was always "the month after this one", so with no deal
   made by the end of December the old stakes would have quietly counted for January too, after the card had said they
   wouldn't. Now the commit that deploys the app carries the time (`DEALS_SHIPPED_AT`), and the job's first run after it
   records the month, deal or no deal. Two tests in `tests/data/reminders-deals.test.ts`: a ship on Dec 23 with no deal
   until Jan 20 (December's result names its debts, January's names none), and one on Dec 27 (February).

4. **From the other two reviews, done here** (their files have the stories): the job stamps `parties` on a deal at its
   first run after the first lock (deals-money 4, deals-rules 2 b–d), and takes whoever had left before the lock off the
   week and the month's list (deals-rules 2 a). Tests: "who is in a deal is written down after its first lock…" and
   "someone who was out at the lock but stayed on the week…" in `tests/data/reminders-deals.test.ts`. Costs 2 more reads
   a run in a space with deals, none elsewhere.
5. **A 0% week with a missed review said it had scored 5% (wording), fixed** in the push, the card and the deal screen:
   at 0% the week's own score isn't known, so only the 0% is shown.

6. **The Spaces list kept promising the old reward (medium), fixed.** Each card shows a trophy with the house reward. From
   the cutover the house stakes only start new deals, so the list would have said "Dinner, on us" about a space whose own
   card says "Nothing at stake". The line now shows only while the month in progress still has stakes of its own.

## For others

(nothing yet)
