# TADMS24 · The daily look, and the sweep

- Mark: after TADS, TADH. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts. Read
  the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1261, Q41.1270. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1261 Q41.1270`.

## Outcome

Once a day the platform's whole list is compared with what we know, unknown and vanished accounts become tasks, and what a lost hint
left lying is taken up within half an hour.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 4 6.15 6.16 6.19
  6.20 6.24 6.26 6.28 6.39 8`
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
- It calls the functions of Q41.1202 and no others. It sends without a tenant (contract section 6, point 26), so it runs also when
  the last customer of a platform has left.
- `account_twice` when two accounts of one page run hold one marker, also over page borders (keep the markers seen in the cursor,
  bounded; say the bound).
- On the 5th `compare_invoices`, only while a comparison is registered (`managedSpendingRefusal()` is null): before TADM2 there is
  no place to put a line; `center_empty` with `ads_need_sum`; `open_by_hand` with the number of `ads_slots_waiting`, ended at 0
  (contract section 6, point 20).
- Once a week `listTrades` of TikTok, read to its end, into `ads_trades_put` (point 19); a list that breaks off changes nothing.
- `registerSweep` also puts right a closing that stopped half way: `ads_slot_closed` for each managed row that became `closed` in
  the last 30 days (contract section 6, point 28); a slot that has its `closed_at` is not touched.
- `registerSweep`: overdue requests and deposits, rows in `sending` past 2 minutes, `ads_due` rows missing; the entry `fxFetchJob`
  stays last in `jobs` (its test).
- The sweep is TADS's job with the feature `advertising.core`: that it runs in `restricted` and `shut` too is TADS's to put on the
  list; when it is not, the test of point 39 is red and the line stands under `Deviations:`.

## Done when

- `daily-check.test.ts`: unknown, vanished, twice; a list that ends early makes no `account_gone`; killed between pages; two
  processes at once; the number of queries when nothing is due is 0; `open_by_hand` counts up, down and ends; the list of trades,
  whole and broken off
- `a lost hint of an unpaid account is taken up` (contract section 6, point 39; through the runner): money back and a leaving go
  on, no request and no deposit in begins; the daily look runs when every tenant is unpaid
- `sweep.test.ts`: each lost hint is taken up; a closed row whose slot lacks `closed_at` gets it, and the slot of a new round of the
  same tenant does not; a tenant without work starts nothing
- answers and logs hold no tenant of another account; `attacks --step TADMS24` passes
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tads tadh`, `node
  autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs tests
  packages/server/test/advertising/managed/daily-check.test.ts packages/server/test/advertising/managed/sweep.test.ts
  packages/server/test/money/fx-fetch.test.ts`, `node autobuild/steps/tadm-checks.mjs attacks --step TADMS24`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS24`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS24` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`

## Out of scope

- The size proof (TADMS30a); the look at closed accounts (TADMS24b).

## Review

By an agent that did not see the work, on Opus at high effort. Count what one minute costs with 5,000 tenants. Follow an id of
tenant B through the look of tenant A. A reviewer does not run the full `pnpm verify` (contract section 1).

## From steps that were built before

- TADMS20b: an entry that TikTok lists 5 days late can stay unseen for up to about 12 days after the money moved, because `readListFrom` looks 48 hours back and 35 days once a week (Q41.1242), while Q41.1282 counts 8 days. The model counts the 8 days from the listing. Reach further back in the daily look if that is cheap; else say so in the report.
- TADMS01a (review): Q41.1240 reads the list again "from the account's first day". TikTok gives at most 365 days in one request, so an account older than 363 days needs several reads, and the read is complete only when all of them are.
- TADMS04 (review): `ads_slots_waiting` answers 0 for a platform name it does not know, which would end the staff task; pass only the five names.
- TADMS05b: `account_gone` ends by itself in `ads_look_end`; the job does nothing for it. A list page above 500 ids is split for `ads_look_note` and `ads_unknown_accounts`. Age is counted from `taken_at`, so a place held for more than 48 hours whose account is made while a look runs can be called gone once; the next look ends that task.
- TADMS05a (review): a transaction that writes several tasks writes them in a fixed order (by code, then subject), and calls `ads_slot_take` before them. Tasks without a tenant have no tenant's row to lock, so there the order is all there is.
- TADMS06a (review): pass only `Object.keys(PLATFORM_RULES)` to `ads_slots_waiting`; it answers 0 for any other name, which would end the staff task.
- TADMS12a (review): put and end `center_empty` with `tenantId` null and no id in `params`; anything else throws.
- TADMS05b (review): `account_gone` is put for `staff` only; one for the tenant stops the look of its platform until it is ended.
- TADMS05b (review): `ads_need_sum` adds needs without asking for their currency; it is right only where all are in the wallet's currency, as at TikTok (Q41.1244).
- TADMS00: `ads_need_sum` (4123) and the view of 4126 now ask for the same: a stored billing state `closed` that is still computed so (mended by the review).
- TADMS20d: the long read is made due when staff or a write-off wait for it (TADMS20c, 21); the sweep takes up one that was lost.
