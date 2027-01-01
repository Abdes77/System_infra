# TS6CS10 review

Five problems found, all fixed in the working tree.

1. **Medium-high: a dead worker went unreported while people worked** (alert-rules.ts, `noteStillCounts`). The 5 minutes after a newer touch were counted from the *last* touch. A database in use is touched about every minute, so the limit never ran out before the note's own end: up to 65 minutes, on a database that people are using. It now counts from the first differing touch this process saw for that note. Test: second `asleep-touched-down:` case.
2. **Medium: one database that stopped answering failed the whole answer** (jobs.ts). Only a failed *opening* was caught. The queue of a shared database stays open, so when that database went away later, `stats()` or `failures.list` failed `jobs.overview` and `jobs.failures` for all. It is now left out with a log line, and keeps its position in the failures list. `jobs.retry` and `jobs.discard` look in the other databases first; when the failure is in none of them and one gave no answer, they answer an error, not `NOT_FOUND`. Test: second `staff-registry:` case.
3. **Medium: with no database readable, the answer was an empty success** (jobs.ts). With `main` alone and unreachable, the Operations page would have shown no workers and no failures; before the step it was an error. It is an error again. Same test.
4. **Low: a plain failures cursor could be read as another database's position** (jobs.ts). When the only database that opened was not `main`, its plain cursor was later taken for `main`'s; and `main`'s plain cursor was refused while `main` was unreachable. Only `main` alone gives out a plain cursor now, and it always means `main`. Test: `staff-paging: a plain cursor ...`.
5. **Low: `schema` of a dedicated database's queue was `undefined` after its idle close**, against the `Queue` interface. Fixed; asserted in `staff-queue-closes:`.

Two lines `TS6CS10 (review)` were added at the end of docs/DECISIONS.md.

## The brief's question: can a dead worker stay unnoticed because of an old note?

Yes. Without writes: until 5 minutes after the note's `until`, about 65 minutes at most, plus the rule's interval. With writes: 5 minutes after the first one the staff process sees. That first touch is kept in memory, so a restarted staff process, or another instance, counts its own 5 minutes anew; the 65 minutes stay the upper limit.

## Left as it is

- A cursor that holds the position of a database that never comes back never becomes null: "load more" then gives empty pages. The brief asks for the position to be kept.
- `jobs.retry` and `jobs.discard` answer `NOT_FOUND` for a failure in a database that could not be *opened* (left out, as the brief says).
- `jobs_failing` leaves out a database it cannot open, so its alert can resolve meanwhile; `worker_down` reports that database.

## Checked

- `node autobuild/steps/ts6c-checks.mjs cases TS6CS10`: ok (new test files 0.7 s of 8 s).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0.
- All of packages/server-admin and packages/server/test/isolation/fleet.test.ts: 1246 passed, 7 skipped, 0 failed.
- No full `pnpm verify` (TS6C-common.md section 4), so none has run over these changes.
- Existing cases of jobs.test.ts and alert-rules.test.ts unchanged; log lines hold an id and a code only; no copied file; no second implementation.
- Changed frozen contract files: none.
