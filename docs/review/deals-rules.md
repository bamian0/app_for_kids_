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

### 2. Leaving twice rewrites who was in: **worked, for others** (the job and `src/domain`)

- **Why it's possible**: the space doc keeps only a person's *last* leave and join. Who was in the space at an
  earlier lock (`membersAt`) is worked out from that, again and again, until the deal ends and after. Someone who
  was out at the lock (left before it, came back after) and then leaves once more has a last leave that is after the
  lock, so from then on they count as having been in.
- **a) Turning a friend's win into a loss.** Bob is about to owe Alice. He plans a task, leaves the space before the
  lock without taking himself off the week (the rules allow that; the app always does both), and joins again
  after it. The app never asks Alice to review him. She submits her reviews, then Bob leaves again. Now
  he counts, and Alice has "missed" his review: minus 5 points.
  - A weeks deal: 90% became 85%, **won became lost**, and Bob, who owed a dinner, is owed the penalty.
  - A months deal is worse, because the job recounts every week at the month's end: Alice had a perfect month
    (100%), did everything the app asked, and it was recorded as **80%, lost**, "minus 20 for 4 missed reviews".
  - The month's own result has the same weakness today, without deals.
- **b) Choosing a side afterwards.** A friend who agreed but sat out the start isn't in the deal (§12.2). If Alice loses, they
  leave once more and are owed the penalty; if she wins, they don't, and owe nothing. Needs only the app's own buttons.
- **c) Making someone owe.** The other way round: Alice owns the space and wins. She removes a friend who had sat out
  the start, and that friend now owes her the reward.
- **d) Without anyone cheating.** The start's lock is also worked out again, from the space's current times. In an ended deal,
  the owner moving the lock from Monday midnight to 6 PM put a friend who had left that Monday at 8 PM back in the deal.
- **How I know**: a, b and c were each played through the rules and the real job, next to an honest twin; the lines above
  are from the job's `track` and its pushes. b again with the app's whole leave, and d, from the app's own `dealState` on the
  stored docs.
- **Why not in the rules**: they can't tell the two histories apart either, and the only rule that would help (a leave must
  also take you off every unlocked week) would refuse leaves today's app can send, and could keep an honest
  person from leaving. Fix below. Guard tests added: no client can write the `parties` field the fix needs, or
  change who took part in a week or a list once it has locked.

### 3. Odd content that makes the hourly job fail: **refused or harmless**

- **What**: three spaces filled only with content the rules accept, next to a normal one, and the real job every 6 hours for
  three and a half weeks (99 runs): tasks called `constructor`, `toString` or `then`, the same id 25 times, full lists with 8 steps
  each, marks for tasks that don't exist, someone submitting without any review, cross-outs of unknown tasks, deals
  of 12 months, 14 withdrawn deals in a row, friends listed in another order, per-friend texts, a space on a zone that
  doesn't exist and one whose zone contradicts its stored offset.
- **Result**: 0 job errors. The slowest run took half a second, the same as without them. The space without a real zone is
  skipped with a log line. The normal space's deal, results and 18 pushes were identical to a run on its own.
- **Texts**: refused when empty, over 120, or only ordinary blanks (spaces, tabs, new lines, control characters). A text of
  only *invisible* characters (a zero-width space, a non-breaking space) is accepted, so a friend may be asked to agree
  to a blank line. They see that before they tap Agree, so nobody owes anything they couldn't read. Same as space names today.

### 4. The owner empties the space during their own deal: **worked, for the owner to decide**

- **What**: only the space's owner can do this, and only by removing every friend. Alice owns the space, has a deal running and did
  nothing all week.
  - She removes everyone after the lock and before the reviews, then ticks her own list: nobody can review her, so her own
    ticks count and the deal is **won** (90%). If she also changes the invite code, nobody can come back in time to review.
  - She removes everyone before the next lock: the deal is **off**, nothing owed.
  - She removes everyone and pauses the week alone: the week is skipped.
- **How far it goes**: the friends can't see the deal any more and get no push; only Alice reads "Collect from Bob and Carol". A friend who
  comes back with the code before Friday midnight can still review her (played: 0%, lost).
- **Compared with §12.16**: that section accepts an owner making *someone else's* deal lost by removing them, and a party ending
  a deal by leaving. An owner winning their *own* deal isn't in it.
- **Not a rules fix**: the rules can't look up whether the owner has a deal in play, and an owner must be able to remove people.
  A small fix is possible in `src/domain/deals.ts`: a week no friend of the deal was still there for at its deadline,
  and nobody reviewed, ends the deal as "alone" (off) instead of counting the person's own ticks. That takes away the win, not the escape.

### 5. The hours between the last Agree and the job's stamp: **harmless**

- Alice can't take back a deal everyone agreed to, also not in the same commit as a removal (refused, now a test). As the owner she can
  remove *every* friend first and then withdraw. Nothing has started and nothing is owed, the same as never having proposed it.

### 6. Several writes in one commit, two devices: **refused or harmless**

- Refused: two first deals together, a deal born withdrawn followed by the next, two Edits in one commit, a third deal beside an
  Edit, a second deal while one is open, proposing to only the friends you keep while removing the other, agreeing to a
  withdrawn deal, agreeing and calling off in one write.
- Accepted but the same as doing it one after the other: becoming a judge and proposing (a week they judge is a miss, as always), leaving
  and proposing (nobody can agree, the job withdraws it), removing a friend and proposing to everyone (the removed one can't
  agree and isn't in it), leaving and agreeing (they aren't in it unless they come back).
- A Call Off tap while the deal waits stays on it, and still needs everyone's tap. A re-proposed deal starts without the old
  Agrees and taps. The space's deals flag can't be taken off again.

### 7. Reading: **refused**

- Someone with the invite code, someone who wrote a `joins` doc without joining, someone who left, signed out, collection-group
  queries (also for deals that name you): all refused. A deal holds nothing private beyond what its friends must see to agree.

### 8. Today's live app (`4387b10`) on the new rules: **works**

- Its own data tests, which make the app's real writes: 232 of 232 pass. Its own rules tests: 433 pass, 2 skipped, 1 fails, and that one
  fails the same way on the old rules ("early freeze of this month": the old test depends on the date). Costs unchanged: 895, 325, 482.

### 9. Random play: **nothing found**

- **Random walk**: 20 runs of 700 steps by five people in two spaces, allowed and forbidden writes mixed, with the real job in
  between: 6,012 commits accepted, 7,814 refused (2,758 of them all were several writes in one commit), 3,736 job runs, 0 job errors.
  399 deals ended (142 lost, 21 won, 116 withdrawn, 120 off), and every deal that began came to its end. After each commit every deal was checked: one in play per person, terms never change,
  only you write your Agree and your tap, only the job ends a deal, an ended deal never changes except its Settled marks.
- **Random proposals**: 1,200 with up to three odd changes each, against a model written from §12.2 and §12.4. The rules
  took exactly the 267 valid ones, and the app read each back unchanged.

### 10. Filling a space with withdrawn deals: **possible, not worse than today** (by reading, not measured)

- Each costs two writes, and the job reads it again on every daytime run for a few days; friends' phones read it for 60 days. A few
  thousand would eat into the free plan's 50,000 reads a day. Any signed-in person can already do that by reading alone, so this isn't new.

## For others

- **Done in `65287b4` and `cf0264f`**: finding 2, both parts, and the text slip below. What was asked: write down who was in, once, at the job's
  first run after a lock, and never work it out again. No rules change is needed.
  1. When a deal's first lock has passed, stamp `parties` (the uids `partiesOf` gives then) beside `start`. `decodeDeal`
     reads it, and `dealState` uses it instead of `partiesOf` when it's there. Fixes b, c and d, also after the deal has
     ended.
  2. In a space with deals, at the first run after a week's or monthly list's lock, take out of its `members`
     whoever `membersAt(space, its lockAt)` leaves out. Then nobody can be charged for not reviewing them, whatever
     they do later. Fixes a, for month results too. A leave between the lock and that run changes nothing that matters: from then on
     the app does ask for the review.
  - Don't use `formerJoinedAt` for this: it opens the opposite hole (someone really in the deal could shed their debt by
    leaving twice after the lock), and a leave may omit it.
- **Optional**: a limit on the two queries of ended deals (`dealsRecent` in `scripts/reminders.ts`, `useDeals` in `src/data/deals.ts`), newest
  first, for entry 10.
- **For the owner**: entry 4.
- **`dealCopy` in `scripts/reminders-plan.ts`**, a small text slip seen on the way: a 0% week with a missed review reads "was 0% for your
  deal (5%, minus 5 for a missed review)". The 5% is the deal score plus the penalty, which is wrong when the score was cut off
  at 0.
- `src/data/tasks.ts`: `TASK_ID` ("as the rules check them") still allows a leading `_`. Harmless, since the
  app never makes such an id, but the comment is no longer true: `/^[A-Za-z0-9-][A-Za-z0-9_-]{0,63}$/`. That pattern is
  also used for step ids, which may still start with `_` in the rules. `docs/SPEC.md` line 129 lists the old one.
