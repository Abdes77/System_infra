STATUS: BLOCKED

# TVSPS05a · Keep the TVSPS05 repairs, narrow the isolated test set, until `pnpm verify` ends under 1,000 s

Blocked on one check only: `pnpm test:split` (960 s). It took 1,038.2 s with three workers and failed two tests at their time limits.

Everything else this step asks for is met:
- The last two whole `pnpm verify` runs passed at 761.5 s and 761.1 s. Both are well under 900 s.
- The count compare, guards, loosening, K1/K2 and `test:legacy` pass. The selftest result is under "Done when".

What split needs lies outside what this brief allows me to change:
- With the frozen `sql-isolation.test.ts` now in `node-alone`, the same tree under split passed every test in **758.2 s** with four workers. That run used a command-line flag as a diagnosis only (`ERP_TEST_ENV=split vitest run --maxWorkers=4`).
- `vitest.config.ts` still gives split one worker less (`split ? CPUs - 1 : CPUs`, TVSPS04). TVSPS04 did that only because `sql-isolation.test.ts` went past 5 s with four workers.
- The brief forbids changing `maxWorkers`. See "Plan changes needed".

Readings are from 16 December 2026, 19:46 to 23:20 UTC, on this 4-CPU container.

## Full verify runs, in order

Each run was started with `.tmp/tvsp/s05a-run.sh <n>`, in the background. That script:
- records the tenants of `erp_test` (`count(*)` of `platform.tenants`) and `pg_database_size('erp_test')` just before the run, in `.tmp/tvsp/s05a-verify-<n>.pre`;
- runs `pnpm verify > .tmp/tvsp/s05a-verify-<n>.log`;
- adds the CPU time the machine used during the run, read from `/proc/stat`.

Verify run 3: 761.5 s | log .tmp/tvsp/s05a-verify-3.log | tenants 2793 | db 2127.7 MB
Verify run 4: 761.1 s | log .tmp/tvsp/s05a-verify-4.log | tenants 3029 | db 2112.9 MB

The first two runs failed in the test phase. Their logs have no `verify: ok in` line, so they are written in another form here, as in TVSPS05's report:
- Full run 1, failed: `verify: failed in 887.2 s at "pnpm test"`, log `.tmp/tvsp/s05a-verify-1.log`, tenants 6622, db 2021.9 MB, 3,012 CPU-s. There were three causes:
  - `tools/db/prune-test-tenants.test.ts` "touches no tenant inside a cutoff…" hit its 120 s limit. It deletes every closed tenant older than 5 minutes in the shared database. My six shuffled node runs had just left about 5,000 of them (6,622 tenants in all), and that file took 220 s.
  - While it was deleting, `apps/client/test/page-data-settings.test.tsx` failed 12 cases (5 s). It passed in runs 2 to 4.
  - Four cases of `packages/server-admin/test/gate/entry.test.ts` went over 5 s. That file had just moved to the shared project; see "Isolation".
  - Before run 2 I ran the documented `pnpm exec tsx tools/db/prune-test-tenants.mjs --all` once (deleted 1,841 closed tenants), as TVSPS05 did before its run 7.
- Full run 2, failed: `verify: failed in 829.9 s at "pnpm test"`, log `.tmp/tvsp/s05a-verify-2.log`, tenants 2117, db 2110.5 MB, 2,803 CPU-s.
  - The only failure was `packages/server/test/request-path/request-path.test.ts` "with unsafeDbEnv('superuser') the server entry refuses to start", at 5,133 ms. That file had also just moved to the shared project; see "Isolation".

What changed between the runs:
- Run 1: the TVSPS05 repairs, put back; `node-alone`; the narrowed isolated set (78 files moved).
- Run 2: `gate/entry.test.ts` kept isolated.
- Run 3: `request-path.test.ts` kept isolated too. This is the final tree.
- Run 4: the same tree as run 3.

The CPU time used for runs 3 and 4 was 2,515 and 2,513 CPU-s, against 2,784 to 3,046 CPU-s for TVSPS05's runs 7 and 8.

The summed file time stayed where TVSPS05 left it: 1,962.2 s in run 3 against 1,965.2 s at the end of TVSPS05. The wall time fell because fewer files import the server's module graph afresh (see "Isolation"). From the first test to the end of the last file, run 3 took 759.1 s, against 793.9 s in TVSPS05's last clean run.

## Repairs

TVSPS05's eight repairs were put back as they were: `git apply --index autobuild/failed/TVSPS05.patch`. It applied whole:
- the 8 repaired files and helpers: `world.ts`, `permissions/support.ts`, `part-03.test.ts`, `startup.test.ts` and `kpi.test.ts`;
- the new `packages/db/test/held-conn.ts` and `held-conn.test.ts`.

Their `- TVSPS05:` lines in `docs/DECISIONS.md` are kept as written. Their times are TVSPS05's, copied and not measured again.

I made no further slow-file repairs. After the isolation change, verify ended at 761 s, and the split check is not bounded by a slow file (see "test:split").

Repaired: packages/server/test/isolation/procedures.test.ts: `fingerprint` and `refresh` of `world.ts` opened 3 to 4 fresh connections and sent 82 statements after every case (each fresh connection loads the catalog of the 65 tenant tables and their partitions again: 128 ms a fingerprint, 64 s of the file's 100 s), and the statement over all tables ran with parallel workers -> one held migrator connection per target (`heldConn`), one `union all` statement for the tenant tables in the same transaction with `max_parallel_workers_per_gather = 0`, one statement for the platform rows, 99.7 s -> 33.4 s
Repaired: packages/server/test/isolation/platform-api.test.ts: the same fingerprint after each of its 339 cases -> the same repair, 46.8 s -> 11.4 s
Repaired: packages/server/test/isolation/jobs.test.ts: four fingerprints per job case -> the same repair, 35.3 s -> 19.7 s
Repaired: packages/server/test/permissions/builder-grants.test.ts: the helper `draft()` of `permissions/support.ts` read through `builder.draftGet`, which loads and parses every template layer for its `layers` (5.6 of 7.4 s of the calls in one case), about 170 times a case -> `getDraft(ws.db)` of the store, which is what the procedure answers as `draft` (without `limits`), 61.9 s -> 28.8 s
Repaired: packages/server/test/workflows/permissions.test.ts: the same `draft()` helper -> the same repair, 43.2 s -> 25.5 s
Repaired: packages/permissions/test/matrix/part-03.test.ts: `asOwner` opened a fresh connection for every statement, about seven per case -> one `heldConn('admin', tenant.target)` per describe, closed in `afterAll`; every statement still runs in its own transaction under the tenant's row security, 38.6 s -> 21.2 s
Repaired: packages/server-admin/test/boundary/startup.test.ts: each case started the admin entry with tsx (2.6 s alone; it loads the whole admin API) against the 5 s case limit (failed runs 3 and 4) -> both processes start once per file, side by side, in `beforeAll`, and each case asserts on the run of its own environment, 5.9 and 5.3 s -> 3.2 and 2.9 s
Repaired: tools/kpi/test/kpi.test.ts: the case ran a whole nested Vitest run (pnpm, configuration, global setup: 3.7 s alone) against 5 s (failed runs 2 and 4), and the nested setup deleted any closed tenants past its cutoffs and then waited Vitest's 10 s close limit for that delete's pools (15 s in all; this failed the clean verify of the first selftest) -> `runSuite` runs once per file in the describe's `beforeAll`, while the test holds the setup's delete lock (`TEST_LOCKS`, `pg_try_advisory_lock`), so the nested setup skips its delete ("another process is deleting closed test tenants") as it does beside any other delete, 4.0 and 3.8 s -> 3.8 and 3.8 s (with 662 closed tenants past the cutoffs the nested setup ended in 2.2 s)

## Isolation

Isolation: 76 files moved to node, 285 left in node-isolated (and `packages/db/test/contract/sql-isolation.test.ts` from node to node-alone); reasons changed: "stubs env or globals", "spies on shared objects" and "fakes timers" no longer isolate a file that undoes every cause of them in a top-level `afterEach`/`afterAll` of its own (`vi.unstubAllEnvs()`, `vi.unstubAllGlobals()`, `vi.restoreAllMocks()`, `vi.useRealTimers()`), when no helper shows the cause at its own top level; new reason "starts processes near its 5 s limit" for the 2 files of `KEEP_ISOLATED_FILES`; every other reason unchanged, and the isolation and permission suites (`ISOLATED_DIRS`/`ISOLATED_SUITES`, untouched) stay isolated.

**The detector** is in `vitest.config.ts`.
- `UNDOABLE_REASONS` lists each cause and its undo.
- `scanTopLevel` is a small scanner. It handles brackets, comments, strings, template literals and regular expressions. It finds the `afterEach(…)`/`afterAll(…)` calls at the top level of a file and the nesting depth of each cause.
  - When a file's text does not end balanced, the file counts as undoing nothing. Its causes then count as top-level.
- `isolationOf` drops an undoable reason only when two things hold:
  - for every cause the test file or any local helper shows, the test file's own top-level after hook calls the undo;
  - no helper shows that cause at its top level.
- An undo inside a describe, in a comment or a string, or in a helper's own hook does not count. A helper's hook runs only for the first file of a shared worker that imports it.
- Process listeners are not in the list. The 3 files that add them also change module state, so none of them could move.
- `nodeUndoneReasons(file)` names what a file undoes.
- The stored facts (`node_modules/.cache/erp-vitest-isolation.json`) now also keep the causes and undos. Their key includes the new patterns and the scanner's source, so older facts are read again.

**The 76 moved files.** They were proved in three groups. Group 1 (seeds 101, 202, 303) is the first two groups below, plus `entry.test.ts` and `request-path.test.ts`, which moved then. Group 2 (seeds 404 to 606) adds the first 15 env files. Group 3 (seeds 707 to 909) adds the email group.
- **28 files already undid everything.** No change to them:
  - `db/test/id/id`, `records/test/index-plan-choice`, `records/test/suggest-index`;
  - `server-admin/test/security/F-12-reporter`, `server-admin/test/tenant-domain/deploy-mode-review`, `server-admin/test/tenant-domain/tenant-domain`;
  - `server/test/ai/model`, `auth/deploy-mode-session`, `auth/secret`, `background/cron-bearer`, `custom-domains-safety`;
  - `server/test/files/attachments`, `files/files-local`, `files/object-store`, `files/procedures`, `files/scan`, `files/sweep-job`;
  - `server/test/inbox/channels/secrets`, `print/images`, `print/strict`;
  - `server/test/request-path/app-domain`, `request-path/errors`, `request-path/health`, `request-path/sentry-envelope`;
  - `server/test/security/F-15-preview-vercel-env`, `tenant-domain/deploy-mode-review`, `tenant-domain/production`;
  - `tools/build/test/functions`.
- **21 files got a top-level `afterAll` with the undo.** Before, their undo was inside a describe, done per spy with `mockRestore`, or missing; for the records files, the stub sat at module level with no undo. The hook is placed right after the imports, so it runs last (Vitest's `stack` order):
  - `db/test/resolve-tenant-domain`, `db/test/role-safety/assert-safe-db-role`, `db/test/tenant/resolve-tenant-env`;
  - `egress/test/request`;
  - `records/test/capped-count`, `index-fill`, `layouts`, `long-text`, `records-split-store`;
  - `server-admin/test/auth/routes`, `export-delete/export-delete`, `tenant-domain/deploy-mode`;
  - `server/test/background/usage`, `money/fx-fetch-hardening`, `money/fx-path`;
  - `server/test/security/F-09-body-limit`, `security/F-12-scrub`, `staff-access/outbox-email`, `support/support-signin`;
  - `tools/records/test/index-fill-step`, `tools/rehearse/test/hosted-restore`.
- **27 files had their direct `process.env` writes turned into `vi.stubEnv` with the same values.** A `delete` becomes `vi.stubEnv(name, undefined)`, which Vitest deletes. The old save-and-restore code stays, written with `vi.stubEnv`. Each file got the same top-level hook.
  - The first 15:
    - `db/test/security/F-10-statement-timeout`, `egress/test/socket`;
    - `server-admin/test/support/start`, `restore/dry-run`, `email-ops`;
    - `server/test/adapters/sign-in-inbox`, `adapters/email-usage`, `adapters/adapters`;
    - `server/test/device/key`, `email/dmarc`, `security/F-03-rate-limit`, `auth/sign-in`, `connectors/secret-box`, `money/fx-fetch`;
    - `tools/email/test/orphans`.
  - The email group: `email/tenant-support.ts` (`freshEnv`/`restoreEnv`, a helper) and the files that use it or write the same variables:
    - `server/test/email/daily`, `domains`, `events`, `limit`, `suppression`, `trial`, `sender`, `union`, `provider-fake`, `provider-resend`;
    - `server/test/procedures/email-senders`, `procedures/email`.
  - Before the change, `adapters/adapters.test.ts` never restored the `FAKE_INBOX_DIR` and `RESEND_API_KEY` it set. Now the hook restores them.

Proof for each group:
- All 15 converted files passed alone (190 tests).
- The 12 email files and the other users of `tenant-support.ts` passed: `guards`, `pause`, `tenant-mail`, `isolation/email`, `procedures/workflows`. That was 19 files and 295 tests with `vitest-projects.test.ts` and `entry.test.ts`.
- Each group passed beside every shared file in three runs of `pnpm exec vitest run --project node --sequence.shuffle.files --sequence.seed=<n>` (`.tmp/tvsp/shuffle.sh`; logs and JSON reports `.tmp/tvsp/s05a-shuffle-<seed>.*`):
  - seeds 101, 202, 303: `356 passed | 14 skipped (370)` files;
  - seeds 404, 505, 606: `371 passed | 14 skipped (385)`;
  - seeds 707, 808, 909: `382 passed | 14 skipped (396)`.
  - All exit 0. In the last three runs every one of the 77 files then moved is in the report and passed.
- `count.mjs --compare` after runs 3 and 4 loses no test (below).

**Kept isolated: `KEEP_ISOLATED_FILES`.** The shared files run first, while the run starts and the typecheck, lint and check lane runs beside it. Two files that undo their stubs start tsx processes against the 5 s case limit, and they failed there:
- `gate/entry.test.ts`: four cases over 5 s, run 1;
- `request-path.test.ts`: 5.1 s, run 2.

Both are back in `node-isolated`, where TVSPS05 measured them at 4.4 and 4.2 s at most. In runs 3 and 4 they passed; `entry.test.ts` cases took 3.0 to 3.5 s.

The three frozen contract files that undo only inside a describe stay isolated: `db/test/contract/resolve-tenant`, `records/test/contract/storage-layout` and `server/test/contract/auth-routes`. They cannot get a top-level hook.

**`node-alone`.** I took only this part of `autobuild/failed/TVSPS04.review3.patch`:
- `ALONE_FILES` names the frozen `packages/db/test/contract/sql-isolation.test.ts`. The project `node-alone` has `isolate: true` and `maxWorkers: 1`, with the same environment and global setup.
- Vitest puts such a project in its sequential group, after every other file.
- The test file is unchanged. Its cost is at the end of the run: 8 s in verify and 17.2 s under split.

**Tests: `tools/test/vitest-projects.test.ts`.** It now has 42 cases, all passing. New cases:
- `scanTopLevel`, with comments, strings, nested templates, regular expressions and unbalanced text;
- shared only when a top-level hook undoes every cause, with fixtures written under `.tmp/undo-*`:
  - undone in `afterAll` or `afterEach`: shared;
  - not undone, nested in a describe, in a comment, in a string, or undoing the wrong cause (`stubGlobal` with only `unstubAllEnvs`): isolated;
  - spies and timers;
  - `vi.mock` or a `process.env` write still isolates;
- a helper's cause inside a function counts as undone by the test file; one at the helper's top level, or undone only by the helper's own hook, does not;
- no file of the isolation and permission suites moves;
- `KEEP_ISOLATED_FILES`;
- `node-alone`.

Three existing cases had to follow the brief's change. Each still checks what it checked, for every reason that is not undone:
- "runs every node test file in exactly one node project" now expects `node-alone` for `ALONE_FILES`.
- "isolates the files that mock, stub, write process.env or spy, and shares none of them" still fails on any pattern hit in a shared file. The one exception is a reason the file undoes. For that reason it now also checks the undo itself: every cause shown has its undo in a top-level after hook of the file.
- "follows local imports: a helper that stubs env isolates the files that use it": every user of `files/support.ts` still shows the helper's reason. It is either kept, or undone by the user's own top-level `vi.unstubAllEnvs()`; the two users still in the list now undo it.

No case was removed.

## test:split

test:split: 1038.2 s (exit 1, over the 960 s limit: 2 tests at their time limits; log `.tmp/tvsp/s05a-split-1.log`)

- That run was `pnpm test:split --reporter=default --reporter=json --outputFile.json=.tmp/tvsp/s05a-split-1.json`: the script, plus a JSON report for the analysis. It was on the final tree, right after run 4.
  - Vitest itself reported `Duration 1035.85s`.
  - `sql-isolation.test.ts` passed alone: `✓ |node-alone| … (5 tests) 17229ms`.
  - Two tests failed at about 194 to 205 s, when no other file started for 10 s:
    - the `beforeAll` (`createTestTenant`) of `packages/records/test/commands/commands.test.ts` "repeat-safe writes on json storage", at the 10 s hook limit;
    - `tools/domains/test/backfill.test.ts` "adds <subdomain>.<TENANT_DOMAIN>…", at 5 s.
  - Neither file was changed or moved by this step; both are in `node` as before.
- **Diagnosis, not a configuration change:** `ERP_TEST_ENV=split pnpm exec vitest run --maxWorkers=4` on the same tree: `Test Files 889 passed | 16 skipped (905)`, `Tests 32506 passed`, `Duration 756.16s`, exit 0 in 758.2 s (`.tmp/tvsp/s05a-split4-diag.log`).
  - Every database test there works on three databases, as in `pnpm test:split`. Only the worker count differs.
- Under split the summed file time is 2,024 s. With three workers that is about 675 s of test time per worker, before the per-file overhead.
  - No single file bounds the run: the slowest is `index-plan.test.ts` at 58 s.
  - The 4 more repairs this brief allows could not take 80 s off it.

Changed product files: none. No file under `packages/*/src`, apps or any other product path changed. What changed:
- `vitest.config.ts`: only the isolation lists, the detector and the one alone project;
- `tools/test/vitest-projects.test.ts`, with new cases and the three adapted cases above;
- test files and test helpers: the 48 repaired for the move, TVSPS05's re-applied files, and `packages/db/test/held-conn.ts` with its test;
- `docs/DECISIONS.md`.

Changed sensitive files: none in product code.
- TVSPS05's, re-applied: the isolation and permission test helpers `packages/server/test/isolation/world.ts`, `packages/server/test/permissions/support.ts`, `packages/permissions/test/matrix/part-03.test.ts`.
- Mine: `packages/server/test/email/tenant-support.ts`. It is also a helper of the isolation suite's `isolation/email.test.ts`: its env writes became `vi.stubEnv` with the same values.
- `vitest.config.ts`: which project runs a test file. The isolation and permission suites stay isolated, and a case checks it.
- K1 and K2 run for these and pass (below).

## Done when

The gate's checks, each run here on the final tree:
- Whole `pnpm verify` under 1,000 s: **met.** Runs 3 and 4 exit 0, with `verify: ok in 761.5 s` and `verify: ok in 761.1 s`. The tail of run 4:
  ```
   Test Files  888 passed | 17 skipped (905)
  verify: pnpm test ok in 760.9 s
  verify: ok in 761.1 s
  ```
- The report check: the `sed` copy of `s05-report.mjs` reading this report (`node .tmp/s05a-report.mjs`) needs 2 to 8 `Verify run` lines in the form, the last two at most 900 s, each matched to its log, plus the `Repaired:` (8), `Changed product files:`, `Changed sensitive files:` and `test:split:` lines.
  - I ran it on this text from the scratch folder before writing this file: `report TVSPS05a ok: 2 verify runs, 8 Repaired lines`.
- `node autobuild/checks/guards.mjs`: `guards ok: count tool since 46b779308397, limits/CI/contracts since ba97655a0392`.
- `node autobuild/checks/loosening.mjs`: `loosening ok: 933 files compared with ba97655a0392, flags 0 -> 0`.
  - No skip, `only`, timeout, retry or smaller bound was added. The new hooks have no timeout argument.
- The `service.test.ts` greps (`round < 150;`, `round < 300;`) hold.
- `node tools/test/count.mjs --compare tools/test/count-baseline.json .tmp/verify`, after runs 3 and 4: `count: 905 files, 32441 tests (30 skipped); baseline 901 files, 32377 tests (30 skipped); added 64 tests in 9 files`, exit 0.
  - Only additions: earlier steps' tests, `held-conn.test.ts` and the new `vitest-projects.test.ts` cases.
- K1/K2 (isolation and permission tests changed): `pnpm kpi:k1 --gate && pnpm kpi:k2 --gate`, exit 0, 2 min 19 s (`.tmp/tvsp/s05a-k1k2.log`):
  - `K1: 0 leaks (1497 cases, 0 failed; tenant tables covered 65 of 65; tenant procedures covered 131 of 131; tenant jobs covered 32 of 32)`
  - `K2: 100% (12134 of 12134 matrix cases pass, 0 fail (frozen matrix 737, preview matrix 5890, workflow principal matrix 988, matrix folder 4519))`
- `pnpm test:legacy` (250 s): exit 0, `Test Files 100 passed (100)`, `Duration 146.91s`, `real 2m28.819s` (`.tmp/tvsp/s05a-legacy.log`).
- `pnpm test:split` (960 s): **not met**, 1,038.2 s, exit 1 (above).
- `node tools/checks/verify-selftest.mjs`: exit 0 in 1,605 s (`.tmp/tvsp/s05a-selftest.log`). It printed `verify fails at "pnpm typecheck"`, `"pnpm lint"`, `"pnpm check"` and `"pnpm test"` as expected, then `verify passes on the clean tree` and `verify selftest ok`. Its clean run's last file ended at 707.8 s with 0 failed tests, and the count compare on that report also exits 0.
- Also: `pnpm typecheck` exit 0; `pnpm lint` exit 0 (86 warnings, as before); `pnpm exec vitest run tools/test/vitest-projects.test.ts`: `Tests 42 passed (42)`.
- `docs/DECISIONS.md` ends with the `- TVSPS05a:` lines:
  - the re-applied repairs;
  - the isolation change;
  - `KEEP_ISOLATED_FILES`;
  - `node-alone`.
  - There is no line per repaired file of my own, because there is none.
- Processes: no server, vitest or verify of mine is left running.

Deviations:
- Runs 1 and 2 failed, so they are written as "Full run n, failed" lines, not `Verify run` lines. `s05-report.mjs` needs an ok line in every log it is given.
- `KEEP_ISOLATED_FILES` is a new isolation list, beside `MODULE_STATE_FILES`. The brief lets a file that undoes what it changes move ("may"). These two files undo their stubs but fail at their 5 s limit where the shared files run. The list and its case are in the files this step owns.
- The 27 files with `process.env` writes were repaired by turning the writes into `vi.stubEnv`. The brief's list names env stubs. A direct write is not undone by `vi.unstubAllEnvs()`, so the detector still isolates any file that writes `process.env` directly.
- `tools/db/prune-test-tenants.mjs --all` was run once on the local database before run 2. It is the documented tool, and TVSPS05 did the same. The `.pre` files show the database state before every run.
- I made no slow-file repairs beyond TVSPS05's 8. The loop's target, two runs at most 900 s, was met at 761 s. What is left for split is the worker count, which no test repair reaches.
- Rule 14: nothing generic was built. The scanner is a few lines of test-layout glue for this configuration. Nothing was searched or copied, and `THIRD_PARTY.md` is unchanged.

Skipped: none (no live check in this step; nothing added to `docs/HUMAN_TODO.md`).

UI deferred: none (no screen in this step).

Plan changes needed:
- **The step that follows this one (or a rescue of it): let `pnpm test:split` use one worker per CPU.**
  - In `vitest.config.ts`, change `maxWorkers: split ? Math.max(1, availableParallelism() - 1) : availableParallelism()` to `maxWorkers: availableParallelism()`, and update its comment.
  - TVSPS04 kept one worker less only for `sql-isolation.test.ts`, which now runs alone in `node-alone`.
  - Measured here on this tree: 758.2 s, every test passing, against 1,038.2 s and two time-limit failures with three workers.
  - That brief must allow that one line (this one forbids it). Add a `vitest-projects.test.ts` case that pins the worker count, and a `- …:` line in `docs/DECISIONS.md` replacing TVSPS04's.
- **TVSPS06 (three verify runs in a row under 1,000 s):**
  - The tree passes at about 761 s.
  - The prune case of `tools/db/prune-test-tenants.test.ts` deletes every closed tenant older than 5 minutes, so a run that follows many other vitest runs pays for their tenants (220 s and a timeout in run 1).
  - Start the runs from a database cleaned with `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`, or several runs apart.
