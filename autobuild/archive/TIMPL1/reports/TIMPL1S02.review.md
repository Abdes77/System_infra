# Review of TIMPL1S02: Attack cases first

No changes needed.

## What was checked

- **Against the brief, title by title.** Every row of both tables has its cases, with at least the required number, and each listed input is there: the
  six nulls, the null element and second dimension of both arrays, `match` and `also`, 21 tables, support on all eight procedures, both orders of the
  races. The staff answers are searched for the tenant's id, its name and the user's id. The three groups of extra cases are in the decisions.
- **Against the later briefs (S03, S04) and the format of S01.** Function signatures, column names, inputs, `rows` / `nextCursor`, `unfamiliar`,
  the refusal codes, the lock order and the L9 rule (another tenant, body equal to the profile's) match what the cases expect. No contradiction was found.
- **Honest tests.** Searches for a word that must be gone from planted rows follow one that finds it; bad inputs are followed by a good one that is
  accepted. "No audit row" is backed by cases that do find the row under `staff.intakeProfiles.publish`, the path `app.ts` writes. No row security is
  on in schema `platform`, so the search as `erp_migrator` is not blind. No skip, only, todo, retry or raised limit.
- **Races.** `withConn` opens a connection of its own and closes it, so a failing race does not leave the offer's row locked. A rejected call is always handled.
- **Left behind.** `erp_test` and `erp_dev` hold no `intake_profile` table or function, and the last platform migration listed in both is 3830.
- **Scope.** Only the two test files, `support.ts`, `docs/DECISIONS.md` and the report changed, besides the orchestrator's `state.json`. Nothing was copied from elsewhere.

## Commands run

No code changed, so the full verify was not run again; the builder's run stands. The gate's commands, all passed:

- `report TIMPL1S02 'Red cases:'`: ok.
- `verify TIMPL1S02 <both files>`: ok. The kept JSON began 02:47:54 UTC on 23 December, 39 failed cases, only the two red files.
- `static`: typecheck, lint and check ok.
- `cases failed` for the platform file: 17 cases failed for the missing thing; for the staff file: 22 cases failed likewise.
- `support.ts` exists; `git status --porcelain autobuild/steps autobuild/plan.json` prints nothing.

## Not checked

The cases were not run against a draft of the shelf in this review. That they can pass (39 of 39) and that 15 planted faults turn them red rests on the
builder's report; S03 and S04 will show the first.

## Note for S03 and S04 (low, no change)

`meetAt` accepts any session that waits behind the first call as "the second". From S03 on `deleteTenant` takes the same lock, so a session of another
test file can now and then be that one. A correct server still passes, but in such a run the race may not really be raced. When a fault in the
locking is suspected, run `attack.test.ts` alone.

Frozen files changed: none.
