# TAS8S09r review: The user's switch and the stop for all

One problem found and repaired. **The one full `pnpm verify` of this review ended with exit 1**: two
tests that do not use this step's code passed their 5 s limit under load (see "Commands"). No frozen
contract file changed.

Note: the brief asks for findings before the builder's report is read. I printed the report together
with the brief in my first command, so it was seen first. The findings below come from the code.

## Problem and repair

1. **Low to medium: the mode could stay at `on` for longer than 5 minutes.** `assistantMode()`
   judged the age of the last known value by the time of the call, not of the answer. A read that
   hangs takes up to 4 s to fail, so a call at 4 min 59 s could answer `on` at about 5 min 3 s. The
   brief says at most 5 minutes since it was read. Now the wait for the failed read counts too
   (`packages/server/src/assistant/mode.ts`). New case in `packages/server/test/assistant/mode.test.ts`:
   "counts the wait for a failed read, so no value is answered past its 5 minutes". It fails
   without the repair (`on`, `on`) and passes with it.

## Seen, not changed

- **Low: a read that timed out is given up, not cancelled.** Its query keeps a connection of the
  platform pool (4 per process) until the database answers, and the next call starts a new read. So
  "one read at a time" does not hold while reads hang, and if only this read hangs (an exclusive
  lock on `platform.assistant_switch`), up to four of them can hold the whole pool. `pingDb` in
  `packages/db/src/platform-api.ts` cancels its query for this reason. Doing the same here needs a
  change in `packages/db`, outside this step; never starting a new read would keep the assistant
  `off` for as long as one dead connection lasts.

## Checked without a finding

- **Another user's row:** the input is strict and names no user; every statement uses the request's
  tenant and `t.user.id`. Support session (`t.actor.staffId`) and both preview values are refused
  before anything is written. Two first inserts at once: the second waits on the row and reads what
  the first stored. The case with no change rolls back, so it leaves no row, audit or event.
- **A tenant reaching the staff's switch:** the write exists only in `packages/server-admin`, both
  procedures need `jobs.manage`, a tenant session gets 401, and `erp_client` holds no right on the table.
- **Staff write:** mode and audit row commit or roll back together; the audit holds the whole reason;
  a missing row is written again.
- **Start-up:** nothing is read when `mode.ts` loads, and a missing variable is a failed read (`off`).
- The deviations of the builder (two statements instead of one, `previewAsked`, the 4 s limit) are sound.
- Tests: none weakened; the edits to existing lists only add the new procedures. The shared switch
  row goes back to `on` after every case. No copied file, so no `THIRD_PARTY.md` row is needed.

## Commands, all with the repair in place

- The step's own tests: 6 files, 84 tests passed.
- Roles, coverage, stages, contract: 15 files, 510 tests passed.
- `pnpm kpi:k1 --gate`: exit 0, 0 leaks, 2526 cases, 227 of 227 tenant procedures.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- Full `pnpm verify`, run once as the brief says: **exit 1 after 2026.9 s**, `4 failed | 62361 passed`,
  log `.tmp/verify-TAS8S09r-review.log`. Typecheck, lint and check passed in it. The failures:
  - `packages/server/test/ai-eval/builder.test.ts`: "plays every step of every script" timed out at
    5 s, and the two cases after it failed with the same wrong results as in the builder's first run.
  - `packages/server/test/request-path/request-path.test.ts`: "a locked tenant answers 402 on every
    procedure except those marked lockExempt" timed out at 5 s. It took 4.6 s and 3.6 s in the
    builder's two full runs. It goes through the whole contract, so the two new procedures add a little.
  - Run again without the rest of the suite, both files pass (38 of 38; the slow cases 3.1 s and 3.4 s).
    No product code calls `assistantMode()` yet, so the repair cannot have caused this. I did not run
    the full command a second time and did not raise the limits. **Both can time out again in any
    full run on this machine**; a later step should make them faster or give them a limit of their own.
