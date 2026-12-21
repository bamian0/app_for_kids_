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

## Findings

(none yet)

## For others

(nothing yet)
