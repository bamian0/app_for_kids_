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

## Tried

(filled in as each one is settled)

## For others

(nothing yet)
