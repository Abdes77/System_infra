# TAB3: merge of main (dcf8366bc, then 72a6fb265 and b069e2035)

For the independent review TAB3S14b, and for S14a where it names a file. Three merge commits on claude/final-build-tab3-e, 24 December 2026: dcf8366bc as 2d0fd57f7, 72a6fb265 as e32643db3, b069e2035 as 5121d3819. The sections up to "Repaired beside the conflicts" are the first; the other two have a section each. `main` brought TAB7 and all of TAB1 (S13, its closing, `staffTenantDb`), and much of other tracks. One line per file resolved by hand: what each side had, what stands now, which cases prove it. All other files were merged by git without a conflict; for each of them the result was compared with "the one side changed it, take that side", and nothing differed.

Conflicts were resolved against 936058acf, the last commit of TAB1 this branch had, not against git's joined base, whose own conflict marks made hundreds of false hunks. Each file was then compared with `main`: every line of `main` that is not in the result is named below or was replaced by a line of this branch on purpose.

## The guard and the tests with real visitors

- packages/server-admin/src/procedures/experiments.ts: ours had `report` and `forecast` and the forecast before a start; main has `opened` (`staffTenantDb`) and `lookInto` with the log row first. Main's two functions stand as they are, every procedure of ours goes through them; `getTenantDb` is no longer named. `lookInto` has no argument `access` yet: TAB3S10a. Cases: permissions.test.ts, figures-permissions.test.ts, logged.test.ts.
- packages/server-admin/src/experiments/staff-read.ts, packages/server/src/experiments/staff-read.ts: main changed two comments alone.
- packages/experiment-rules/test/guard.test.ts: ours had the property of TAB3S09b (the watched winner stands in), main awaits every property. Both stand, ours awaited. No product file of the package changed.
- packages/db/src/platform-api.ts: ours had split `platformApi` into `apiOver` with `platformApiIn(tx)`; main added functions, one of which (`handoff_staff_allowed`) takes a transaction of its own from the pool. `apiOver` now gets that as a second argument; `platformApi` runs it as main does, `platformApiIn` refuses it. Cases: "refuses the function that needs a transaction of its own, and its transaction goes on" (platform-api-in.test.ts, new); main's cases of the function.
- packages/server-admin/test/experiments/permissions.test.ts, faulty-record.ts, staff-tools.ts: ours had moved the failing record and the log reading into two shared files, main had extended both in place (a log row that cannot be written, `OPENED`, `MOVED`). The shared files carry main's additions; the numbers of rows follow the list `READS` (five here, three on main).
- packages/server-admin/test/experiments/figures-permissions.test.ts, figures-procedures.test.ts: no conflict, but red: each request now leaves its row before the record of the look. They expect both, and figures-permissions.test.ts also has a log row that cannot be written.
- packages/server-admin/test/tenant-access/logged.test.ts (main's guard, new here): `report` and `forecast` in its three tables, the line of close.ts as this branch writes it, fleet/alert-rules.ts among those that import the folder, the five files the handlers import and those they read with (none opens a tenant), and the steps `returns`, `due-units`, `verdicts`, `recheck` and `watch` among those no staff procedure may run.

## The deletion of a tenant

- packages/server-admin/src/procedures/delete.ts, src/lifecycle/delete.ts: main moved `deleteTenant` into the deletion operation; ours had added the last reading of paid invoices, `revenue_entries` without the company's id, and `experiment_touches`. procedures/delete.ts is main's; the three additions stand in lifecycle/delete.ts, after the tenant's own row as before, and `cancelTenantSubscriptions` takes the client it is handed. In the operation the reading runs in the last phase. Cases: both sides' in export-delete.test.ts and before-delete.test.ts; new there: "the deletion operation stores them too, before the rows that name the company go".

## Alerts and the fleet tick

- packages/server-admin/src/fleet/alert-rules.ts, locales/en.json, test/fleet/{alert-rules,text}.test.ts: ours had `experiment_figures_missing`, main `finder_canary_missing`: both, ours first. Both sides had changed the number of rules evaluated from five to six, which git took for one change: it is seven. packages/server-admin/test/lifecycle/alert-rules.test.ts: twelve instead of eleven with main's five.
- packages/server-admin/src/fleet/tick.ts: imports of both sides; the part `revenue` beside main's `LIFECYCLE_RULES`.

## Lists that both sides had grown (both sides stay)

- packages/db/src/contract.ts (types and codes), src/index.ts, src/schema/{platform,tenant}.ts, src/tenant-tables.ts, test/client-role.extras.json, test/tenant-rows.ts, test/platform/staff-roles.test.ts; packages/server/test/isolation-inputs/platform-api.ts, test/isolation/{client-functions.test,world}.ts; packages/server-admin/src/{audit,restore/outside}.ts, test/{gate/gate,overrides/no-record-data,export-delete/export-delete}.test.ts; packages/api-contract-admin/src/contract.ts and its test; .dependency-cruiser.cjs. Cases: the tests that hold these lists.
- packages/db/test/tenant-tables.test.ts: `keep` 43 here, 64 on main; 66, 64 without the change log's two, counted from the manifest.
- packages/db/test/contract/platform-api.test.ts (frozen): this branch's file; main had not changed it.
- Files where main holds everything of ours already and stands as it is: .env.example, packages/api-contract/test/contract.test.ts, packages/config/src/features.ts, packages/i18n/locales/{en,ar-XB}.json, packages/server/src/{binding/by-keys,notifications/kinds,testing}.ts, packages/server/test/billing/support.ts, pnpm-workspace.yaml, tools/accept/suites.json, docs/acceptance/suites.json, tools/kpi/k1.mjs and its test, tools/seed/platform.test.ts.

## Documents and generated files

- docs/{ARCHITECTURE,DECISIONS,HUMAN_TODO,KPI_LOG,RUNBOOK}.md, autobuild/FINDINGS.md: main's text with this branch's sections and lines; none of either side is lost (compared line by line). Lines of TAB2 that earlier merges had put into the section of TAB1 in DECISIONS.md stand in the section of TAB2 now. ARCHITECTURE.md and RUNBOOK.md say when the last reading of the invoices runs, and `tests_read` names `report` and `forecast`.
- docs/THREAT_MODEL.md: the row CF-8 of both sides joined word by word; a second, older copy of the row that the merge of TAB2 had left is gone.
- docs/contracts/tenancy.md (frozen): main's rows and this branch's row of `experiments_open` with `return_wanted`; merge line in docs/DECISIONS.md. tools/contract-frozen.json by `pnpm contract:record`.
- autobuild/kpi.json, docs/acceptance/experiments.json: main's readings; added are KTB2-results, KTB4-tick, KTB5, KTB6 and KTB10, which main does not have. So KTB3 and KTB4 are now those of TAB1's closing (1.0435 and 8.68 ms), not this branch's older ones.
- pnpm-lock.yaml: main's, then `pnpm install`.
- autobuild/{plan.json,state.json,SPEC.md,PLAN_REVIEW.md}: TAB3's, byte for byte in the merge commit; those in autobuild/archive/TAB1/ are main's. TAB1's steps and reports lie in that archive, TAB2's and TAB3's where they were. autobuild/tracks/: this branch had changed nothing there, so all of it is main's, `priority` too.

## Repaired beside the conflicts

- Order 118: four `fc.assert` of packages/experiment-rules/test/policy.test.ts were not awaited, so with fast-check 5 they could not fail. Awaited now, they hold. Every other use in the tree is awaited or returned by a helper whose callers await it; main's lint rule (`noFloatingPromises`) finds the rest. It also found an `ask()` left open on purpose in kept.test.ts, marked `void`.
- Pull requests 184 and 211 were not in dcf8366bc; they came with 72a6fb265 and b069e2035, below. K1's fingerprint already compares `revenue_entries` and `experiment_touches`, the two tables of this branch on the platform that name a tenant.
- Migrations: none of TAB1 (no 4306 to 4309) and nothing in main touches `experiments_open`, `experiments_guard` or a function 4323 made anew. 4329 is not needed and still free.
- packages/server-admin/test/playbooks/work.test.ts: main's list of the parts of the fleet tick, `revenue` added.

## The second merge: 72a6fb265 (the door to the advertising platforms, a stricter K1)

- docs/{DECISIONS,HUMAN_TODO,KPI_LOG}.md: both sides, ours last. docs/THREAT_MODEL.md: the row CF-8 names the functions of both, joined clause by clause.
- packages/server-admin/test/fleet/alert-rules.test.ts, test/lifecycle/alert-rules.test.ts: again both sides had changed the same number. Main's `ads_wrong_account` makes eight and thirteen rules.
- packages/server-admin/src/lifecycle/delete.ts, src/fleet/alert-rules.ts, packages/db/src/{contract,platform-api}.ts: merged by git, both sides' lines, read through.
- K1's fingerprint (packages/server/test/isolation/world.ts): of this branch `platform.revenue_entries`, `experiment_touches`, `experiment_index`, `experiment_switches` and `experiment_units` were in it. `platform.experiment_totals` is added by hand, with a planted row for each tenant: no column names a tenant, but `source` may be one. No exemption was written. Case: "TAB2 attack 3: with a tenant's id as source they reach no row of a tenant …" (experiment-figures.test.ts) now expects that exactly this table changes; before it expected nothing, because the fingerprint did not see the table.
- Migrations 4100 and 4101 of main applied to dev, test and split.

## The third merge: b069e2035 (one JSON encoding on every connection)

- docs/DECISIONS.md: both sides, ours last. Everything else merged without a conflict.
- packages/db/src/platform-api.ts: main's `types: JSON_TYPES` is in the one pool from which both `platformApi` and `authDb` take their connections, so `platformApiIn(tx)` has it too.
- tools/kpi/experiments.mjs: its three `postgres(` calls take `JSON_TYPES` from packages/db/src/json-types.ts. The check had exempted two of them (TAB1); this branch would have been the third. The exemption is taken out of tools/checks/json-types.mjs, so the check is stricter than on main. Node 22.24 loads the file as it is; the engines line of package.json allows 22.12, which would not without a flag. The children (experiments-child.ts, revenue-run.ts) open no connection of their own but through `@erp/db`. `--only KTB2 --fault early-ack` ran on the changed connections and found the fault.
- SQL: every JSON of this track and of TAB2 goes in as `$n::text::jsonb` with `JSON.stringify`, on both homes. That parameter is a text to the driver, so it was right before and is unchanged now; `columnsOf` (row.ts) is main's, a comment only.
- Which cases prove that stored lists, contents and details read back as documents. New: "every list, content and detail stands as a document, never as a text that holds one" (apply.test.ts: versions, stages, goals, event details, `before`, `after`, the list and its history on the platform) and "every content and detail of a tenant stands as a document, …" (tenant-apply.test.ts); both ask the database for `jsonb_typeof`. There before: "without a test staff alone, within the limits; …" and "a kind that watches itself ends as `returned`, …" (apply.test.ts, raw rows), the cases on events in store.test.ts and tenant-store.test.ts, and packages/db/test/json-encoding.test.ts for the connections.

## Left as it is, and why

- **`check:migrations` is red on 4326 and 4327** (both of TAB3S08a). Main's rule since order 199: `create index concurrently` needs `if not exists`. The files are applied on this machine, the brief of this merge says that no applied migration is edited, and the check's own list of exceptions says "Never add a file"; so none of the two was done. The cure is two words in each file, and new local databases (dev, test, split), because the migrator refuses a changed text. They were never on main or on a hosted database. In a copy of the migrations folder with the two words `node tools/checks/migrations.mjs <copy>` passes (210 files at dcf8366bc). T09E did the same with its 0931 (docs/DECISIONS.md, "T09E closing").
- packages/server/src/billing/revenue-window.ts (`stripeDigits`, TAB2) and main's new packages/server/src/adapters/stripe-decimals.ts both hold Stripe's decimals. For TAB2's closing: one of them.
- KTB4-tick stays missed (2,457 ms; TAB3-merge-TAB2.md): nothing here touches its cause, and it was not measured again.
- Screens. `main` now says that a screen is built with its feature (autobuild/CHAIN.md); the plan of this track says no screen and stays so. The track names two: *Limits and modes* (`experiments.kinds.*`, `experiments.limits.*`) and *One test* (`experiments.decide`, `undo`, `applies.list`, `start` with `confirm`), for autobuild/UI_DEFERRED.md by TAB3S16.

## Results

On the final tree (5121d3819) unless a line says otherwise. Machine: 4 processors.

| Command | Exit | Counts and time |
| --- | --- | --- |
| `node tools/verify.mjs --only typecheck` | 0 | 91.5 s (three phases side by side) |
| `node tools/verify.mjs --only lint` | 0 | 33.4 s |
| `node tools/verify.mjs --only check` | **1** | 109.4 s; `migrations` alone, on 4326 and 4327 (above); every other check passes |
| the test list of the brief, with server-admin's lifecycle, revenue, overrides, gate, coverage, playbooks and json-encoding, server's billing, tools/checks and tools/kpi | 0 | 488 files, 13,513 tests, 977 s, first run |
| `pnpm kpi:k1 --gate`, alone | 0 | 0 leaks, 3,895 cases, 132 of 132 tables, 306 of 306 procedures, 69 of 69 jobs; 361 s |
| `node tools/kpi/experiment-rules.mjs --only KTB6 --gate` | 0 | 0 of 100,000 broken, 22 s |
| `node tools/kpi/experiments.mjs --only KTB2 --fault early-ack` | 0 | found, 43 s; no reading recorded |
| `node autobuild/ab.mjs validate` | 0 | no error; the one warning about the last step is known |
| `pnpm test`, the whole suite, on the tree of the first merge | 1 | 96,740 passed, 63 skipped, 1 failed (work.test.ts, repaired as said above), 2,424 files, 3,734 s |

The run on 72a6fb265 was stopped by hand after 12 minutes, because it had to be made again on b069e2035; it had no failure until then. `pnpm verify` was not run as a whole: it would stop at `check`.

**Near their limit.** In the first run on dcf8366bc, with other work beside it, two cases passed their 5 s: "sends 1,100 index rows in one run, which then ends" (packages/server/test/experiments/tenant-tick.test.ts; two more cases of the file failed after it) and "archives the record table of the tenant's layout only: records_v2 for a split tenant" (export-delete.test.ts). Run again they passed with 4.1 s and 4.8 s, and in both later runs of the list and the whole suite. A busy machine can turn them red again. No limit was changed.

**Local databases.** The first run was also red in finder-catalogues.test.ts and finder-import-role.test.ts: the role `erp_finder_import` was made after the migrations here. `select platform.finder_import_grants()` as erp_migrator gives it its rights. On a new machine `pnpm db:setup` comes first (TAB3-common.md, "Commands").


# The fourth merge: 6e466b920, merged on 29 December 2026 as 3f97a95bc

After TAB2's closing (TAB3-merge-TAB2.md, last section), so its base is e4b56738c. It brings chain F's bundle 2 and about 100 merges after it. 28 files in conflict. All other files merged by git; those both sides had changed were read through.

## Resolved by hand

- packages/db/src/platform-api.ts: ours has `apiOver(send, alone)` under `platformApi` and `platformApiIn`, main a time limit for single calls (`limitMs`: `door_count`, `door_count_all`, `door_use`, `database_touch`, the assistant's mode). `Send` takes the limit; `platformApi` runs such a call through main's `withinLimit`, `platformApiIn` refuses it with a TypeError, because the transaction, and its connection, are the caller's. Cases: main's door-marks.test.ts and the tests of packages/db/test; ours in platform-api-in.test.ts.
- docs/contracts/tenancy.md, packages/db/test/contract/platform-api.test.ts (both frozen): the rows and names of both sides; `experiments_open()` once, with `return_wanted`. A merge line each in docs/DECISIONS.md. **Two merge lines of 24 December are change records now** (hashes 8e0b2ced and 06bbfb49): main names one parent of each in a merge line of its own, and a hash can be a parent once. Their texts did not change. They name `autobuild/reports/TAB3S14b.review.md` as their review, so `frozen.mjs --reviewed` is red until that report stands and names both paths; `pnpm check` is green.
- packages/server-admin/src/fleet/alert-rules.ts, test/fleet/alert-rules.test.ts, test/lifecycle/alert-rules.test.ts: imports and rules of both. 21 rules (main's 14 and our seven), 31 with the ten of the data lifecycle; `ads_wrong_account` last.
- packages/db/test/tenant-tables.test.ts: main's text and one table more: 73 `keep`, 68 in the second count.
- packages/db/src/{contract,tenant-tables}.ts, src/schema/{platform,tenant}.ts, test/client-role.extras.json, test/write-path/exports.test.ts, packages/api-contract-admin/src/contract.ts, packages/server-admin/src/restore/outside.ts, test/export-delete/export-delete.test.ts, packages/server/test/isolation-inputs/platform-api.ts, test/isolation/{client-functions.test,world}.ts, .dependency-cruiser.cjs: lists that both sides had grown; both stay. Cases: the tests that hold them, and K1.
- packages/server-admin/src/lifecycle/delete.ts: no conflict, but git had left the import of `storeRevenueBeforeDelete` twice (typecheck). Main's file with one change: `experiment_touches` in the loop, and its comment.
- packages/server/src/experiments/tenant-tick.ts: a comment. Our order of the steps, and main's paragraph on the billing stages, which says what is true since the repair below.
- packages/server/test/billing/revenue-webhook.test.ts: main's `passOn`, and the timer that TAB3S12 ends when the caller gives up. Case: the one itself.
- docs/ARCHITECTURE.md (four rows of one table), docs/THREAT_MODEL.md (row CF-8, word by word), docs/DECISIONS.md, docs/KPI_LOG.md, autobuild/kpi.json, tools/contract-frozen.json: as in the merge before.
- packages/server-admin/src/procedures/delete.ts, packages/records/test/rollup/store-answer.test.ts, tools/checks/layout.mjs: equal to main's.

## Repaired beside the conflicts

- **The hourly job's watch and an account that is not open** (22f932ed8, a commit of its own). Fault: since bundle 2 the job `experiments.tenant-tick` runs in every billing stage (`records`), and its step `watch` put winners into use, dropped versions and ended tests for a tenant that is `restricted` or `shut`. Main's own text in jobs/accounts.ts asks that such a step looks at the account itself; main has no other cure for it.
  - packages/server/src/experiments/tenant-watch.ts: `tenantPolicyNow` also reads `tenant_runtime` and `billing_stage` (2 s, as the others) and answers `off` when `accountOpen` says no; a tenant nobody knows is not open. Both callers go through it: the step, and `watchTenantTest`, so `tickTenantTest` too. `lookAtTenantTest` then answers no revision of a list, so the step confirms nothing, and after 3 hours the guard gives the old version.
  - packages/server/src/experiments/watch-input.ts: the `off` note takes a code, `account_not_open`, when no switch of staff caused it. The platform's home gives none; its notes are as they were. The rules (packages/experiment-rules) did not change.
  - What goes on: a wanted return, first as always; the recheck against the list; figures, index rows, the deletion after 30 days.
  - Known: staff may still `decide` in such a stage. The winner is in use then, unconfirmed after 3 hours, so tests give the old version until the account is open. For a tenant whose status is not active the runner skips the job altogether, and the platform's tick ends its tests, as before.
  - Cases, tenant-watch.test.ts, "the account is not open" (8): `restricted` and `shut` each with a winner, a worse version and an undecided test (nothing moved, nothing confirmed, one note each; paid again: all three moves); the 14 days stand still and go on, the confirmation stays as it was; the 30 days of a waiting winner; a wanted return by the job, by `watchTenantTest` and by `tickTenantTest`; those two put nothing into use; staff's own switch is noted as theirs, a closed and an unknown tenant; the deletion after 30 days. faulty-db.ts: `billing_stage` is unreadable with the other reads of an act, so the cases "it fails" and "it hangs" cover it.
- **Export columns** (in the merge commit): packages/server-admin/src/lifecycle/export-columns.ts names `experiment_applies` and `experiments.return_wanted`; `experiment_applies.staff_id` and `undone_staff_id` are written as the word for staff. Nothing is left out, so `EXPORT_RULE` stays 1. Case: export-secrets.test.ts, which compares the list with the catalog.
- packages/server-admin/test/experiments/walk.test.ts, "a position is written without a wait for the disk …": it read that a connection waits for the disk by default. Main's test servers run with `synchronous_commit = off` for everything (tools/db/throwaway.mjs), so the connection of the case sets it on first. What it proves is the same: off inside the note's transaction, on again after it.
- Migrations: main uses none of 4320 to 4329 and nothing in it makes a function of 4323 anew. 4380 is the next free number. No new migration was needed.
- Briefs TAB3S13 to S16, TAB3-common.md (two sentences), TAB3-session.md (points 1, 2 and 8) and `notes` of plan.json: today's facts, nothing of what is required.

## Results of 29 December 2026

On ad1ea38f2 unless a line says otherwise; what changed after it is documents and readings. Machine: 4 processors, 15 GB. PostgreSQL here is main's throw-away server: `fsync`, `full_page_writes` and `synchronous_commit` off, so no reading below holds a wait for the disk.

| Command | Exit | Counts and time |
| --- | --- | --- |
| `pnpm db:setup`, `pnpm db:migrate` for dev, test and split | 0 | 426 files for split |
| `pnpm typecheck`, `pnpm lint`, `pnpm check`, side by side | 0, 0, 0 | again on the final tree; 54 frozen files |
| `pnpm test packages/db packages/jobs packages/experiment-rules packages/experiments packages/api-contract-admin` | 0 | 256 files, 6,155 tests, 3 skipped |
| `pnpm test packages/server/test/{experiments,jobs,export,isolation,billing}` | 0 | 142 files, 6,021 tests |
| `pnpm test packages/server-admin/test/{experiments,fleet,lifecycle,tenant-access,export-delete,restore,revenue,trials,gate,overrides,playbooks}`, coverage.test.ts | 1 | 126 files, 2,390 tests, 1 red: the case of walk.test.ts repaired above; the file alone after the repair: exit 0, 19 tests |
| `pnpm test tools/kpi tools/checks` | 0 | 72 files, 2,106 tests |
| `pnpm test:split packages/server/test/experiments packages/db/test/experiment-policy-tables.test.ts` | 0 | 25 files, 890 tests |
| `pnpm kpi:k1 --gate`, alone | 0 | 0 leaks, 4,588 cases, 156 of 156 tables, 349 of 349 procedures, 77 of 77 jobs |
| `node tools/kpi/experiment-rules.mjs --only KTB6 --gate`, alone | 0 | 0 of 100,000 broken |
| `node tools/kpi/experiments.mjs --only KTB7 --gate`, alone | 0 | 0 of 1,000 histories broken, 295 kills inside a call, 390 s |
| `node tools/kpi/experiments.mjs --only KTB4 --part tick --gate`, alone | 0 | longest platform tick 1,870.13 ms (target 2,000), a tenant's tick p95 333.32 ms (target 1,000), one round 2.38 min (target 15) |
| `node autobuild/steps/tab3-checks.mjs needs TAB3S13`, `… tab2-files TAB3S13`, `node autobuild/ab.mjs validate` | 0 | no repair in a file of TAB2 |

**Near its limit.** The platform tick has 130 ms left of its 2,000; TAB2's closing read 1,748.97 and TAB3S09c 1,835.77 with the same sizes. The account rule is not in it: the platform's home does not ask it. In a tenant's tick, which does ask, the p95 is 333.32 ms (TAB3S09c: 321.51; TAB2's closing: 234.17).

**Red and expected.** `node tools/checks/frozen.mjs --reviewed`: the review report of TAB3S14b does not stand yet (above). **Not run**: the whole `pnpm verify`, which the gate of TAB3S13 makes, and the browser suites. Nothing red is main's.

# Merge of `main` 79c123d8e (30 December 2026), before TAB3S14a

Merge d296357086. It was tried twice before in a tree of its own (`main` 13d894911, then 18e051dd6), so the steps could go on meanwhile; the tried resolutions were taken over, because no conflicted test file had changed since on either side.

## The conflicts

- autobuild/FINDINGS.md, docs/DECISIONS.md, docs/KPI_LOG.md: the lines of both sides, this track's sections kept together.
- autobuild/kpi.json: `main`'s readings, with this track's for KTB3, KTB4-tick and KTB6 to KTB9, and for K1 the last one.
- tools/contract-frozen.json: made by `pnpm contract:record`.
- packages/db/test/tenant-tables.test.ts: counted from the merged manifest: 75 keep (70 in the second count), 158 tables.
- packages/server-admin/test/experiments/{figure-stories,permissions}.test.ts, packages/server/test/experiments/gates.test.ts, tools/kpi/test/experiments.test.ts: both sides' imports and `main`'s block for fresh modules.
- packages/server-admin/test/experiments/{store,whole-path}.test.ts: `main`'s block, then this track's stand-in gates; `passGatesForTests` stays out, since nothing names it any more.
- packages/server/test/billing/revenue-webhook.test.ts: both sides had made the same repair; `main`'s words.

## Changed beside the conflicts

- docs/DECISIONS.md: the merge line of tenancy.md of 29 December (b43a77e1) is a change record now, reviewed by TAB3S14b, because `main` names one of its parents in a merge line of its own. The merge line of this merge is ee336cf5 (24da8a91 of this track, 14235770 of `main`).
- packages/server-admin/test/experiments/{procedures,figures-procedures}.test.ts, packages/server-admin/test/revenue/before-delete.test.ts: `main` lets them share a worker, but the helpers this track gave them write `process.env`. They keep a copy and put it back, in `main`'s own form.

## What `main` changed under the guard

- No product file of packages/server/src/experiments, packages/server-admin/src/experiments, packages/experiment-rules or packages/experiments, and no function of the engine in a migration. In the tests of the engine: blocks for shared workers and imports only.
- Below it: packages/db/src/tenant-db.ts and registry.ts. As `client`, the first use of a database in a process asks the platform for its region and remembers the answer. With the platform away, `main` counts as eu and any other database is refused until it was once named. A cold process that has to answer while the platform is cut off meets this, so KTB 8 and KTB 9 are measured again after this merge.
- Its migrations (0646_limits_text, 3110 to 3114, tenant 4640) use none of 4320 to 4329 or 4380.

## Results of 30 December 2026

On the merge d296357086; what came after it is documents and readings. Same machine and the same throw-away PostgreSQL as on 29 December.

| Command | Exit | Counts and time |
| --- | --- | --- |
| `pnpm db:setup`, `pnpm db:migrate` for dev, test and split | 0 | 7, 7 and 8 files new |
| `pnpm typecheck`, `pnpm lint`, `pnpm check`, side by side | 0, 0, 0 | 54 frozen files |
| `pnpm test` over packages/db, experiment-rules, experiments, api-contract-admin, tools/test, tools/kpi, packages/server/test/{experiments,isolation,health,regions,export,billing}, packages/server-admin/test/{experiments,revenue,export-delete,fleet,lifecycle,tenant-access,restore} and coverage.test.ts, in one run | 0 | 576 files, 16,362 tests, 1,518 s |
| `pnpm test:split packages/server/test/experiments packages/db/test/experiment-policy-tables.test.ts` | 0 | 25 files, 890 tests |
| `pnpm kpi:k1 --gate`, alone | 0 | 0 leaks, 4,721 cases, 158 of 158 tables, 354 of 354 procedures, 79 of 79 jobs |
| `node tools/kpi/experiments.mjs --only KTB8,KTB9 --gate`, alone | 0 | KTB8 0.9767 of its target, KTB9 0 too late |
| `node tools/kpi/experiments.mjs --only KTB4 --part tick --gate`, alone | 0 | longest platform tick 1,720.37 ms (target 2,000) |

**Not run**: the whole `pnpm verify` on the merged code, which TAB3S14a makes, and the browser suites. `node tools/checks/frozen.mjs --reviewed` stays red until the review report of TAB3S14b stands.

# Merge of `main` 37dc321c4 (30 December 2026), before TAB3S14b

Merge 61f0c2518e: bundle 14 (c504fa1d67) and TADY (pull request 314).

- docs/DECISIONS.md, docs/KPI_LOG.md: both sides. autobuild/kpi.json: `main`'s K1, this track's KTB.
- packages/db/src/testing.ts, packages/db/test/hold-lock.test.ts, packages/server-admin/test/fleet/asleep.test.ts: `main`'s, which are the later form of the repairs this branch had taken.
- packages/server-admin/test/experiments/baseline.test.ts: this track's; the loop over `undo` belongs to stand-ins it no longer has.
- packages/db/src/schema/platform.ts, packages/db/src/tenant-tables.ts, packages/server/test/isolation/client-functions.test.ts: the tables and functions of both.
- packages/server-admin/src/fleet/alert-rules.ts and its two tests: TADY's two rules after this track's seven, `ads_wrong_account` last; 24 rules of the fleet, 35 with the data lifecycle.
- packages/db/test/tenant-tables.test.ts: 81 tables a restore keeps, 76 in the second count.
- The four run files of this track (plan.json, state.json, SPEC.md, PLAN_REVIEW.md) are as before; nothing of it lies in another track's archive.
