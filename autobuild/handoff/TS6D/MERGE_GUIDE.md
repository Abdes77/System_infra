# TS6D: guide for the merge of origin/main

Read on 31 December 2026 (UTC): branch c1d7977fe6, main ac70546eec, merge base e7da8fba1; `git merge-tree --write-tree origin/main HEAD`
(exit 1, tree 3cd2d57ead). **Only read: no test, database, server or install was run.** Line numbers are those of the merged tree unless
"main" or "ours" is said. *Suspected* marks what was not proven by reading. If main has moved, run merge-tree again and look at what is new.
60 files changed on both sides, 14 conflict. `<` main, `>` ours. Template of report: `autobuild/reports/TS6D-merge-main-6.md`.

## 0. Before and right after `git merge`

1. `autobuild/state.json` had an uncommitted change in the checkout: commit it first.
2. Git takes main's move of TUI08's run into the archive for a rename of OUR run files (section 4). In the merge, before the commit:
   `git checkout origin/main -- autobuild/archive` and
   `git checkout HEAD -- autobuild/SPEC.md autobuild/PLAN_REVIEW.md autobuild/plan.json autobuild/state.json`.
   Then `git diff --cached --stat origin/main -- autobuild/archive` must be empty.

## 1. The 14 conflicts

Rules: `autobuild/CHAIN.md:76-115`.

| # | File:line | Main / ours | Resolution |
| --- | --- | --- | --- |
| 1 | `autobuild/FINDINGS.md:862-963` | 96 lines / 3 lines (TS6D-F1 to F3) | both (rule 4), main first |
| 2 | `autobuild/kpi.json:6-10`, `682-821` | K1 164 of 164 tables, 360 procedures, 83 jobs / 157, 356, 80; second hunk: main's new KPIs / KDB5, KDB6, KDB7 | hunk 1 main's. Hunk 2: main's, and our KDB5-7 beside them as valid JSON (main has no such key). Then measure K1, K2 and KDB5-7 again (rule 5) |
| 3 | `docs/ARCHITECTURE.md:4355-4359` | ONE long line each: main adds `deletion_advertising` to the alert list; ours adds after `deletion_stuck` "also names an automatic deletion that is a day late because it waits for a move…" and "The rules of the databases (`databases/alert-rules.ts`)…" | one line with both additions: take main's line and insert our two sentences where ours has them. Keeping both lines would leave the paragraph twice. Say "refunds or advertising money" in our first sentence |
| 4 | `docs/DECISIONS.md:18264-19469` | 993 / 210 lines | both, main's first, ours last (as at merges 5 and 6; the CONTRACT lines depend on order, `tools/checks/frozen.mjs`, `recordLineErrors`) |
| 5 | `packages/api-contract-admin/src/roles.ts:48-52` | comment: "`totals.manage`, `payments.refunds` and the two of the automations only here" / "`totals.manage`, `databases.read`, `databases.move` and `payments.refunds` only here" | "`totals.manage`, `databases.read`, `databases.move`, `payments.refunds` and the two of the automations only here". `STAFF_PERMISSIONS` itself merged with all four |
| 6 | `packages/api-contract-admin/test/contract.test.ts:25-29` | the test's title | main's title with `moves` before `payments`: "…advertisingManagers, moves, payments and automations". The asserted list below already has every group |
| 7 | `packages/i18n/locales/en.json:10079-10098` | `staffws` / `hosting` | both namespaces. The conflict cuts through the braces: close `staffws` with `    }\n  },` before `  "hosting": {` |
| 8 | `packages/i18n/locales/ar-XB.json` | same | do not merge by hand: `pnpm i18n:test-language` after 7 |
| 9 | `packages/i18n/src/init.ts:34-38` | `'staffws'` / `'hosting'` | both, in that order |
| 10 | `packages/i18n/test/i18n.test.ts:58-62` | same | both, same order (the test compares a list) |
| 11 | `packages/server-admin/src/lifecycle/alert-rules.ts:458-465` | comment of `deletion_stuck` | "…waits a day past its time, but not for refunds or advertising money alone (`deletion_refunds`, `deletion_advertising`): one that waits for a move as well counts. What changed within the last day has its day first: the switch, the retention, a deletion that ended." The SQL (489-490) merged and is right for both |
| 12 | `packages/server-admin/src/lifecycle/delete.ts:16-30` | header comment | both texts in the order of the code (`check`, 1580-1615): open move, export, refunds, advertising money, then the subscriptions at Stripe |
| 13 | `packages/server-admin/test/lifecycle/alert-rules.test.ts:417-435` | comment and `units` 28 / 27 | comment: both pairs of rules. **`units` is 30**: the base has 25, main adds 3, ours 2 (`DATABASE_RULES`, `fleet/tick.ts:270`, merged). Taking either side's number is wrong |
| 14 | `packages/server/src/sso/membership.ts:23-27` | import `revokeLinksOf` / import `assertTenantWritable` | both. Bodies merged: main's `alongside: revokeLinksOf` in `giveRoles` (139 ff.), our question before the library adds the member (167). Sign-in: section 5 |

## 2. Merges cleanly, but wrong or incomplete

### 2.1 MUST: seven tenant tables without a move policy

How it decides: `MOVE_POLICIES` in `packages/db/src/copy/policies.ts` (types 40-110) names every table with a `tenant_id` column.
`packages/db/test/copy/policies.test.ts:28` and `comparePolicies` read the catalog and fail for a table without an entry; preflight compares too. Every other suite takes its
list from it (`test/copy/kit.ts:561`, bulk, catchup, verify, window, engine, runner, clean, plan, preflight, `packages/server/test/isolation/hosting-move.test.ts`,
`tools/db/test/move.test.ts`, `tools/kpi/move-run.ts`). Sample rows exist for all seven in `packages/db/test/tenant-rows.ts` (main).
None has `pageRows` in `tenant-tables.ts`, so none may have `batchRows` (`policies.test.ts`, "a table with big rows…"). None has a sequence.

| Table (tenant migration) | Proposed | Why |
| --- | --- | --- |
| `tenant.portal_links` (2001) | `append`, `since: ['created_at', 'revoked_at']` | not bounded: at most 1,000 live, ended ones stay. Insert takes `default now()` (`portal-links.ts:277`); the only later change is `revoked_at` = now (`portal-links.ts:449`, `auth/left-roles.ts:60`, `restore/links.ts:36`) |
| `tenant.ads_funds` (4105, 4107) | `append`, `since: ['id']` | the ledger: insert only, id by `newId()` (`advertising/funds/book.ts:207`); the app roles hold SELECT and INSERT only (`client-role.extras.json`) |
| `tenant.ads_charges` (4105, 4108) | `append`, `since: ['updated_at']` | the one update sets `updated_at = now()` (`charges.ts:217`), the insert (`:275`) leaves the default. Not `created_at`: the code gives it from its own clock |
| `tenant.ads_refunds` (4105) | `append`, `since: ['updated_at']` | same (`refund-rows.ts:94`, `:110`) |
| `tenant.ads_funding` (4105, 4109) | `whole('one row per tenant')` | `book.ts:68` |
| `tenant.automation_units` (4402) | `append`, `since: ['updated_at']` | each write sets it (`automations/note.ts:79-91`, `:162`; `results-job.ts:84`). Deleted after 180 days (`retention.ts:36`): the verification takes deleted rows away |
| `tenant.personal_users` (4700) | `whole('one row per user')` | as `notification_users` (`policies.ts:387`). Its marks change without a time (`db/src/personal.ts:153`, `personal/makers.ts:152`), so `append` would miss them |

Unique indexes besides the primary key on `portal_links`, `ads_funds`, `ads_charges`, `automation_units`: `writeRows` handles them (`copy/bulk.ts:461`).

### 2.2 MUST: `keyLostSql` does not know the wait for advertising money

`packages/server-admin/src/lifecycle/operations.ts:384-391` (ours): a deletion past `check` is held back when the tenant's key was switched off
only if `cursor.waiting.for` is `'refunds'`, everything else past `check` counting as a wait for a move. Main adds
`waiting.for = 'advertising'` (`delete.ts:1337`) in the same places before the line. In the base and in main such a deletion is held; merged it
is not: the tick takes it, and its next look ends it as `switched_off` instead of leaving it paused.
Repair: `coalesce(${alias}.cursor->'waiting'->>'for', '') not in ('refunds', 'advertising')`, and "refunds or advertising money" in the comments of
`keyLostSql` (378-383) and `removalBegunSql` (120 ff.). Test: in `test/lifecycle/advertising.test.ts`, beside the refunds case: waits for
advertising past `check`, key off, is held; past its line it goes on; with a move beside it, held too.

### 2.3 MUST: new jobs hide the move's refusal from the runner

`packages/jobs/src/run.ts:158` (`refusalOf`) finds a `TenantMovingError`/`TenantMovedError`/`TenantNotHostedError` through `cause` only; then the
job comes back after 30 s without an attempt. Three jobs of main swallow it, so in a window they use up attempts, fail and are reported:

| Job | Where | Repair |
| --- | --- | --- |
| `advertising.funds` (each 900 s), `advertising.funds-closeout` | `advertising/funds/job.ts:107-122`: `attempt` keeps the class name, `end()` throws a plain `Error` | `attempt` throws a hosting refusal on at once. That also ends further calls to Stripe in the window |
| `automations.results` | `automations/results-job.ts:252-257`, `:278` | add the refusals to the two errors thrown on there |
| `personal.sweep` | `personal/sweep.ts:92-97`, `:216` | same in `noteFailure` |

One shared test for the three classes would do (`isHostingRefusal`; `hostingRefusal` of the server already does it for requests); check that the import direction is allowed.
Test per job: hosting state `read_only`, one run: comes back, no attempt used, no report, no call to Stripe.
`account` of the jobs is as before; `lifecycle.sweep` with `expireUnits` and `forgetPersonal` write through `commitChange`/`ctx.commit`, which refuse by themselves.

### 2.4 Order of an outside call and the tenant's write

- Advertising money: Stripe is called in `invoice.ts:84,186,216,377,422`, `refund.ts:525,538`, `sync.ts:208`. The claim or ledger row is written first, so a closed window refuses before Stripe.
  A window that opens in between leaves states the job takes up again (leases, idempotency keys). Nothing to add.
- Webhook: `billing/events.ts:1327` runs `onFundsEvent` before the event is recorded. In a window the write is refused, the error is no `WebhookError`, so `auth/instance.ts:748`
  throws it on: not a success, the id is not recorded, Stripe sends again, and the 15-minute job is behind it. *Suspected*: it answers 500 and is reported each time. Decide whether 503 without a report is wanted; a test should fix the answer.
- `portalLinks.create/revoke`, the staff's `advertisingFunds.*` writes: `commitChange`, refused by themselves. Opening a public link only reads.
- `automations/with-version.ts:185`: gives up storing a unit after retries and logs; in a window that count is lost. Harmless, *suspected* noise only.
- `automation_totals` (platform) are set from the tenant's rows by `seq`, so they go on after a move only because the rows are copied exactly.

### 2.5 Deletion, restore, export (merged, looked at)

- Order in `delete.ts`: `check` 1580-1615 asks move, export, refunds, funds, then Stripe; `retain` 1640-1650; the line 1690-1720. Right.
- `waitForMove` (1376-1396) spreads `progressOf(c)`: after an earlier wait for advertising, `waiting: 'move_open'` and `waitingFor: 'advertising'` stand together. Then `deletion_advertising` and `deletion_stuck` can both speak,
  and `tenants.delete` answers CONFLICT with the advertising reason (`procedures/delete.ts:173-184`). Acceptable; say it in ARCHITECTURE.
- `RETAINED_ON_DELETION` (`lifecycle/retained.ts:56`) is no longer empty: the comparison at the line now runs for real beside a move. Its sums use id and times, which an exact copy keeps.
  **Wanted test** (`beside-move.test.ts`): a deletion with advertising rows whose tenant is switched between `retain` and the line keeps each row once.
- `settleFundsForDeletion` (`funds/deletion.ts:187`) writes in the tenant. A tool that deletes directly is refused in a window (*suspected* to matter to `prune-test-tenants` only).
- `retained_archives`: only the kind check changed (4172); this track does not touch it. The order among 4174, 4175 and 4179 (order 1205, 1) is not this track's.
- Restore: main's step that ends links (`restore/links.ts`) and our `moved_since` guard both stand. No new caller uses the old form of `snapshotTenantDb` (searched).
  `restore/outside.ts:70,82,83` has the entries of both sides.
- `fleet/tick.ts:270-276`: rules of all three lists, `automationsPart()`, `sweepPart()`. `automations/queue-results.ts` routes by `platform.tenants.database_id` and sends to the queue only.
- `export.ts` (personal tables left out / region and database id, begin again after a switch) merged; not checked line by line.

### 2.6 New platform tables that name a tenant

`platform.automation_switches`, `platform.automation_totals` (4400, 4401): keyed by tenant, no database id, so they stay at a move. Deletion removes them (`delete.ts:528`) beside our `tenant_moves` (`:504`).
`platform.ads_alarms` (4173) gains the platform `stripe`. `ads_fees`, `personal_switch`, `automations`, `automation_versions`, `automation_events` name no tenant. Nothing to do for the engine.

### 2.7 Places this track changed

- `getTenantDb` (`db/src/tenant-db.ts`), `hosting`, `commitChange`, the registry: main changed none of them. Main's new `getTenantDb` callers: `funds/{alarmed:73,deletion:195,214,sync:497}`, `with-version.ts:185,238`, `personal/forget.ts:117`; all writes by `commitChange`.
- `procedures/members.ts:366-397` (ours) and main's end of links inside the role write: `remove` writes the tenant first, so the refusal comes before anything is done.
- `auth/instance.ts`: main (no rate limit for the signed webhook path, answers by `sayRefused`) and ours (`noted`, `requireRecordable`) touch different lines; both stand.
- `packages/jobs/src/testing.ts` (main) now fetches a queue up to 20 times a pass: *suspected* to matter to our job tests that expect a job left waiting.
- `packages/server/test/advertising/transport/managers.test.ts:1023` (ours: the last three of the cron list): main did not change `cron.ts`, holds.

## 3. Numbers, keys, contracts, lists

- **Migrations: no clash, nothing to renumber.** Ours: platform 3030, 3031. Main's new: platform 4106, 4172, 4173, 4400, 4401, 4701; tenant 2001, 4105, 4107, 4108, 4109, 4402, 4700.
- **Feature keys**: none by this track (`hosting.notice` uses `core`). Main's: `advertising.funds`, `automations.*`, `personal.*`.
- **Staff permissions**: ours `databases.read`, `databases.move`; main's `automations.read`, `automations.manage`.
- **Frozen contracts**: only `docs/contracts/tenancy.md` is changed by us and main did NOT change it since the base, so **no new merge line**. Main changed `configuration.md`, `permissions.md`, `packages/config/test/contract/helpers.ts`;
  its record lines come with DECISIONS. The merged `tools/contract-frozen.json` already equals the files (hashes compared). Still run `pnpm contract:record` (rule 6; no change expected) and `node tools/checks/frozen.mjs --reviewed`.
- Merged with both sides' entries, to be proven by running: `db/test/client-role.extras.json`, `write-path/exports.test.ts` (sorted), `platform/staff-roles.test.ts`, `tools/seed/platform.test.ts`, `isolation/client-functions.test.ts`,
  `isolation/platform-api.test.ts` and its inputs, `isolation/world.ts`, `billing-stage/matrix.test.ts`, `server-admin/test/{coverage,gate/gate,overrides/no-record-data,tenant-access/logged}.test.ts`, `server-admin/src/audit.ts` (read-only list: both).
- Main's, not joined: `docs/acceptance/suites.json` and `minPassed` in `tools/accept/suites.json` (269 and 67 against our 217 and 59), then this track's own suites again (rule 8); `tools/test/count-baseline.json`; `pnpm-lock.yaml` (ours unchanged), then `pnpm install`.
- Regenerate: `ar-XB.json`; the security line of `docs/BUILD_REPORT.md` (`node tools/checks/findings.mjs --report --write`).

## 4. autobuild/

- **Four archive files differ from main, by git's rename detection**: `autobuild/archive/TUI08/{SPEC.md,PLAN_REVIEW.md,plan.json,state.json}` hold TS6D's text in the merged tree, and the same four are missing in `autobuild/`.
  The branch itself changed nothing there. Repair: section 0. (Order 1205, 4, and 1129.) It comes without a conflict, so nothing warns.
- Run files of other tracks in `steps`, `reports`, `failed`: the branch still has TUI08's (28 steps, its reports and screens). Main archived them; the merge removes them by itself. After the merge
  every remaining foreign file there (TUI02, TUI09, KEEPER, T15D, TWS9 …) is main's own, unchanged: leave them. `autobuild/steps/after-merge-check.md` is TS6D's.
  Check: `git diff --name-only origin/main -- autobuild | grep -v TS6D` shows only FABLE_OWED, FINDINGS, kpi.json, the four run files in `autobuild/` and `steps/after-merge-check.md`.

## 5. For the independent review (did not see the work)

- **Tenant isolation**: the seven policies and the copied rows (`copy/policies.ts`); `isolation/{world,platform-api,client-functions,hosting-move}.test.ts`; `restore/{swap,links,outside}.ts`; `lifecycle/export.ts` with the personal tables; `personal_users` after a move (each user's rows stay that user's).
- **Sign-in and membership**: `sso/membership.ts` (conflict 14), `auth/instance.ts`, `auth/unavailable.ts`, `auth/router.ts`, `auth/left-roles.ts`, `procedures/members.ts`; public links (`procedures/portal-links.ts`, `packages/server/src/portal/`).
- **Permissions**: `api-contract-admin/src/roles.ts`, the staff roles and seed, `server-admin/src/tenant-access.ts`, `audit.ts`.
- **Deletion and write stop** (not in the rule by name, but irreversible): `keyLostSql` (2.2), `delete.ts`, the three jobs (2.3).

## 6. Order of work, and what was not looked at

Section 0 → conflicts → 2.1 → 2.2 → 2.3 → generated files → `pnpm install`, `db:setup`, `db:migrate` → `policies.test.ts` first, then `packages/db/test/copy`, `lifecycle`, `advertising`, `automations`, `personal`, `isolation`, `tenant-access` → `pnpm verify` → K1, K2, KDB5-7 → review.
Not looked at in detail: `export.ts` line by line; main's screens and new packages (chat, workspace app, industry packs); the text of main's documents; whether main's new tests assume that no hosting state is set.
