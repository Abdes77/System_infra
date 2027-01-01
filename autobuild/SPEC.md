# Spec of track TS6D: moving a tenant while it keeps working

Part 30 of `docs/plan/BUILD_ORDER.md` (groups that wait for a trigger), work group S6 of
`docs/plan/ROADMAP.md`. The design is `docs/design/part-30.md` (sections 2.16 to 2.24, 3.5,
4.4, 5.4, 6.3, 10.1); it holds the exact names. Step ids `TS6DS01` to `TS6DS16`, some split with a letter (`autobuild/plan.json`). Migration:
platform `3030`; no online step. Branch `claude/final-build-ts6d-e` (chain E's copy of `claude/final-build-ts6d`).

Words: the *source* and the *target* are the tenant databases a move copies from and to; a
*policy* says how one table is copied (`record`, `append`, `whole`, `skip`); a *round* is one
catch-up pass; the *window* is the read-only time at the end; a *bucket* is the set of a table's
rows whose hashed primary key falls in one slot, the unit of verification and repair.

## Where the track starts

Tracks TS6A, T02A, T06A, T11A and T11F are merged (T01A and T03 with them).

- From TS6A (design 4.1 and 3.2): schema `hosting` with `hosting.enter`, `hosting.set_state`,
  the states `active`, `read_only`, `incoming`, `moved`; the shared advisory lock
  `erp:hosting:<tenant>` held by every write transaction; `TenantMovedError` and the retry in
  `inTenantTransaction`; `TENANT_MOVING` in the API; the registry (`listDatabases`,
  `databaseUrl`, `openTenantPool`, sealed migrator credentials); the local target `multi`
  (`main` and `b`); `pnpm db:databases`.
- From T02A: `defineJob`, the `jobs` list of `packages/server/src/cron.ts`, `outboxHandlers`, the
  K1 rule "every job has its case", the rebuild of queue pointers (`rebuildPointers({ tenantId, role })` of `@erp/jobs`,
  `pnpm jobs:rebuild --tenant`), the admin cron route, `jobs_done`.
- From T06A (`docs/design/part-06.md`, 10.4): `tenant.change_log` with `txid` and index
  `(tenant_id, txid)`, the horizon, `tenant.change_feed_epoch` and the statement of
  `bumpFeedEpoch`; the migrator writes no change-log row.
- From T11A and T11F (`docs/design/part-11.md`, section 10 "For TS6"): dated parents in schema
  `tenant` (copied through the parent), `purgeOrder(databaseId)`,
  `purgeTenantBatch(tenantId, table, limit)` (both on the owner functions `tenant_fn.purge_order()` and
  `tenant_fn.purge_tenant_batch(…)`; the second always acts in the tenant's current database, so a move never
  calls it and has a purge of its own, Q30.57), `defineAlertRule` and the rules list of the fleet tick.
- From T01A: `tenantAdmins(tenantId)`, the email templates' place.

The first thing the planner does is compare these names with the code and list every table of
the migrated test database that has a `tenant_id` column (it becomes `MOVE_POLICIES`).

## Requirements

- **Q30.50 Move rows.** Platform migration `3030_tenant_moves.sql` creates
  `platform.tenant_moves` with the columns, checks and indexes of design 3.5 (one open move per
  tenant) and the three client functions `tenant_move_notice`, `tenant_moves_due_notices`,
  `tenant_move_notice_sent(move id, announced window)`, executable by `erp_client` and `erp_admin`, in
  `client-role.extras.json`, with their rows in tenancy §3. `pnpm db:online` refuses to start
  while a move is between `copying` and `switched` (tenancy §8 appended).
- **Q30.51 Every table has a policy.** `MOVE_POLICIES` in `packages/db/src/copy/policies.ts`
  covers every table with a `tenant_id` column in every schema (partitions excluded), with the
  policies and options of design 2.18 (`record` with its record-id columns, `append` with
  `open`, `whole`, `skip`, `sequence`). `packages/db/test/copy/policies.test.ts` fails for a
  missing or stale entry and for an undeclared sequence column. The tool's preflight runs the
  same comparison on both databases.
- **Q30.52 Copy sessions.** `packages/db/src/copy/session.ts`: every transaction on either side
  sets `app.tenant_id` to the moving tenant and the four settings of design 2.19; the target's
  write transactions set `session_replication_role = replica`. `pnpm db:setup` grants `SET` on
  that parameter to `erp_migrator`. The preflight stops with the `docs/HUMAN_TODO.md` line's text
  when either database refuses it, when the PostgreSQL major versions differ, when the applied
  tenant migrations differ, when either own id differs from the registry id, when an online step
  is running, and when the target holds rows of the tenant not written by this move.
- **Q30.53 Bulk copy.** `copyTable` copies by primary-key order in batches of 5,000, upsert on the
  target, cursor saved in `tenant_moves.cursor` after every batch; a run killed at any batch and
  started again finishes with the same result. Throttle: `--rows-per-second` (default 20,000)
  and a pause while the source has more than `--max-active` (default 20) active backends.
- **Q30.54 Catch-up.** `catchUpRound` as design 2.20: record ids from the change log between the
  last horizon and the current one, re-copied in every `record` table; `append` rows from the
  round's start minus 2 minutes plus `open` rows on both sides; `whole` tables again with
  deletion of rows the source lost. Rounds repeat until fewer than 1,000 ids or under 30 s, then
  state `ready`. The `whole` size guard (50,000 rows) refuses at preflight.
- **Q30.55 Window and verification.** At `window_at` (or `--now` for a move scheduled with no
  notice): the read-only flip and the lock protocol of design 2.21 step 1; the final round;
  `verifyTable` with counts and bucket sums (64 buckets, 1,024 above 1,000,000 rows) for every
  copied table on both sides, four connections each; differing buckets repaired and checked
  again, at most three rounds; still different: the window is abandoned (source `active` again,
  state `ready`, `error`, log `db.move_verify_failed`, alert `database_move_failed`).
- **Q30.56 Switch.** In the order of design 2.21 step 4: sequences advanced; the target's epoch
  the source's plus one; target `active`; platform `database_id` and `region` with state
  `switched` in one transaction; source `moved`. Then the tenant's queue pointers rebuilt on the
  target; `cleanup_after = switched_at + 7 days` (`--keep-days`). After the switch a request of
  any process reaches the target (through the retry of TS6A for a stale cache); the change feed
  answers `reset` for old cursors; nobody is signed out.
- **Q30.57 Abort and cleaning.** `abort` before `switching`: source `active`, the target emptied, its
  hosting row put back to what it was before the move, state `aborted`. Cleaning after
  `cleanup_after`: the source emptied, the `moved` row kept, state `done`. Both use a purge of the
  move's own, `emptyTenant` (`packages/db/src/copy/purge.ts`): it is given the id of the database to
  empty, opens that database directly and calls the owner functions `tenant_fn.purge_order()` and
  `tenant_fn.purge_tenant_batch(…, 1000)` there. It deletes only while the registry says that the
  tenant lives in another database **and** the emptied database's own hosting row says `moved` (abort:
  `incoming`), both read again in the transaction of every batch, under the exclusive lock
  `erp:hosting:<tenant>` and a share lock on the tenant's platform row. Never `purgeTenantBatch` or
  `purgeTenantData` of `@erp/db`: they follow the registry and would delete the live rows after a
  switch. Never `purge_tenant` in one call.
- **Q30.58 Cross-region and hooks.** `registerMoveHook` of design 10.1 in
  `packages/db/src/copy/hooks.ts`, called at `preflight`, `beforeSwitch`, `afterSwitch`. A move
  to another region is refused with `CROSS_REGION` while the tenant has stored files, unless a
  registered hook has `crossRegion: true`; a tenant without files moves and its region changes.
- **Q30.59 The command.** `pnpm db:move` (`tools/db/move.mjs`) with `schedule`, `plan`, `run`,
  `abort`, `drain`, `list`, `--watch`, as design 2.17 and 2.23; checks of `schedule` as listed in
  2.23 with the codes of `moves.schedule`; `plan` writes `expected_minutes` from a timed 1 %
  bucket sample; `drain` sets the source `accepts_new = false` and schedules one move per active
  tenant, `--per-hour` apart. No output carries a URL or a password.
- **Q30.60 Notice by email.** `hostingNoticeSweep` in the `jobs` list of `cron.ts`: for each due
  notice (`tenant_moves_due_notices(50)`) a `commitChange` in that tenant with audit action and
  event `hosting.move_scheduled` (payload: move id, window, expected minutes), then
  `tenant_move_notice_sent`. `outboxHandlers['hosting.move_scheduled']` emails `tenantAdmins` with
  the window in UTC and the expected minutes (template and catalog text). A rescheduled move
  notifies again. Each repeat-safe (a second run sends nothing new: the event id is the
  idempotency key).
- **Q30.61 Notice in the app.** `hosting.notice` (design 4.4: feature `core`, effect `read`, no
  input) answers the caller's tenant's open move from 24 hours before the window until the
  switch, else null; the banner texts of design 2.22 are in catalog namespace `hosting`. An
  API-level test: during the window a save answers `TENANT_MOVING`; after the switch saving
  works and lists give the same data. The shell calling it (at load, every 10 minutes, after any
  `TENANT_MOVING`) and showing the banner, with `e2e/hosting-move.spec.ts` and the accessibility
  scan, is deferred to UI_DEFERRED.md (owner, 9 December 2026).
- **Q30.62 Staff.** `moves.list`, `moves.schedule`, `moves.reschedule`, `moves.cancel` with the
  permissions, inputs, outputs and codes of design 4.4; `databases.move` in `STAFF_PERMISSIONS`
  (role `owner`); a staff audit row each; staff matrix cases. Alert rules `database_capacity`
  (true once TS6C's capacity tick or staff closed a full database) and `database_move_failed` (rule codes hold no dot). The
  page `/databases/moves`, the tenant page's "Move to another database" action,
  `e2e/admin/moves.spec.ts` and their accessibility scan are deferred to UI_DEFERRED.md (owner,
  9 December 2026).
- **Q30.63 Isolation cases.** The ten cases of design 5.4, with canary tenants in both
  databases; titles `hosting: …` for the API-level ones, `hosting.notice: …` for the procedure,
  `tenant job on.hosting.move_scheduled: …` and `tenant job hostingNoticeSweep: …` (or the name
  T02A's rule gives a `jobs` list entry) for the jobs. K1 0 leaks, every tenant table and
  procedure covered.
- **Q30.64 Measured.** `pnpm kpi:move [--gate] [--log]` (`tools/kpi/move.mjs`) as design section
  9: a tenant of 1,000,000 records and two canaries on `multi`, read and write load on all three
  for the whole move, the move with `--now`; KDB5, KDB6, KDB7 against their targets; `--log`
  appends a row to `docs/KPI_LOG.md`.
- **Q30.65 Documents.** Added lines only: `docs/ARCHITECTURE.md` (moves: policies, rounds,
  window, verification, switch, cleaning, hooks), `docs/HOWTO.md` ("Give a new tenant table its
  move policy"), `docs/RUNBOOK.md` ("Move a tenant", "A move failed its check", "Drain a
  database", "Give the platform database its own project" as design 2.24), `docs/THREAT_MODEL.md`,
  `docs/HUMAN_TODO.md` (the lines of design section 8 for replica mode, long commands and the
  platform's own project), `docs/KPI_LOG.md` (the KDB rows).

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| K1 isolation leaks | 0; every tenant table and procedure covered; the cases of design 5.4 | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 requests failed during an upgrade | 0 of at least 5,000 | `pnpm kpi:k4 --gate` |
| K3, K5, K6, K7 | not worse than at the start | `pnpm kpi:k3`, `pnpm kpi:k5`, `pnpm kpi:k6`, `pnpm kpi:k7` |
| KDB5 correctness | 0 differing rows after a move under write load; canaries unchanged | `pnpm kpi:move --gate` |
| KDB6 window | at most 300 s for 1,000,000 records on the build machine | `pnpm kpi:move --gate` |
| KDB7 requests during a move | 0 failed of at least 5,000 for other tenants; 0 failed reads of the moving tenant; its writes refused only inside the window | `pnpm kpi:move --gate` |
| Browser and accessibility | 100 % pass; 0 serious findings (existing screens; no new screen, owner 9 December 2026) | `pnpm test:e2e`, `pnpm test:a11y` |

## What changes for people using the app

At the release: nothing. When staff move a tenant: its admins get an email at least 48 hours
before; everyone in the tenant sees a banner from 24 hours before; at the announced time the
workspace is read-only for a few minutes (saving answers "being moved"); afterwards everything
works as before, lists reload once, nobody signs out. Other tenants notice nothing. When the
platform database gets its own project, each tenant of the first database is moved once this
way, spread over a day or more.

## Frozen clauses changed

| File | Clause | Step |
| --- | --- | --- |
| `docs/contracts/tenancy.md` | §3, three rows: `tenant_move_notice`, `tenant_moves_due_notices`, `tenant_move_notice_sent`; §8, `db:online` refuses during a move | TS6DS01 |

With a `- CONTRACT` line and the review report of the step (wording: design 6.3).

## Out of scope

- Copying file objects between regions (TS7B registers the hook).
- Moving several tenants in one window; moving the platform schemas (design 2.24 chose to move
  tenants instead).
- A tenant-chosen window; tenant self-service moves.
- Restores (TS6E). Running anything against a hosted database.

## Decisions taken by default

- The move runs as a resumable command with migrator credentials; staff schedule and watch it
  (design 2.17).
- Every table has a policy in code; a missing one fails a test and the preflight (2.18).
- Replica mode on the target; the verification proves the copy (2.19, 2.21).
- Verification checks every row, never a sample (2.21).
- Notice: 48 hours by email, 24 hours in the app; 0 allowed with a reason (2.22).
- The old copy is kept 7 days, then emptied in batches; the `moved` row stays (2.21).
- The platform gets its own project by draining `main` (2.24).

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old TS6DS11 | Shell banner in `packages/runtime` (texts of design 2.22): calls `hosting.notice` at load, every 10 minutes and after any `TENANT_MOVING`; `e2e/hosting-move.spec.ts` (banner before, a save refused during the window with the reason, saving works after the switch); the banner in `e2e/a11y` | `hosting.notice` |
| old TS6DS13 | Admin `/databases/moves` and the tenant page's "Move to another database" action; `e2e/admin/moves.spec.ts`; the pages in `e2e/a11y` | admin `moves.list`, `moves.schedule`, `moves.reschedule`, `moves.cancel` |

Step ids were renumbered when the screens were taken out (the design may still name the old ones): TS6DS12 → TS6DS11, TS6DS14 → TS6DS12, TS6DS15 → TS6DS13, TS6DS16 → TS6DS14, TS6DS17 → TS6DS15, TS6DS18 → TS6DS16; removed: TS6DS11, TS6DS13.

## Step outline

The binding list, with its splits, order, models and gates, is `autobuild/plan.json`; this table is the outline it was made
from (models: `autobuild/COORDINATION.md` section 13 wins).

Tier and effort are suggestions. "Review" is the step's independent review by an agent that
did not see the work. No step builds on Fable. Each step leaves `pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TS6DS01 | Move rows and functions | build | Platform `3030`; `platformApi()` methods; `client-role.extras.json`; the `db:online` refusal; tenancy §3 and §8 with a record line; `packages/db/test/copy/moves-table.test.ts`. Proven by `pnpm db:migrate` twice, the test, `pnpm test:contract`, `pnpm kpi:k4 --gate` | opus, high | fable, high | Q30.50 |
| TS6DS02 | Policies | build | `policies.ts` with every current table; `catalogTables`, `comparePolicies`; `policies.test.ts`. Proven by the test | opus, high | opus, high | Q30.51 |
| TS6DS03 | Copy sessions and preflight | build | `session.ts`, the preflight checks, the grant in `tools/db/setup.mjs`; `packages/db/test/copy/preflight.test.ts` (each refusal). Proven by `pnpm db:setup`, the test | opus, high | fable, high | Q30.52 |
| TS6DS04 | Bulk copy | build | `bulk.ts`, cursor in `tenant_moves`, throttle; `bulk.test.ts` (kill and resume at every batch boundary of a small tenant). Proven by the test | opus, high | opus, high | Q30.53 |
| TS6DS05 | Catch-up rounds | build | `catchup.ts`; `catchup.test.ts` (writes during the copy through the API's store and `commitChange`: records, audit, outbox processed meanwhile, roles changed). Proven by the test | opus, high | opus, high | Q30.54 |
| TS6DS06 | Verification and repair | build | `verify.ts` (bucket counts and sums), `repairBuckets`; `verify.test.ts` (planted differences in each policy are found and repaired; a difference that cannot be repaired abandons). Proven by the test | opus, high | opus, high | Q30.55 |
| TS6DS07 | Window, switch, abort, cleaning | build | `move.ts` state machine with the lock protocol, final round, switch order, queue rebuild, abort, cleaning; `move.test.ts` (a write held open across the flip; a stale process retried to the target; abort from each state; cleaning keeps the `moved` row). Proven by `pnpm test packages/db/test/copy` | opus, high | fable, high | Q30.55, Q30.56, Q30.57 |
| TS6DS08 | The command | build | `tools/db/move.mjs` and scripts; `plan.ts`; `drain`; `--watch`; `tools/db/test/move.test.ts`; no-leak scan of its output. Proven by the test | opus, medium | opus, high | Q30.59 |
| TS6DS09 | Hooks and regions | build | `hooks.ts`, the `CROSS_REGION` rule, region change at the switch; `hooks.test.ts`. Proven by the test | sonnet, high | opus, medium | Q30.58 |
| TS6DS10 | Notice: email and procedure | build | `hostingNoticeSweep`, the outbox handler, the email template and catalog text (namespace `hosting`, the banner texts included); `packages/api-contract/src/contract/hosting.ts`, `packages/server/src/procedures/hosting.ts`; isolation inputs; `packages/server/test/hosting/notice.test.ts` (with the save during the window). Proven by the test, `pnpm kpi:k1 --gate` | opus, medium | fable, high | Q30.60, Q30.61 |
| TS6DS11 | Staff procedures and alerts | build | Router `moves`, `databases.move`, `packages/server-admin/src/procedures/moves.ts`, audit rows, the two alert rules in `packages/server-admin/src/databases/`, staff matrix cases, `packages/server-admin/test/moves.test.ts`. Proven by `pnpm test packages/server-admin/test`, `pnpm kpi:k2 --gate` | opus, medium | opus, high | Q30.62 |
| TS6DS12 | Isolation cases | test | The ten cases of design 5.4 with canaries in both databases; the job cases; repairs. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | fable, high | Q30.63 |
| TS6DS13 | Measure a move | build | `tools/kpi/move.mjs`, script `kpi:move`, the perf seed's tenant-size option if missing; KDB5 to KDB7 read and logged; repairs to reach the targets. Proven by `pnpm kpi:move --gate --log` | opus, high | opus, high | Q30.64 |
| TS6DS14 | Harden | harden | Every case of design 5.4 present and passing; what the reviews of TS6DS01, TS6DS03, TS6DS07, TS6DS10 left open; `docs/THREAT_MODEL.md` lines. The review reads the move end to end: tenant set on every transaction, replica mode only on the target's writes, no statement built from table data, the switch order, the lock protocol, the cleaning. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:move --gate`, `node tools/checks/frozen.mjs --reviewed` | opus, high | fable, high | Q30.52 to Q30.57, Q30.63 |
| TS6DS15 | Acceptance: run and record | accept | The commands of "A track is finished when" (`autobuild/CHAIN.md`) and the KPI table above through `pnpm accept:run` with the suites this track adds to `tools/accept/suites.json` (`copy`, `move-kpi`, `hosting-move`); K3, K5, K6, K7 read once | sonnet, medium | none | all |
| TS6DS16 | Documents | docs | The added lines of Q30.65 | sonnet, medium | sonnet, medium | Q30.65 |

Order: TS6DS01, TS6DS02, TS6DS03, TS6DS04, TS6DS05, TS6DS06, TS6DS07 in that order; TS6DS08
and TS6DS09 after TS6DS07; TS6DS10 after TS6DS01; TS6DS11 after TS6DS01
(its cancel path needs TS6DS07 for the runner's abort, so after TS6DS07);  TS6DS12 after TS6DS07, TS6DS10 and TS6DS11; TS6DS13 after TS6DS08; then TS6DS14,
TS6DS15, TS6DS16.
