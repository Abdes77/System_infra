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

