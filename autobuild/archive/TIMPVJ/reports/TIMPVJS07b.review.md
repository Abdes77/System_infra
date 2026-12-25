# Review of TIMPVJS07b

No fault was found in the source. One missing test was added.

## Found

1. **Low, fixed: no test held the wait (`waitMs`) of a read of changes.** The brief says the rules of TIMPVJS06 and TIMPVJS07a hold here too. With `waitMs` dropped whenever a read has a `since`, all 242 tests of the file still passed. The source itself hands the wait on correctly. Added to the describe `waits`: `hands it on in a read of the changes of clients` and `... of jobs`. Both were seen red with that change of the source, and green without it.
2. **Trifle, not changed (the builder's report is not mine):** it says seven page sizes for equal times over a page's end; the test has six (1, 3, 26, 47, 48, 50). They do cut the equal times and end exactly at the last changed row.
3. **Note, not changed:** if one page held the same job twice, first with a newer and then with an older time, the later copy would win and be left out; only `row_repeated` would show it. A list sorted newest first from one moment should not give that.

## Code files changed

- packages/server/test/intake/sources/jobber.test.ts

`packages/server/src/intake/sources/jobber.ts` was changed for the trials below and put back byte for byte (compared with a copy; git shows no difference). Its file time is therefore new. No frozen contract file was changed by the step or by this review.

## Tried

- **Lost rows, with a throwaway test, deleted since:** 250 reads of the changed jobs with random page sizes, and random jobs deleted, touched or made between pages. Something happened in 178 of them. Every read that missed a changed job that was still there gave `rows_fewer` or `rows_moved`; none lost one without a word. This ran against the made-up Jobber with `shift()`, not against Jobber.
- **Ten changes of the source, one at a time.** Nine turned tests red: older or equal left out; a row without a time left out; not asking a second earlier; no comparison here after the filter; never stopping; stopping only when all rows of a page are older; only the first row looked at for `rows_moved`; `rows_fewer` only on pages with rows; notices dropped at the stop. The tenth is finding 1.
- **Read:** the diff, the head of `jobber.ts` against the brief, the time parsing, the connector's check of `updated_since` and the fake's filter and sorting. The head says what the brief asks, the corrected sentence included. No stub, copied file or secret, and no change outside what the step owns, apart from the orchestrator's own files.

## Commands, after the change

- `timpvj-checks.mjs tests TIMPVJS07b`, `types TIMPVJS07b`, `figures`: ok.
- `pnpm test packages/server/test/connectors packages/api-contract packages/config packages/i18n`: 92 files, 2497 tests passed.
- `verify.mjs --only typecheck` with `--only lint`: exit 0. `verify.mjs --only check`: ok.
- `timpvj-checks.mjs full TIMPVJS07b`: ok before my change. After it, it failed with "packages/server/test/intake/sources/jobber.test.ts was changed after the run began", because this report did not exist yet. The check accepts a changed file that this report names by its whole path, as above. It was not run again, since writing this report is the last action.
- `pnpm verify` was not run whole again: the brief says a later run covers a change of the reviewer. So the whole run on record (exit 0 in 3648 s) does not hold the two new tests.
