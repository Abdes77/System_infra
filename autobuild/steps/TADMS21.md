# TADMS21 · Money back, losses, our own money

- Mark: after TADS, TADH. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts. Read
  the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1243, Q41.1244. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1243 Q41.1244`.

## Outcome

Money that an account does not need comes back, what cannot come back is our loss and never the customer's, a loss is undone when
its money appears, and staff learn before our Business Center runs dry.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 4 6.10 6.14 6.16
  6.20 6.39 7.deposit-amount 7.deposit-loss 7.deposit-gap 7.deposit-settle 8`
- with `req`: Q41.1243, Q41.1244, Q41.1240 ("What holds", I2)
- `packages/server/src/advertising/managed/{deposit-loss,deposit-job,deposit-find,deposit-store,tasks}.ts`

## Owns

- `packages/server/src/advertising/managed/deposit-back.ts`,
  `packages/server/src/advertising/managed/{deposit-job,deposit-find,deposit-store}.ts`
- `packages/server/test/advertising/managed/deposit-back.test.ts`
- `packages/server/src/advertising/managed/tasks.ts`, `packages/server/test/advertising/managed/tasks.test.ts` (the row `deposit_stuck`)

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- `backAsk(facts)` gives `ask` for `amountBack` by the four bullets of Q41.1243; the claim is that of TADMS19b. What staff asked
  stands in `back_asked_at` and `back_asked_minor` until a deposit back for it is done.
- `applyReading`, `applyTransfers`, `writeOffReading` and `writeOff` are built (TADMS20d) and correct the losses themselves:
  nothing here calls `noteReading` or `correctLosses`.
- **The job writes off by itself** (contract section 6, points 31 and 36), each day after the figures are complete:
  `writeOffReading`, the spending through its day (TADMS18c), `writeOff` with `by: 'job'`. **Before a write-off, by staff or by
  the job, the list is read from 35 days back** when there would be a room to write off if that read had been made now: only
  such a read counts, and by the weekly one alone tax would stay the customer's up to a week longer. So tax out of the balance
  is off the customer's money a week later without a person. The task `deposit_loss` is then a notice with the account; a gap
  larger than tax can be is not written off and the same task asks staff to look.
- **Tax on top of a deposit asks nothing back**: `net_minor` is written with the match, so `free` does not fall by it. Before the
  list shows the entry nothing says so either: a deposit counts with what was asked for.
- **`deposit_stuck` has our `account_id` as its subject** (contract section 6, point 16), beside `accountId` in its params: else a second account
  of the tenant takes over the open task of the first, whose leaving then waits for its money.
- When money back is found, the balance is read again in the same run, as in TADMS20c.
- Money back works while the tenant is stopped, `deposits.on` is false and the platform is stopped for new spending; only the seal
  and a switched-off key hold it.
- After closing: read daily for 7 days, weekly until 90 days; written off by itself only under the condition of the spec.
  `center_empty` once for the platform, put with tenant and params null (its number is TADMS24's), tried hourly, and only for
  money in; `ads_need_put` in each daily run.

## Done when

- `tax is never the customer's`: 9.00 out of the balance: written off by the job on the eighth day, no spending booked, `free`
  whole again; with the weekly long read two days before the eighth day it is read again and still written off then; 19.00 on
  top of a deposit: nothing is ever asked back, before the list and after it
- `a kept balance waits for a person`: a suspended account that keeps 10 %, a closed one that cannot be read: not by the job; by
  staff; reversed when it appears
- `an unpaid account gives its money back` (contract section 6, point 39; through the runner): in `restricted` and `shut`: paused,
  3 hours, everything back, the last days booked, tax written off; in the same run no deposit in, though campaigns would need it
- `deposit-back.test.ts`: each of the four reasons; 3 hours and 3 days; `deposit_stuck` after 7 days, two accounts of one tenant: two tasks, and the end of one leaves the other; the timelines 4 and 5; a
  closed account that cannot be read; a loss written off and reversed twice; a refund that makes `free` negative ends with I2
- `attacks --step TADMS21` passes; `T` passes
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tads tadh`, `node
  autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs tests
  packages/server/test/advertising/managed/deposit-back.test.ts packages/server/test/advertising/managed`, `node
  autobuild/steps/tadm-checks.mjs attacks --step TADMS21`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS21`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS21` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`

## Out of scope

- Closing (TADMS23a), deletion (TADMS23b).

## Review

By an agent that did not see the work, on Fable at high effort (contract section 1). Follow one euro through every path of this step. Find where it is
counted twice or not at all. A reviewer does not run the full `pnpm verify` (contract section 1).

## From steps that were built before

- TADMS12a (review): put and end `center_empty` with `tenantId` null and no id in `params`; anything else throws.
- TADMS05b (review): `ads_need_put` refuses a negative need; round and cap before the call.
- TADMS20d: a deposit in that TikTok's answer calls `done` counts as arrived at once. Should its money really move later, a gap could be written off while it is under way; the last balance guards that, but not when the money arrived and was spent within the last day and no figure shows it yet.
