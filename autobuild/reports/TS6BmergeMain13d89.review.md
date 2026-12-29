# TS6B: independent review of the merge of main 13d894911d

**Verdict: the joined code may go on to its database tests. No MUST in the code; one MUST in the briefs (1), which has to be repaired before TS6BS15 records its run. Five SHOULD.** Everything here is by reading and by static checks; no test and nothing that reaches a database was run.

Reviewed: merge 0b4b1e4e16 (parents 27c6200399 and 13d894911d) and b343355168. The findings were formed before the merge's own report was read.

## Findings

### 1. MUST (briefs): a passing `test:e2e` in TS6BS15 blocks TS6BS16

`autobuild/steps/TS6BS16.md:30`, `autobuild/steps/TS6BS15.md:24`, `autobuild/steps/ORCHESTRATOR_NOTES.md:116`.

The three say of this tree that `node tools/checks/report.mjs` ends with 1 for `test:e2e`, and that a passing run settles it. The opposite is true since this merge: main put a `fail` row for `test:e2e` first (`docs/BUILD_REPORT.md:100`), and the check reads the first row of an id only.

- Now: `report: ok`, exit 0 (run here).
- With the record of `test:e2e` turned to `pass` in a scratch copy: exit 1, "suite test:e2e result should be "pass" as in suites.json" (run here).

Scenario: TS6BS15 does what it must and records a pass. TS6BS16's gate `report.mjs` is then red, and its brief orders `STATUS: BLOCKED` and forbids touching the row. The same happens to every suite whose first row differs from a new record (`kpi:k1`, `kpi:k2` when they pass).

Smallest repair: the three places say that the check is green now, and TS6BS16 adds a row **above** the older ones, with the result, time and date of the record in `docs/acceptance/suites.json`, for each suite TS6BS15 measured anew; older rows stay. Shown by: the scratch case above, green with the added row.

### 2. SHOULD: TS6B-F15 and its documents leave out the events about the account

`autobuild/FINDINGS.md` (TS6B-F15), `docs/RUNBOOK.md` ("Open the North American region", the paragraph on `OPENING_WAITS_FOR`), `docs/THREAT_MODEL.md` (RG-1), `tools/regions/set.mjs:32`, `docs/DECISIONS.md` (merges of 5067f0a71 and 13d894911).

All name a dispute or a refund of an older payment as the loss. The code drops every type: `packages/server/src/tenant-payments/events.ts:160-161` answers `ignored` before `account.updated` and `account.application.deauthorized` too. This branch worked those two off wherever they arrived. `accounts.ts:93-98` says that an account whose access was taken away becomes `closed` through the signed event only.

Scenario: a workspace of `na` disconnects at Stripe and the event reaches the EU's address alone. It is answered `200` and never repeated; the account stays `limited` at most, never `closed`, so what waits for the closing (`look.ts:253-259`, the end of an open payment) never comes. The older DECISIONS line "events about the account itself ... are worked off wherever they arrive" still stands, and the new line overtakes only its `404`.

Nothing is lost today: no tenant lives outside `eu`, and `TS6B-F15` keeps the region closed. Smallest repair: one sentence in the finding and the RUNBOOK, one DECISIONS line that overtakes the older one, and the finding's closing test gets a second event, `account.application.deauthorized`, that ends as `closed` through the address of `na`. The present behaviour is already shown by the cases of `packages/server/test/isolation/regions.test.ts:1290-1310`.

### 3. SHOULD: after the finding is closed, nothing looks whether Stripe's second address exists

`docs/RUNBOOK.md`, "Open the North American region", steps 4 and 8; `docs/HUMAN_TODO.md:942`.

`TS6B-F15` leaves `OPENING_WAITS_FOR` when a test passes, but the second address is made by hand in step 4. Step 8 asks to look at two conditions again and does not name this one; HUMAN_TODO's list does not either. If step 4 is forgotten, the EU answers `200`, Stripe shows no failure, and the one trace is `region.misrouted` with a database id, at most once a minute, which the RUNBOOK calls "normal once both regions have an address there". So the loss is not loud. This branch's `404` was at least visible at Stripe.

Smallest repair: step 8 and HUMAN_TODO name a third condition: Stripe lists the endpoint `https://na.<APP_DOMAIN>/api/hooks/payments` for connected accounts, with the event types of "The event address", and a test event there was answered `200`.

### 4. SHOULD: the baseline of K6 was replaced by a slower one

`autobuild/plan.json:80`, `autobuild/steps/TS6BS15.md`, item 5.

"Not worse than main at 5067f0a71" became "main at 13d894911". K3, K5 and K7 are the same in both. K6 is not: navigation p95 56.6 ms and shell 325.57 kB before, 104.1 ms and 344.85 kB now. A reading of 100 ms would have been said in the report and is not any more; the other baseline, b069e2035, is 139.4 ms. The target itself (150 ms, 350 kB) is unchanged.

Smallest repair: keep 5067f0a71 as a third baseline, and say that the shell's growth came with main. Shown by: `git show <commit>:autobuild/kpi.json` for the three.

### 5. SHOULD (small): `other_region` still stands twice after the join

`packages/server-admin/src/lifecycle/alert-rules.ts:80` and `:95` (`LIFECYCLE_ERROR_CODES`), `packages/server-admin/src/lifecycle/delete.ts:843` and `:846` (`DeletionLook`). Each parent has it once. No behaviour changes; the merge's report says such doubles were taken out. Smallest repair: delete one of each. A case that shows the first: the list has no code twice.

### 6. SHOULD (small): the RUNBOOK says two things about readiness in one step

`docs/RUNBOOK.md`, "Open the North American region", step 3. The first bullet says `/api/health/ready` names the job queue as missing "until a `DISPATCH_TENANT_DATABASE_URL_<ID>` is set"; the fourth says only while there is neither the variable nor a worker seen in 24 hours. The fourth is what `jobQueueState` does. It is this branch's own text, older than the merge. Smallest repair: drop the clause in the first bullet.

## Checked and found right

- **Queue and loops.** `queueDatabases` keeps both rules: the key ring counts as configured in a regional deployment (main), and region, state and kind are judged before a credential is read (both). A client role never serves another region's database; `admin` serves all. `servesMainUnlisted` gives a regional deployment nothing before the list answers. The drain's last list is keyed by region and role and ends after 15 minutes, stricter than main's. `servesCursor` is per region.
- **Schedules.** `servesDatabase` is asked before the claim and again in `tenantsOf`, so closed tenants that settle and `wakingSchedules` are behind it too. That `runSchedules` rejects with an unreadable list loses nothing: the claim comes later, and both callers catch it; the drain goes on to the pointers and jobs.
- **`isServed`** has this branch's look at a retired row (TS7B-F5) under main's `servesDatabase`; no second implementation is left. `servesTenantsOf` and `servedHereSql` have no caller.
- **Contract and platform functions**: `tenant_settles` and `settling_tenants` are in `contract.ts`, `platform-api.ts`, the isolation inputs and `tenancy.md`.
- **Dispatch login.** Outside `packages/db` and `packages/jobs` the product asks only `dispatchConfigured`, in the two cron routes and in readiness. Readiness reads as `erp_client`; counting the ring as no login there (`health/facts.ts`) is right, and has a case.
- **Staff side.** One refusal `other_region` per path: `requestedTenant` covers preview and real run, `tenants.delete`, `tenants.export` and both runners, the automatic deletion and `deletion_untold`. `leftInOtherRegions` still counts what is left. `reporting.status`, new in main, lists the databases in use through this branch's `servedDatabaseIds`.
- **Sign-in.** `handoffPolicyFor`, the redeem and `signup.status` differ from each parent in comments only. Main's cases stand; the two of this branch that left are the same cases in main's words.
- **Roles.** `databases.read`, `databases.manage` and `payments.refunds` are in the list, of the owner only, and in both tests.
- **TS6B-F7 is truly repaired.** `oauthForward` asks the platform alone whether the database is served here, sends `code` and a single `auth_code` on, and `codeOf` at the finish picks the connector's name. The test proves the redirect, the five shapes of the query and that nothing of `na` is touched. Taking it out of `OPENING_WAITS_FOR` is right.
- **North America stays closed**: `TS7B-F2`, `TS7B-F4`, `TS6B-F6`, `TS6B-F15` in `set.mjs`, pinned by `set.test.ts`. The `200` for another region's payment event is main's decision; `TS6B-F15` says plainly that the event is dropped without a repeat.
- **Test cases.** Titles of both parents compared with the join. Titles added by one side since 5067f0a71 and gone now are renamed, merged, or (three `openQueue` assertions of main's `regions/env.test.ts`) held by `registry/dispatch.test.ts:553-570`.
- **ci.yml, copy, fixtures.** Secrets per step, limits 90 and 60 minutes, both looks at the databases and the North American step are kept; the step's rule on the region comparison is the stricter of the two. All 18 `ci-workflow` fixtures give their expected line.
- **`tools/accept/suites.json`.** No suite lost or double, no command changed, `minPassed` nowhere lower (`test:a11y` 46). No limit is above either parent's but `regions-guard`, 88 s, main's.
- **Migrations.** `migrations ok`; the two `0646` are main's, `3011` exists once per kind. **Frozen files**: 54 match and are reviewed; `tenancy.md` has the merge line of 96ca4522… and 14235770…, and holds the rows of both.
- **Documents.** Lines of either parent that are gone are replaced by a joined or later text; the two CONTRACT lines left out are explained in DECISIONS.
- **TS6BS14d** and **ts6b-checks.mjs**: nothing loosened. `TS6B-F7` counts as repaired only with its case in the tree.

Commands run here: `frozen.mjs --reviewed`, `contract`, `ci-workflow` (tree and each fixture), `region-sweeps`, `job-account`, `migrations`, `runbook`, `db-access`, `staff-jobs`, `env-example`, `imports`, `feature-keys`, `settings-docs`, `owner-docs`, `pins`, `markers`, `selftest` (263 fixtures of 46 checks): all green. `report.mjs`: green (finding 1). `accept/run.mjs --floor`: red for `test:e2e` alone, as the notes say.

## What needs a run

The order in the merge's report is right. First of all, because the joined behaviour is new there:

1. `packages/jobs/test/{region-loops,region-databases,schedules,schedules-outage,drain,sleep,sleep-others}.test.ts`: the rejection of `runSchedules`, the drain's list, main's closed tenants. The three last are not in group 0 of that report, only in group 3.
2. `packages/server/test/isolation/regions.test.ts`, `packages/server/test/regions`, `packages/server/test/tenant-payments`.
3. `packages/db/test/registry`, `packages/db/test/regions` (`touch.test.ts` and `dispatch.test.ts` join expectations of both sides).
4. `packages/server-admin/test/{fleet,lifecycle,export-delete,rollouts}` and the restore tests.
5. One whole `pnpm verify`: this branch's test files now share workers under main's `vitest.config.ts`, and what one leaves behind shows only there.
6. `pnpm kpi:k1 --gate`: the joined tree must cover at least main's 157 tables, 353 procedures and 79 jobs, with this branch's own procedures on top.
