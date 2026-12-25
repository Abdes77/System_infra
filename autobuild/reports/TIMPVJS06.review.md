# TIMPVJS06 · Review

One small thing changed, a comment. No behaviour changed.

Code file changed: `packages/server/src/intake/sources/jobber.ts` (head comment only). No frozen contract file was changed, by the step or by this review.

## Found

1. **Low, changed: the head's list of losses that no number shows was not complete.** `rows_moved` is seen only when our last row stands on the very next page. When more rows join before our place, between the same two pages, than the next page holds, the last row stands behind that page and no notice comes. Run with `shift()`: size 7 and 7 rows joined gives `rows_moved`; size 7 and 8 rows gives nothing; size 1 and 2 rows gives nothing. The runner can reach size 1 after `too_large`. The code does what the brief says (`last` is compared with the next page), so only the head was completed. It belongs to the known limits for TIMPVJS08 and TIMPVJS10.

2. **Low, left as it is: an empty 204 or 304 to the first question about users ends the whole read.** The deactivated users are then not asked for, and no notice says so. The brief's words can be read so, the builder wrote the choice in `docs/DECISIONS.md`, and no source shows Jobber answering that way. If the live check (TIMPVJS08) ever sees such an answer, this is the place to look at.

## Checked

- The brief against the whole of `jobber.ts`, with the connector, `jobber-fields.ts` and the runner beside it: cursors, sums, ids, failures after a used cursor and at a list that begins inside the read, page limits of the questions, `team`, notices, waits.
- **Rows lost at a page end**, with a throwaway test, deleted after: 150 reads of clients, requests and users with rows joining and going at random between pages, about half of them stopped after every page. In 73 a row that was there all the time did not come; 70 of those had a notice. The other three each had a row that joined and one that went in the same gap, which the brief accepts and the head names.
- **Tests broken on purpose**: seven changes to `jobber.ts`, one at a time; each turned at least one of the 108 tests red. Among them the rule "a list that only begins has seen no rows", which the builder's report says was not run again with its new test. The file was restored after each.
- The tests: columns and texts of requests are written by hand; no test was loosened or skipped. `insertRow` leaves the fake's expected rows, ids and notices as they were.
- No file was copied from elsewhere, so `THIRD_PARTY.md` needs no row. No secret in code, cursor or log.

## Commands, after the change

- `node autobuild/steps/timpvj-checks.mjs tests TIMPVJS06`: ok
- `node autobuild/steps/timpvj-checks.mjs types TIMPVJS06`: ok
- `pnpm test packages/server/test/intake/sources packages/server/test/connectors`: 36 files, 1884 tests passed
- typecheck and lint together: exit 0; `node tools/verify.mjs --only check`: ok
- No full `pnpm verify`, as the brief says: the run of TIMPVJS07b covers it.

`autobuild/state.json` was already changed when the review began; it was not touched here.
