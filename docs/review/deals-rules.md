# Deals through the database: can anyone cheat? (review, December 2026)

Question: a friend who knows how to write to the database directly is about to lose a deal. What can they
do with writes that `firestore.rules` accepts, and what does the hourly job (`scripts/reminders.ts`) then
make of it? Scope: SPEC §12.2, §12.4–§12.7, §12.16; `firestore.rules` (space update chain, deals block).
Every claim here is something that was run against the emulator, or it says that it wasn't.

## Plan (worst first)

1. **The job**: can accepted data make the hourly job fail, loop or starve, so nobody gets reminders or no
   deal is decided? Real rules for the writes, then the real job on the result.
2. **Sequences**: propose / withdraw / re-propose around an Agree; leave, rejoin, removal; judge switches;
   two devices; batches and transactions that combine a deal with a space, week or judge change; several
   writes to one doc in one commit; escaping a miss the job hasn't recorded; owing something never agreed;
   two deals in play; blocking a friend's deal for good. By hand first, then a random walk of allowed
   writes with the promises of §12 checked after every step.
3. **Content**: random mutations of a valid deal; everything the rules accept must be exactly a deal.
4. **Reading**: outsiders, former members, invite holders, query shapes; nothing private in a deal.
5. **Old apps**: the rules tests of the live version (`4387b10`) against the new rules, and the costs.

Status words: **refused** (the rules stop it), **harmless** (accepted, changes nothing that's owed),
**hole** (worked; fixed here unless it says otherwise), **for others** (worked; the fix is not in the rules),
**owner** (a choice only the owner can make).

## How it was tested

Two ways. Single writes: the client SDK against the published rules. Whole stories: the published rules with
every `request.time` read from a clock the test sets, the same writes the app makes, and the real reminders job
(`runReminders`) at the same moment, so weeks pass in seconds. The probes were thrown away afterwards; what
matters is in `tests/rules/deals.test.ts`.

## Tried

### 1. A list nobody can review: **hole, fixed**

- **What**: put one extra task on your list whose id is `__x__`, tick the others, do nothing all week.
- **Did it work**: yes. The rules accepted any id made of letters, digits, `_` and `-`. But friends' marks are
  stored under the task's id, and Firestore refuses a name like `__x__` there. The app sends all of a
  friend's reviews in one batch, so **nobody in the space could submit any review that week**. With no
  reviews, a person's own ticks count, and the job records a pass. Any deal could be won this way, and
  month results too (this part is live today).
- **How I know**: full story with the job. Both friends try to mark every task 0. Without the extra task the deal ends
  **lost** (0%). With it, both friends get "Document fields cannot begin and end with `__`", the week counts
  90.9% and the deal ends **won**.
- **Fix** (`firestore.rules`, `validTask`, weekly and monthly lists): a task id can't start with `_`. The app has
  always made ids that start with a letter, so nothing it writes changes. Same cost (measured: full list
  895, add after the lock 325, cross-out 482, weekly and monthly).
- **Test**: "every list can be reviewed" in `deals.test.ts` (failed before, passes now). It also checks that every
  kind of id that is still accepted can really be marked.

## For others

- `src/data/tasks.ts`: `TASK_ID` ("as the rules check them") still allows a leading `_`. Harmless, since the
  app never makes such an id, but the comment is no longer true: `/^[A-Za-z0-9-][A-Za-z0-9_-]{0,63}$/`. That pattern is
  also used for step ids, which may still start with `_` in the rules. `docs/SPEC.md` line 129 lists the old one.
