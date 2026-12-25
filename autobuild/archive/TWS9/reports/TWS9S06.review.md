# Review of TWS9S06

## Found and changed

1. **Medium: one payment with an unreadable answer held up the daily comparison for up to three days.**
   `bad_answer` has the kind `unavailable`, so `lookDaily` threw on it on every attempt, and the payment, still
   the oldest, came first again the next day. Until it was three days old no younger payment of that tenant was
   compared, so a lost dispute could be missed. The brief asks that "one bad payment never blocks the others"; the
   build report names this as a limit.
   Changed in `packages/server/src/tenant-payments/look.ts` (`holdsUpAll`): the run is still thrown and repeated as
   the brief says, but on its last attempt a `bad_answer` counts as that payment's own failure. It is logged,
   `looked_at` is set and the others follow. A Stripe that does not answer (timeout, connection, 5xx) fails the run
   as before.
   New test in `look.test.ts`: "an answer nobody can read, every time: the last attempt goes on with the others".
   One line `TWS9S06: (review)` in `docs/DECISIONS.md`.

## Found and left

- **Low:** a payment whose read times out or spends its budget every time, while Stripe answers for the others, still
  fails the daily run. It cannot be told from an outage, and the brief says throw. The looks of `started` payments do
  not depend on it.
- **Low:** when writing the next look on the last attempt fails too, only that second error is reported, not the
  first. The payment is not lost: `look_at` passes and the daily run revives it.
- **For TWS9S09:** the build report says that the spy on `platformApi()` in `hook.test.ts` (TWS9S05) proves nothing. I did
  not check this; the file is outside this step.

## Checked by reading, no fault found

- Every end of a look: result, throw, last attempt, busy database, cut after 20 s, SIGKILL. The next look is in the
  commit of the result, or the daily run finds the passed `look_at`.
- Giving up: only under the lock, still `started`, without a session, after `expires_at` (23 h; an address opens for 22 h).
- Tenant: the payment id of the event is looked up only in the run's own tenant; the isolation entries name B's and
  C's payments and check that only A's was asked about.
- Cost without payments: one account read and one read transaction with two indexed queries, no write, no call.
- Time: account 4 s, no comparison started after 10 s, 6 s for each, below the 20 s of a run.
- Overlapping looks of one payment: each queues one successor, so they do not multiply; `applySnapshot` merges.
- Logs, audit rows and events hold our ids, amounts and codes only. No file was copied, no frozen contract file changed.
- `outboxOf` and the query of `open.test.ts` were narrowed only by the newly queued look.

## Run

- The trial the builder had not repeated: without `skip locked` the test "a payment that somebody is working on is
  not waited for" fails (it times out). Taken back.
- `pnpm test packages/server/test/tenant-payments packages/server/test/isolation/jobs.test.ts packages/server/test/jobs/registry.test.ts packages/jobs`,
  after the change: 28 files passed, 1 skipped; 474 tests passed, 3 skipped.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, after the change: each exit 0.
- The full `pnpm verify` was not run after the change; the brief leaves that to TWS9S10.
