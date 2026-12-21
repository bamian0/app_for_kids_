# Review: the money logic of deals

What this checks: who owes whom at the end of a deal (`src/domain/deals.ts`, the deals part of `src/domain/stakes.ts`, `decodeDeal` in `src/domain/decode.ts`), against docs/SPEC.md §12. Started December 21, 2026. One entry per thing checked, added as soon as it is known: what, real or not, how it is known, the fix.

## Plan

1. **Independent evaluator** (outside the repo, `/tmp/claude-0/s/750438979767/scratchpad/deals-money/`), written from the spec text only, before reading `deals.ts`: its own time zone arithmetic, its own week and month scoring, its own membership history (the real one, not only the last leave time), and an event-by-event simulation of a deal (locks, final times, taps, leaves in the order they happen).
2. **Fuzz comparison** with `dealState`, `dealPeriodsToLoad`, `weekDealPeriod`, `monthDealPeriod`, `firstPeriodAfter`, `dealDebtLines` on random space histories: weeks and months, lengths 1 to 12, pauses, excused weeks, weeks without a doc, judged weeks, nothing planned, missed reviews, monthly lists, the person or friends leaving, rejoining, joining late, late Agrees around the 24-hour notice, Call Off taps before and after a miss, several time zones, both daylight-saving changes, custom week times and changes of them.
3. **Properties** on the same histories: a confirmed outcome never changes later; one run at a time ends where all at once ends; never more passes than the length, never two outcomes; nobody owes the same thing twice; provisional equals confirmed on the same data.
4. **The switch from the old monthly stakes**, first deal on Dec 22, Dec 25 23:59, Dec 26 00:01 and in January, in several zones and with several spaces: the month in progress keeps its stakes, no month has both kinds, none silently loses its stakes.
5. **Decoding**: malformed or crafted deal docs can't change who owes what.

## Findings

(none yet)

## For others

(nothing yet)
