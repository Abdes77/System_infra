# Merge of origin/main b069e2035 into claude/final-build-tas5-f

Merge commit 6be634635 (parents 30086befa, b069e2035). 892 commits of main since d156b873f (TS9B stored totals, TAB1 tests with visitors, T13B proposed actions, T20B portal data, T11F deletion and export
of a tenant, TIMPV1, TIMPA, TIMPCO, TIMPP, TLFC, TADH, the repairs of the shutdown, of JSON parameters and of lost promises). 16 files in conflict. No frozen contract record was needed: every
frozen file is main's, this branch has changed none yet. `pnpm-lock.yaml` is main's; `pnpm install` changed nothing in it.

## The conflicts

| File | Resolved |
|---|---|
| `packages/config/src/features.ts`, `packages/api-contract/test/contract.test.ts` | both sides, main's keys first, `assistant.share` last, also in the test's title |
| `packages/server/src/testing.ts`, `packages/server/test/billing/support.ts` | both lists of keys a test plan leaves out: main's (`totals.rollups`, `experiments.core`, all of `intake.` and `advertising.`) and `assistant.share` |
| `packages/server/src/jobs/index.ts` | main's jobs and `screens.share.expire` |
| `packages/server/src/notifications/kinds.ts`, `locales/en.json`, `packages/server/test/notifications/kinds.test.ts` | both sides: main's `staff.read_tests`, then our two kinds with their texts and tests |
| `packages/db/src/schema/tenant.ts`, `packages/db/src/tenant-tables.ts`, `packages/db/test/client-role.extras.json` | both sides, main's first |
| `packages/db/test/tenant-tables.test.ts` | both sides; `keep` is main's 64 and our 2: 66 (64 without the two of the change feed); 56 restore, 2 counter, 5 transient, 3 guard are main's. The test counts the merged manifest and passes |
| `autobuild/kpi.json` | main's readings; then K1 as measured on the merged code |
| `autobuild/FINDINGS.md`, `docs/DECISIONS.md`, `docs/KPI_LOG.md` | both sides, main's lines first, this branch's at the end; no line of main is missing |

`ab.mjs`, `ORCHESTRATOR.md`, `PLANNING.md` and `RULES.md` are main's, byte for byte. `plan.json`, `state.json` and `steps/**` are this branch's, not edited.

## The silent ones

Nothing in this track's code had to change. Read against it:

1. **JSON parameters** (`json-types`, `JSON_TYPES`): this track opens no connection of its own; its `$n::jsonb` parameters are JSON texts through the tenant pool, whose encoding did not change.
2. **Lost promises**: `noFloatingPromises` holds for product code now, not for tests only. Lint is green on this track's files.
3. **`accessFor`**: its option `sharedTotals` is now `fromRequest` and also opens stored totals. `recipientAccess`, and with it the job that mails a share, gives neither: a copy is counted on the records.
4. **Portal roles** (T20B): no member holds one, and a role a member still has through a raw row counts for nothing. The sender's `heldRoleIds` come from the same loader when they share and when the job runs, so
   `rights_changed` compares like with like. A portal user is no member: `isMember` and `tenantContext` do not know them.
5. **Resolved configuration within the member's own policy** (`withinMember`): `checkScreen` and `trimScreen` take it from the same `accessFor`; the assistant's tests pass.
6. **`mapped`** moved to `packages/server/src/store-errors.ts`; `procedures/records.ts` passes it on, so our import holds.
7. **`unstorableText`** (`packages/server/src/storable-text.ts`) says of one text what our `jsonbHolds` says of every text of a screen. Two copies of one rule; not joined in a merge.
8. **Deletion and export of a tenant** (T11F) take the tables from the catalog, so the two of this track are in both. An export of a tenant holds the addresses and notes of its shares for the 30 days the rows hold them. A
   closed tenant sends no share: `recipientAccess` asks for the status `active`.
9. **`afterAnswer` and the shutdown**: only sign-in mails use the first; no mail of ours does.
10. Print, reports, e-mail, API keys (but for a `void`), webhooks and the assistant's screens: main changed no product code this track calls.

**A trap of a container that already has a database:** migration `platform/3902` gives rights to the new role `erp_finder_import`, which `pnpm db:setup` makes. Run `db:setup` before `db:migrate`. Here `db:migrate` ran first, so
the rights were missing and 6 tests of `packages/db/test/platform/finder-*.test.ts` were red; `select platform.finder_import_grants();` as `erp_migrator` on the local databases (the way of `docs/RUNBOOK.md`) answered `granted`
and they pass. Only the local databases were touched, no file. Two `db:setup` at the same time fail with "tuple concurrently updated": that ended the first `--only typecheck` and `--only check`, both green after it.

## Commands

| Command | Exit | Counts |
|---|---|---|
| `pnpm install`, `pnpm db:migrate`, `pnpm db:setup`, `pnpm db:migrate --target test` | 0 | 200 migration files applied in the first run of each target |
| `node tools/verify.mjs --only typecheck` / `lint` / `check` | 0 / 0 / 0 | 48 tasks; 6,758 files; 41 checks, 217 fixtures (typecheck and check on the second run, see above) |
| `pnpm test packages/server/test/{share,assistant,print,email,notifications,billing-stage,api-keys}` | 0 | 1,658 passed, 2 skipped, 165 s |
| `pnpm test packages/{db,config,blocks,print,api-contract,site}/test` | **1** | 8,689 passed, 7 failed: the 6 of the missing role rights, and one of `migrate.test.ts` (below) |
| `pnpm test packages/db/test`, after the rights were given | **1** | 4,118 passed, 1 failed (`migrate.test.ts`, below) |
| `pnpm test packages/db/test/migrate`, three times | 0 / 0 / 0 | 72 passed each |
| `pnpm test packages/db/test`, again | 0 | 4,119 passed |
| `pnpm test packages/server/test/{jobs,background,sso,totals} packages/server-admin/test/{lifecycle,restore,export-delete,jobs.test.ts} packages/i18n packages/runtime/test` | 0 | 2,281 passed, 4 skipped |
| `pnpm kpi:k1 --gate`, alone | 0 | `K1: 0 leaks (3852 cases, 0 failed; tenant tables covered 132 of 132; tenant procedures covered 309 of 309; tenant jobs covered 70 of 70)`; 284 s by the clock, over the 240 s of its suite, whose limit is not raised |
| `node tools/checks/frozen.mjs --reviewed`, `node tools/checks/e2e-gate.mjs --reviewed`, on the merge commit | 0 / 0 | 54 frozen files, 0 exceptions |

Not run here: the full `pnpm verify`, the browser suites, K2.

**The one that comes and goes:** `packages/db/test/migrate/migrate.test.ts`, "builds an index concurrently while a second runner waits" in one run, "runs a no-transaction file, which can build an index concurrently" in another, each over its
5 s limit (5,031 and 5,026 ms). `create index concurrently` waits for every open transaction of the database that has an older snapshot, and other test files hold some: in the run that was watched, which was green, one held a lock on
`tenant.record_index` for 9.6 s. That this wait is the cause of the two failures is likely, not proven. It is on main without this branch: `autobuild/reports/keeper-repairs-1b.review.md` saw the first of the two once in three runs. File and limit are unchanged.
