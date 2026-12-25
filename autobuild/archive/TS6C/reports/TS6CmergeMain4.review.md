VERDICT: CHANGES REQUESTED
Independent review: Fable, high; the reviewer did not see the work

Reviewed: `git diff 8cbf1905f..f912cf5b0` in /tmp/claude-0/s/911975607107/scratchpad/reviewC (branch ts6c-local-with-room, head f912cf5b0). Nothing committed, nothing pushed; the one planted fault was undone; `git status --short` is empty at the end.

The changes asked for are small and are all in `tools/accept/suites.json`, one line of `docs/DECISIONS.md` and one comment. The merge itself, the code, the credentials and the permission code need no change.

Note on scope: while I worked the coordinator said that the two lowered limits (`test:replica` 52, `access-delegation` 62) are withdrawn because slower runs are on record, and come back as a small diff for a second look. I did not judge those two values further; what I had already found is under MUST-1.

## Frozen contract files changed in 8cbf1905f..f912cf5b0

- /tmp/claude-0/s/911975607107/scratchpad/reviewC/docs/contracts/configuration.md: main's change only (§7.15, `rollback` takes `expectedVersion`), identical to fccd63fb6 (`git diff --quiet fccd63fb6 f912cf5b0 -- docs/contracts/configuration.md`). Its record line is docs/DECISIONS.md:11672 with the sha256 ab3cf6e1... that the file has.
- /tmp/claude-0/s/911975607107/scratchpad/reviewC/tools/contract-frozen.json: both sides' hashes kept: configuration.md ab3cf6e1... (main) and tenancy.md a2958b17... (track). `node tools/checks/frozen.mjs`: "frozen ok: 54 frozen files match the manifest".
- docs/contracts/tenancy.md is not changed in this range (identical to 09f4f35ef; sha256 a2958b17..., record line docs/DECISIONS.md:12151). No file under `packages/*/test/contract/**` changed.

## 1. The merge c934c9f13

No line of main or of the track was lost or changed in meaning.

- `git merge-tree --write-tree 09f4f35ef fccd63fb6` gives tree eb254832. `git diff --stat eb254832 c934c9f13` names seven files only: the five with conflicts (autobuild/FINDINGS.md, docs/BUILD_REPORT.md, docs/DECISIONS.md, docs/HUMAN_TODO.md, docs/KPI_LOG.md) and the two acceptance lists, which the merge took from main on purpose. Every code file is exactly what git merged by itself.
- The five documents: every line of each side is in the merge (sorted line sets compared). The one exception is HUMAN_TODO 41-2, which main rewrote and the track never touched; main's text stands. DECISIONS against main: 107 lines added, 0 removed.
- Changed on both sides in code: packages/db/src/platform-api.ts (main: `JSON_TYPES` on the pool, `objectOf`; track: `answerWithin`, `database_tenants`, `database_touch`, `dispatch_endpoint`), packages/db/src/tenant-db.ts (main: `types: JSON_TYPES`; track: `noteWrite`, `endPool`, `touchesEnded`), tools/contract-frozen.json. Different hunks, no overlap in meaning. The track's new statements send text parameters only (`$1::text`), so the new JSON types change nothing for them.
- packages/db/src/contract.ts, packages/server/src/auth, packages/server-admin: main's changes are in the tree as main has them; the track did not touch main's changed files there.
- No test of main was weakened. The 22 test files of main that the track changes are byte for byte as at the last reviewed state (`git diff --stat 8cbf1905f f912cf5b0 -- <those files>` is empty). No `.skip`, `.only` or `.todo` added against main. `describe.skipIf(!split)` in packages/server-admin/test/jobs.test.ts is main's own (line 783 on main).
- The registry connection of the backup tools is kept: `git diff 09f4f35ef c934c9f13 -- tools/backup tools/restore packages/jobs` is empty. Planted fault: `types: JSON_TYPES` removed from tools/backup/registry-connection.ts, `node tools/checks/json-types.mjs` failed with "tools/backup/registry-connection.ts:8: opens a connection without `types: JSON_TYPES`"; restored, the check passes again.

## 2. Hidden conflicts between 72a6fb265..fccd63fb6 and the track

None found.

- Main's side is 2,355 files, of which 1,418 are the two advertising wire packages and 332 are archives. Its additions outside tests were searched for `postgres(`, `openQueue`, `getTenantDb`, `platformApi`, `defineSchedule`/`mayWait`, `@erp/jobs`, `create table`, `create schema`, `DISPATCH_`, `TENANT_DATABASE_URL`: the only hits are the JSON types on existing connections and packages/server-admin/src/tenant-lock.ts.
- New jobs or schedules: none. packages/jobs is untouched by main, and main's changed files in packages/server/src are ai/ads-text, ai/tasks.ts, adapters, experiments/row.ts (a comment), auth/adapter-functions.ts (a comment), testing.ts. packages/ads, ads-text, ads-wire-* and tax import neither `@erp/db` nor `@erp/jobs`. So no schedule needs or wrongly lacks `mayWait`; packages/server/test/background/schedules-may-wait.test.ts passes with its five names.
- New platform or tenant tables: none (no migration file and no `create table` outside a test on main's side), so packages/server/test/isolation/whole.ts needs no new entry. The track added none since 8cbf1905f.
- Lock order. tenant-lock.ts: the tenant's row first, then the rows that name the tenant. The track's staff procedures take neither inside a transaction: packages/server-admin/src/databases/capacity.ts:178-204 locks only the shared rows of `platform.databases` of one region, in id order, with `lock_timeout`, and updates only `platform.databases`; its count of `platform.tenants` (capacity.ts:76) is a plain read outside the transaction. packages/server-admin/src/procedures/jobs.ts holds no platform transaction (the retry is a `commitChange` in the tenant database, then `queue.failures.resolve`). None of the six files that call `lockTenant` touches `platform.databases`. So no ring can form between them. main's packages/server-admin/test/trials/lock-order.test.ts passes on the merged tree.
- JSON types on every connection: `node tools/checks/json-types.mjs` passes ("43 files of 2489 read"); the list of exemptions is main's, unchanged; the track's one new `postgres(` call carries the types. The track's `job_cursor_set` calls send JSON as text to a `text` parameter, which the new types do not change.

## 3. Threat model row CF-TS6C-3, finding TS6C-L2-1, the guides

Each sentence checked is true in the code.

- [Shortened by the track, order 685 of the board: the points on finding TS6C-L2-1 (low, owner track TS6B). The reviewer found each sentence checked to be true.]
- The advice works. A worker serves a database named only by `DISPATCH_TENANT_DATABASE_URL_<ID>` when the registry lists it in service: packages/db/src/queue.ts:777-793, proved by packages/db/test/registry/dispatch.test.ts:217-234 ("One the environment names needs its row, but no sealed credential") and :463 (also without a key ring); both passed here. The other roles of that database still come from their sealed credentials. A restart is needed because the variable is read from the process environment. Every id the operator tool makes (`^[a-z][a-z0-9_]{0,30}$`, tools/db/databases.mjs:34) can be named by a variable.
- What it refuses: everything when `DISPATCH_TENANT_DATABASE_URL` itself is not set (queue.ts:778); an id the registry does not list, a retired one included, with one line `queue.database_unlisted` per process and id (queue.ts:788-792); a restored copy and a database that is preparing or disabled, silently (queue.ts:735-736, 787). Tests: dispatch.test.ts:246, :268, :383; packages/jobs/test/registry-databases.test.ts:339, :385.

## 4. The comment at mayWaitDue (packages/jobs/src/sleep.ts:58-62)

- True: writes up to 60 s after a touch send none (packages/db/src/touch.ts:24, per process and database); a write after the claim waits for the next claim after a new touch, a new opening or `MAX_SLEEP_MS` (sleep.ts:66-69); its pointers do not wait (the lane dispatches every second while open).
- "About 70 minutes at the most" is true when the burst is the last activity: 10 minutes idle, at most 60 asleep, then the claim at the reopening.
- A lane that stays open the whole time: the claim comes by age, 60 minutes after the last one (sleep.ts:69); less than 70.
- Not true for a lane that is kept open without a new touch and then sleeps: see SHOULD-1.
- The drain pass without a worker uses the same rule (`claimableSchedules`, packages/jobs/src/drain.ts:399-407) with its memory in the cursor, in steps of one minute: the same figures and the same exception. A pause of 10 minutes or more between passes makes a new watch, so everything may be claimed again (drain.ts:385-391): that errs toward running.

## 5. tools/accept/suites.json against main fccd63fb6

- Only two limits changed and three suites added, in main's order: `access-delegation` 110 to 62, `test:replica` 120 to 52; `sleep` 35, `worker-registry` 30, `backup-registry` 20. docs/acceptance/suites.json: three entries added, none changed.
- Sums: core 12,594 on main, 12,563 here (at most 12,600); all 15,849 on main, 15,818 here (at most 16,200).
- The limits against the readings: see MUST-1.

## Findings

MUST-1. tools/accept/suites.json:722-739 and docs/DECISIONS.md:12158. The three new limits are under 1.5 times readings that docs/DECISIONS.md itself names, and the line that sets them says otherwise.
- Line 12158 says "slowest 22.6 / 19.7 / 12.9" and "each at least 1.5 times the slowest passed run recorded on any branch or measured now". Line 12143 of the same track (and autobuild/archive/TS6C/reports/TS6CS14.md:74) records 25.3, 20.9 and 13.9 s under `accept:run` for the same three suite ids. 1.5 times those is 37.95, 31.35 and 20.85 s; the limits are 35, 30 and 20.
- Measured here on the merged tree, wall time of the suite's command, 4 CPUs, nothing beside it: `backup-registry` 13.99 and 13.45 s, so 20 is under 1.5 times a run of today (21.0), which breaks the rule of autobuild/CHAIN.md itself; `sleep` 22.42 and 21.23 s (33.6, within 35); `worker-registry` 19.30 and 19.88 s (29.8, within 30 by 0.2 s). A first `sleep` run took 36.84 s and passed, because the global setup first removed 123 stale test tenants left by earlier sessions: over its limit of 35.
- Failure caused: a slow but passing run is recorded as a failed acceptance suite; and the decision line states something false.
- Fix: `sleep` 38, `worker-registry` 32, `backup-registry` 21 (6 s more), and line 12158 names 25.3, 20.9 and 13.9 with their source.
- The two lowered limits, withdrawn by the coordinator: before that message I had found 48.1 s for `access-delegation` at docs/DECISIONS.md:10808 and 40.4 s for `test:replica` at docs/DECISIONS.md:7994, both against line 12158. My two runs of `access-delegation` today took 37.48 and 36.15 s. With both limits back at main's values the core is 12,679 s, 79 over the cap, and with the three raised limits 12,685: the replacement has to find 85 s. `test:replica` was not run (it records a KPI).

SHOULD-1. packages/jobs/src/sleep.ts:61-62 and docs/DECISIONS.md:12159: "about 70 minutes at the most" is not an upper bound.
- A lane that is kept open after the claim without a new touch and then sleeps claims neither by age nor by reopening for almost two hours. Nothing in `rest` (packages/jobs/src/lane.ts:698-708) or `askNextWork` (lane.ts:337-342, which asks about schedules without `mayWait` only) looks at the age of a `mayWait` claim.
- What keeps a lane open without a touch: the worker's own jobs, which run inside `withoutTouch` (lane.ts:482-483), for example a long import or a chain of jobs; retries; jobs sent by other schedules.
- With the rule's own functions (`npx tsx` on a scratch file): claim at 0:10, an API write at 0:50 that sends no touch, a job of the worker until minute 49; at minute 59 `mayWaitDue` is false and `decideSleep(…, null)` sleeps until minute 119; the write is seen 118 minutes late. The general bound is just under twice `MAX_SLEEP_MS`. The writes of the worker's jobs themselves send no touch either and fall under the same bound.
- Failure caused: `records.counts`, `records.index.fill`, `limits.measure`, `inbox.sweep` and `schedule.holds.sweep` can run up to about two hours after a write, where the comment says 70 minutes and packages/jobs/src/registry.ts:201 says "an hour late". No data is lost.
- Fix: correct the figure in the comment and in line 12159 ("about 70 minutes when the burst is the last activity, just under two hours at the most"), or have the lane claim what is allowed by age before it sleeps.

SHOULD-2. docs/HOWTO.md:2182-2184: the note leaves out what the variable costs.
- packages/server/src/health/facts.ts:168-176 opens the queue of every database a variable names at each evaluation of `/api/health/ready` (one per 15 s per process at most), asleep or not. docs/RUNBOOK.md:2628-2632 says so, but for a retired database only.
- Failure caused: a hosted dedicated database named this way, which the note now makes the usual way, is woken by every poll of that route in the client and staff API projects, so it does not stay asleep. That is the cost this track exists to save; no data is at risk.
- Fix: one sentence in the HOWTO note that points to that RUNBOOK item.

NOTE-1. docs/HOWTO.md:2182 says "every process with `DATABASE_SECRET_KEYS`"; the code says every such process that signs in as `erp_client` or `erp_admin` (the copy job as `erp_backup` cannot call the function). The threat model row and the finding say it exactly; the guide errs on the safe side.

NOTE-2. docs/RUNBOOK.md:2637-2641 (after a switch to the standby) still offers "or seal them anew" for `dispatch` without the pointer to the HOWTO note that item 4 above it got.

NOTE-3. sleep.ts:62-63, "Claiming again after each touch would run every such job twice a burst and keep the database awake ten minutes more": the code already allows a claim after each new touch that was seen (sleep.ts:68), so the sentence reads as if it contradicted the function; it means a second claim once the 60 s of a touch are over. "Ten minutes more" holds only when that second run comes at the end of the idle time. Not verified by any test.

NOTE-4. No line of docs/DECISIONS.md records this merge of main fccd63fb6 (each of the four merges before has one that says what main brought and which schedules get `mayWait`). What I found for it: no new schedule, job, table, queue or opener of a tenant database.

NOTE-5. Commits 89a3eb3e1, 940b04131 and 09f4f35ef import packages/db/src/json-types.ts, which exists only from the merge c934c9f13 on. The three commits do not run alone (a bisect that lands there fails for the registry form of the copy tools); the head is right.

NOTE-6. docs/BUILD_REPORT.md:93-95 gives 22.6, 19.7 and 12.9 s as "reading of `docs/acceptance/suites.json`"; that file now holds 18, 17.7 and 10.9 s for the three suites.

NOTE-7. docs/DECISIONS.md:12156 ends with "this track takes its values" (the keeper's table). Line 12158 replaces "every limit and total" of the lines above, not that sentence, and the track then set limits itself. Line 12158 was also rewritten in place between c934c9f13 and 0f75ae431; main has neither form, so against main the file only gains lines.

## Commands and results

- `git merge-tree --write-tree 09f4f35ef fccd63fb6`, `git diff --stat <tree> c934c9f13`: seven files, as above.
- `node tools/checks/json-types.mjs`: ok; with the planted fault: failed as it should; restored.
- `node tools/checks/frozen.mjs`: 54 files match. `node tools/checks/contract.mjs`: ok, 1010 procedures.
- `node tools/checks/run.mjs` (pnpm check): exit 0 in 68 s.
- `tsc --noEmit` in packages/db, packages/jobs, packages/server-admin: exit 0. `biome check` on packages/db/src, packages/jobs/src, packages/server-admin/src, tools/backup, tools/accept, docs/acceptance: 251 files, nothing.
- `pnpm test`, one run at a time, all exit 0:
  - sleep (2 files, 33 tests): 36.84 s first run, then 22.42 and 21.23 s.
  - worker-registry (2 files, 28 tests): 19.30 and 19.88 s.
  - backup-registry (1 file, 9 tests): 13.99 and 13.45 s.
  - packages/db: json-encoding, test/registry, database-tenants, queue-next-work, migrate/online, write-path/exports: 16 files, 191 tests.
  - packages/server-admin: json-encoding, trials/lock-order, databases/capacity, jobs, rollouts/rollback, fleet/asleep, fleet/alert-rules: 7 files, 93 passed, 4 skipped (main's `skipIf(!split)`).
  - packages/server: background/schedules-may-wait, isolation/client-functions, feed/expire-job, test/health: 6 files, 76 tests.
  - tools: accept/test/accept, checks/test/json-types, backup/test, db/databases.test: 14 files, 191 tests.
  - packages/jobs: sleep-rule, drain, schedules, registry, worker-lanes, lanes-multi: 6 files, 80 passed, 1 skipped.
  - access-delegation (11 files, 365 tests): 37.48 and 36.15 s.

## Not checked

- `pnpm verify` in full, the browser suites, every KPI, `pnpm test:split` and `pnpm test:replica` (as told; the last records a KPI).
- The two lowered limits beyond what MUST-1 says (withdrawn by the coordinator; they come back as a diff of their own).
- Whether the three suites had the same commands when 25.3, 20.9 and 13.9 s were measured (the ids are the same; the command at that commit was not compared).
- The worst case of SHOULD-1 was worked out with the rule's pure functions and by reading the lane and the drain pass, not run with a worker on a database.
- SHOULD-2 was read in the code, not tried against a host that suspends.
- Anything hosted: no hosting, no real key ring, no real worker restart.
- The content of main's 2,355 files beyond the searches named in section 2; main's advertising packages were not reviewed.
- The registry connection of the backup tools beyond "the merge kept it" (reviewed before: autobuild/archive/TS6C/reports/TS6CregistryConnection.review.md).

## Second look

SECOND LOOK VERDICT: APPROVED

Reviewed: `git show 6548c020b` (parent f912cf5b0) in the same checkout, by the same independent reviewer. Nothing changed in git; `git status --short` is empty; no long run.

It repairs MUST-1, SHOULD-1, SHOULD-2 and notes 2, 3, 4, 6 and 7. Notes 1 and 5 stay as they were, which is fine.

### (1) The limits and their readings

- Against main fccd63fb6 exactly eight things differ in tools/accept/suites.json: three suites added (`sleep` 56, `worker-registry` 32, `backup-registry` 21; 109 s) and five limits lowered (`test:replica` 120 to 95, `access-delegation` 110 to 73, `registry` 60 to 36, `hosting` 60 to 43, `api-keys:safety` 50 to 41; 112 s). No command, step, order, `minPassed` or `kpiSteps` changed, no suite removed. Core 12,591 of 12,600, all 15,846 of 16,200.
- Each limit is at least 1.5 times the slowest reading: sleep 56 (36.84: 55.26), worker-registry 32 (20.9: 31.35), backup-registry 21 (13.99: 20.985), test:replica 95 (62.8: 94.2), access-delegation 73 (48.1: 72.15), registry 36 (24.0: 36.0, no slack), hosting 43 (28.6: 42.9), api-keys:safety 41 (27.1: 40.65).
- Every reading with a source was found there:
  - 62.8 in the keeper's table (`autobuild/reports/keeper-budget-table.md` line 117 at b12938695, which is in origin/claude/keeper-repairs-2-c).
  - 53 at autobuild/archive/TS9A/reports/TS9AMERGE.review.md:202; 40.4 at TS9A-MERGE.md:113; 38.7 at TS9AS07.md:64.
  - 48.1, 17.5, 28.6 and 27.1 at docs/DECISIONS.md:10808.
  - 47.1 at docs/DECISIONS.md:11470 of origin/claude/final-build-ts6b-f.
  - 20.3 and 24.9 at autobuild/archive/TS6A/reports/TS6AS12.md:85-86; 22.7 at autobuild/archive/T09A/reports/T09AS15a.md:40.
  - 25.3, 20.9 and 13.9 at docs/DECISIONS.md:12143; 36.84, 22.4, 21.2, 19.9, 19.3, 13.99, 13.5, 37.5 and 36.2 are this report's own runs.
- No slower passed run found. Two searches: every mention of the eight suite ids with a number in `docs/` and `autobuild/` of this tree, read line by line; and the slowest `pass` or `missed` entry in all 244 versions of `docs/acceptance/suites.json` on all 400 refs (sleep 22.6, worker-registry 19.7, backup-registry 12.9, test:replica 34.5, access-delegation 40.2, registry 24, hosting 26.5, api-keys:safety 21.9). All are at or under the figure the line uses.

### (2) The new sentences

- packages/jobs/src/sleep.ts:60-63: true. About 70 minutes when the burst is the last activity; just under two hours when the worker's jobs (inside `withoutTouch`, lane.ts:482-483) keep the lane open and it then sleeps; pointers do not wait.
- docs/HOWTO.md: true (packages/server/src/health/facts.ts:168-176 opens the queue of every database a variable names).
- docs/RUNBOOK.md: the pointer to the HOWTO note is right.
- docs/DECISIONS.md: the sums (109 and 112 s, core 12,591), the merge line for fccd63fb6 (five documents, no code in conflict, nothing new for `mayWait` or K1, the lock rule asks nothing) and the corrected L2-220-2 text agree with what I found. docs/BUILD_REPORT.md:92-94 now gives 18, 17.7 and 10.9, as the file holds.

### (3) Nothing else changed

Nine files: the eight above (FINDINGS and THREAT_MODEL only gain "track TS6B" as the taker of finding TS6C-L2-1) and autobuild/archive/TS6C/reports/TS6CmergeMain4.review.md, which is byte for byte this report before this section. No code but the comment; docs/acceptance/suites.json untouched; no frozen file touched.

### Notes, none blocking

- N-a. "docs/acceptance/suites.json of 24 December" for 34.5, 24.0 and 26.5 is the file at 6a3dca297 on origin/claude/final-build-ts6b-f; this tree's file has no entry for `test:replica`, `registry` or `hosting`. The line should name the branch. None of the three is the slowest, so no limit depends on it.
- N-b. packages/jobs/src/registry.ts:201 and packages/server/test/background/schedules-may-wait.test.ts:3 still say "an hour late"; sleep.ts now says up to two hours.
- N-c. Not verifiable in this tree: orders 625, 645 and 651 of the board, and the track's own "here" readings (11.9, 8.5, 13.2, 12.7, 20.5, 16.9, 41.1 and the others of that list). None is the slowest of its suite.
- N-d. `registry` 36 is exactly 1.5 times 24.0 and `backup-registry` 21 is 1.5 times 13.99 with 0.015 s to spare: the next slower reading breaks the rule again.

### Commands

`node tools/checks/frozen.mjs`: 54 files match. `pnpm test tools/accept/test/accept.test.ts`: 37 passed. `tsc --noEmit` in packages/jobs: 0. `biome check` on sleep.ts and suites.json: clean. Not run: the eight suites again, verify, anything long.
