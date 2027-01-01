# TIMPVWS04a · review

One problem was found and repaired. The review was ended early (the track parks at 03:00 UTC); what was not checked is listed below.

## Found and repaired

1. **Medium: a change could be missed for good after `order_unsure`.** Jobber gives this notice in a read of changes of `jobs` that came out of order: changed jobs may stand behind the page the read stopped at (`sources/jobber.ts`, "What changed"). The collector still kept the time of that read, so the next one asked from a later time and never for those jobs. Now nothing is kept after it, as after `too_many_folders`, and the next read is whole. A whole read never gives the notice, so the one after that is of changes again. This goes beyond the list in the brief and has its line in `docs/DECISIONS.md` ("TIMPVWS04a (review)").

Files changed: `packages/server/src/intake/connected/save.ts` (`NO_SINCE`), `packages/server/test/intake/connected/changes.test.ts` (one test, "CW25: since: a read of changes that may have missed some (order_unsure): the next one is whole"), `docs/DECISIONS.md`. No path the builder was barred from was changed, and no frozen contract file.

## Commands

- `timpvw-gate.mjs tests` on `changes`, `read` and `stops` with the title words of "Done when": 187 passed, exit 0.
- `timpvw-gate.mjs static`: typecheck, lint and check each exit 0.
- `pnpm verify` was not run: the brief leaves it to the track session.

## Checks taken out, one at a time, on `changes.test.ts`

Each was put back, and the folder compared equal to a copy afterwards. 25 of 26 turned the test red:

- `goneOf`: each of the three notices of doubt; not `done`; the count against the ids; a swept run.
- `noteGone`, `unstage`: the limit of 250,000; an id once; the bytes of the table.
- `readFrom`: another account; no account id; the kind of the run; an object left out; a run that is not `done`.
- `save.ts`: no account id; `changes_not_kept`; `order_unsure`; old ids forgotten at a new start; a row takes an id out, an unstaged row too; a deletion takes a staged row out; in one page the row counts; the notice at the limit.
- `object.ts`: a whole read after `changes_not_kept`; an object started again is read whole.

The one that stayed green is the stop after a swept run in `readFrom`. It is redundant: such a run settles every object, so the loop ends by itself. No test is missing.

## Read through, nothing found

- **A living person named as gone.** Row, deletion, counts and place are in one commit. Every new start goes through `save`, which removes the old ids when the count falls to 0. One run at a time in a project is held by a unique index, two jobs of one run by `rev`.
- **Another account.** The id is compared in `readFrom`, and the account is asked before the rows. Without an id nothing is kept or used.
- **The time kept.** It is the start of this read of the object, less five minutes; a new start takes a new one.
- **The workspace boundary.** Every new query names the tenant, and the project or the run, with parameters.
- The changed assertion of `stops.test.ts` is what the brief allows.

## Not checked

- Not taken out for lack of time: the five minutes; `too_many_folders` in `NO_SINCE`; the notice `mark_not_kept`; the `size` half of `fromOf`; asking how a source tells its changes, and staging by the answer (`unsavedFor`, `onlyChanged`); the wait owed after a page that is not saved. Each has a test that names it, but nobody saw that test fail in this review.
- `stops.slow.test.ts` and the rest of `test/intake/` were not run after the repair.
- The repair is proved with the made-up source, not with the Jobber fake.
- The sources were read only where this step depends on them, mostly their head comments.

## Notes, not repaired

- Low: `readFrom` runs at the start of each object and goes back one run a query until every object is found. An object that is always left out makes each start walk all runs the sweep has not cut. TIMPD replaces this file.
- Low: one refusal of the list of objects, a passing one too, has every row of a `full` object staged for that read. It costs time and misses nothing; it is in `docs/DECISIONS.md`.
- Jobber's `rows_fewer` in a read of changes may also hide a changed job. It was left as it is: whole reads give it too, so an account that always gives it would never be read by changes again. Only a whole read makes up for it.
- For TIMPD: the time moves on when a run is `done`, not when its rows were loaded. A run of changes whose rows were never loaded is not read again. The design (D12) has the watch keep the marks for this.
