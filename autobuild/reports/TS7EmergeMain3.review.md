REVIEW: PASS

Independent review (docs/REQUIREMENTS.md section 12: tenant isolation, here isolation between world regions) of TS7E's third merge of main. The reviewer did not see the work. CLAUDE.md, the code and both parents were read first; the author's report `autobuild/reports/TS7E-merge-main-3.md` and the earlier reviews (`TS7E-merge-ts7b.review.md`, `TS7E-merge-main-1.review.md`, `TS7E-merge-main-2.review.md`, `TS7ES01.review.md`) only after that.

## What was reviewed

- Merge commit 0fb6b1ae22, parents 3cbe025e2d (this track) and 2efc83bb8f (main with the final TS7B, pull request 192); the two commits after it, 7b57afd583 and a818202e40 (head). Merge bases f91b68c121 and b0c04a8bf0.
- `git diff 2efc83bb8f a818202e40 -- . ':!autobuild'`: 36 files, all read. `git diff 3cbe025e2d a818202e40` for every file of `packages/db/src`, `packages/jobs/src`, the lifecycle and restore code of `packages/server-admin/src`, `packages/server/src/regions`, `connectors/oauth/callback.ts`, the region tests and the checks named below.
- Read only: git, grep, reading. No test, build, type check, check script or database was run (the machine was reserved for a full run).

No MUST. Nothing was found by which a process of one region opens a database, a credential, a job, a schedule, a file or an OAuth connection of another region, or writes a note under it.

## Findings

### 1. SHOULD: one carried guard has a case that lacks an assertion (M2)

- Where: `packages/jobs/src/drain.ts:190`; the case is `packages/jobs/test/region-databases.test.ts:231`.
- The case's title has two halves. The first is asserted (the row count on `platform.job_cursors`, and that nothing runs). The second half ("no pass reads one") has no assertion: nothing in the case looks at what the pass asked of the platform. By reading, the case cannot fail for that half. The other half of the guard (`worker.ts:566`) is pinned.
- Smallest repair: in that case, watch the statements the pass sends to the platform (the recorder of `packages/db/test/regions/recording.ts`, or a spy as `packages/jobs/test/sleep-others.test.ts:59` has one) and assert the second half of the title on them. Experiment that settles it: remove the condition at drain.ts:190 and run `pnpm test packages/jobs/test/region-databases.test.ts -t "unfit"`; expected today green, with the added assertion red.

### 2. NOTE: `region-sweeps` cannot see the argument that now reaches every region

- Where: `tools/checks/region-sweeps.mjs:28-51`; `packages/jobs/src/lane.ts:215-219`, `packages/jobs/src/worker.ts:395`.
- With `namedQueueDatabases` gone, what serves every region from client code is an argument: `queueDatabases({ role: 'admin' })`, `localDispatchIds(env, 'admin')`, `servesDatabase(id, { role: 'admin' })`. The check knows names only. A later production caller in `packages/server` or `apps/worker` that passes `role: 'admin'` would pass `pnpm check`. Not a loss against either parent (this track's `queueDatabases` took the role too), and no such caller exists today (grep over `packages/jobs/src`, `packages/server/src`, `apps/client`, `apps/worker`: only the three lines above, all of the test seam or a comparison of environment ids). TS7E-F8 (the option `databases` of `startWorker`) stays open beside it. Smallest repair, when wanted: one more pattern, `role: 'admin'` inside a call of those three names, with lane.ts and worker.ts excepted.

### 3. NOTE: `docs/THREAT_MODEL.md` says less than the code does

- `docs/THREAT_MODEL.md:811` (RG-2) is main's text: "a list of databases that cannot be read refuses". The code lets `main` go on in the control plane (`packages/db/src/registry.ts:307`); the rule is recorded only in `docs/DECISIONS.md` (lines 17946 and 19693). The file is byte for byte main's, so the report's row "THREAT_MODEL … then the lines only this track wrote" adds nothing there: no line of this track is in it, and it has no line for the carried guard of `archive.ts` (M1). Smallest repair: one sentence in RG-2 for `main`, one line under the TS7B notes for that guard (ARCHITECTURE already has it).

### 4. NOTE: the carried guard of `archive.ts` stands at one of two places (M1)

- `packages/server-admin/src/lifecycle/archive.ts:178-181` and `:198` are the carried guard, in the hourly part; the rest of the file is as in this track before the merge. Nothing to repair now; the detail is with the coordinator and belongs to the list of what is looked at before a second region opens.

### 5. NOTE: small inexact sentences

- `docs/DECISIONS.md` (third merge, acceptance): "`docs/acceptance/suites.json` [is] main's whole"; the file has one entry more than main's (`blocks:chat`, a recorded result; its suite is in main's `tools/accept/suites.json`). `tools/accept/suites.json` is main's, byte for byte.

## Answers

**1. Across regions.** No way was found.
- Tenant pools: `guardRegion` (`packages/db/src/tenant-db.ts:246`) is main's and unchanged in meaning: role `client`, region by `databaseRegion`, `WrongRegionError` before a connection; `withCrossRegion` only in `packages/server/src/provision.ts`.
- Queues and jobs: `queueDatabases` (`packages/db/src/queue.ts:825-858`) leaves another region's database out before `credentialOpens`, for the environment's ids and the registry's; unfit `APP_REGION`: none, nothing asked; regional: no `main` without a row. Worker: `ownMain = !isRegionalDeployment()` (`worker.ts:255`, `:589`), so a regional or unfit process opens nothing before a first list. Drain: `lastLists` by region and role, else `main` only in the control plane (`drain.ts:257`).
- Schedules: `runSchedules` throws while unfit and claims nothing in a queue it does not serve (`schedules.ts:247-254`); `wakingSchedules` asks `servesDatabase` first (`:298`).
- Notes: `servesCursor` is `regionCursor` for every kind, with the two carried guards for an unfit region (`worker.ts:566`, `drain.ts:190`; M2). The other three users of `regionCursor` (`routes/cron.ts:144`, `billing/advance-job.ts:163`, `feed/expire-job.ts:155`) are reached only through the cron route, which answers 503 while the region is unfit.
- OAuth: `oauthForward` asks `servedElsewhere` (platform only) before it reads the connection; the read behind it meets the pool guard anyway.
- Files and ops store: no change by the merge; export, deletion, restore, automatic deletion and the hourly archive part each ask the region (answer 3).
- A missing `APP_REGION` is the control plane by definition (`regions.ts:41-45`); that is main's rule and outside what a process can check for itself (deploy check `tools/deploy/region-env.mjs`).
- Vanished or reshaped functions: `queueDatabasesUnlisted`, `namedQueueDatabases`, `queueUrlInEnvironment`, `servesQueueDatabase`, `regionWithoutList`, `isPlatformAnswer`, `madeByTenantPools`, `servedHere`, `lifecycle/other-region.ts`, the export of `listFailed`: no caller left in `packages`, `apps`, `tools` or `e2e` (git grep at a818202e40). `servesDatabase` changed from `(id, role, env)` to `(id, { role, env })`: its four callers pass the id alone, the two tests pass an object. Whether the tree compiles is the typecheck's proof, not mine.

**2. `databaseRegion` and `main`.** Safe.
- The exception (`registry.ts:303-310`) holds only for an id the environment names, equal to `main`, with `!isRegionalDeployment(env)`. A regional process and every unfit value (`na`, `ca`, garbage: all "not eu") still get the list's error; `guard-refused-list.test.ts:134-145` pins it for `main` named by mistake.
- What is assumed is what the platform itself fixes: the row `main` is `eu` from migration 0002, its region cannot be updated (3111, `databases_region_fixed`), its id cannot be given away (3114), `erp_admin` cannot delete it (3113), and a tenant's region is its database's (3002). So the assumed region equals what R1's row read would have answered whenever the row can be read; where R1 refused (no answer of the platform) the answer is now `eu`, which is still true.
- A process that must not serve `main`: (a) a regional or unfit one: refused, as above; (b) a control-plane process whose `main` is retired or disabled: the region guard never judged state, before or after (R1's row read answered a retired row's region too); the worker opened `main` without a list in both parents; a tenant not hosted there is refused by `hosting.enter`. No new reach.
- Against R1 the change is stricter for every other named database (refused until a list was read, no row asked) and looser only for `main` while the platform does not answer at all. Nothing is remembered from the exception.

**3. The report's table, row by row.** Every row checked against the code; no protection is lost.
- Merge of TS7B: runners `other_region` (`lifecycle/delete.ts:988`, `export.ts:612`; also `restore/engine.ts:499`); procedures (`procedures/delete.ts:127`, `export.ts:43`); no automatic deletion (`auto.ts:121-124` `dueSql`, used at `:146`, `:248`, `:260`, `:312`, so the untold count and `skippedAloud` too); archive runs carried (`archive.ts:178-181`, `:198`); `other_region` in `alert-rules.ts:88`; OAuth callback (`callback.ts:164-168`, `:192-203`); `ads-managers` `perDeployment` (`managers-job.ts:32`); `TS7E-F1` in `OPENING_WAITS_FOR` (`tools/regions/set.mjs:34`); tenant pools told by the pool's options (`recording.ts:84`: tenant pools are 10, 3 or 2, the platform's 4, so none is missed); role check in `role-check.ts` with `JSON_TYPES`.
- Merge 1: `stack.mjs`, the three export-delete cases and the limits are main's files, unchanged against main.
- Merge 2: `queueDatabases` (answer 1); `queueDatabasesUnlisted` equalled by `ownMain` and `lastLists`; the three small functions equalled by `namedDatabases` (`lane.ts:211-227`), `localDispatchIds(undefined, 'admin')` and `servesDatabase`; R1 replaced (answer 2); the note per region, and the two guards for an unfit region (carried); a schedule of another region not claimed (stricter than ours); `wakingSchedules` (carried); `other_region` at each look (`line.test.ts`, the carried row); `region-sweeps` (carried); `dispatchConfigured` wider by main (a key ring is enough; the list behind it is filtered by region before a credential is read).
- TS7ES01: migration 3120, the six tables in `schema/platform.ts`, the five rows of `restore/outside.ts`, `marks.test.ts`, `triggers.test.ts`, `mark-triggers.ts` unchanged against this track; `eu-statements.test.ts` differs in six lines of listening, same numbers.
- Only file deleted against this track that main did not delete: `packages/server-admin/src/lifecycle/other-region.ts`, a second definition of what `operations.ts:84-94` holds.

**4. Carried guards.**
- `archiveRuns`: the filter is right (`d.region in ('eu')`, an unknown region is left out too) and tested without the seam `databaseIds` (`other-region.test.ts:146-165`). Note 4.
- `wakingSchedules`: right; rejects when the region is unknown and the list unreadable, as the platform reads beside it already could; as `admin` always served. Tested in `region-loops.test.ts` (the added expectation before `runSchedules`).
- The `jobs.serves` guards for an unfit region: both lines are there and right. The worker half is tested; the drain half lacks its assertion (finding 1).
- `region-sweeps`: `namedDatabases` and `databaseIds` refused in the four folders, excepted per name and file; the fixture `named-databases` shows the excepted seam file passing and three lines of a server file refused. Complete for names; note 2 for arguments.

**5. Migration 3120 against main's platform migrations.** No mark is made missing or wrong, in either order.
- 35 platform files are new against this track; none is changed, 3120 included. None creates, replaces or drops `resolve_host`, `tenant_runtime`, `billing_state`, `auth_subscription_seats`, `serving_region` or anything named `region_*`; none drops or disables a trigger, sets `session_replication_role` or truncates a marked table.
- New columns on a marked table: `tenant_billing.checkout_session_id`, `checkout_terms`, `checkout_version` (5980) and `clock_event_at` (5981). The update trigger of 3120 names its columns, so these mark nothing; no function a region's copy is made from reads them (none was redefined). 5981's update of every row of `tenant_billing` changes `clock_event_at` only: no mark, in both orders.
- New triggers on marked tables: `meter_note_before/after` (0670) on `tenants`, `plans`, `tenant_overrides`, `tenant_billing`, `auth.subscription`; `tenant_billing_clock_written` (5981, before update, sets `clock_event_at`); two after triggers of 5985. They write other tables or an unmarked column; 3120's are after-row triggers that compare the final row.
- Order: 0646 (two), 0647, 0648, 0670 and 1517 are numbered below 3120, so a database that had 3120 gets them later, a new one earlier. Later, an update of a marked column in one of them would leave a true mark; nothing reads marks yet. No object of the same name exists on both sides, so neither order fails on a name.
- New functions of main that a region will have to answer (`tenant_settles`, `settling_tenants`, `tenant_own_plan`, the switches, the door) are listed by the author for the later briefs; they read no marked table through a path 3120 should have caught today. Whether `triggers.test.ts` is green on the merged catalog is a run: `pnpm test packages/db/test/regions/triggers.test.ts packages/db/test/regions/marks.test.ts`.

**6. Tests.** No assertion was found weakened or made unable to fail, apart from the missing assertion of finding 1.
- `guard-refused-list.test.ts`: six titles of ours are gone, all of them R1's (row asked, row of another region, row unreadable). In their place: `main` goes on with the row function revoked and no row asked; a named database of another region, an unnamed one and one without a row are refused with the list's own error; `na`, `ca`, garbage refuse `main` too; no answer of the platform refuses a named database and lets `main` go on. This is the replaced rule said in full, not less.
- `queue-databases.test.ts`: the cases of the four removed functions are gone; `servesDatabase` has theirs; "without a list" now asks that `queueDatabases` rejects in both regions and that no dispatch credential was read. The cases of `queueDatabasesUnlisted` live on as worker and drain cases in `region-databases.test.ts` (added "without a list opens main in the control plane, and nothing in a region that knows nothing yet").
- `recording.ts`: stricter. Statements sent on a reserved connection are now written down with their text and plain parameters, so "no credential of another region was read" and "no row was asked" can fail again; `queue-databases.test.ts:80` (`read()` equals `['ca1']`) is the positive control.
- Titles gone against this track in `env.test.ts`, `export-delete.test.ts`, `handoff.test.ts`, `ci-workflow.test.ts`, `accept.test.ts`: each of these files is main's, byte for byte.
- `region-databases.test.ts`: this track's case "each region keeps its own" is main's "says which databases it serves under a cursor of its region" plus the drain look; the staff note is asserted in main's `registry-databases.test.ts:277`.
- Limits: `tools/accept/suites.json`, `tools/accept/test`, `tools/verify.mjs`, the vitest configuration, `tools/checks/index.json`, `package.json`, `.github` and `tools/contract-frozen.json` have no difference against main. `docs/acceptance/suites.json`: main's plus one recorded result (note 5).
- Deleted old sections of documents: `docs/DECISIONS.md` loses no line of main (0 removed lines against main, 65 added); THREAT_MODEL is main's whole; ARCHITECTURE, HOWTO, RUNBOOK, KPI_LOG differ from main only by this track's sentences (the archive guard, the seam names of `region-sweeps`, TS7E-F1, two KPI rows).

**7. The frozen contract.**
- File: `docs/contracts/tenancy.md`. sha256 at a818202e40: `057e429eb8f69e8983ccf55cb464960f6c3675c7ac0c6555f949e3a47a238df3`. Main's (2efc83bb8f): the same sha256, the same git blob (203007bd4ad642ec5534dd63e63e92c694a3575b): byte for byte main's. `tools/contract-frozen.json` names the same hash and equals main's file.
- This track's side before the merge (3cbe025e2d): sha256 `06820b6125b1ccb13eecd95a3eadec441cdbb91ffc959d5181dcc0895ea281db`, computed from the blob; it is the hash of the change record `docs/DECISIONS.md:19673` (review `autobuild/reports/TS7EmergeMain2.review.md`, a marked copy of the review that compared that text, with the full path in its note).
- The older text, compared by me for this review and stood behind: `docs/contracts/tenancy.md` at commit 3cbe025e2d has sha256 `06820b6125b1ccb13eecd95a3eadec441cdbb91ffc959d5181dcc0895ea281db` (the same at cb8859385d, where the second merge of main was joined). Its parents at that merge: main f91b68c121 with sha256 `164b3f1a6c125fa13f78cd44b2370719a240e3bfa5713224c0cfb67a07f859c2`, and this track before it, 1e8676ba13, with sha256 `6b2ee369589866f2021a80fb35133ac8f334607791f737146f04299bf2c06389`; their common text, main 8a8fd3a7b8, has `8582b69cfdd0129fd689c17d5f2913c820fa6f6e0fc0b21b02e03250814d5d6f`. The text 06820b61 is the exact join: its difference against 1e8676ba13 is line for line main's change between 8a8fd3a7b8 and f91b68c121, and its difference against f91b68c121 is line for line this track's change between 8a8fd3a7b8 and 1e8676ba13. That second difference is seven lines: the sentence on the signup's region in `provision_tenant` (§3), the rows `regions_open`, `signup_set_region`, `sweep_region_tenants` and `billing_notices_claim_region` (§3), the sentence on the role `client` and `WrongRegionError` (§4.1), and §6.3. Each of the seven stands word for word in TS7B's reviewed head b0c04a8bf0 (sha256 `acfed14424f2719c4021e8dfa9ce75d59735d84b0457ad1fb383eff8e10451fd`). No clause of either side is changed or missing. The record line `docs/DECISIONS.md:19673` (sha256 06820b61…81db; clause §3, §4.1 and §6.3 as TS7B changed them over main's text 164b3f1a6c12 of f91b68c12, no clause of either side changed) is right in its hash, its clauses and its parents.
- The merge line `docs/DECISIONS.md:19690`: sha256 057e429e…38df3, merge of 06820b61…81db and 057e429e…38df3. Both parents are right; 06820b61 is a merge parent in this line only, and no other merge line names 057e429e as a parent.
- Clauses against the code: the word-level difference between this track's text and main's holds no region clause (it is main's purge, restore, meter, door, settle and sign-in policy text). §3 `sweep_region_tenants`, `billing_notices_claim_region`, `regions_open`, `signup_set_region`, `databases_list`; §4.1 (role `client`, serving region against `APP_REGION`, `WrongRegionError` before any connection, `withCrossRegion` for provisioning only); §4.2 (`region` in the resolved tenant): each agrees with the merged code. The `main` exception does not contradict §4.1: it applies only where `APP_REGION` is the control plane's and `main`'s serving region is that same region. Migration 3120 adds no function an application role may execute, so §3 needs no row for it.
- Not run: `node tools/checks/frozen.mjs --reviewed` (it also asks git for the merge); the author reports exit 0 after the merge commit.

## Faults that exist in main itself (details not in this file)

| No. | Area | Severity |
| --- | --- | --- |
| M1 | region isolation, staff lifecycle | low while North America is closed; must before it opens |
| M2 | region isolation, jobs | low |

## Not verified

- No test, type check, lint, `pnpm check` or `pnpm verify` was run: that the merged tree compiles and is green (the three callers' types, the removed exports) is the full run's proof.
- The author's removal trials of the three carried guards were not repeated; the drain half by reasoning only (finding 1).
- `frozen.mjs --reviewed`, `region-sweeps.mjs` and its selftest fixture: read, not run.
- Main's own work beyond where it meets a region (billing meter, door, payments, sign-in policy, restore, the client apps), and the parts of the final TS7B that main's seven reviews covered, were not reviewed again.
- `tools/standby`, `tools/db`, `tools/dev`, the CI workflow and its fixtures: main's files, compared by name and size of difference only.
- Two real workers of two regions side by side; anything against hosted regions.
