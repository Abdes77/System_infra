# Plan review of track TS6A

Round 1, 17 December 2026. Three read-only critics read autobuild/PLANNING.md, autobuild/SPEC.md,
docs/design/part-30.md, the plan and the briefs: completeness and architecture (on Opus at high in
place of Fable: owner rule of 9 December 2026, line in the TS6A section of autobuild/FABLE_OWED.md),
step design (Opus at high), model, effort and cost (Opus at high). The coordinator merged their
findings into the groups below (A time budget, B correctness and design, C checks and briefs);
the planner applied them to autobuild/plan.json, the briefs, autobuild/steps/ts6a-checks.mjs and
the "TS6A plan" lines of docs/DECISIONS.md, and `node autobuild/ab.mjs validate` reports 0 errors.
A second and last round followed (below).

## Rejected

- Raise `verify_timeout_s` above 1000. Rejected: owner rule of 17 December 2026 (1000 s, never
  raised). Verify time is kept down instead (A2, A3).

## A. Time budget

| Id | Finding | Outcome |
| --- | --- | --- |
| A1 (MUST) | `plan.models` must not list `fable`: `ab.mjs` escalates attempts 3 and 4, the third review try and a rescue retry to the top tier | Applied: models are haiku, sonnet, opus. This deviates from CHAIN.md step 3 ("the four tiers") on purpose: no Fable agent may run (owner, 9 December 2026); DECISIONS line |
| A2 (MUST) | Verify is at 680 to 900 s of 1000 | Applied: tools/db/global-setup.mjs migrates `multi` once per run (TS6AS05a; unprotected there), one scratch database per file (TS6AS02, 04a, 04b, 05, 06, 08), command tests in-process with at most one spawn per command, unreachable host `127.0.0.1:1` with `connect_timeout` 2 s, each builder reports its files' wall time, and the new probe `ts6a-checks.mjs testtime` fails when the track's new test files take more than 45 s together (raised to 90 s from a per-file estimate in round 2, R2-2) in the gates of TS6AS09, 11 and 12; TS6AS12 re-measures `test:split` and takes room for it by CHAIN's rule if needed |
| A3 | Drop gate checks verify already covers | Applied: no `pnpm check`, `check:migrations`, plain `pnpm test` or `test:contract` subsets in the gates (tools/contract-pending.json is empty, so verify runs the contract tests); kept migration runs, `test:split`, KPI commands, probes, greps, `frozen.mjs --reviewed`. The registry tests need no extra run in TS6AS06: verify runs every test |
| A4 | TS6AS09's split run narrowed | Applied: `pnpm test:split packages/db/test packages/server/test/isolation`, 900 s; the full split stays in TS6AS02 and TS6AS06 |
| A5 | K4 out of TS6AS01, into TS6AS06; kpi:k1 at 300 s | Applied: K4 in TS6AS05a and TS6AS06 (700 s) and the acceptance run; `kpis[K4].how` updated; every `kpi:k1 --gate` has 300 s |
| A6 | Builders and reviewers run the narrowest part; the gate runs the full command | Applied in the briefs of 02, 05a, 06, 09, 10, 11 (and 01, 04a, 04b, 05, 07, 08) |
| A7 | TS6AS12 order and limits; older generated rows | Applied: probes first, then the strict run (5,500 s; 6,500 s since round 2, R2-4), `--floor`, then K3 to K7 (2,000 s); no separate round-trips run (verify runs it); only new suites, `test:split` and lowered suites are measured. Chosen of the two options: main's reading is copied back into autobuild/kpi.json for a KPI that could not be measured, and TS6AS13 may change only the verdict cell of a generated row that tools/checks/report.mjs checks, with a DECISIONS line |
| A8 (MUST) | TS6AS12 has no review, so it must repair nothing | Applied: no product repairs; it protects packages, apps, e2e, tools/db, tools/kpi, tools/checks, the accept runner and its tests, configs and package.json; it may edit tools/accept/suites.json, docs/acceptance, autobuild/kpi.json, KPI_LOG and DECISIONS |

## B. Correctness and design

| Id | Finding | Outcome |
| --- | --- | --- |
| B1 (MUST) | A database registered only by credential is never migrated in TS6A | Applied: `db:databases add` inserts `accepts_new` false; `set --accepts-new true` and `--state active` refuse unless the database (reached as migrator) has its own id and no pending tenant migration (`readDatabaseIdentity`, exported by TS6AS05a); case in databases.test.ts; HOWTO line in TS6AS13; TS6AS08 depends on TS6AS05a |
| B2 (MUST) | TS6AS04's tests must not run tenant transactions on the shared platform with ad-hoc ids | Applied: scratch platform per file; pools and the 28P01 refetch proven by `openTenantPool` and a raw `select 1`; "Out of scope" fixed |
| B3 (MUST) | identity.test.ts only on scratch databases | Applied (TS6AS05a) |
| B4 (MUST) | Exports listed exactly | Applied: `@erp/db` exports `listDatabases`, `tenantDatabaseIds`, `UnknownDatabaseError` and types; `openTenantPool`, `databaseUrl` internal (tenancy §4.1); DECISIONS line |
| B5 | Split TS6AS04 | Applied: TS6AS04a (registry.ts, scrubbing, registry.test.ts; tenant-db.ts untouched, a gate check proves it) and TS6AS04b (pools, sizes, `openTenantPool` wiring, 28P01; environment ids never wait on the registry); depends_on repointed; FABLE_OWED lines for both |
| B6 | `URL_CREDENTIALS` of packages/server/src/adapters/scrub.ts also exists | Applied: one module in `@erp/db` holds the pattern and the error scrubbing; snapshot.ts, registry.ts and scrub.ts use it; reuse DECISIONS line updated |
| B7 | `tenantDatabaseIds` and ids with neither URL nor credential | Applied: left out with one `db.registry_skipped` line (ids and role only), never a throw; tested on a scratch platform and read-only on the test target |
| B8 | Inventory of pool callers | Applied in TS6AS04b: storage.ts and isolation-probe.ts to `openTenantPool`, tools/isolation/probe.mjs to `tenantDatabaseIds`, restore.ts `tenantAdminPool` and `poolProbe` to `openTenantPool`, snapshot.ts deferred to TS6E (DECISIONS line); TS6AS11 walks them; TS6AS09 runs `probeIsolation` on `b` |
| B9 | Placement locking | Applied: shared `for share` (rules 1 and 3), dedicated `for no key update` (rule 2); case that two inserts on `main` do not wait; the insert-versus-state race case kept |
| B10 | State guard bypass by repointing a tenant | Applied: trigger `platform.tenants_route_guard` (`BEFORE UPDATE OF database_id`) in 3002, `DATABASE_NOT_ACTIVE` and `DATABASE_IN_USE`; cases in placement.test.ts |
| B11 | `set_state` as an upsert | Applied, with an enter.test.ts case over a lazily created row |
| B12 | Cleanup of `multi` tenants and of `hosting.tenants` rows | Applied: `createMultiTenant` cleans up, `multiEnv()` deletes `multi` tenants older than an hour; TS6AS09's fixture acts on its own tenant and a scratch schema; tools/db/prune-test-tenants.mjs deletes `active` hosting rows of deleted test tenants (TS6AS05a) with a test; DECISIONS line that a hosting row keeps only ids |
| B13 | Client surfaces of `TENANT_MOVING` | Applied: chat `errorKey`, `startErrorKey` of OpenPageProvider.tsx (logic only, exported for its test; the gate's no-UI check allows that one file), `toDataError` callers where they pick a key; a DECISIONS line for any surface left out; TS6AS07 review now Opus at high |
| B14 | Staff API path | Applied: one exported mapping and `db.mismatch` function of `@erp/server`, used by packages/server-admin/src/app.ts; test through one staff procedure |
| B15 | Mismatch test method and the definer input of `hosting.enter` | Applied: TS6AS06 names the method (scratch platform and template-copy tenant database, own id `main`, routed under `x_<run>` through `tenantDbFor(id, role, env)`); TS6AS05's input uses `'main'`, and `DATABASE_MISMATCH` in `b` under split is accepted by the case (same outcome in baseline and shadows) |
| B16 | depends_on and a stale DECISIONS line | Applied: TS6AS08 depends on TS6AS02 (and 03, 04a, 04b, 05a), so TS6AS09 too; the KDB1 line names TS6AS05a |

## C. Checks and briefs

| Id | Finding | Outcome |
| --- | --- | --- |
| C1 | `cases` must count passed tests only | Applied: it reads the vitest JSON report (default .tmp/verify/vitest.json from the gate's verify, or a given report), counts titles `hosting: <n>.` with status `passed`, and fails on a hosting case line with `.skip`, `.todo`, `skipIf`, `runIf`, `fails`, `only`, `xit` |
| C2 | Probe base, `minPassed`, lines from main | Applied: the base is the merge base with main when it is newer than the plan commit's parent, so `docs` and `nosecret` ignore main's lines; `suites` allows `minPassed` to rise and fails only when it is lowered |
| C3 | Tell builders what nosecret accepts | Applied in 04a, 04b, 05a, 08, 09, 11: passwords and keys are built at run time; a committed URL may hold only the local passwords and the listed placeholders |
| C4 | Repair migration numbers | Applied: 3003 to 3009 in TS6AS09, 10, 11 |
| C5 | Efforts and reviews | Applied: TS6AS03 build at high (why updated); TS6AS09 integrate on Opus at high, reading only the review reports and the open items; TS6AS13 review Opus at medium; TS6AS08's reviewer plants a leak, sees no-leak.test.ts fail, and reverts |

## Round 2 (last round)

| Id | Finding | Outcome |
| --- | --- | --- |
| R2-1 (MUST) | The new acceptance suites must not name TS6AS12: `pnpm accept:run` marks a suite "not built" unless its step is done in state.json, so the strict run would always fail | Applied: `hosting` names TS6AS10 (its last cases), `registry` TS6AS09 (its last test); TS6AS12 item 1 says why; DECISIONS line |
| R2-2 (MUST) | Test-time budget | Applied: TS6AS10 builds hosting.test.ts on two light tenants (`seedTenant`, `signInAs`, `testApp()`), never `createWorld`, and its gate runs `testtime`; TS6AS08's no-leak.test.ts runs every command in-process (exported `main` with captured streams and `console`), at most one spawn in the file; `BUDGET_S` is 90 s from a per-file estimate (about 25 s of wall time with verify's lanes on 4 CPUs); DECISIONS line updated |
| R2-3 | Re-measure `kpi:k1` and `kpi:k4` too | Applied in TS6AS12 item 2: each timeout at least 1.5 times its measured wall time, room taken by CHAIN's rule, no cap raised, `minPassed` unchanged |
| R2-4 | Strict-run timeout | Applied: the gate's timeout is 6,500 s (the chosen option; the selected suites' limits sum to about 4,600 s plus the new suites) |
| R2-5 | `db:databases add` inserts `preparing` | Applied: `preparing` is an allowed state of design 3.1; `add` inserts `preparing` with `accepts_new` false, `set --state active` is the gated transition (own id, no pending migration), `--accepts-new true` stays gated too; case in databases.test.ts; DECISIONS line for the deviation from design 2.11 |
| R2-6 | Lock the KDB1 baseline in TS6AS05a | Applied: packages/db/src/tenant-db.ts is protected there |
| R2-7 | `base()` takes the oldest plan commit | Applied (`git log --reverse … --grep`, first line) |
| R2-8 | `testtime` counts hosting-refusal.test.ts | Applied |
| R2-9 | TS6AS09 depends on TS6AS07 | Applied |
| R2-10 | `nosecret` in the gates of TS6AS06 and TS6AS10; K4 timeout 700 s in TS6AS05a | Applied |
| R2-11 | FABLE_OWED wording of TS6AS05 | Applied: "migration 3001, `hosting.enter`/`set_state`, grants, §1.4" |

`node autobuild/ab.mjs validate`: 0 errors after round 2; the one warning is answered below.

## Validate warnings

- "the last step should be kind accept": the documents step (TS6AS13) follows the acceptance step
  (TS6AS12) on purpose. CHAIN.md step 3 orders the last steps as the acceptance run, then the
  refresh of the documents, and the documents need the readings of the acceptance run (the
  build-report rows of the new suites and the KPI readings). TS6AS13 changes no code, so nothing
  it does can change an acceptance reading; its gate runs `pnpm verify`, the docs probe and
  `tools/checks/report.mjs`.
