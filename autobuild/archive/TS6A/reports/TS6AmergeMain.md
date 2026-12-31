STATUS: BLOCKED

# TS6A: merge of main (6befe96f)

The merge is staged in the working tree (`MERGE_HEAD` 6befe96fab74804e31a4403c2c526f53e54653ec onto 4c6ca07e) and not committed. The independent review (`autobuild/reports/TS6AmergeMain.review.md`) is not written yet; it must name `docs/contracts/tenancy.md` by its full path, because that frozen file changed.

**Blocked by one thing only.** `pnpm verify` exits 1 on a single test, `tools/accept/test/accept.test.ts` "has extras entries for S093 to S099 ...": the acceptance time limits are 120 s over their cap, and the order was to report that and leave it. Everything else passes (57,792 tests). A way out for whoever owns the limits: the seven `S09x:check` limits from 200 s to 180 s give 16,180 s, under the cap; `pnpm check` took at most 105.6 s here.

`pnpm test:split` also exits 1: that same test, plus nine tests that fail on main 6befe96f without this track.

## Conflicts and how each was resolved

| Files | Resolution |
| --- | --- |
| `packages/db/src/tenant-db.ts` | Combined. `inTenantTransaction` takes the place of the tenant's cap (T06C) once and holds it over all attempts. `routedTransaction` makes the attempts: exactly one retry, only on the refusal of the attempt's own `hosting.enter`. Each attempt has its own storage scope. The database key of the log flag (T11A) belongs to the pool the attempt runs on. The URL is read by name (KL1), not by a scan of the environment. |
| `packages/db/src/migrate.ts` | Combined. After the tenant files: the database's own id first, then the owner run of the dated parts, both under the migration lock. |
| `packages/db/src/env.ts` | Targets `feed` (main) and `multi` (track); main's `platformUrlOf` and `tenantUrlOf` kept. |
| `packages/db/src/registry.ts` (no conflict marker) | Uses `platformUrlOf` and `tenantUrlOf`; credentials are read one at a time (see the split finding). |
| `packages/db/src/platform-api.ts`, `contract.ts`, `index.ts` | Both sides' functions, types and error codes. Main's `tenantDatabaseIds(env)` is now `configuredDatabaseIds`; `UnknownDatabaseError` uses the wording main's test pins. |
| `packages/server/src/middleware/rpc.ts`, `app.ts` | Both refusals. The hosting refusal is mapped first; one raised while the access loads is answered in the stage, so it carries the `RateLimit-*` headers. |
| `packages/api-contract/src/errors.ts`, its test, the chat block, its test, `en.json` | Both sides' codes and texts. |
| `ar-XB.json`, `packages/api-contract/openapi/v1.json` | Generated again by their scripts. |
| `packages/db/test/client-role.extras.json`, `packages/db/test/write-path/exports.test.ts`, `packages/server/test/isolation-inputs/platform-api.ts`, `client-functions.test.ts`, `platform-api.test.ts` | Union of both sides; for the no-argument case main's stricter form. `change-feed.ts` left the list of files that open a pool directly, because it no longer does. |
| `docs/contracts/tenancy.md`, `tools/contract-frozen.json` | Both sides' clauses; manifest rebuilt; merge line in `docs/DECISIONS.md`. The merge line has no review field, so the next DECISIONS line names the review. |
| `docs/THREAT_MODEL.md` | Both sides. CF-10 of TS6AS01 is now CF-TS6A-1. HS-1 to HS-6 are free on main and stay. |
| `docs/DECISIONS.md`, `docs/KPI_LOG.md`, `autobuild/FABLE_OWED.md`, `.env.example`, `package.json` | Both sides, main first. `pnpm install` run; lockfile valid. |
| `autobuild/kpi.json`, `docs/acceptance/suites.json` | Main's version, not touched. |
| `tools/accept/suites.json` | Main's file plus `registry` (TS6AS09, 60 s) and `hosting` (TS6AS10, 60 s). |

## New callers on main

| Caller | What was done |
| --- | --- |
| `change-feed.ts` `readFeedHeads`, `expireFeed` | `openTenantPool` + `tenantStatement`. No tenant is set, so no `hosting.enter`. |
| `change-feed.ts` `bumpFeedEpoch` | Goes through `commitChange` as the migrator; nothing to change. |
| `packages/server/src/feed/expire-job.ts` | Walks `tenantDatabaseIds({ role: 'client' })`; falls back to the environment's list with one log line. |
| `dated-parts.ts` `maintainDatedParts`, `datedPartsStatus`, `datedPartsDatabaseIds`; `parts-tick.ts` | Pool through `openTenantPool`; the list is the registry's for `admin` (now a promise). |
| `logs-switch.ts` flag statements | `openTenantPool`. Its list of databases stays the environment's: deferred to TS6B (DECISIONS). |
| `tools/db/parts.mjs` | Environment's databases on direct connections, as `db:migrate`: deferred to TS6B (DECISIONS). |
| `logs.ts` | Takes the transaction it is given; keyed by the pool's database. Nothing to change. |
| `packages/server-admin/src/fleet/isolation.ts` | Calls `probeIsolation` with one id, which already opens it through `openTenantPool`. |
| `queue.ts` (new failure counts) | On the dispatch queue; stays deferred to TS6C. |
| `tools/perf/logs-saves.ts` | Measurement tool on `main` of the environment; left. |

No new `DbRole` and no new way to open a transaction as `erp_client` or `erp_admin` beside `inTenantTransaction` came from main. New places that write `platform.tenants`: main's versions of `provision_tenant` (0642, 0643, 2003, 2004), which insert `main` and are placed by the trigger, and test fixtures, which pass with the trigger. Main's scratch databases come from the scratch template or `migrate`, which write the own id.

Tests added: the feed and dated-parts calls on a database reached only through sealed credentials (`sealed-path.test.ts` 5b), the expiry job with an unreadable registry, credentials read on one connection (`registry.test.ts`).

## Case 5 of hosting.test.ts

Case 4's calls were still running after its timeout; no read procedure writes a row. Evidence:

- Each of the 91 read procedures called alone, one after another, on the tenant without a row, with the row read after each call: no row in 91 of 91.
- The old test with case 4 cut at 1.5 s: calls of case 4 kept being answered while case 5 ran, among them calls of change procedures; the row appeared between two reads of case 5 (first seen after `formulas.check`, which was refused 403 and opens no write).
- Every write transaction opened inside a read procedure was logged over the whole of `packages/server/test` (8,334 tests passed): all 91 reads answered 200 at least once, and only `records.exportCsv` opened a write. Main made it write one audit row on purpose and keeps it a read for the billing stage. In the `read_only` window of a move it therefore answers `TENANT_MOVING`. This is a finding, not repaired.

Case 4 now calls the procedures eight at a time: 2.1 s alone, 2.6 s in the full `pnpm verify`. Every procedure is still called and no assertion was loosened.

## Why `pnpm test:split` failed now and then

**Cause: PostgreSQL refused connections, and this track added to the number open.** The server allows 100 connections, 97 for these roles. postgres.js retries a refused connection with a growing pause; a pool that met the limit answered only after 39.3 s here. A refusal therefore looks like a 5 s or 10 s timeout in whatever files are running.

- The server log of 17 and 18 December has bursts of `remaining connection slots are reserved` during the track's split runs, also at 22:21 and 22:58 on 17 December, before TS6AS06. The limit was already close before the track (docs/DECISIONS.md, TVSPS04: peak 98).
- In the first full split run of the merged tree 16 connections were refused, with a peak of 96. The peak came just before `kpi.test.ts` started its nested run, which needs a few connections more.
- 60 of those 96 were idle product pools that `packages/db/test/isolation-probe.test.ts` had filled and left open for 20 s.
- This track's part: `probeIsolation` lists the registry since TS6AS11, and `tenantDatabaseIds` asked for all credentials at once, filling the platform pool of each role.

Same start of the split run, same file order (330 s; 260 s for the last):

| Tree | Peak connections | Platform connections at the peak |
| --- | --- | --- |
| main 6befe96f without this track | 89 | 12 |
| merged, before the repair | 96 | 19 |
| merged, after the repair | 62 | not sampled (under 80 in all) |

Repair: `tenantDatabaseIds` reads the credentials one at a time (test: 4 connections before, 1 after), and `isolation-probe.test.ts` ends its pools after each case. I cannot show which connections were open on 18 December, so the share of TS6AS06 itself in those failures is not proven.

Looked at and ruled out:

- **Nested global setup.** It took 7 s; the machine was 70 % busy during it against 65 % before and 73 % after. Its migrations found nothing to apply.
- **Scratch template.** From the code: the nested run has the same environment, so it computes the same template name, finds it present and neither builds nor drops one. The outer run only copies it.
- **Locks.** 8,247 samples of `pg_stat_activity` and `pg_blocking_pids` over the whole run: 23 showed a wait on `hosting.enter`, the longest 228 ms, held by a test that takes that lock on purpose; none showed a wait on the prune lock, on `hosting.tenants` or on a lock of the migrations.
- **Cost of `hosting.enter`.** Under 0.04 ms per transaction on a warm connection, 1.5 to 1.9 ms for the first one on a new connection.

After the repair, two full split runs had no refused connection (16 before) and peaks of 80 and 79 (96 before). No timeout and no server setting was changed.


## Failures of `pnpm test:split` that main has too

These nine fail on an untouched copy of main 6befe96f in the same way, so they are main's and were not repaired (`autobuild/CHAIN.md`, rule 7):

- `packages/db/test/contract/sql-isolation.test.ts`: 4 of 5 cases take over 5 s, although the file runs alone. Main now has more tenant tables, and the test opens a connection per table, role and database.
- `packages/server/test/health/ready-route.test.ts` (3 cases): they expect one queue, a split run has two.
- `packages/server/test/online/1415_money_default_entity.test.ts` (1) and `tools/money/test/default-entities.test.ts` (1): they name the target `test`, a split run uses other databases.

## The time limits of the acceptance list

With extras they add up to 16,320 s, 120 s over the cap of 16,200 s; without extras 12,275 s of 12,600 s. As ordered, no limit and no cap was changed. `tools/accept/test/accept.test.ts` checks that sum, so **one test of `pnpm verify` fails until the acceptance step makes the room**. Measured for that step: `pnpm check` 84.8 s and 105.6 s beside typecheck and lint, against seven `S09x:check` limits of 200 s.

## Other findings

- Tests of other tracks leave rows in `platform.databases` (`dbflt...`, `rgflt...`; 129 in `erp_test`). Every listing of the registry asks for each of them and logs one long `db.registry_skipped` line.
- `pools.test.ts` of this track made a login role named `erp_...` that other files' probes reported as a defect. Repaired: with such a role present 9 of 21 cases of three files failed, with the new name none.

## Commands

| Command | Result |
| --- | --- |
| `pnpm install`, `pnpm db:setup` | ok |
| `pnpm db:migrate` for `dev`, `--target split`, `--target multi`, each twice | ok; the second run applied 0 files |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | ok |
| `pnpm test packages/server/test/isolation/hosting.test.ts` | 9 passed |
| The affected tests, plus `packages/server/test/feed` and `packages/server-admin/test/cron` | 258 of 259 files passed; `sealed-path.test.ts` 5a failed because of the role name above. Repaired; the file passed in every later run |
| `pnpm test packages/server/test` (with the write probe, since removed) | 8,334 passed, 30 skipped |
| `pnpm verify`, first run | exit 1 after 214.6 s: check `db-access` refused a database variable named in a new test. Test rewritten |
| `pnpm verify`, second run, to its end | **exit 1** after 1,594.4 s: 57,792 passed, 1 failed (the time limits), 48 skipped; typecheck, lint and check ok |
| `pnpm test:split`, before the repair | exit 1 after 1,651 s: 57,949 passed, 10 failed (the time limits and main's nine) |
| `pnpm test:split`, after the repair | exit 1 after 1,698 s: 57,951 passed, 11 failed: the same ten, and `tools/db/prune-test-tenants.test.ts` "touches no tenant inside a cutoff" at its 120 s limit |
| `pnpm test:split`, again after `prune-test-tenants --all` | exit 1 after 1,798 s: 57,952 passed, 10 failed: the same ten |
| `round-trips.test.ts` (KDB1) here and on a copy of main without this track | 2 statements per read, 3 per write in both; the pin is unchanged |
| `node tools/checks/frozen.mjs` | ok; `--reviewed` not run, the review does not exist yet |
| K1 to K7, `pnpm test:e2e`, `pnpm accept:run` | **not run** on the merged code |

The prune test deletes every closed tenant in the database, so its time grows with what earlier runs left. My split runs within two hours left thousands; 2,307 of them took 67.9 s to delete with nothing else running. It passed alone and in the last run. This track's extra delete there costs 0.3 ms per 25 tenants.

All servers and helpers started for this work are stopped; PostgreSQL was already running.

## Still open

- The independent review of this merge (Opus, high) by an agent that did not see the work: tenant isolation and a frozen contract changed.
- The commit of the merge.
- TS6AS12 (acceptance, attempt 2 of 4, not finished): K1 to K7, `test:e2e` and the suites measured again on the merged code, and the time limits set. This track's earlier limits (`test:split` 1,100 s, `S09x:check` 100 s) are not in the merged list; `test:split` took up to 1,798 s here.
- TS6AS13 (documents), then the closing of `autobuild/CHAIN.md` step 6. No pull request is open.
- TS6B, TS6C, TS6D, TS7B and TS7C wait for this track. The merge edits files of the change feed (T06A) and of the dated log tables (T11A).

## For the closing (word for word from autobuild/PAUSED.md)

- `Deploy:` line: no new variable is needed to start. `DATABASE_SECRET_KEYS` and `TENANT_POOL_MAX`
  are optional; a missing or bad key list fails only the opening of a sealed credential, and none
  exists. Migrations: platform 3000 and 3002, tenant 3001. They must be applied before the new code
  serves, because every tenant transaction calls `hosting.enter`.
- `autobuild/FABLE_OWED.md`: fill in the commits of this track's lines. `autobuild/UI_DEFERRED.md`:
  take the line from `autobuild/reports/TS6AS07a.md`.
- Gaps left on purpose: how the worker (`erp_dispatch`) gets a sealed credential, `queue.ts` and an
  index on `platform.tenants(database_id)` go to TS6C; `records-split.ts` to TS6B; `snapshot.ts` to
  TS6E. TS6D must write `region` together with `database_id`.
- Rules since 22 December (`autobuild/COORDINATION.md`): report "ready" with the `Deploy:` line to the
  chain session, which puts the pull request in the lane; main is merged again only at the head of it.
  `pnpm verify` takes over 1,000 s on main's code on a 4-CPU machine, so the gates of TS6AS12 and
  TS6AS13 need a replan the way `autobuild/CHAIN_C.md` difference 8 says.

## Note of the orchestrator (22 December 2026)

The one blocker is settled: the seven `S09x:check` limits went from 200 s to 180 s (docs/DECISIONS.md, last `TS6A merge of main` line) and `pnpm test tools/accept` passes (36 of 36). The full `pnpm verify` was not run again after that change; it runs again at the acceptance and at the closing.
