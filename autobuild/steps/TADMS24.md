# TADMS24 · The daily look, and the sweep

- Mark: after TADS, TADH. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts. Read
  the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1261, Q41.1270. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1261 Q41.1270`.
- Beside: one at a time of TADMS07, TADMS09b.

## Outcome

Once a day the platform's whole list is compared with what we know, unknown and vanished accounts become tasks, and what a lost hint
left lying is taken up within half an hour.

## Read

- autobuild/steps/TADM-contract.md (gate, database, rules of the track, what the plan settled: all of it)
- with `req`: Q41.1261, Q41.1270
- `packages/server/src/cron.ts`; TADH's `packages/server/src/advertising/transport/managers-job.ts` (an entry for the whole
  installation); `platform.job_cursors` in `packages/server-admin/src/fleet/cursors.ts`
- the file of `advertising.sweep` in `packages/server/src/advertising/watch/`
- `packages/server/src/advertising/managed/{door,tasks,job,deposit-job}.ts`

## Owns

- `packages/server/src/advertising/managed/{daily-check,sweep}.ts`
- `packages/server/test/advertising/managed/{daily-check,sweep}.test.ts`
- `packages/server/src/cron.ts` (one entry), the file of `advertising.sweep` (the port `registerSweep`):
  `packages/server/src/advertising/watch/`

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- `ads-managed-check`: from memory at once when nothing is due; a cursor per platform, resumable by page; the run's instant is kept
  with it, so that a list read over several calls is one look.
- It calls the functions of Q41.1202 and no others. It borrows the share of a tenant with an open managed account there; no such
  tenant: it waits.
- `account_twice` when two accounts of one page run hold one marker, also over page borders (keep the markers seen in the cursor,
  bounded; say the bound).
- On the 5th `compare_invoices`; `center_empty` with `ads_need_sum`.
- `registerSweep`: overdue requests and deposits, rows in `sending` past 2 minutes, `ads_due` rows missing; the entry `fxFetchJob`
  stays last in `jobs` (its test).

## Done when

- `daily-check.test.ts`: unknown, vanished, twice; a list that ends early makes no `account_gone`; killed between pages; two
  processes at once; the number of queries when nothing is due is 0
- `sweep.test.ts`: each lost hint is taken up; a tenant without work starts nothing
- answers and logs hold no tenant of another account; `attacks --step TADMS24` passes
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tads tadh`, `node
  autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs tests
  packages/server/test/advertising/managed/daily-check.test.ts packages/server/test/advertising/managed/sweep.test.ts
  packages/server/test/money/fx-fetch.test.ts`, `node autobuild/steps/tadm-checks.mjs attacks --step TADMS24`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS24`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS24` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`

## Out of scope

- The size proof (TADMS30a).

## Review

By an agent that did not see the work, on Opus at high effort. Count what one minute costs with 5,000 tenants. Follow an id of
tenant B through the look of tenant A. A reviewer does not run the full `pnpm verify` (contract section 1).
