# TADSS22a · Storing figures

- Mark: free. It touches nothing of TADK (`@erp/ads`) or TADH (`advertising/transport/`, feature keys `advertising.*`, migrations
  4100 and 4101), copies and guesses nothing of them, and leaves `main` of 22 December 2026 green on its own.
- Requirements: Q41.1119, Q41.1171. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1119 Q41.1171`

## Outcome

Pages of figures become rows; a reading counts only when it reached its end; and old figures are cleared without "everything ever
spent" shrinking. How the pages are fetched comes later (TADSS22b).

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- packages/db/migrations/tenant/4114_ads_figures.sql, 4110_ads_accounts.sql
- packages/server/src/advertising/wire.ts (`WireFigure`), sync/pages.ts, core/clock.ts, accounts/rows.ts
- packages/server/src/schedule/sweep.ts lines 160 to 250 (deleting in slices)

## Owns

- packages/server/src/advertising/sync/figures-store.ts, core/keep.ts
- packages/server/test/advertising/sync/figures-store.test.ts, packages/server/test/advertising/keep.test.ts

## Do not change

- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `beginRead(db, actor, { accountId, kind, from, to, levels, now })` takes the lease of `ads_reads` (`-- lease`), or goes on where a
  stopped one was: the cursor holds `{ startedAt, from, to, levels, level, page }`. A second worker while the lease runs: null.
- `storePage(tx, read, figures: WireFigure[])`: upsert by `(account, day, level, external_id)`, each row marked with the reading's
  `startedAt` in `read_at`, **only where the stored `read_at` is not later**: `watch` and `daily` run at once, and an older reading
  never writes over a newer one; the cursor moves in the same transaction. A currency is the account's by contract; an amount, view
  or click that is negative, not whole or over the safe integers, a day outside `from` to `to`, or another level fails the reading:
  nothing of the page is kept, `failures + 1`, `last_error` a code.
- `completeRead(tx, read, { judgedFrom, mustStartBy, levelsNeeded })`: for each level and day of the span, rows with an older
  `read_at` are set to 0 (they are gone at the platform). Then, and only when the span starts no later than `mustStartBy` and ends
  today and every level of `levelsNeeded` is complete (at TikTok `account` too), `figures_read_at` = `startedAt` and
  `figures_through` = the last day over in the account's zone. **`startedAt` is the instant before the first page was asked for, not
  the end.** A half reading changes neither, and neither ever moves backwards.
- **`mustStartBy` is the first day that was not settled at the previous `figures_read_at`**, or, when there is none, the account's
  first day: for a connected account the `from` of Q41.1135 point 2 (the first day of the week that holds the 1st of this month, in
  the account's zone: what was spent before we came counts against the month), for a managed one the day it was opened; the caller
  works it out with the kernel's settle hours (TADSS22b) and passes the `figures_read_at` it used as `judgedFrom`: another value in
  the row by now means no move. Measured at `now` instead, a reading after five dead days would make the days nobody read count as
  settled at whatever stood there.
- It answers the campaign ids that have a figure and no row in `ads_objects`: the caller makes structure due.
- `core/keep.ts`: `clearOld(db, actor, { now })`, slices of 1,000, answers `{ more }`: figures and changes older than 25 months,
  reads 90 days, versions with their plan, plans 25 months after `ended`; never a change in `sending`, `unknown` or with `partial`.
  Before figures of a day go, their sum of level `account` is added (Q41.1119), the `campaign` sum only for a day that has no row of
  level `account`; it is added to `spent_archived_minor` in the same transaction.
- Nothing here knows settle hours (the kernel's).
- `ads_figures.read_at` stays readable per row: `figuresOf` (TADSS25b) gives it to later tracks.
- `clearOld` runs as `erp_client`, the only app role that may delete, and only on `ads_figures`, `ads_reads`, `ads_changes`,
  `ads_plans`, `ads_plan_versions` (TADSS03b, 04). Versions go before their plan, in one transaction. **`core/keep.ts` is the only
  file of the track that deletes from a `tenant.ads_*` table**: a search in the test holds that.
- **`accountSpent(db | tx, accountId): Promise<number | null>`** here: everything ever spent by an account, `spent_archived_minor`
  plus the figures of level `account`, **never a sum of campaigns** (TADF2: Meta compares its cap with the account's own figure); 0
  when no campaign ever ran, null when a day since the first one has no row of level `account`. A row of 0 is a row.
- A plan has no column for its end: `updated_at` is never earlier than the end, so cleaning by it deletes late, never early. A
  deleted change frees its key: only old, ended ones go.
- **A deleted change frees its key** (review of TADSS03b), and the keys do not hold the plan version. So the cleaning never deletes
  a change in flight, nor an applied create whose object is not `removed` in the mirror, nor any change of a plan that is not ended.
  An ended plan is cleaned 25 months after its `updated_at`, which can only be later than its end.
- From TADSS04: `spend_minor`, `impressions`, `clicks`, `platform_leads` and `read_at` have no default; `platform_leads` is at least
  0 and rounded to four decimals by the database.

## Done when

- the cleaning leaves a change in flight, an old applied create of a living object, and the changes of a running plan
- `figures-store.test.ts`: a reading in one go, stopped and resumed, taken over after the lease, two workers; a day that lost a row;
  a correction; each broken figure; a half reading leaves both columns; `daily` from 10:00 finishing after a `watch` from 10:05
  changes none of its rows; five dead days, then a short reading: `figures_read_at` stays, then a reading over the gap moves it;
  TikTok without level `account`; an account connected on the 20th and never read: a span from the 20th leaves `figures_read_at`
  null, one from the given first day sets it; 10^15 clicks; tenant B sees nothing
- `keep.test.ts`: the sum of archive and rows is the same before and after each slice, also when it is stopped between slices;
  changes in flight stay; the deletes run as `erp_client`, versions with their plan; `accountSpent` with a day missing, without a
  campaign, over archive and rows
- `free` passes
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/sync/figures-store.test.ts
  packages/server/test/advertising/keep.test.ts` passes, and so do the other commands of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS22a` exit 0; last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS22a` (the full `pnpm verify`;
  contract section 1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- Fetching, the days to read, booking (TADSS22b, TADSS22c); the daily job that calls `clearOld` (TADSS20a).

## Review

By an agent that did not see the work, on Opus at high effort. Find an order of events after which `figures_read_at` is later than
the oldest figure it vouches for. A reviewer does not run the full `pnpm verify` (contract section 1).

**Fable owed.** The reviewer (not the builder) adds this one line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS22a | second look at `figures_read_at`, the archive of spending (money) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS22a'` |
```
