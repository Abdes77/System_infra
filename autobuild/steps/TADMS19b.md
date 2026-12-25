# TADMS19b · Money in

- Mark: after TADS, TADK, TADH. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts.
  Read the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1241. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1241`.

## Outcome

What the running campaigns of a TikTok account need for a week is sent to it, once, after everything was tested again under the
locks, and every answer leaves a row that says what may have happened.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 4 6.10 6.13 6.17
  6.21 7.deposit-amount 8`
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
- `claimDeposit(db, accountId, now)`: the locks of Q41.1223 in their order, every test again, the amount inside the transaction,
  **I1 tested before the commit** (a claim after which it would not hold throws), then `sending` with the columns a claim sets back
  (contract section 6, point 17), so that a row that went back to `ready` begins its doubt anew.
- **One named place for a check before money in:** a function `beforeMoneyIn(…)` in `deposit-job.ts`, asked just before the claim of
  a deposit in, never for money back; it answers null or when to ask again. Today it answers null. TADR adds its line
  `moneyFactsHold('tiktok')` there (Q41.2208, 7) and writes it itself.
- The table answer → state as data, one test per line. Nothing goes back to `ready` from `unknown`. At most 4 in a day and account.
- **A payment portfolio** (contract section 6, point 21): the daily reading runs also while `deposits.on` is false; with a portfolio
  no deposit, the task `portfolio` and `stopIn` for the account with cause `system_portfolio`; a clear reading without one ends
  both; an unclear one ends nothing.
- Money back uses the same claim with an amount below 0 (TADMS21): keep one function with its direction as input.

## Done when

- `deposit-job.test.ts`: every line of the table; the smallest amount; `portfolio` with running campaigns, with
  `deposits.on` false, with an unclear reading afterwards, and gone again; the 10-minute age of the reading; `opening`
  false still pays running accounts; two platforms and a refund between reading and claim
- `beforeMoneyIn` with an instant: no claim, asked again then; money back is not asked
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

By an agent that did not see the work, on Opus at high effort. Make I1 fail by any order of two claims, a refund, a late answer and
a new month. A reviewer does not run the full `pnpm verify` (contract section 1).

## From steps that were built before

- TADMS20b (review): the base of a month can be too high, and the customer's month limit is then passed until the figures arrive, at most 24 hours. It was in about 280 of 40,000 histories. Causes: the last reading of the old month finds the account suspended (balance 0); money back by hand is read or settled only after the turn; money we asked back moved after its silence and is found after the turn. Store no `out_minor` from a reading of a suspended or unreadable account, and lower `base_minor` when such money back is found.
