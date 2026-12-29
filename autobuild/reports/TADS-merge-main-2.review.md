# Review of the merge of `main` (4117a9995) into `claude/final-build-tads-e-c`

Merge commit `516fb2926` (parents `fc31529f2`, ours, and `4117a9995`, `main`; base `fccd63fb6`). The reviewer did not make the
merge and did not see it being made. The maker's report is `autobuild/reports/TADS-merge-main-2.md`.

Review model: Fable

## Verdict: accepted

No fault of the join was found in product code. One proof was missing and is added (a test, no product code changed); one fault
of `main` (a test that fails beside another run) is written down as TADS-F14. No frozen contract file differs from `main`
(`git diff --name-only 4117a9995 516fb2926 -- 'packages/*/test/contract' docs/contracts`: 0 lines; `frozen.mjs`: 54 files match).
Rule 7: nothing was copied from elsewhere, `THIRD_PARTY.md` equals `main`'s.

Changed after the full run:
- `/home/user/System_infra/packages/jobs/test/schedules-due.test.ts` (one case added)
- `/home/user/System_infra/tools/test/count-baseline.json` (the entry of that case; file 28 to 29, total 146,938 to 146,939)
- `/home/user/System_infra/docs/HOWTO.md` ("Add a schedule", point 6: five lines added)
- `/home/user/System_infra/docs/DECISIONS.md` (one line at the end)
- `/home/user/System_infra/autobuild/FINDINGS.md` (TADS-F14 at the end)
- `/home/user/System_infra/autobuild/reports/TADS-merge-main-2.review.md` (this file)

No file of product code was changed, so no behaviour changed. `autobuild/state.json` was modified before the review and was not touched.

## Findings

| No | Severity | Where | What | Done |
| --- | --- | --- | --- | --- |
| 1 | low, a missing proof of the join | `packages/jobs/src/schedules.ts` 182; `packages/jobs/test/schedules-due.test.ts` | The line that asks the status (`runtime?.status !== status`) is, for a schedule with `due`, the only thing that keeps a job that `records` or `settles` from a closed workspace that `due` names. With the status left out no test was red (42 of 42 passed): the one closed-tenant case uses a job that `waits`, which the account rule passes by anyway. | Case added: "a named tenant that is closed gets no job, also of a job that goes on or settles". With the status left out it is red (`sent: 4` for 2). |
| 2 | info | `packages/jobs/src/schedules.ts` 317 to 329 | `main`'s rule "a failed tick leaves the schedule due" (review G, G5) holds for the walk only. A schedule with `due` is claimed first and asked then: with the platform away at that moment it has moved on one interval. No mark is lost (below); for a schedule every minute it costs a minute, for one with a long interval that interval. Asking before the claim would be worse: a process that loses the claim would move the marks for nothing. | Nothing changed. For TADSS23: keep schedules with `due` at short intervals. |
| 3 | info | `docs/HOWTO.md`, "Add a schedule", point 6 | Our point said nothing of what the join now does: only active tenants, the account rule, and that the tenants are still walked for the question whether a sleeping database wakes. | Five lines added. |
| 4 | low, in `main` | `packages/server-admin/test/trials/lock-order.test.ts` 409 | TADS-F14: red in 1 of 1 run beside a second test run, 15 of 15 alone. Not a fault in sign-in, permissions, isolation or money. | `autobuild/FINDINGS.md`. Not repaired. |
| 5 | must, before TADSS04b, for the orchestrator | `autobuild/steps/tads-checks.mjs` `ALLOWED` | `scope` does not allow `packages/server-admin/src/lifecycle/export-columns.ts` nor `packages/server/test/export/export-secrets.test.ts`. A step with a new tenant table or column must change both (else `export-secrets.test.ts` is red), and then its own `scope` check fails. The merge itself passes because `scope` leaves merges out. | Corrections below. |
| 6 | low, for the orchestrator | the same list, lines 1 and 3 | `packages/server/src/advertising/platforms/linkedin/**` and `packages/server/test/advertising/platforms/**` are track TADL2's and came with `main`; `ALLOWED` and contract section 3 count them as ours. | Corrections below. |
| 7 | info, the maker's report | `autobuild/reports/TADS-merge-main-2.md` | Three lines of its table are not exact: the contract nowhere says "ten databases" (section 5 points at the list of `tools/db/lib.mjs`, which has 13; "all ten" there are migration numbers); TADSS04b adds one column on each of three tables, not three on `ads_accounts`; an undo block and a baseline entry are not needed by any gate (a file without the block runs isolated, `tools/test/vitest-projects.test.ts` accepts both; no check reads the baseline). | Said here. |

## The five questions

### 1. Tenant isolation and what leaves a tenant

**`packages/jobs/src/schedules.ts`.** `main`'s order is kept: `appRegionProblem` throws before anything; `dueSchedules` (changes
nothing); `servesDatabase`; the walk (`tenantsOf`, the closed ones only for a job that `settles`); `claimSchedules(due)` last. The
only change to it: the walk is left out when every due schedule has `due`. Against `main` the file differs by our lines alone
(`diff` of the two: the function `scheduledTenant` cut out of `walk` word for word, `dueTenants`, the choice per claimed schedule).
`due` stands right: after the claim, so only the process that won the claim asks.

- A mark taken and no job: not for good. `platform_api.ads_due_tenants` (4115) moves `due_at` ten minutes on and leaves `woken`
  as it is; only `ads_due_begin`, the first act of a run, clears it. A crash between the claim of the schedule and `due`: nothing
  was moved. A crash between `due` and the send, a tenant passed by (not active, another database, no feature, account not open
  and the job `waits`, `tenantIds`), an error in `tenant_runtime` or `billing_state` (the list ends there, those before keep
  their job): asked again ten minutes later. Two dispatchers: `claimSchedules` is one `update … returning`, the loser returns
  before `due`; two databases: `due` gets the queue's `databaseId`, and the function filters by it.
- A job for a closed tenant or against the account: no. `dueTenants` reads each id through `scheduledTenant(…, 'active')`, the
  same function as the walk, then `wouldRun` (account rule, features of the plan for a job that goes on, else without what a trial
  switches off). The runner asks again when the job runs.
- Proof by change, each on `schedules-due`, `schedules` and `schedules-outage` (43 tests): `wouldRun` taken from `dueTenants`: 3 red;
  the walk made for every tick: 6 red; the status not asked: 0 red before finding 1, 2 red after. The file was put back each time
  (`cmp` with the copy).
- Regions and sleep: `due` runs only where `servesDatabase` said yes. `wakingSchedules` treats a schedule with `due` like any
  other: without `mayWait` it wakes a sleeping database as soon as one tenant there would run the job. That is a cost, as the
  maker says, not a fault.

**`export-columns.ts`.** Twelve lines, one per table of 4110 to 4114; `export-secrets.test.ts` compares them with the catalog
(passed). Read column by column against the migrations: every named column is the tenant's own (settings, accounts, limits,
frozen rates, plans and versions, the journal's wish, state, guard verdict and codes, the mirror, budgets, figures, assets, the
state of readings). No secret is among them (the tables hold none: credentials are in `integration_connections` and in
`platform.ads_managers`). Left out, five columns, each in `COLUMNS_LEFT_OUT` with its reason and so in `manifest.leftOut` of every
archive (`exportOmissions` reads the catalog): nothing is left out in silence. Replaced, six columns, in `manifest.replaced`:
our manager account above a managed account, four ids of staff, and staff's own reason for a stop. The guard verdict
(`ads_changes.guard`) holds only the tenant's own numbers (`GuardVerdict`, `WorstCase` of `@erp/ads`), a basis holds no staff id
(`ChangeBasis`). The four platform tables are not exported, as no route table of `main` is (`PLATFORM_TABLES` has six tables).
`EXPORT_RULE` stays 1: nothing that was in an archive was taken out. `export-ads.test.ts` reads a real archive and searches every
entry for the planted staff id, staff words, manager id and raw address: honest. One thing for later steps: `ads_changes.error`,
`.guard`, `.before`, `ads_objects.data`, `ads_accounts.resume_plan`, `ads_assets.label` are exported and have no writer yet (see
the corrections).

**`lifecycle/delete.ts`.** Against `main` the file gains 11 lines and loses none: our comment and four deletes, after
`payment_accounts` and before `tenant_restore_runs`, inside `authDb('admin').transaction`, whose first statement is
`lockTenant`. `leaveShelf` and the delete of the tenant's row come after them; the shelf's holders touch no `ads_` row. `main`'s
closing (`closeTenantUnless`) is untouched. `export-delete` (ours and `main`'s cases), `lifecycle/delete*`, `restore` and
`server-admin/test/advertising` passed: 35 files, 412 tests.

**`restore/outside.ts`, `restore/versions.ts`.** `outside.ts`: `main`'s one new line, then our four, 0 lines lost. "No entry in
`versions.ts`" is true by the rule: `docs/HOWTO.md`, "Add a tenant table", point 4 begins "If the table is a `restore` table", and
the code agrees: `versionedNow` (`restore/swap.ts` 512 to 521) gives `versionedTables` only tables with `restore === 'restore'`.
All twelve are `keep` (`tenant-tables.ts`), so `ads_settings.version` is never raised or rewound.

**`packages/db`.** `main` is a subsequence of every joined file (lines removed against `main`: 0 in `platform-api.ts`,
`schema/*.ts`, `tenant-tables.ts`, `index.ts`, `tenant-rows.ts`; 2 in `contract.ts`, the end of the error-code union and the one
`AdsPlatformKey`; 1 in `client-role.extras.json`, a comma). Every line either side added stands under the same enclosing list,
type or function as in its parent (script, 19 files, 5,657 added lines; the only differences are the changed counts and
`rows(…, limitMs?)`, whose signature `main` changed). No grant is wider: the migrations of both parents are byte-equal
(276 files, no number twice), and the grant list has every line of `main` and our 26 after them, none changed. `contract/client-role`,
`tenant-tables`, `tenant/base-tables`, `client-functions`, `platform-api`, `definer-temp-types` passed.

### 2. Nothing lost on either side

Line by line as multisets (base, ours, `main`, merge) over the 62 files that differ from both parents (31 conflicted, 31 others),
and blob by blob over the whole tree (21,919 files):

- no file of `main` is missing; of ours 33 are missing, all deleted by `main` and unchanged by us;
- in the 31 conflicted files: 0 lines missing and 0 new in 20; in the other 11 only what the maker names (the K1 reading, four
  DECISIONS lines, the number of the HOWTO point, the union's end, the comma, the counts of `tenant-tables.test.ts`, the joined
  `defineSchedule` and `runSchedules`, one import);
- three files equal `main` although we had changed them (`api-contract/src/index.ts`, `schemas/index.ts`,
  `api-contract-admin/src/index.ts`): `main` holds every line we had added;
- no file equals ours where `main` had changed it.

### 3. No test, check, limit, timeout or baseline weakened

- Against `main`: `tools/verify.mjs`, `tools/checks/**`, `tools/kpi/**`, `tools/test/count.mjs`, `biome.json`, `turbo.json`,
  `tsconfig.base.json`, `.github/**`, `playwright.config.ts`: no difference. The joined files add no `skip`, `only`, `todo`,
  retry or limit; the one new time is the `beforeAll` of `export-ads.test.ts` (60 s, as 55 other hooks of that folder).
- The undo blocks: over the 22 files under `packages/server/test/advertising` and `tools/test/ads-platform-switch.test.ts` the
  whole difference against ours is the block (`vi.hoisted(() => vi.resetModules())`, an `afterAll` with `unstubAllEnvs`,
  `restoreAllMocks`, `closeConnections`, `resetModules`, in two files the copy of `process.env` and `restoreProcessEnv`), its
  imports, and one comment wrapped anew in `linear.test.ts`. No case and no assertion changed. `schedules-due.test.ts` gains the
  block, the wider stand-in and two cases. It is `main`'s own form (`FRESH_MODULE_REASONS`); the 23 files run in `node-fresh`
  and passed there (26 files, 1,538 tests with the isolation files beside them).
- The baseline: 3,360 files, 146,938 tests, 86 skipped; `main` 3,318, 145,460, 86. No file of `main` is gone, no name has a
  lower count or more skipped, the header of every file equals the sum of its names. 42 files are new, exactly the 42 test files
  the merge adds to `main`. Four names of `main` are gone, as the maker says: two titles of `tenant-tables.test.ts` that hold a
  count, and two tests our closed steps had replaced by stricter ones (`base-tables.test.ts` now also wants the five deletes
  staff do not have; `wire-types.test.ts` wants the whole contract file, not its first 86 lines).

### 4. Configuration files

Against `main`: `.dependency-cruiser.cjs` one line (`T('ads')`), `package.json` one script (`ads:switch`),
`packages/server/package.json` one dependency (`@erp/ads`), `pnpm-lock.yaml` its three lines, `vitest.config.ts` our two entries
of `ALONE_FILES` with their comments and one sentence of the comment above them; `packages/jobs/src/registry.ts` `due`,
`dueLimit` and their checks. Nothing else.

### 5. The table "Briefs that no longer match main"

Right in its substance: `account` and the check `job-account`, the fourth value `settles` and its closed list, the rebuilt closing,
the sleeping databases, the export lines, the assistant's rule rows, the stricter door of LinkedIn, `connectionUses`, TADH-F8
(`connectors/call.ts` 458 still answers `connector_off`). Three lines are not exact (finding 7). Missing: findings 5 and 6, and
the points below. Every path the seven briefs name exists, but for the files each step makes itself.

## Corrections, per brief (not written in; for the orchestrator)

**`autobuild/steps/tads-checks.mjs`, `ALLOWED`** (before TADSS04b is issued)
- Add `/^packages\/server-admin\/src\/lifecycle\/export-columns\.ts$/` and
  `/^packages\/server\/test\/export\/export-secrets\.test\.ts$/`.
- For the steps that register a tenant procedure or read record events (25c, 26a, 26b): add
  `/^packages\/server\/src\/assistant\/(rules\/|index\.ts$)/`.
- Lines 1 and 3: `(?!transport\/|funds\/)` becomes `(?!transport\/|funds\/|platforms\/)`.

**`autobuild/steps/TADS-contract.md`**
- Section 3, "Never edited by any step": add `packages/server/src/advertising/platforms/**` and
  `packages/server/test/advertising/platforms/**` (TADL2's, in `main`).
- Section 5, "The shared lists": add `packages/server-admin/src/lifecycle/export-columns.ts`,
  `packages/server/test/export/export-secrets.test.ts` and `tools/test/count-baseline.json`. Add: "every new tenant table and column
  gets its line in `TENANT_COLUMNS`, or in `COLUMNS_LEFT_OUT` with a reason; an id of staff gets a line in `REPLACED_VALUES`; a name
  that matches `SUSPECT` of `export-secrets.test.ts`, and every column left out whose name does not, is decided in that test's two
  lists; a table whose title in `tenant-tables.test.ts` holds a count renames that test, so the baseline gets the new name."
  Nothing to change for the databases: the section names the list, not a number.
- Section 8: "as soon as the form is there" is now; the values of the table stand (`records`, `advertising.month` `waits`), the
  check `job-account` refuses a `defineJob` without `account`. In the table of layers, row "our jobs": for a job that `waits` the
  billing stage and a trial's offer now do count (`packages/jobs/src/account.ts`); for a job that `records` it is as written. "A
  closed tenant runs no job at all" holds for every job of ours; `settles` is `main`'s closed list.
- Section 8 or the brief of TADSS23, new: a schedule with `due` gives a job only to an active tenant (never a closed one, also for
  `settles`), is asked after the claim (so the platform away at a tick costs one interval: every minute, not daily), and without
  `mayWait` wakes a sleeping dedicated database whenever one tenant there would run the job. A loop of our own over tenants or
  databases uses `sweepLocalTenants`, `localDatabaseIds` and `regionCursor` (check `region-sweeps`, `docs/HOWTO.md`, "Loop over
  tenants or databases in client code").
- For the steps that write the journal and the mirror (TADSS10b, 14a, 16, 17b): `ads_changes.error`, `.guard`, `.before`,
  `ads_objects.data`, `ads_accounts.resume_plan` and `ads_assets.label` go to the customer in the export. A platform's own words
  and raw answers belong in `error_message`, `noted` or `steps`, which are left out; a step that needs them in one of the
  exported columns moves that column to `COLUMNS_LEFT_OUT` and raises `EXPORT_RULE`.

**TADSS10d**
- Read: `transport/accounts.ts` "lines 700 to 870" is now lines 836 to 1016 (`centersAsked`, `AccountIds`, `AccountCheck`,
  `checkAccount`, `checkTenant`); `MEMBERS` is at line 69, `named()` at 535; the file has 1,141 lines.
- "What the door counts": add that `main`'s door refuses, before any id is compared, a LinkedIn `PUT` that is not the tie of a
  campaign to a conversion rule (`isLinkedinTie`, `not_listed`), a LinkedIn `DELETE` that is no draft (`isLinkedinDraft`,
  `manager_call`), a list not written as the wire writes it (`checkLists`), and an id of fewer than five digits (`DIGITS`,
  `LINKEDIN_DIGITS`). The door gives the two ids of a tie no kind: `idsOfInput` names `campaign` and `conversion` for that
  operation. Ids in the step's cases have five digits or more, else the door refuses for that reason and the case proves nothing.
- "The fixtures of all five wires in `main`": LinkedIn's recorded cases now also stand in
  `packages/server/test/advertising/platforms/linkedin/cases/*.json` (TADL2's): read them, change none.
- `core/owned.ts`, `binding.ts`, `wire.ts` and `packages/money` (`isCurrency`, `currencyDigits`) are as the brief says.

**TADSS04b**
- Owns: add `packages/server-admin/src/lifecycle/export-columns.ts` and `packages/server/test/export/export-secrets.test.ts`.
- Settled, add: `ads_platform_fee_days` gets a line in `TENANT_COLUMNS` (every tenant table needs one). Decide and write a
  DECISIONS line: the fee is our cost, so `rate_ppm` and `fee_minor` are left out (reason: what a platform's fee cost us), the
  other columns are named. `ads_assets.country` is named. `ads_accounts.cap_reading` and `ads_settings.port_owed` are marks of
  our app, as `ads_reads.cursor` is: left out. Each column left out is added to the second list of
  `export-secrets.test.ts` ("what the customer wrote is not left out by mistake"). `EXPORT_RULE` stays.
- The new columns are one on each of three tables (`ads_assets.country`, `ads_accounts.cap_reading`, `ads_settings.port_owed`),
  not three of `ads_accounts`.
- The table is `keep` in `tenant-tables.ts`; the two titles of `tenant-tables.test.ts` become "87 keep in all" and "65 restore,
  82 keep"; `ADMIN_NO_DELETE` of `packages/db/test/tenant/base-tables.test.ts` gets the table (staff may not delete);
  `packages/server/test/isolation/world.ts` gets its rows (K1 counts 170 tables then). No entry in `restore/versions.ts`.

**TADSS05d**
- Nothing in `main` contradicts it: 4118 is free, `AdsAlarmCode` is still the one text (`packages/db/src/contract.ts`, about
  line 1257), 4100 and `fleet/ads-rules.ts` are unchanged.
- "`main`'s test of the lock order … add them": the file has grown (`trials/lock-order.test.ts`, three groups now); our rows go
  into the first group, "two staff transactions on one tenant". Its last group fails beside another test run (TADS-F14): run the
  file alone before a red is judged.

**TADSS15b**: nothing to correct. `jobEvent` (`packages/jobs/src/enqueue.ts`) and the files under "Read" are unchanged by `main`.

**TADSS02b**: nothing to correct. `packages/ads/src` is unchanged by `main`; `guard.ts` lines 1 to 140 still hold the types.

**TADSS13**: nothing to correct.

**TADSS12b**
- `docs/design/part-41.md` lines 342 to 376 are where they were (`main` changed lines 25, 1143 and 2208 in place).
- `ads_settings.port_owed` comes with TADSS04b, with its export decision (above); 12b writes nothing else that is new in a table.
- The stages are `main`'s (`ok`, `past_due`, `restricted`, `shut`); `packages/server/src/billing/state.ts` and
  `middleware/{allowance,stage}.ts` are unchanged since our side.

## Commands

| Command | Exit | Result |
| --- | --- | --- |
| `node autobuild/steps/phases.mjs`, before any change | 0 | typecheck, lint, check |
| `node autobuild/steps/phases.mjs`, after the test, the baseline, HOWTO and FINDINGS | 0 | typecheck 97 s, lint 70 s, check 146 s |
| `node tools/verify.mjs --only check`, after the DECISIONS line | 0 | 46 checks and the selftest |
| `vitest run packages/jobs/test/schedules-due.test.ts schedules.test.ts schedules-outage.test.ts` | 0 | 3 files, 42 passed, 1 skipped (`main`'s) |
| the same with each of three changes to `schedules.ts` | 1, 0, 1 | 3 red; 0 red (finding 1); 6 red |
| `schedules-due.test.ts` with the new case; with the status not asked | 0; 1 | 29 passed; 2 red |
| `ERP_CONTRACT=1 vitest run` on `packages/db/test/{tenant-tables,tenant/base-tables,contract/client-role,ads-due,ads-accounts-tables,ads-changes-tables,ads-objects-tables}`, `server-admin/test/{restore/outside,lifecycle/export-ads}`, `server/test/{export/export-secrets,connectors/uses,jobs/accounts}`, `tools/test/{vitest-projects,count}` | 0 | 14 files, 539 passed |
| `vitest run packages/server-admin/test/{export-delete,lifecycle/delete,restore,advertising}` and `trials/lock-order.test.ts` | 1 | 36 files, 412 passed, 1 failed: TADS-F14 |
| `vitest run packages/server-admin/test/trials/lock-order.test.ts`, alone | 0 | 15 passed |
| `ERP_CONTRACT=1 vitest run` on the 22 files with an undo block, `server/test/isolation/{client-functions,platform-api,definer-temp-types}`, `connectors/uses` | 0 | 26 files, 1,538 passed |
| `vitest run packages/jobs/test tools/test/count.test.ts tools/test/vitest-projects.test.ts`, after the changes | 0 | 31 files passed, 1 skipped; 435 passed, 3 skipped (`main`'s) |
| `node tools/checks/migrations.mjs`; `node tools/checks/frozen.mjs` | 0; 0 | 276 files; 54 files match |
| `node autobuild/steps/tads-checks.mjs scope`, `attacks`, `contract`, `needs tadk tadh` | 0 | ok (182 attack cases, 51 run) |

All test runs with `--maxWorkers=2`, at most two at once. Own scripts (line multisets, enclosing lists, tree, baseline) ran from
the scratch folder, each under a minute.

Not run: the full `pnpm verify` and the browser suites (as ordered); `pnpm kpi:k1 --gate` (the maker's reading stands unchecked;
its lists were compared and three of its isolation files run); `packages/db/test/ads-platform-state.test.ts` and
`ads-routes.test.ts` (each opens fifty connections; ours, unchanged by the join); the other files of
`packages/server/test/advertising` and of `packages/db`.
