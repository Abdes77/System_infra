# TADMS19b · Money in

- Mark: after TADS, TADK, TADH. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts.
  Read the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1241. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1241`.

## Outcome

What the running campaigns of a TikTok account need for a week is sent to it, once, after everything was tested again under the
locks, and every answer leaves a row that says what may have happened.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 4 6.10 6.13 6.17
  6.21 7.deposit-amount 6.39 8`
- with `req`: Q41.1241, Q41.1240 ("What holds"), Q41.1223 (the locks)
- `packages/server/src/advertising/managed/{deposit-amount,deposit-facts,deposit-store,door,facts,create}.ts`
- `packages/server/src/advertising/jobs.ts`

## Owns

- `packages/server/src/advertising/managed/deposit-job.ts`, `packages/server/src/advertising/managed/deposit-store.ts`
- `packages/server/test/advertising/managed/{deposit-job,deposit-claim}.test.ts`
- `packages/server/src/advertising/jobs.ts`, `packages/server/test/isolation-jobs/advertising-tadm.ts` (added lines)

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- Job `advertising.deposits` as Q41.1241; `ads_due_begin` first, `ads_due_done` last.
- **Both sides in one job** (contract section 6, point 39): it runs in every stage; the claim of a deposit in asks `mayOpen` under
  its locks, money back, readings and doubt never ask. When chain F's list is in `main`, this job goes on it.
- `claimDeposit(db, accountId, now)`: the locks of Q41.1223 in their order, every test again, the amount inside the transaction,
  **I1 tested before the commit** (a claim after which it would not hold throws), then `sending` with the columns a claim sets back
  (contract section 6, point 17), so that a row that went back to `ready` begins its doubt anew.
- **One named place for a check before money in:** a function `beforeMoneyIn(…)` in `deposit-job.ts`, asked just before the claim of
  a deposit in, never for money back; it answers null or when to ask again. Today it answers null. TADR adds its line
  `moneyFactsHold('tiktok')` there (Q41.2208, 7) and writes it itself.
- The table answer → state as data, one test per line. Nothing goes back to `ready` from `unknown`. At most 4 in a day and account.
- That table is `afterTransfer` of `answers.ts` (TADMS14a); its lines are tested there, here one test for each result.
- **No deposit through a wire that trusts the digits** (contract section 6, point 35): before each run the job lets the platform's
  `moveBalance` build a transfer for a currency with **wrong** `currencyDigits` (USD with 0, JPY with 2), which sends nothing.
  Unless the build refuses both, no transfer is claimed, in or back, because both amounts go the same way, and staff get the task
  `alarm_wire_amounts` once for the platform (`ALARM_TASK` takes it; contract section 4). In the simulator the refusal is a trait.
  So `deposits.on` alone can never let a deposit go live before TADT2S02 is in `main`; the report says whether it is.
- **No deposit while nobody compares the bills** (contract section 6, point 37): `managedSpendingRefusal()` is asked under the
  locks of the claim of every deposit **in**, the first one and each later one. Refused: no row, no request, no wait in the queue;
  the reason stands in what staff see. Money back never asks. The tests of this step register the stand-in.
- **Money that arrives lets the account run the same day** (contract section 6, point 32): a deposit that is `done` for an account
  paused for lack of money makes TADS's upkeep due (`ads_due`) at once.
- What is asked for is never above what the customer has, not by one unit; tax on top of it is our cost and is written apart
  (points 30, 31).
- **A payment portfolio** (contract section 6, point 21): the daily reading runs also while `deposits.on` is false; with a portfolio
  no deposit, the task `portfolio` and `stopIn` for the account with cause `system_portfolio`; a clear reading without one ends
  both; an unclear one ends nothing.
- **Reading on demand** (ruled by the chain session, 25 December 2026): a run that `refresh` of TADMS19a made due reads the balance
  once, stores it with the time it was asked for, and makes TADS's upkeep due (the kind of due row its step 07d names), so that a
  held change is claimed again. **At most one such reading per account in 10 minutes, kept here**, because the time last asked
  stands in `ads_balances`; a call inside the 10 minutes waits for their end and is not lost. It also runs while `deposits.on`
  is false. No account is read hourly for its own sake.
- Money back uses the same claim with an amount below 0 (TADMS21): keep one function with its direction as input.

## Done when

- `deposit-job.test.ts`: every line of the table; the smallest amount; `portfolio` with running campaigns, with
  `deposits.on` false, with an unclear reading afterwards, and gone again; the 10-minute age of the reading; `opening`
  false still pays running accounts; two platforms and a refund between reading and claim
- `a quiet account can be raised at noon`: last reading at 03:00, a raise at noon is held, one reading, the raise goes out within the
  next run; ten changes at once make one reading; the platform does not answer: the change stays held (`limit_unknown`), pauses
  leave, and the next reading is not before 10 minutes
- `beforeMoneyIn` with an instant: no claim, asked again then; money back is not asked
- `no deposit without a comparison of the bills`: nothing registered: no claim, no request, also for an account that was paid
  before; money back goes on; registered: the same run pays in. With the line taken out the test is red (`Red first:` in the
  report)
- `no deposit leaves through a wire that takes wrong digits`: the trait on and off, in and back
- `never past the money received, not by 0.01`: received 100.00 with free 100.00, 0.99 and 0.01, a smallest amount of 1.00, tax
  inside and on top: the sum of what was asked for is never above 100.00
- `paid at noon, runs at noon`: an account paused for lack of money, money in, its campaigns run the same day; **the same again on
  the same day**, with the same amount: they run again (blocked with point 32's sentence when TADS writes the second change under
  the first one's key)
- `an unpaid account gets no money` (contract section 6, point 39; through the runner): `restricted` and `shut`, also when the
  stage changes between the reading and the claim; the balance is still read and the portfolio still found
- `deposit-claim.test.ts`: a row claimed a second time starts with `reads` and `paused_seconds` 0 and the three others null; two
  jobs at once, 50 rounds, one open deposit; a stop at each seam
- `attacks --step TADMS19b` passes
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tads tadk tadh`, `node
  autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs tests
  packages/server/test/advertising/managed/deposit-job.test.ts packages/server/test/advertising/managed/deposit-claim.test.ts`,
  `node autobuild/steps/tadm-checks.mjs attacks --step TADMS19b`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS19b`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS19b` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`

## Out of scope

- Doubt (TADMS20c), money back (TADMS21).

## Review

By an agent that did not see the work, on Fable at high effort (contract section 1). Make I1 fail by any order of two claims, a refund, a late answer and
a new month. A reviewer does not run the full `pnpm verify` (contract section 1).

## From steps that were built before

- TADMS20b (review): the base of a month can be too high, and the customer's month limit is then passed until the figures arrive, at most 24 hours. It was in about 280 of 40,000 histories. Causes: the last reading of the old month finds the account suspended (balance 0); money back by hand is read or settled only after the turn; money we asked back moved after its silence and is found after the turn. Store no `out_minor` from a reading of a suspended or unreadable account, and lower `base_minor` when such money back is found.
