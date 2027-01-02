# T12I stands still until T12H is in main (written 2 January 2027)

**Done and reviewed (M1):** S01 the chain of the audit log (functions only), S02 the list of every place where a person is, S03 and S03b emptying a record in the record store and what the history and the audit view answer afterwards, S03j all of it in one tree with main b752dd3993. Nothing in the product calls it: the check `erase-importers` has an empty list of allowed importers, no migration came with it, no feature key was needed. A user sees no difference.

**The run is paused** (`autobuild/state.json`); the plan for the rest is `autobuild/plan.json`, 12 steps, T12IS04 to T12IS14. If another track's run files stand at the root by then, take these back from the commit "T12IS03j: review" or a later one of this track.

## What must be true before the first step

1. T12H is in `main`: packages/db/migrations/tenant/0000_staff_reach.sql, the new home of `withTickReach`, and T12H's last `rule_of_restore` (tenant 4588).
2. One fresh reader goes through the first table of `CONDITIONS.md`, corrects paths and names in the briefs and writes the line `Read after T12H landed: <date, commit>` there. Six gates ask for that line.
3. The chain session gives one tenant number behind 4588 for the restore rule (S05 needs it, S04 does not).

## The first step after it

- Merge main (HANDOVER.md, point 1), look at new tables with persons (`PERSON_TABLES`, `PERSON_ELSEWHERE` in packages/db/src/person-tables.ts; a test asks for them), `pnpm install`, `pnpm db:setup`, `pnpm db:migrate`.
- `node autobuild/ab.mjs replan`, `resume`, `next` gives **T12IS04**, the chain written at each change of a record. Its gate asks for `github-T12IS03j.txt` beside this file: `<run id> <commit>`.
- Before each step's last gate: `pause`. Plan and briefs change only between two steps.

## Known, and planned into a step

- The export of a whole workspace still shows the technical mark of an emptied value: S05.
- `eraseRecordValues` marks every field that is named, also an empty one. It should mark only what holds something now or in the history; what `changedSince` says for an old save into such a field is decided together with it: S05.
- An erasure run by a job names the person who asked as `actor`: S07, S08.
- Who walks `recordsPointingAt` walks again until nothing is found: S08.
- A company whose offer names only some kinds of record can still erase a person in the others: S08.

The one owed review of the whole track stands in `autobuild/FABLE_OWED.md`.
