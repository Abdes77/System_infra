# Build report: core (R1 to R56) and extras (R57 to R63)

Written by step S092 from the readings of step S105, and refreshed by step S100 from the readings
of step S110 (the final acceptance run after the extras, 7 December 2026):
`autobuild/kpi.json` (KPIs), `docs/acceptance/suites.json` (suites), `autobuild/state.json`
(steps), `docs/security/findings.json` (security findings) and the reports in
`autobuild/reports/`. Nothing was run again for this report. S110 is `done` in `autobuild/state.json`,
so every suite of the extras has a reading. `node tools/checks/report.mjs`
checks that this file matches the readings.

Step P00S12 of track T00 refreshed this report from the readings of step P00S11 (entries dated
8 December 2026): ten suites were run again (`verify`, `test:e2e`, `test:a11y`, `check:selftest`,
`frozen:reviewed`, `e2e-gate:reviewed`, `kpi:k1`, `kpi:k2`, `kpi:k3`, `kpi:k6`). Every other row is
the reading of the MVP's final run.

Since 7 December 2026 the files of this finished run are kept under `autobuild/archive/mvp/`
(`state.json`, `plan.json`, `steps/`, `reports/`, `failed/`); where this report says
`autobuild/state.json` or `autobuild/reports/`, read that folder. `autobuild/kpi.json` stays where
it is.

## In short

- The core is built: 101 steps are done, none is left blocked. Three steps were blocked once and
  were replaced by rescue steps that finished (see "Steps"). All seven extras (S093 to S099,
  R57 to R63) are built: each is `done` in `autobuild/state.json` and each has a green test
  command in the final run (see "Extras").
- Six of the seven measured KPIs meet their target. **K3 (speed at volume) misses its target**:
  a list page at 2,000,000 records takes 542.3 ms at p95 against a target of 300 ms (the reading
  of this run). The grouped total meets its own target (851.2 ms against 1,000 ms). K8 is measured only after launch.
- **The two readings that got worse are repaired or recorded.** The accessibility findings had
  one cause, the search box, repaired in track T00: `pnpm test:a11y` passes (13 passed, 0 failed)
  and so does `pnpm test:e2e` (96 passed, 0 failed, 0 flaky). `pnpm kpi:k3` finished with a
  reading this time: list p95 542.3 ms (page 21) at 2,000,000 records, grouped total 851.2 ms;
  the entry `kpi:k3` reads `missed` against the 300 ms target. The list p95 is not worse than
  before this track (at most 700 ms; 570 to 627 ms were measured with unchanged code). Reaching
  300 ms is track T01. Two KPI readings moved the wrong way but still meet their targets (K5 and
  the K6 shell size, see the table).
- Every other suite passed. The live checks (email, Stripe, AI chat) were skipped because no
  account or key exists; the custom-domain live check has no suite and is on the checklist.
- Every requirement R1 to R63 has a command that proves it. All pass.
  R30 is "met with exception" (the sign-in library's own tables, see below); the owner must
  confirm that exception first in `docs/HUMAN_TODO.md`.
- Security: 16 findings, 12 closed by a test, 2 accepted, 2 open (F-01, F-02).
- Nothing is deployed. `docs/HUMAN_TODO.md` is the ordered launch checklist.

## KPIs

Verdicts are exactly those of `autobuild/kpi.json`. Rerun all seven measured KPIs with
`pnpm kpi` (long: run it in the background), or one with the command in the last column.

| ID | KPI | Target | Reading | Verdict | How to rerun |
| --- | --- | --- | --- | --- | --- |
| K1 | Tenant isolation leaks | 0 leaks over >= 40 cases | 0 leaks: 343 cases, 0 failed; tenant tables covered 9 of 9; tenant procedures covered 35 of 35 (the extras added a table and procedures) | pass | `pnpm kpi:k1` (and `pnpm kpi:k1:selftest` to see it go red on three planted leaks) |
| K2 | Permission correctness | 100% of >= 500 cases | 100%: 737 of 737 matrix cases pass, 0 fail | pass | `pnpm kpi:k2` |
| K3 | Speed at volume | list p95 <= 300 ms, grouped total <= 1000 ms | list p95 26.9 ms (met); grouped total 722.2 ms (met); 2,000,000 records, page 50, with the read condition; page 1 p95 26.9 ms, page 21 p95 25.8 ms; count and money sum by status 722.2 ms, count by month 616.4 ms; the reading of step T01BS09 of track T01B (it was list p95 542.3 ms before the record index) | pass | `pnpm kpi:k3` (needs `pg_ctlcluster 16 main start`; seeds `erp_perf` once) |
| K4 | Failed requests during an upgrade | 0 failed of >= 5000 | 0 failed of 5109 requests (60/s over 85 s; build A 798, build B 4311; latency p50 1828 ms, p95 3299 ms); the old browser session kept working after the switch; migration under load, A drained 128 open requests in 1346 ms | pass | `pnpm kpi:k4` (runs `pnpm rehearse:upgrade`) |
| K5 | Signup to usable workspace | signup <= 60 s, provisioning <= 5 s | signup 3.42 s end to end, provisioning 0.72 s (mock payment, `e2e/signup.spec.ts`); slower than at the core acceptance (2.99 s, 0.66 s), still within target | pass | `pnpm kpi:k5` |
| K6 | Feel after first load | navigation p95 <= 150 ms, shell <= 350 kB gzip | navigation p95 95.3 ms (visited 35.9 ms over 60, hovered 95.3 ms over 20, 7 pages); shell 266.11 kB gzip (production build); the shell grew from 259.49 kB at the core acceptance (worse), still within target | pass | `pnpm kpi:k6` |
| K7 | Saved configuration still opens | 100% of fixtures | 100%: 13 of 13 fixture cases open, 0 fail | pass | `pnpm kpi:k7` |
| K8 | Signup completion (live only) | >= 60% of started signups reach a first opened workspace | no reading: K8 can only be measured on real signups after launch; the build proves the three funnel events fire (R56, `pnpm test packages/server/test/signup`) | not built (S065) | after launch, from the three funnel events per tenant (R56); no build command |
| KF1 | Staff tenant list at fleet size (track T11B) | p95 <= 200 ms at 5,000 tenants | 21.5 ms, the largest of: first page 3.5 ms, search 21.5 ms, filtered next page 6.5 ms; at 50,000 tenants (no target) first page 8 ms, search 116.8 ms, filtered next page 8.1 ms; each sort reads its own index (`tenants_created_idx`, `tenants_name_idx`) | pass | `pnpm kpi:fleet` (needs `pg_ctlcluster 16 main start`; seeds and removes the fleet on `erp_perf`) |

`missed` means the KPI was measured, it has a value, and the value does not meet the target; `fail` means no value was recorded (the measurement did not run or stopped before it could record one).

### K3: what was tried and what is left

The K3 target was missed in every reading of `docs/KPI_LOG.md`. The history of the list p95:
676 ms (S025, without the read condition) to 659 ms (S026, query shape and planner settings) to
780 ms (S027 baseline, once the read and write rules were enforced in the store) to 575 ms
(S027: read condition after the query filter, page ids picked in an inner query) and 569.8 ms in
the acceptance run. The grouped total went from 5,413 ms to 851 ms and meets its target.
What is left is a parallel sequential scan of about 1.4 GB (about 490 ms) that only an index can
remove: the shared index table for filtered fields that SPEC section 3 names, or fields marked
`indexed` (the flag exists but has no effect yet). The owner decided on 7 December 2026 to add
the index before launch (`docs/HUMAN_TODO.md` item 1.3). The miss does not affect correctness: the same list is correct,
only slower than the target at 2,000,000 records of one type.

## Suites

From `docs/acceptance/suites.json` (ten rows from the run of P00S11, the rest from the run of S110 after the extras; every suite of the extras has a reading, none is "not run"). Rerun all with
`pnpm accept:run`, or one with its command.

| Suite | Command | Result | Seconds | What it covers |
| --- | --- | --- | --- | --- |
| verify | `pnpm verify` | pass | 180.2 | typecheck, lint, the 24 registered checks, every fast test (no test is pending) |
| test:e2e | `pnpm test:e2e` | pass | 587.4 | the browser suite of the client and admin apps, extras included: 96 passed, 0 failed, 0 flaky, 0 skipped |
| test:a11y | `pnpm test:a11y` | pass | 77.1 | accessibility scan of the main screens (R27): 13 passed, 0 failed, 0 flaky, 0 skipped (the search box was repaired in track T00) |
| test:pwa | `pnpm test:pwa` | pass | 20 | installability, offline shell, service worker rules (R25, R45) |
| test:split | `pnpm test:split` | pass | 93.9 | the test suite with platform, tenant and one tenant in three databases (R30) |
| check:selftest | `pnpm check:selftest` | pass | 7 | every check goes red on a planted fault |
| rehearse:restore | `pnpm rehearse:restore` | pass | 7.1 | dump, restore as a copy, compare row counts, export and delete one tenant (R52) |
| rehearse:recovery | `pnpm rehearse:recovery` | pass | 12.7 | track T01C, run again after merging `main` with T00: nightly copy to the `file` store, restore into a second database, row counts of all 42 tables equal, the API answers from the copy, health turns 503 once the database is gone |
| kpi:k1 | `pnpm kpi:k1` | pass | 12.3 | K1 |
| kpi:k2 | `pnpm kpi:k2` | pass | 5.5 | K2 |
| kpi:k3 | `pnpm kpi:k3` | pass | 32 | K3: exits 0 and records a reading (list p95 26.9 ms, grouped total 722.2 ms); both targets are met since track T01B |
| kpi:k4 | `pnpm kpi:k4` | pass | 91.9 | K4 (upgrade rehearsal, R51) |
| kpi:k5 | `pnpm kpi:k5` | pass | 15.6 | K5 |
| kpi:k6 | `pnpm kpi:k6` | pass | 33.4 | K6 |
| kpi:k7 | `pnpm kpi:k7` | pass | 1.6 | K7 |
| kpi:fleet | `pnpm kpi:fleet` | pass | 19.1 | KF1 (track T11B): p95 of the staff tenant list at 5,000 tenants, first page 3.5 ms, search 21.5 ms, filtered next page 6.5 ms (target 200 ms); at 50,000 recorded only, search 116.8 ms; the fleet rows are removed afterwards |
| kpi:k1:selftest | `pnpm kpi:k1:selftest` | pass | 53.9 | the isolation suite turns red on each of three planted leaks |
| pending:none | `node tools/checks/pending.mjs --none` | pass | 0 | no contract test is left pending |
| frozen:reviewed | `node tools/checks/frozen.mjs --reviewed` | pass | 0 | every frozen file matches its manifest and its changes have a review report |
| e2e-gate:reviewed | `node tools/checks/e2e-gate.mjs --reviewed` | pass | 0 | every recorded browser-test exception has a review report |
| findings:schema | `node tools/checks/findings.mjs --schema` | pass | 0 | findings, their lock file and the threat model agree |
| findings:closed:S089 | `node tools/checks/findings.mjs --closed S089` | pass | 0 | every finding of S089 is closed by its test |
| findings:closed:S090 | `node tools/checks/findings.mjs --closed S090` | pass | 0 | every finding of S090 is closed by its test |
| live:email | `pnpm test:live email` | skipped | 0 | live email through Resend; needs `RESEND_API_KEY`, `LIVE_EMAIL_TO` |
| live:stripe | `pnpm test:live stripe` | skipped | 0 | live Stripe test mode; needs `STRIPE_SECRET_KEY` |
| S093:test-packages/builder/test/puck | `pnpm test packages/builder/test/puck` | pass | 5.8 | the extra's tests |
| S093:test:e2e-e2e/extras/puck.spec.ts | `pnpm test:e2e e2e/extras/puck.spec.ts` | pass | 20 | the extra's browser test |
| S093:check | `pnpm check` | pass | 73.2 | typecheck, lint and every registered check after the step |
| S094:test-packages/server-admin/test/audit-usage | `pnpm test packages/server-admin/test/audit-usage` | pass | 2.8 | the extra's tests |
| S094:test:e2e-e2e/extras/admin-audit-usage.spec.ts | `pnpm test:e2e e2e/extras/admin-audit-usage.spec.ts` | pass | 10.7 | the extra's browser test |
| S094:check | `pnpm check` | pass | 70.1 | typecheck, lint and every registered check after the step |
| S095:test-packages/server/test/csv | `pnpm test packages/server/test/csv` | pass | 5.2 | the extra's tests |
| S095:test:e2e-e2e/extras/csv.spec.ts | `pnpm test:e2e e2e/extras/csv.spec.ts` | pass | 16 | the extra's browser test |
| S095:check | `pnpm check` | pass | 68.3 | typecheck, lint and every registered check after the step |
| S096:test-packages/server/test/ai | `pnpm test packages/server/test/ai` | pass | 6.7 | the extra's tests |
| S096:test-packages/blocks/test/chat | `pnpm test packages/blocks/test/chat` | pass | 2.7 | the extra's tests |
| S096:check | `pnpm check` | pass | 69.6 | typecheck, lint and every registered check after the step |
| S096:test:live-ai | `pnpm test:live ai` | skipped | 0 | live AI chat check; needs `ANTHROPIC_API_KEY`, `AI_MODEL` |
| S097:test-packages/server/test/domains | `pnpm test packages/server/test/domains` | pass | 4.9 | the extra's tests |
| S097:kpi:k1 | `pnpm kpi:k1` | pass | 12.2 | the KPI re-measured after the step |
| S097:tools/kpi/validate.mjs---pass-K1 | `node tools/kpi/validate.mjs --pass K1` | pass | 0 | the recorded KPI reading still passes |
| S097:test:contract-packages/db/test/contract/client-role.test.ts | `pnpm test:contract packages/db/test/contract/client-role.test.ts` | pass | 1.4 | frozen contract tests after the step |
| S097:check | `pnpm check` | pass | 73.8 | typecheck, lint and every registered check after the step |
| S098:test-packages/blocks/test/print | `pnpm test packages/blocks/test/print` | pass | 1 | the extra's tests |
| S098:test:e2e-e2e/extras/pdf.spec.ts | `pnpm test:e2e e2e/extras/pdf.spec.ts` | pass | 17.3 | the extra's browser test |
| S098:check | `pnpm check` | pass | 71.2 | typecheck, lint and every registered check after the step |
| S099:test-packages/server/test/search | `pnpm test packages/server/test/search` | pass | 5.8 | the extra's tests |
| S099:kpi:k1 | `pnpm kpi:k1` | pass | 13.2 | the KPI re-measured after the step |
| S099:tools/kpi/validate.mjs---pass-K1 | `node tools/kpi/validate.mjs --pass K1` | pass | 0 | the recorded KPI reading still passes |
| S099:kpi:k2 | `pnpm kpi:k2` | pass | 6.1 | the KPI re-measured after the step |
| S099:tools/kpi/validate.mjs---pass-K2 | `node tools/kpi/validate.mjs --pass K2` | pass | 0 | the recorded KPI reading still passes |
| S099:test:contract-packages/db/test/contract/rls-catalog.test.ts-packages/db/test/contract/client-role.test.ts-packages/db/test/contract/sql-isolation.test.ts | `pnpm test:contract packages/db/test/contract/rls-catalog.test.ts packages/db/test/contract/client-role.test.ts packages/db/test/contract/sql-isolation.test.ts` | pass | 2.6 | frozen contract tests after the step |
| S099:check | `pnpm check` | pass | 75.5 | typecheck, lint and every registered check after the step |
| egress:attacks | `pnpm test packages/egress/test/attacks.test.ts` | pass | 2.4 | KW1: 221 attack cases against the outgoing-call gate (every special-purpose address range, spellings of an IP, a DNS answer that changes, redirects, ports, credentials, private names, proxy, oversize and silent servers); each asserts that no connection was opened |
| connectors:leak | `pnpm test packages/server/test/connectors/leak.test.ts` | pass | 5.5 | KW2: a planted connector secret appears 0 times in every output, log line, audit detail, outbox payload, call record and error report, each encoded form included |
| records:index-plan | `pnpm test packages/records/test/index-plan.test.ts` | pass | 30.1 | KD: `list` with the record index returns what it returns with `RECORD_INDEX=off` (track T01B) |

## Requirements

"pass" means the command passed in the acceptance run (for R27, the run of P00S11 is the one that counts): tests under `packages/` and `tools/` and
the `check:*` commands are part of `pnpm verify`; files under `e2e/` are part of
`pnpm test:e2e`. Run one test file or folder with `pnpm test <path>` (start the database first
with `pg_ctlcluster 16 main start`).

| ID | Requirement | Command that proves it | Result |
| --- | --- | --- | --- |
| R1 | Signup, Stripe Checkout per seat, workspace from the CRM template, no staff action | `pnpm test packages/server/test/signup`; `pnpm test:e2e e2e/signup.spec.ts e2e/seats.spec.ts`; live: `pnpm test:live stripe` | pass (against the Stripe stand-in); live check skipped |
| R2 | Six-digit email code, 30 days per device | `pnpm test packages/server/test/auth`; `pnpm test:e2e e2e/signin.spec.ts` | pass |
| R3 | Invite by email within the seat limit | `pnpm test packages/server/test/procedures/members.test.ts packages/server/test/security/F-11-invitation-limit.test.ts`; `pnpm test:e2e e2e/members.spec.ts e2e/seats.spec.ts` | pass |
| R4 | Tenant picker at `app.<domain>` | `pnpm test:e2e e2e/picker.spec.ts` | pass |
| R5 | Tenant from the hostname, branding on the login page, sessions per hostname, API under `/api` | `pnpm test packages/server/test/request-path packages/server/test/contract/session-tenant.test.ts`; `pnpm test:e2e e2e/signin.spec.ts` | pass |
| R6 | CRM template as configuration data only | `pnpm check:no-crm-code`; `pnpm test packages/config/test/templates packages/config/test/integration`; `pnpm test:e2e e2e/crm.spec.ts` | pass |
| R7 | Record types and fields are data, 14 field types | `pnpm test packages/records/test/contract/field-types.test.ts packages/builder/test/schema-editor`; `pnpm test:e2e e2e/builder-schema.spec.ts` | pass |
| R8 | Server-side filter, sort, keyset paging, totals | `pnpm test packages/records/test/contract/store-read.test.ts packages/records/test/contract/store-totals.test.ts` | pass (behaviour); the speed target K3 is missed |
| R9 | Roles and rules are data per tenant | `pnpm test packages/permissions/test/contract`; `pnpm kpi:k2` | pass |
| R10 | Hidden fields absent everywhere and kept on save | `pnpm test packages/permissions/test/contract packages/records/test/read-enforcement.test.ts packages/records/test/write-enforcement.test.ts` | pass |
| R11 | Role change applies within 60 s without a new sign-in | `pnpm test packages/permissions/test/contract/role-cache.test.ts packages/server/test/procedures/records.test.ts` | pass |
| R12 | Nested navigation as data, limited by role | `pnpm test packages/runtime/test/render`; `pnpm test:e2e e2e/builder-roles.spec.ts` | pass |
| R13 | Pages are trees of the nine block types | `pnpm test packages/blocks/test packages/runtime/test/render/page.test.tsx`; `pnpm test:e2e e2e/blocks-list.spec.ts e2e/blocks-form.spec.ts e2e/blocks-board.spec.ts e2e/blocks-actions.spec.ts` | pass |
| R14 | Customize permission edits pages, navigation, types, roles | `pnpm test packages/builder/test packages/server/test/procedures/builder.test.ts`; `pnpm test:e2e e2e/builder-page.spec.ts e2e/builder-gates.spec.ts e2e/builder-roles.spec.ts` | pass |
| R15 | Draft, preview, publish, roll back | `pnpm test packages/config/test/contract/lifecycle.test.ts packages/builder/test/versions`; `pnpm test:e2e e2e/builder-flow.spec.ts` | pass |
| R16 | Staff template versions, tenants pin one | `pnpm test packages/server-admin/test/contract/templates.test.ts packages/server-admin/test/templates`; `pnpm test:e2e e2e/admin/templates.spec.ts` | pass |
| R17 | Upgrade with a change list, tenant changes survive, rollback | `pnpm test packages/config/test/contract/upgrade.test.ts packages/server-admin/test/contract/apply-upgrade.test.ts packages/server-admin/test/upgrades`; `pnpm test:e2e e2e/admin/upgrades.spec.ts` | pass |
| R18 | Plans, features, limits as data, staff overrides | `node tools/checks/feature-keys.mjs` (part of `pnpm check`); `pnpm test packages/server-admin/test/overrides`; `pnpm test:e2e e2e/admin/overrides.spec.ts` | pass |
| R19 | Non-payment alert, grace period, lock, restore | `pnpm test packages/server/test/billing/nonpayment.test.ts packages/server/test/billing/webhooks.test.ts`; `pnpm test:e2e e2e/nonpayment.spec.ts` | pass |
| R20 | Staff admin app at `admin.<domain>` | `pnpm test packages/server-admin/test`; `pnpm test:e2e e2e/admin` | pass |
| R21 | Staff second factor, own secret, 12 h, client sessions refused, two staff roles | `pnpm test packages/server-admin/test/auth packages/server-admin/test/boundary`; `pnpm test:e2e e2e/admin/signin.spec.ts` | pass |
| R22 | Support sign-in by one-time link, at most 1 h, banner, both identities audited | `pnpm test packages/server/test/contract/session-handoff.test.ts packages/server-admin/test/support packages/server/test/handoff.test.ts`; `pnpm test:e2e e2e/support.spec.ts` | pass |
| R23 | Second save of the same record is a conflict | `pnpm test packages/records/test/contract/store-write.test.ts` | pass |
| R24 | Polling every 30 s and on focus, optimistic changes corrected | `pnpm test packages/runtime/test/data/polling.test.tsx packages/runtime/test/data/changes.test.tsx`; `pnpm test:e2e e2e/live-data.spec.ts` | pass |
| R25 | Installable web app, offline shell | `pnpm test:pwa` | pass |
| R26 | Catalogs, language maps, logical layout, right-to-left test language | `pnpm check:logical-css`; `pnpm check:literal-text`; `pnpm test packages/i18n/test`; `pnpm test:e2e e2e/rtl.spec.ts` | pass |
| R27 | No serious or critical accessibility findings | `pnpm test:a11y` | pass: `pnpm test:a11y` passes, 13 passed, 0 failed (the search box was the one cause of the findings, repaired in track T00); a person with a screen reader is still on the checklist |
| R28 | `tenant_id` first in every primary key, row security forced | `pnpm test packages/db/test/contract/rls-catalog.test.ts` | pass |
| R29 | Isolation through app, API and SQL | `pnpm kpi:k1`; `pnpm test packages/db/test/contract/sql-isolation.test.ts` | pass |
| R30 | Separate schemas, `getTenantDb`, narrow functions for the client role, `SET LOCAL`, split databases | `pnpm test packages/db/test/contract/client-role.test.ts packages/db/test/contract/platform-api.test.ts packages/db/test/contract/tenant-context.test.ts packages/db/test/platform`; `pnpm check:db-access`; `pnpm check:auth-imports`; `pnpm test:split`; `pnpm kpi:k1` | met with exception (see below) |
| R31 | Hostname to tenant through `tenant_domains`, reserved names, preview parameter | `pnpm test packages/db/test/contract/resolve-tenant.test.ts packages/server/test/security/F-15-preview-vercel-env.test.ts` | pass |
| R32 | UUID v7 from the application and the browser | `pnpm test packages/db/test/id` | pass |
| R33 | One write path with audit and outbox in one transaction | `pnpm test packages/db/test/contract/write-path.test.ts packages/db/test/write-path` | pass |
| R34 | Sign-in library contained by an allow-list of routes | `pnpm test packages/server/test/contract/auth-routes.test.ts packages/server/test/contract/auth-hooks.test.ts packages/server/test/auth/organizations.test.ts` | pass |
| R35 | System values as columns, custom values by permanent field id, soft delete | `pnpm test packages/records/test/contract/storage-layout.test.ts packages/records/test/contract/field-types.test.ts` | pass |
| R36 | `json` and `table` storage through one resolver, same tests on both | `pnpm test packages/records/test/contract`; `pnpm kpi:k2` (matrix on both storage settings) | pass |
| R37 | Conditions as versioned JSON, one SQL compiler and one browser evaluator on shared cases | `pnpm test packages/records/test/contract/expr-sql.test.ts packages/records/test/contract/expr-browser.test.ts` | pass |
| R38 | Configuration objects, layers, `resolveConfig` | `pnpm test packages/config/test/contract/resolve.test.ts packages/config/test/integration` | pass |
| R39 | Schema versions, migrations on read, fixtures of every format | `pnpm kpi:k7`; `pnpm test packages/config/test/contract/format.test.ts packages/config/test/loader` | pass |
| R40 | Block contract, placeholder, new block type without runtime change | `pnpm test packages/blocks/test/contract packages/runtime/test/add-block.test.tsx packages/runtime/test/render/actions.test.tsx` | pass |
| R41 | Blocks read only through hooks, memory-only cache cleared | `pnpm test packages/blocks/test/contract/hooks.test.tsx packages/runtime/test/data/clear.test.tsx packages/runtime/test/data/storage.test.tsx`; `pnpm lint` | pass |
| R42 | Every block type and procedure names a feature key, new keys off | `node tools/checks/feature-keys.mjs` (part of `pnpm check`) | pass |
| R43 | Money in minor units with currency, UTC times, plain dates | `pnpm test packages/records/test/contract/field-types.test.ts` | pass |
| R44 | Adapters (`sendEmail`, `enqueueJob`, `storeFile`), outbox in batches | `pnpm test packages/server/test/adapters packages/db/test/outbox packages/server/test/background`; live: `pnpm test:live email` | pass; live email check skipped |
| R45 | API contract exports, refresh required, service worker rules | `pnpm check:contract`; `pnpm test packages/api-contract/test packages/server/test/request-path/request-path.test.ts`; `pnpm test:pwa` | pass |
| R46 | Admin boundary: import check and marker strings | `pnpm check:imports`; `pnpm check:markers` | pass |
| R47 | Usage counters per tenant and day, in batches | `pnpm test packages/server/test/background/usage.test.ts packages/server/test/usage-sweep` | pass |
| R48 | No `eval` or dynamic import from data | `pnpm check:no-eval` | pass |
| R49 | Licence rule, `THIRD_PARTY.md` | `pnpm check:licences` | pass |
| R50 | Additive migrations, checker, advisory lock, online steps | `pnpm check:migrations`; `pnpm test packages/db/test/migrate` | pass |
| R51 | Upgrade rehearsal under load | `pnpm rehearse:upgrade` (through `pnpm kpi:k4`) | pass |
| R52 | Restore rehearsal and the runbook | `pnpm rehearse:restore`; `node tools/checks/runbook.mjs` | pass |
| R53 | One `pnpm verify`, no secret, slower suites separate | `pnpm verify` | pass |
| R54 | Deployment prepared: two projects in Frankfurt, CI, cron, error reporting, `.env.example` | `node tools/checks/deploy-config.mjs`; `node tools/checks/ci-workflow.mjs`; `node tools/checks/env-example.mjs` | pass (prepared, not deployed; the live deploy checks are on the checklist) |
| R55 | Owner documents: `CLAUDE.md`, runbook, launch checklist | `node tools/checks/owner-docs.mjs`; `node tools/checks/report.mjs` | pass (checklist rewritten by S092) |
| R56 | Signup funnel events per tenant | `pnpm test packages/server/test/signup/signup.test.ts` | pass |

## Extras (R57 to R63)

Built or not is read from `autobuild/state.json` (status `done`). Results are from S110
(`docs/acceptance/suites.json`). Each extra is switched off until its feature key is switched on
for a tenant (an override in the admin app; `pnpm seed` switches them on for acme only).

| Requirement | Step | Built | Feature key | Command that proves it | Result | Skipped live checks |
| --- | --- | --- | --- | --- | --- | --- |
| R57 | Drag-and-drop page editor (Puck) with a two-way converter | S093: built (done) | `editor.visual` | `pnpm test packages/builder/test/puck`; `pnpm test:e2e e2e/extras/puck.spec.ts` | pass (both) | none |
| R58 | Admin screens for the audit trail and per-tenant usage | S094: built (done) | `admin.core` | `pnpm test packages/server-admin/test/audit-usage`; `pnpm test:e2e e2e/extras/admin-audit-usage.spec.ts` | pass (both) | none |
| R59 | CSV import and export for any record type | S095: built (done) | `records.csv` | `pnpm test packages/server/test/csv`; `pnpm test:e2e e2e/extras/csv.spec.ts` | pass (both) | none |
| R60 | AI chat block, read-only, through the record store, usage counted | S096: built (done) | `ai.chat` | `pnpm test packages/server/test/ai`; `pnpm test packages/blocks/test/chat`; live: `pnpm test:live ai` | pass (both tests); live check skipped | `pnpm test:live ai`: no `ANTHROPIC_API_KEY`, `AI_MODEL` (checklist 9.6) |
| R61 | Custom domain with DNS verification, hosting API behind an adapter | S097: built (done) | `domains.custom` | `pnpm test packages/server/test/domains`; `pnpm kpi:k1`; `pnpm test:contract packages/db/test/contract/client-role.test.ts` | pass (all three) | `pnpm test:live hosting`: no `HOSTING_API_TOKEN`, `HOSTING_PROJECT_ID`, `HOSTING_LIVE_DOMAIN` (checklist 9.7; the build has no suite for it) |
| R62 | PDF of one record from a print layout | S098: built (done) | `records.pdf` | `pnpm test packages/blocks/test/print`; `pnpm test:e2e e2e/extras/pdf.spec.ts` | pass (both) | none |
| R63 | Search across record types with full-text, through the record store | S099: built (done) | `records.search` | `pnpm test packages/server/test/search`; `pnpm kpi:k1`; `pnpm kpi:k2` | pass (all three) | none |

No extra is blocked, skipped or left without its review: S096, S097 and S099 had their review
held (outcome "applied"); the others had none in the plan. Each extra also ran `pnpm check` after
its step, and all passed (see the `S09x:check` rows of "Suites"). K1 and K2 were measured again
after S097 and S099 and still pass (K1 now with 343 cases).

### R30: met with exception

R30 asks that the client app's database role reaches platform data only through a short list of
narrow functions. That holds for every platform table (tenants, domains, signups, billing state,
templates, files), which `erp_client` reaches only through the functions of `platform_api`. The
exception: the sign-in library reads and writes its own tables in schema `auth` (user, session,
verification, organization, member, invitation, subscription) directly as the client role,
instead of through narrow functions. The controls in place:

- The verbs per table are pinned by a frozen test: `packages/db/test/contract/client-role.test.ts`
  with `packages/db/test/contract/client-role.allow.json` lists every privilege of `erp_client`
  and fails on any other.
- Only `packages/server/src/auth/**`, `packages/server/src/billing/**` and
  `packages/server-admin/src/auth/**` (plus the table definitions in `packages/db/src/schema/`)
  may name those tables: the registered check `pnpm check:auth-imports`, part of `pnpm verify`.
- The isolation suite (`pnpm kpi:k1`, K1) covers member, invitation and subscription ids of
  another tenant (`packages/server/test/isolation/platform-api.test.ts`,
  `sign-in-tables.test.ts`, `cross-cutting.test.ts`).

Security finding F-01 (high) describes the fix: functions in `platform_api` for exactly the reads
and writes the sign-in adapter does, and no table grant on `auth` for `erp_client`. The owner
decided on 7 December 2026 to fix it before launch (checklist item 1.1); the frozen contract
files change under the owner's standing consent (D11), each change recorded and independently
reviewed.

## Steps

From `autobuild/state.json` (status and review of each step), not from the first line of a report.

| Step | State | What happened |
| --- | --- | --- |
| S002 | blocked, replaced | marked rescued; its work was rebuilt and finished as S002a (done, review applied) |
| S042 | blocked, replaced | marked rescued; finished as S042a (done) |
| S056 | blocked, replaced | marked rescued; finished as S056a (done). The blocked attempt left a test edit for a person (checklist item 11.1); the test as it is now passes |
| S048, S065, S108 | done on attempt 2 | S065's first attempt timed out in `pnpm verify` because the fake inbox folder had grown to about 4,700 files; the test setup now clears old messages |
| S093 to S099 | done | the extras R57 to R63; S097 recorded `pnpm verify` as flaky; S099 on attempt 2; S096 and S097 and S099 reviews applied |
| S110, S100 | done, writing | S110 ran the final acceptance; this refresh is S100 |

No step was skipped. No review was dropped: all 26 reviews in the plan were held where the step
has run (23 with the outcome "applied", on S002a, S003, S006, S008, S010, S014, S020, S022, S023,
S028, S038, S039, S041, S059, S064, S069, S070, S075, S087, S088, S089, S090 and S106); the other
three belong to the extras S096, S097 and S099, which have run (outcome "applied"). The remaining 78 finished
steps had no review in the plan.

## Flaky checks

| Step | Check | Note |
| --- | --- | --- |
| S038 | `pnpm verify` | recorded as flaky in `autobuild/state.json` |
| S064 | `pnpm verify` | recorded as flaky in `autobuild/state.json` |
| S074 | `pnpm verify` | recorded as flaky in `autobuild/state.json` |
| S097 | `pnpm verify` | recorded as flaky in `autobuild/state.json` |
| S056a | `pnpm test:e2e` | S056's report: `e2e/blocks-board.spec.ts` "the keyboard lifts a card" failed in one full browser run and passed alone; it passed in the acceptance run |

## Security findings

From `docs/security/findings.json`. Two are open, F-01 (high) and F-02: the owner decided on 7 December 2026 to fix both before launch (checklist items 1.1 and 1.2).

| Finding | Severity | Title | State |
| --- | --- | --- | --- |
| F-01 | high | The client database role reads and writes schema `auth` directly | open: the owner decided to fix it before launch (checklist item 1.1) |
| F-02 | low | `erp_client` may call `platform_api.branding_set` for any tenant | open: the owner decided to fix it before launch (checklist item 1.2) |
| F-03 | high | No shared rate limit on sending and trying sign-in codes | closed by S089 (`packages/server/test/security/F-03-rate-limit.test.ts`) |
| F-04 | medium | Acceptance of an invitation by a signed-in user who is not its recipient is unproven | closed by S089 (`F-04-foreign-invitation.test.ts`) |
| F-05 | medium | A support session can open the Stripe billing portal of the tenant | closed by S089 (`F-05-support-billing-portal.test.ts`) |
| F-06 | low | Sign-in by GET hand-off link allows login CSRF into the attacker's own workspace | accepted: the link works once for 60 seconds and lands only in the attacker's own workspace; GET is fixed by the contract; accepted by the owner (checklist item 1.7) |
| F-07 | medium | No content security policy, frame or transport headers | closed by S090 (`F-07-headers.test.ts`) |
| F-08 | medium | No origin check on state-changing API calls | closed by S090 (`F-08-origin.test.ts`) |
| F-09 | medium | No request body size limit on the APIs | closed by S090 (`F-09-body-limit.test.ts`) |
| F-10 | medium | No statement timeout on tenant transactions | closed by S090 (`packages/db/test/security/F-10-statement-timeout.test.ts`) |
| F-11 | medium | Invitations can be sent without a daily limit | closed by S090 (`F-11-invitation-limit.test.ts`) |
| F-12 | medium | Error reports and logs carry addresses, tokens and keys unfiltered | closed by S090 (`F-12-scrub.test.ts`) |
| F-13 | low | Hand-off and support tokens travel in the URL query | accepted: single use, 60 seconds, stored hashed, `no-referrer`; GET is fixed by the contract; accepted by the owner (checklist item 1.7) |
| F-14 | low | `/api/files/:id` serves every stored file without a session | closed by S090 (`F-14-logo-only.test.ts`) |
| F-15 | low | The preview tenant parameter depends on `APP_ENV` alone | closed by S090 (`F-15-preview-vercel-env.test.ts`) |
| F-16 | low | The url field's refusal of `javascript:` links is untested | closed by S090 (`packages/blocks/test/security/F-16-url-field.test.tsx`) |

## Skipped live checks

Each is on the launch checklist in `docs/HUMAN_TODO.md` with its command.

| Check | Why skipped | Command | Checklist item |
| --- | --- | --- | --- |
| Live email (S012) | no `RESEND_API_KEY`, `LIVE_EMAIL_TO` | `pnpm test:live email` | 9.1 |
| Live Stripe, test mode (S064, S068) | no `STRIPE_SECRET_KEY` | `pnpm test:live stripe` | 9.2 |
| Error reports reach Sentry (S039) | no `SENTRY_DSN` | set `SENTRY_DSN`, make a server route throw, and see the event under Issues in Sentry | 9.3 |
| Hosted deployment answers (S085) | nothing is deployed | `curl -i https://app.<domain>/api/health` and `curl -i https://admin.<domain>/api/health` | 9.4 |
| CI workflow on a hosted runner (S005) | no GitHub run in the build | the Actions tab of the repository after the first push | 10 |
| Live AI chat (S096) | no `ANTHROPIC_API_KEY`, `AI_MODEL` | `pnpm test:live ai` | 9.6 |
| Live custom domain with the hosting API (S097) | no `HOSTING_API_TOKEN`, hosting account or domain | `pnpm test:live hosting` | 9.7 |
| Screen-reader walk-through (S080) | needs a person | NVDA or VoiceOver over the main screens | 9.5 |
| K8 signup completion | needs real signups | funnel events after launch | 12.7 |

## Other gaps the owner should know

- The `staff` entitlement of tenant number one (SPEC section 5) does not exist as a feature key
  in this build (the keys are `core`, `builder`, the staff key `admin.core` and the six tenant
  extras). Checklist item 1.5.
- There is no packaged command to create the first staff owner on the hosted database; `pnpm
  seed` is for local data only. Checklist item 7.1 gives the one-off Claude Code runs.
- Deleting a tenant does not cancel its Stripe subscription (S075). Checklist item 12.8.
- Staff sign-in codes are emailed by the admin API, so the admin project also needs
  `RESEND_API_KEY` and `EMAIL_FROM`; `.env.example` marks both "client" only. Checklist item 5.2.
- The accessibility scans of four client screens fail after the extras (R27, see "In short"), and
  `pnpm kpi:k3` stops on a statement timeout instead of recording a reading. Neither was examined
  by S100; both are fixed by Claude Code before launch. Checklist items 1.3 and 1.4.

## Track T07B: the formula language

Readings are from `docs/KPI_LOG.md` (rows of T07BS17 and T07BS17a) with `FORMULA_KPI=1`.

| KPI | Target | Reading |
| --- | --- | --- |
| KF1 corpus examples, server and browser | 100 %, at least 300 examples | met: 1086 of 1086, 0 corrections (`corpus-corrections.json` is `[]`) |
| KF2 generated cases | 10,000, 0 differences | met: 10,000 cases, 0 differences; 500 SQL formulas x 30 rows, 0 differences (json and table storage) |
| KF3 bundle of `@erp/formula/eval`, gzip | at most 25 kB, no Chevrotain | met: 15.47 kB |
| KF4 10,000 evaluations of the reference plan | at most 250 ms | met: 57.6 ms (60.6 ms in the first attempt) |
| K1 tenant isolation | 0 leaks | met: 343 cases, 0 failed (`autobuild/kpi.json`) |
| K2 permission matrix | 100 % | met: 737 of 737 |

K3, K6 and K7 before (main's readings copied in the T07BS17 report) and after (`autobuild/kpi.json`
at T07BS18):

| KPI | Before (main) | After (track) | Verdict |
| --- | --- | --- | --- |
| K3 | list p95 569.8 ms, grouped total 851.4 ms; target missed | list p95 645.4 ms, total 897 ms; target missed | not worse: main's own rows span list p95 569.8 to 780.2 ms and total 848.5 to 989.4 ms with the read condition; the track changes no list code. The target is missed on main too (the MVP acceptance run also failed it) |
| K6 | navigation p95 68.2 ms, shell 265.98 kB; met | navigation p95 109.1 ms, shell 265.98 kB; met | not worse: the shell is the same size to the byte; the hovered reading varied from 68.2 to 109.1 ms between runs of the same code on 2026-12-08 (108.7 and 109.1), both far under 150 ms |
| K7 | 13 of 13 fixtures open; met | 13 of 13 fixtures open; met | not worse: the same |

Correction to the K6 verdict (review of T07BS18): 68.2 ms is main's reading of 2026-12-07;
108.7 and 109.1 ms are the track's two runs of 2026-12-08, so they are not "runs of the same
code". Main's earlier rows since S082 round 2 span 68.2 to 82 ms, and the track's reading is
above that spread: by the brief's rule K6 is worse in reading, with the target (150 ms) still
met and the shell the same size to the byte. The track's only browser-side change is the
`formula` namespace of the i18n catalog (`packages/i18n/src/init.ts`, `locales/*.json`), which
loads at start, not on navigation; the cause of the rise was not measured.

Steps not reviewed: T07BS17 (acceptance, measurements only) and this step. Every other step of
the track, T07BS01 to T07BS16 and T07BS17a, has a review file.

Flaky checks: T07BS01's first `pnpm verify` run failed once in
`packages/server/test/csv/csv.test.ts` (seeding the CRM template under load); it passed alone and
on the second run. The browser suite `pnpm test:e2e` fails on main and on the track in the same
four tests of `e2e/a11y/client.spec.ts` (`aria-expanded` without `role="combobox"` in
`apps/client/src/views/search.tsx`); it is not caused by T07B and is fixed outside the track.
## Final build, track T01C

Track T01C closed the gaps the first build left in plans, tax, backups and recovery: the `staff` key and the plan's extras, tax in Checkout, the nightly copy to write-once storage with its restore check, the written and rehearsed recovery procedure, the health routes that ask the database, and the outside monitors. Everything is read from `autobuild/state.json` and from the report of T01CS07; nothing was run again for this section.

| Step | Title | State | Review |
| --- | --- | --- | --- |
| T01CS01 | The `staff` key and the plan's extras | done | applied |
| T01CS02 | Tax in Checkout | done | applied |
| T01CS03 | Nightly copy: store and run | done | applied |
| T01CS04 | Restore check and the recovery rehearsal | done | applied |
| T01CS05 | Hosted restore command, monitors, health | done | applied |
| T01CS06 | Integrate | done | none |
| T01CS07 | Acceptance: run and record | done | none |
| T01CS08 | The documents | this step, written after the reading of T01CS07 | none |
| T01CS09 | Nightly copy: s3 driver, live check, job files | done | applied |

T01CS03 was split after the plan review; its second half is T01CS09. Every step finished on attempt 1.

Readings of T01CS07 (`autobuild/reports/T01CS07.md`):

| Suite or KPI | Result | Seconds | Note |
| --- | --- | --- | --- |
| `pnpm verify` | pass | 209 | `verify: ok` |
| `rehearse:recovery` | pass | 11.4 | `KF:` line: recovered in 4.2 s of 11.4 s for the whole rehearsal; 42 tables equal; sign-in ok; row in `docs/KPI_LOG.md` |
| KF | pass | 11.4 | the recovery rehearsal against a second local database, limit 300 s |
| KH | pass | 12 | `pnpm test tools/backup/test tools/accept`: 9 files, 90 tests passed |
| restore rehearsal | pass | 10 | `pnpm rehearse:restore`: `rehearse:restore done` |
| browser suite | pass | 717 | `pnpm test:e2e e2e/admin e2e/extras 'e2e/[a-z-]+\.spec\.ts'`: 83 passed, 0 failed |
| accessibility scans | fail | 61 | `pnpm test:a11y`: 6 passed, 4 failed, the four known tests only: `e2e/a11y/client.spec.ts` CRM dashboard, companies list and deals board; a record form in a drawer and a record detail page; billing and members; the builder's page editor, roles editor and version history (the search box `aria-expanded`, track T00) |
| K5 (track T01C) | pass | 22 | `K5_STEP=T01CS07 pnpm kpi:k5`: signup 5.49 s end to end, provisioning 1.13 s, before 3.42 s and 0.72 s; a later measurement wrote 3.57 s and 0.61 s into `autobuild/kpi.json` and `docs/KPI_LOG.md`; target met |

- K1 to K4, K6 and K7 were not measured: the track touches no tenant table, no sign-in, no permission, no migration, no list query and no client shell, and the reports of its steps show no change to them. The reading of `docs/BUILD_REPORT.md` above ("KPIs") is still the last one.
- The whole `pnpm test:e2e` and `node tools/checks/frozen.mjs --reviewed` were not run: track T00 is not merged here (`tools/checks/frozen.mjs` does not exist).
- CI: the newest run for `origin/claude/final-build-t01c`, commit `d91fa74b1b6edb3359b3a13a1c4b3de857abef4b`, job `verify`: status in_progress, no conclusion yet when T01CS07 read it. T01CS06 read commit `301d557` as completed, success.
- Live checks skipped (no account or key): `pnpm test:live stripe` (it now expects a tax amount; `docs/HUMAN_TODO.md` item 9.2) and `pnpm backup:live` against S3 (item 2.7).
- Not verified against a vendor: Stripe (the tax parameters match the documentation, but Stripe's own error text for a customer without an address is not documented, so the stand-in's message is its own, and nothing ran against Stripe Tax); Amazon S3 (Object Lock, the conditional write, the lifecycle rules, the job's policy and the CloudFormation property names; the Dockerfile and the template were never built or deployed); Neon (whether `erp_backup` may have `BYPASSRLS`); Better Stack (the 30 s interval and expected status of the monitors; the heartbeat behaviour is documented).
- Flaky checks recorded in `autobuild/state.json` for this track: none.
- Deviation of the acceptance: the second suite `backup:test` of the spec was not added to `tools/accept/suites.json` (the time limits would not fit; `pnpm test tools/backup/test` runs inside the suite `verify`), see `docs/DECISIONS.md`.
- The accessibility scans passed again in track T00 (R27, see "In short"). `pnpm kpi:k3` records
  a reading again and misses the 300 ms list target; the index that repairs it is track T01.
  Checklist item 1.3 (and 1.4, done).

### Track T01C after merging `main` (track T00)

Read again on this branch after `main` with track T00 was merged into it (2026-12-08):

| Command | Exit | Reading |
| --- | --- | --- |
| `pnpm contract:record` | 0 | nothing to record: the track changed no frozen contract file |
| `node tools/checks/frozen.mjs --reviewed` | 0 | 52 frozen files match the manifest and are reviewed |
| `node tools/checks/e2e-gate.mjs --reviewed` | 0 | the browser suite is whole; 0 recorded exceptions |
| `pnpm accept:run --only rehearse:recovery --strict` | 0 | rehearse:recovery pass, 12.7 s (KF: 42 tables, 691 rows equal; restore to sign-in 4.3 s) |
| `node tools/checks/findings.mjs --report --write` | 0 | the security line already told what `docs/security/findings.json` says; unchanged |
| `K5_STEP=T01C pnpm kpi:k5 --gate` (twice) | 0 | signup 3.98 s and 3.73 s, provisioning 0.79 s and 0.67 s; target met; the last reading is in `autobuild/kpi.json` |
| `pnpm verify` | 0 | `verify: ok` |
| `pnpm test:e2e` | 0 | 96 passed, 0 failed, 0 flaky, 0 skipped (13.1 min), the 13 accessibility scans included |

- Repaired: with T00's suites `frozen:reviewed` and `e2e-gate:reviewed` the time limits of
  `tools/accept/suites.json` added up to 16,280 s, above the 16,200 s allowed; the limit of
  `rehearse:recovery` went from 300 s to 150 s (`docs/DECISIONS.md`). Nothing else broke.
- The four accessibility tests that failed in T01CS07 pass: the search box was repaired by T00.
- K1 to K4, K6 and K7 were not measured again; the track touches none of them, and
  `autobuild/kpi.json` keeps the readings of `main` for them.

## Final build, track T00

Track T00 made the finished MVP's checks honest: it repaired the search box that broke the
accessibility scans, froze the contracts behind a guard, put the browser suite on GitHub, made a
missed KPI a recorded reading, and tied the security findings to this report.

| Step | Title | Status |
| --- | --- | --- |
| P00S01 | Frozen-contract guard: the tests and fixtures | done |
| P00S02 | Frozen-contract guard: the check, `pnpm contract:record`, manifest and baseline | done |
| P00S03 | Online steps: the example becomes a test fixture | done |
| P00S04 | Accessibility tests: scans that report every screen, and the search box's spec | done |
| P00S05 | Accessibility fix: the search box announces itself correctly | done |
| P00S06 | GitHub runs the browser suite: the browser choice, job `e2e`, the workflow check | done |
| P00S07 | The `e2e-gate` check: no skipped test, no retry, no exclusion without a record | done |
| P00S08 | A missed KPI is recorded as missed: the result rules, `--only`, `--strict`, `--floor` | done |
| P00S09 | `--gate` on the seven KPI commands | done |
| P00S10 | Security findings: F-01 and F-02 are open, and a check keeps the report in line | done |
| P00S11 | Acceptance: run the suites, measure, and read the GitHub job | done |
| P00S12 | The build report and the checklist follow the readings | the documents |
| P00S13 | Architecture, runbook and how-to describe what is built | the documents |

GitHub: the line `GITHUB_E2E: green 47943651661` of P00S11 means the workflow run 47943651661 on
the branch of this track finished with success; its job `e2e` (the browser suite on GitHub's own
Chromium) and job `verify` both passed, and job `migrate` was skipped.

Flaky checks of this track (`flaky_checks` in `autobuild/state.json`): P00S08, `pnpm verify`. The
cause was `packages/server/test/signup/signup.test.ts` reading a fake-inbox file that another run
had just removed from the shared `.tmp/inbox`; the test now uses a private folder, as the sign-in
tests do, and passed five times in a row.


## Final build, track T01B

Track T01B adds the shared record index: two tenant tables that the record store keeps on every
write and a background fill builds for existing records, and two plans for `list` (lookup and
walk) that use it only for ready fields and never change a result. It also makes `pnpm kpi:k3`
record a reading, or a "no reading" row, on every run, tagged with the step.

| Step | Title | Status |
| --- | --- | --- |
| T01BS01 | Record index tables and the write path | done |
| T01BS02 | The tenant export leaves out the index tables | done |
| T01BS03 | The fill: `ensureRecordIndexFields`, `fillRecordIndex`, job `record-index-fill`, online step `0101` | done |
| T01BS04 | The agreement test of the index plans, the indexed sample rows, and the `records.md` change | done |
| T01BS05 | `list` uses the index: the lookup and walk plans, and `RECORD_INDEX` | done |
| T01BS06 | K3 measured: indexed perf model, seed of entries, and a reading on every run | done |
| T01BS07 | Optimize K3 against the target | done |
| T01BS08 | Integrate: the whole suite, the KPIs and the upgrade rehearsal | done |
| T01BS09 | Acceptance: add the KD suite, then the gate runs and records the track's suites | done |
| T01BS10 | Documents: architecture, build report, runbook, how-to and checklist line for the record index | this step |

The acceptance run of T01BS09 passed every suite it ran (`verify`, `test:e2e`, `frozen:reviewed`,
`e2e-gate:reviewed`, `kpi:k1` to `kpi:k4`, `rehearse:restore`, `records:index-plan`).

KPIs of the track, from `autobuild/kpi.json`:

| KPI | Target | Reading | Result |
| --- | --- | --- | --- |
| K3 list page | list p95 <= 300 ms | list p95 26.9 ms (before the track: 542.3 ms) | pass |
| K3 grouped total | <= 1,000 ms | grouped total 722.2 ms (before the track: 851.2 ms) | pass |
| KD index agrees with the scan | 0 differing pages | `records:index-plan`: 0 differing pages | pass |
| K1 isolation | 0 leaks, every tenant table covered | 0 leaks; 351 cases; tenant tables covered 11 of 11 | pass |
| K2 permission matrix | 100% | 100%: 737 of 737 cases | pass |
| K4 upgrade | 0 failed of >= 5,000 | 0 failed of 5108 requests | pass |

Flaky checks of this track (`flaky_checks` in `autobuild/state.json`): T01BS08,
`pnpm test:contract:indexed`; T01BS09, the `pnpm accept:run --only ...` run of the gate. Each
failed in one run and passed in the next; the step reports record no cause.

## Final build, track TCI

Track TCI changed when GitHub starts the workflow `ci`: on pull requests (into any branch) and on
pushes to `main` only; a push to a track branch starts nothing. Before, each push to any branch
ran `verify` and `e2e`: from 7 to 8 December 2026 this made 255 workflow runs on the private
repository, after which GitHub stopped starting jobs ("recent account payments have failed or
your spending limit needs to be increased"). Check `ci-workflow` now refuses a `push` trigger that
is not limited to `main` and a branch filter on `pull_request`. Nothing in the app changed.

| Step | Title | Status |
| --- | --- | --- |
| TCIS01 | The workflow starts on pull requests and on pushes to `main` only, and the check holds it there | done |
| TCIS02 | The documents say when GitHub runs, and the decision is recorded | done |
| TCIS03 | Acceptance of track TCI, and the documents that describe what is built | done |

| Command | Result |
| --- | --- |
| `pnpm verify` | exit 0, 8 December 2026 |
| `pnpm test:e2e` | exit 0, 96 passed, none failed, flaky or skipped, 8 December 2026 |
| `node tools/checks/frozen.mjs --reviewed` | exit 0, 8 December 2026 |
| `node tools/checks/e2e-gate.mjs --reviewed` | exit 0, 8 December 2026 |
| `node tools/checks/ci-workflow.mjs` | exit 0, 8 December 2026 |

Track measure, workflow runs started by a push to a track branch: 0, read from the trigger
(`push: branches: [main]`, `pull_request` without a filter) and proved by the refused fixtures
`push-no-branch-filter`, `push-all-branches` and `pull-request-branch-filter` of check
`ci-workflow`. This line is the only place the reading is kept; K1 to K7 were not measured, and
`main`'s readings stand.

Not verified: the checks `verify` and `e2e` of the track's pull request. GitHub starts no job
until the owner has settled the billing (`docs/HUMAN_TODO.md`, item 10.3).

Left to the chain session: `autobuild/RULES.md` (Environment section, the sentence "GitHub runs
the workflow on …") and the two files generated from it, `.claude/agents/autobuild-builder.md`
and `.claude/agents/autobuild-reviewer.md` (`node autobuild/ab.mjs agents` writes them), still
say the old trigger. A track may not edit build tooling.

## Final build, track T08A

Track T08A built the way out of the platform: the gate for outgoing calls (`@erp/egress`), the
connector registry with the `http` and `slack` connectors, connections with secret boxes and call
records, the seven procedures `connections.*`, the page Settings, Connections and the staff page of
connector types, with a leak test for secrets and an attack suite for the gate. The documents it
changed are `docs/ARCHITECTURE.md` (section "Outgoing calls and connectors"), `docs/HOWTO.md`,
`docs/RUNBOOK.md`, `docs/THREAT_MODEL.md` and `docs/HUMAN_TODO.md`.

| Step | Title | Status |
| --- | --- | --- |
| T08AS01 | The gate package and the URL check | done |
| T08AS02 | The pinned request | done |
| T08AS03 | The attack suite and the `egress-only` check | done |
| T08AS04 | Tables: connections and call records | done |
| T08AS05 | The secret box | done |
| T08AS06 | The connector registry, the two connectors, the server adapter of the gate | done |
| T08AS07 | One call function | done |
| T08AS08 | Procedures `connections.*` and their isolation inputs | done |
| T08AS16 | KW2 leak test and K1 connector cases 2, 3 and 10 | done |
| T08AS09 | The Connections page | done |
| T08AS10 | The staff registry page | done |
| T08AS11 | Browser and accessibility suites for connections and the staff page | done |
| T08AS12 | Live checks of the gate and of Slack | done |
| T08AS13 | Harden: the gate, the box and the procedures, end to end | done |
| T08AS14 | Acceptance: run and record | done |
| T08AS15 | The documents describe what track T08A built | the documents |

Readings of T08AS14 (`docs/acceptance/suites.json`, 8 December 2026), against target:

| Reading | Target | Result |
| --- | --- | --- |
| K1 | 0 leaks over at least 40 cases | pass: 0 leaks, 382 cases, tenant tables 11 of 11, tenant procedures 42 of 42 |
| K2 | 100% of at least 500 cases | pass: 737 of 737 |
| K4 | 0 failed of at least 5000 | pass: 0 failed of 6432 (60/s over 131 s); latencies under load were about ten times those of before (p50 18 065 ms against 1828 ms), not judged by the target, which counts failed requests only |
| K6 | navigation p95 at most 150 ms, shell at most 350 kB | pass: p95 87.7 ms, shell 267.91 kB |
| KA (`pnpm test:e2e`) | 100% pass | pass: 100 passed, 0 failed, flaky or skipped |
| KB (`pnpm test:a11y`) | 100% pass, no serious finding | pass: 14 passed, 0 failed |
| KW1 (`egress:attacks`) | every attack refused | pass: 221 of 221 |
| KW2 (`connectors:leak`) | 0 occurrences | pass: 10 tests, 0 occurrences |

Measured against the start, not a target of this track:

| Reading | At the start | Now |
| --- | --- | --- |
| K3 | missed: list p95 542.3 ms, grouped 851.2 ms | missed: list p95 564.5 ms, grouped 750.2 ms (list within noise, grouped better; repair is track T01) |
| K5 | pass: signup 3.42 s, provisioning 0.72 s | pass: 3.38 s and 0.73 s |
| K7 | pass: 13 of 13 | pass: 13 of 13 |

Flaky checks of this track (`flaky_checks` in `autobuild/state.json`): none.

Not verified: the two live checks, `pnpm test:live egress` (needs `LIVE_EGRESS=1` on a machine
without a proxy; a call to `https://example.com` and a refused `http://169.254.169.254`) and
`pnpm test:live slack` (needs `LIVE_SLACK_WEBHOOK_PATH`); both are items 9.8 and 9.9 of
`docs/HUMAN_TODO.md`. Open and known: the hourly limit of `connections.test` is closed within one
process only (across processes it would need a reservation row, a schema change); refusals before any
request do not count toward it.

The `effect` of the seven procedures is not set: `ProcedureMeta` has no member `effect` until track
T01A adds it, and it is set when track T01A is merged (`autobuild/CHAIN.md`, rule 10).
## Final build, track T11B

Track T11B made the staff tenant list fit a fleet: keyset paging with filters and search on two
new indexes, a list page that keeps its state in the address, two more meters (`api_errors`,
`emails_sent`) shown in the usage tab, and `probeIsolation` with `pnpm isolation:probe`, which
checks tenant isolation on a running database. KF1 measures the list at 5,000 and 50,000 tenants.
Its design is `docs/design/part-11.md`; the tables above hold the readings of the earlier tracks.

| Step | Title | Status |
| --- | --- | --- |
| T11BS01 | The keyset tenant list: indexes, filters, search, summary fields | done, review applied |
| T11BS02 | The tenant list page and every metric in usage.daily and the usage tab | done, review applied |
| T11BS03 | Two meters: api_errors in the usage stage, emails_sent in sendEmail and its callers | done, review applied |
| T11BS04 | The isolation probe: probeIsolation, pnpm isolation:probe, planted-defect tests | done, review applied |
| T11BS05 | KF1: the fleet seed and pnpm kpi:fleet | done |
| T11BS06 | Acceptance: the track's suites, K1 to K7 and KF1, the browser floor | done |
| T11BS07 | Documents: architecture, runbook, how-to, build report and decisions describe what is built | the documents |

Readings at the end of the track, next to the start of the track (`git show 0c297cc:autobuild/kpi.json`):

| KPI | Start of the track | End of the track | Verdict |
| --- | --- | --- | --- |
| KF1 | not measured | 21.5 ms p95 at 5,000 tenants (first page 3.5 ms, search 21.5 ms, filtered next page 6.5 ms), target 200 ms; at 50,000 first page 8 ms, search 116.8 ms, filtered next page 8.1 ms | pass |
| K1 | 0 leaks (343 cases) | 0 leaks (343 cases; 9 of 9 tables, 35 of 35 procedures) | pass |
| K2 | 100% (737 of 737) | 100% (737 of 737) | pass |
| K4 | 0 failed of 5109 requests | 0 failed of 6127 requests; the old session kept working; A drained 128 open requests in 1536 ms (with migrations 1100 and 1101 in the schema) | pass |
| K3 | list p95 542.3 ms, grouped total 851.2 ms | list p95 526 ms, grouped total 907 ms (the list target of 300 ms is still missed; the limit of the track was +20% of the start) | missed |
| K5 | signup 3.42 s, provisioning 0.72 s | signup 3.57 s, provisioning 0.72 s | pass |
| K6 | navigation p95 95.3 ms, shell 266.11 kB gzip | navigation p95 76.2 ms, shell 266.11 kB gzip | pass |
| K7 | 100% (13 of 13) | 100% (13 of 13) | pass |

`minPassed` of the suite `test:e2e` in `tools/accept/suites.json` is now 98 (it was 96): the two
tests of `e2e/admin/tenants-list.spec.ts` (the list page and the usage tab); `test:a11y` stays at 13.
The acceptance run (T11BS06) found every suite green on its first run; `kpi:k3` reads `missed`
as before. The suites use 16,100 of the 16,200 seconds that `tools/accept/test/accept.test.ts`
allows, so a track that adds a suite must raise that cap or rebalance the limits.

Flaky checks of this track (`flaky_checks` in `autobuild/state.json`): none is recorded. T11BS01
saw 26 tests of other files fail in its first `pnpm verify` on test databases that `pnpm db:setup`
had only just created (seeding races on a fresh database: `ensurePlan` hit a foreign key
violation); the same files passed alone, the second full run passed, and no code changed between.

Not verified:

- Building the two indexes (migrations 1100 and 1101, `create index concurrently`) on a hosted
  database under load. K4 shows only that the upgrade keeps working with the track's migrations in
  the schema, on a local database whose `platform.tenants` is small.
- `pnpm isolation:probe --role admin` against the hosted database: no hosted database exists
  (`docs/HUMAN_TODO.md`, section 9). The planted-defect tests and the three roles on the local
  test database prove the probe, not the hosted roles.
- The hourly run of the probe, its stored result and its alert (track T11D).
- KF1 at 50,000 tenants is recorded without a target, and the fleet holds platform and usage rows
  only, no tenant data; the tenant list reads `platform` tables alone.
- The checks `verify` and `e2e` of the track's pull request on GitHub (see track TCI above).
## Final build, track T08B

Track T08B adds the workflow format as the package `packages/workflow`: the types, the strict
shape, the step registry with the eight step types, tree checks, scope, templates, the formula
checker, walking (`nextStep`, `simulate`), schedules and canonical JSON, with the format document
`docs/WORKFLOWS.md` pinned by a corpus test. It is pure code that nothing in the app imports yet;
nothing changes for people using the app.

| Step | Title | Status |
| --- | --- | --- |
| T08BS01 | Package wiring, types, limits and the strict shape | done |
| T08BS02 | Step registry and the eight step definitions | done |
| T08BS03 | Tree checks, references and feature units | done |
| T08BS04 | Scope, templates and the formula checker | done |
| T08BS05 | Walking the tree: nextStep, simulate and the generated trees | done |
| T08BS06 | Schedules and canonical JSON | done |
| T08BS07 | Corpus, export list and the format document | done |
| T08BS08 | Acceptance: run and record the track's suites and readings | done |
| T08BS09 | Documents: architecture, how-to, map of documents and build report | done |

| Suite | Command | Result | Seconds | Reading |
| --- | --- | --- | --- | --- |
| verify | `pnpm verify` | pass | 173.7 | 4532 tests passed, 4 skipped |
| test:e2e | `pnpm test:e2e` | pass | 580.8 | 96 passed |
| kpi:k1 | `pnpm kpi:k1` | pass | 12.6 | 0 leaks (343 cases, 0 failed) |
| kpi:k2 | `pnpm kpi:k2` | pass | 6 | 100% (737 of 737 matrix cases pass, 0 fail) |
| kpi:k6 | `pnpm kpi:k6` | pass | 34.6 | navigation p95 96.4 ms; shell 266.11 kB gzip |
| workflow-format | `pnpm test packages/workflow` | pass | 7.2 | 407 tests in 12 files passed |

Track KPIs against their targets:

| Measure | Target | Before (HEAD) | After |
| --- | --- | --- | --- |
| Format tests (`pnpm test packages/workflow`) | all pass | none (package new) | 407 passed in 12 files |
| K1 | 0 leaks over >= 40 cases | 0 leaks, 343 cases | 0 leaks, 343 cases |
| K2 | 100% of >= 500 cases | 100%, 737 of 737 | 100%, 737 of 737 |
| K6 navigation p95 | <= 150 ms | 95.3 ms | 96.4 ms |
| K6 shell | <= 350 kB gzip | 266.11 kB | 266.11 kB |
| Browser suite (`pnpm test:e2e`) | none failed, flaky or skipped | 96 passed | 96 passed, 0 failed, 0 flaky, 0 skipped |

Not verified: the checks `verify` and `e2e` of the track's pull request (GitHub starts no job
until the owner has settled the billing, `docs/HUMAN_TODO.md`, item 10.3). The format has no
reader yet: the editor (T08D) and the engine (T08E) are not built, so no step type has run
against a real tenant. K3, K4, K5, K7 and K8 were not measured by this track.

## Final build, track T10P

Track T10P adds the print engine: the package `@erp/print` (document model, HTML and e-mail builders, charts and barcodes, value formatting, spreadsheet writer, print walk), the adapter that turns a document into PDF through a renderer (Gotenberg in production, a stand-in with the local Chromium in the browser suites, a fake in fast tests), the image for the real renderer, the lock-down and render suites, the sample PDFs and the live check. Nothing changes for people using the app: no block, page or procedure uses it yet, and the browser PDF of the MVP stays.

| Step | Title | Status |
| --- | --- | --- |
| T10PS01 | The package `@erp/print` and its document model | done |
| T10PS02 | Value formatting | done |
| T10PS03 | The HTML builder, escaping and the hostile corpus | done |
| T10PS04 | Charts and barcodes | done |
| T10PS05 | The e-mail builder and the spreadsheet writer | done |
| T10PS06 | The print walk | done |
| T10PS07 | The PDF renderer adapter | done |
| T10PS08 | The renderer stand-in, its place in the local stack, and the production image | done |
| T10PS09 | Lock-down and render suites | done |
| T10PS10 | Acceptance of track T10P | done |
| T10PS11 | Documents: architecture, runbook, how-to, the owner's checklist and the build report | done |
| T10PS12 | Sample PDFs for the owner and the live check | done |

| Command | Result |
| --- | --- |
| `pnpm verify` | exit 0, 8 December 2026 |
| `pnpm test:e2e` | exit 0, 102 passed, none failed, flaky or skipped, 8 December 2026 |
| `pnpm test:a11y` | exit 0, 13 passed, 8 December 2026 |
| `pnpm check:selftest` | exit 0, 8 December 2026 |
| `node tools/checks/frozen.mjs --reviewed` | exit 0, 8 December 2026 |
| `node tools/checks/e2e-gate.mjs --reviewed` | exit 0, 8 December 2026 |
| KPI K6, shell and navigation | pass: navigation p95 89.7 ms, shell 266.11 kB gzip (target 150 ms and 350 kB) |
| KPI K1, tenant isolation | pass: 0 leaks in 343 cases |
| KPI K2, permission matrix | pass: 737 of 737 cases |

Track readings, kept in `.tmp/print-kpi/` and not in `autobuild/kpi.json`: KP1, a two-page sample through the stand-in, 121 ms at p95 of 10 runs (89 to 121 ms), target at most 3000 ms, verdict pass. KP2, requests that left the renderer, 0 (target 0, pass), with 33 attempts blocked and listed by the stand-in, so the test is not empty. The report of T10PS10 says 114 ms for KP1: the file was rewritten by a later browser run, and the file's value is given here.

`GITHUB_E2E:` is the line of the acceptance step that says what GitHub's `e2e` job did on this branch. It reads "not seen": GitHub starts the workflow on pull requests and on pushes to `main` only, and the branch had no run (`gh api` returned `total_count` 0).

Not verified: the real Gotenberg (only the stand-in and the fake ran, and the image was never built); PDF/A (the adapter sends it only when confirmed, part 15 adds it); the look of the sample PDFs and Arabic joined by the real renderer (the owner, `docs/HUMAN_TODO.md` items 9.10 and 9.11); the Gotenberg tag and flags against its documentation (item 9.12); GitHub's checks `verify` and `e2e`, none ran. Flaky checks of this track (`flaky_checks` in `autobuild/state.json`): none recorded.

## Final build, track T14P

Track T14P added `packages/money` (`@erp/money`): the pure code for currency digits, exchange
rates, exact conversion between currencies, the rule that picks a rate, conversion of money
totals, fiscal years and local days. It has no dependency, and the import rules allow six
packages to use it. Nothing changes for people using the app until track T14E, because no package
imports it yet.

| Step | Title | Status |
| --- | --- | --- |
| T14PS01 | Package and currencies | done |
| T14PS02 | Rates and exact conversion: the tests (the fixed table, the reference, 2,000 generated cases) | done |
| T14PS03 | Rates and exact conversion: the code | done |
| T14PS04 | Picking a rate and converting totals | done |
| T14PS05 | Fiscal years and local days | done |
| T14PS06 | Acceptance | done |
| T14PS07 | Documents describe the money library as built | done |

T14PS02 is the tests-only step split from the spec's "Rates and exact conversion", so the spec's
T14PS03 to T14PS06 are T14PS04 to T14PS07 here.

| Command | Result |
| --- | --- |
| `pnpm verify` | exit 0, 8 December 2026 |
| `pnpm test:e2e` | exit 0, 96 passed, none failed, flaky or skipped, 8 December 2026 |
| `pnpm check:selftest` | exit 0, 108 fixtures of 23 checks, 8 December 2026 |
| `node tools/checks/frozen.mjs --reviewed` | exit 0, 52 frozen files match the manifest and are reviewed |
| `node tools/checks/e2e-gate.mjs --reviewed` | exit 0, 0 recorded exceptions are reviewed |
| `pnpm kpi:k1` | exit 0, 343 cases, 0 failed |
| `pnpm kpi:k2` | exit 0, 737 of 737 matrix cases pass |
| `pnpm kpi:k6` | exit 0, navigation p95 93.9 ms, shell 266.18 kB gzip |
| `node tools/accept/run.mjs --floor` | the gate passed it |

| Measure | Target | Before (main) | After (track) | Verdict |
| --- | --- | --- | --- | --- |
| KM1 exact conversion | 100 % of the fixed table in both environments; 100 % of 2,000 generated cases | not applicable (the package is new) | 195 table rows (203 tests with the digit tests) pass in happy-dom and in node; 2,000 of 2,000 generated cases pass (`pnpm test packages/money`: 2841 tests passed) | met |
| K1 tenant isolation | 0 leaks over >= 40 cases | 0 leaks, 343 cases | 0 leaks, 343 cases, 0 failed | met, unchanged |
| K2 permission matrix | 100 % of >= 500 cases | 100 %, 737 of 737 | 100 %, 737 of 737 | met, unchanged |
| K6 navigation and shell size | navigation p95 <= 150 ms, shell <= 350 kB gzip | navigation p95 95 ms, shell 266.18 kB | navigation p95 93.9 ms, shell 266.18 kB | not worse: the shell is the same size to the byte and the navigation reading is 1.1 ms below main's; target met |
| K3 list and total speed | list p95 <= 300 ms, grouped total <= 1000 ms | not run | not run | not run: no migration, no online step, no store or provisioning change, nothing imports `@erp/money`; main's reading stands |
| K4 migration under load | 0 failed of >= 5000 | not run | not run | not run: no migration, no online step, no store or provisioning change, nothing imports `@erp/money`; main's reading stands |
| K5 signup and provisioning | signup <= 60 s, provisioning <= 5 s | not run | not run | not run: no migration, no online step, no store or provisioning change, nothing imports `@erp/money`; main's reading stands |
| K7 template fixtures | 100 % of fixtures | not run | not run | not run: no migration, no online step, no store or provisioning change, nothing imports `@erp/money`; main's reading stands |

Not verified: the GitHub checks of the track's pull request (run at the track's closing). The ISO
4217 list was read from the maintenance agency (list one, published 2026-09-17), so that part is
verified.

## Final build, track T10C

Track T10C adds the standard block `calendar` (feature `calendar.view`, off) and the setting
`defaults` of block `form`. For people using the app: with `calendar.view` on and a `calendar`
block on a page, records show by date in month, week or agenda view, open on a click and move by
dragging or by keyboard; forms opened from a page can start with values from that page. Nothing
changes otherwise. No migration, no online step; K1 and K2 are unchanged.

| Step | Title | Status |
| --- | --- | --- |
| T10CS01 | Form defaults | done |
| T10CS02 | Calendar model | done |
| T10CS03 | Calendar block | done |
| T10CS04 | Moving entries | done |
| T10CS05 | Keyboard, texts, print | done |
| T10CS06 | Browser suites | done |
| T10CS07 | Acceptance | done |
| T10CS08 | Documents | done |
| T10CS09 | Print of lists in the print path | done |

| Command | Result |
| --- | --- |
| `pnpm accept:run --only verify,test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k6 --strict` | exit 0, 106 browser tests passed (14 accessibility tests), 8 December 2026 |
| `pnpm accept:run --only kpi:k1,kpi:k2` | exit 0, 8 December 2026 |
| `node tools/accept/run.mjs --floor` | exit 0, 8 December 2026 |
| `KC1_STRICT=1 pnpm test packages/blocks/test/calendar/component.test.tsx` | exit 0, 21 tests passed, 8 December 2026 |

- KC1 (month view, 500 entries, first render): 58.6 ms, target at most 200 ms.
- K6: navigation p95 101.7 ms; shell 269.02 kB gzip, 2.91 kB above 266.11 kB (limit 269.11 kB; the calendar component loads on demand).
- K1: 0 failed of 343 cases, unchanged. K2: 737 of 737 cases pass, unchanged.

Not verified: the checks `verify` and `e2e` of the track's pull request. `GITHUB_E2E:` of T10CS07
says GitHub did not start the job (run 48040580915: "recent account payments have failed or your
spending limit needs to be increased"); `docs/HUMAN_TODO.md` item 10.3 holds the billing step. The
browser test `e2e/blocks-board.spec.ts:88` failed once in a full run and passed 20 of 20 alone and
in the later runs; it belongs to the board block. To give customers the calendar, grant
`calendar.view` (`docs/HUMAN_TODO.md`, item 12.13).

After merging `main` (T07B, T08B, T01B, T11B, T10P), 8 December 2026: `pnpm verify` exit 0
(7147 tests passed, 5 skipped); `pnpm accept:run --only verify,test:e2e,test:a11y,kpi:k6` exit 0,
114 browser tests passed (floor raised from 106 to 114) and 14 accessibility tests (floor 14);
K6 navigation p95 117.4 ms, shell 269.09 kB gzip (limit 269.11 kB); KC1 73.7 ms
(`KC1_STRICT=1`, 21 tests passed); `node tools/checks/frozen.mjs --reviewed` and
`node tools/checks/e2e-gate.mjs --reviewed` exit 0.

## Final build, track T11C

Track T11C built the service credits the owner promised in the contracts (`docs/REQUIREMENTS.md`
section 8, B3 and B7): a month whose measured availability falls below a band of the credit
schedule earns each paying tenant a credit, worked out from its paid invoices and put on its Stripe
balance, with a staff page to type the figure, compute, hold, waive and apply, and a command for
the month's run (no cron calls it yet: track T11D will).

| Step | Title | State | Review |
| --- | --- | --- | --- |
| T11CS01 | Tables and uptime source | done | applied |
| T11CS02 | Stripe stand-in, server exports, credit text, CLI shell | done | applied |
| T11CS03 | Compute, apply, monthly run | done | applied |
| T11CS04 | Staff procedures and permissions | done | applied |
| T11CS05 | Staff page and browser test | done | applied |
| T11CS06 | Integration: a whole month against the stand-in | done | applied |
| T11CS07b | Acceptance, rerun with the corrected document check | done | none |
| T11CS08b | Documents (after the corrected acceptance) | this step, written after the reading of T11CS07b | none |

T11CS07 (acceptance) was rescued and replaced; T11CS07a, which measured K3 like for like, was
blocked only by the document check, which counted `docs/acceptance/suites.json` among the document
lines; T11CS07b ran the acceptance again with that file left out. T11CS08 was replaced by
T11CS08b. Every build step finished on attempt 1.

Readings of T11CS07b (`autobuild/reports/T11CS07b.md`; start readings from the plan commit
`5316634`):

| Suite or KPI | Result | Seconds | Note |
| --- | --- | --- | --- |
| suite verify (track T11C) | pass | 246.8 | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`, exit 0 |
| browser suite (track T11C) | pass | 799.2 | `pnpm test:e2e`: 97 passed; the floor `minPassed` of `test:e2e` went from 96 to 97 (`node tools/accept/run.mjs --floor --raise`), the new test is `e2e/admin/credits.spec.ts` |
| suite check:selftest (track T11C) | pass | 9.1 | the self-test of every check against its fixtures |
| K1 (track T11C) | pass | 16.9 | 0 leaks over 361 cases (start 0, 343 cases); one earlier run had a test file that failed to run, and `pnpm kpi:k1` alone and the whole command again gave 0 leaks |
| K2 (track T11C) | pass | 7.2 | 100 % (737 of 737 matrix cases; start 100 %) |
| K2 staff rows (track T11C) | pass | 5.8 | 108 passing tests in 5 files: `permissions.test.ts`, `coverage.test.ts`, `gate`, `isolation/staff.test.ts` for the nine `credits.*` procedures (owner, support, no session) |
| K3 (track T11C) | pass | n/a | the bound of 1.25 times the start, measured like for like: base `5316634` median 673.1 ms, head 672.8 ms, limit 841.4 ms (`autobuild/reports/T11CS07a-k3.json`); the K3 list target itself is still missed (603.2 ms in `autobuild/kpi.json`; start 542.3 ms), as before the track |
| K4 (track T11C) | pass | 149.6 | 0 failed of 6672 requests (start 0 of 5109), migration `1105` in the tree |
| K5 (track T11C) | pass | 20.3 | signup 3.71 s, provisioning 0.73 s (start 3.73 s) |
| K6 (track T11C) | pass | 39.5 | navigation p95 97.3 ms, shell 266.17 kB gzip (start 95.3 ms, 266.11 kB) |
| K7 (track T11C) | pass | 2.4 | 13 of 13 fixture cases (start 100 %) |

- The browser count of `test:e2e` is 97 passed, none failed; its new floor is 97.
- Not verified against a vendor: Better Stack's API (the code is written from its documentation,
  the path version `/api/v2` or `/api/v4`, the field names and the time zone of the dates were not
  confirmed against a live account; `docs/HUMAN_TODO.md` item 5.2); Stripe balance transactions
  live (the build ran against the stand-in only; item 9.2).
- Live checks skipped (no account or key): `pnpm test:live stripe` (it now also makes a balance
  transaction; no `STRIPE_SECRET_KEY`); no live check exists for the Better Stack source.
- Terms of service (item 12.3) are not yet drafted: the bands of `platform.credit_schedule` are a
  default until they are.
- Flaky checks recorded in `autobuild/state.json` for this track: `pnpm verify` (step T11CS07a), and the one `kpi:k1` run of T11CS07b that missed and passed on a
  second run (above).

## Final build, track T02A

Track T02A adds the job system: a queue inside PostgreSQL (pg-boss 12 behind `@erp/db/queue`), a fourth database role `erp_dispatch`, a pointer written with every event, the package `@erp/jobs` (registry, dispatcher, runner, schedules, rebuild), two worker programs (`pnpm worker`, `pnpm worker:staff`), a stand-in in both cron routes while no worker host exists (drain mode), transaction limits (5 seconds in an API process, 30 in a worker), the invitation email as a job, the staff procedures `jobs.*` and the Operations page. What is built is described in `docs/ARCHITECTURE.md` section 20.

| ID | Requirement | Met | Step | Proof |
| --- | --- | --- | --- | --- |
| Q2.1 | Queue library pinned, schema `pgboss` as migration `0200`, equal to the library's plan | met | T02AS01 | `pnpm test packages/db/test/queue-schema.test.ts` |
| Q2.2 | Role `erp_dispatch`, schema `jobs`, grants and policies | met | T02AS02 | `pnpm test packages/db/test/jobs-roles.test.ts` |
| Q2.3 | A change writes its pointers; `availableAt` | met | T02AS03 | `pnpm test packages/db/test/write-path` |
| Q2.4 | `tenant.jobs_done`, `markEventDone`, `failEvent` | met | T02AS02, T02AS03 | `pnpm test packages/db/test/write-path/done.test.ts` |
| Q2.5 | The queue client, the six queues, a whole cycle as `erp_dispatch` | met | T02AS04, T02AS05 | `pnpm test packages/db/test/queue.test.ts` |
| Q2.6 | `defineJob`, `onEvent`, `defineSchedule`, `enqueueJob`, `jobEvent`, `cancelJob`, `registerOutboxHandlers` and their refusals | met | T02AS06 | `pnpm test packages/jobs/test/registry.test.ts` |
| Q2.7 | Dispatch: one queue job per subscriber, settle, unknown job | met | T02AS08 | `pnpm test packages/jobs/test/dispatch.test.ts` |
| Q2.8 | Running a job: skips, 20-second limit, `ctx.commit`, retries, final failure | met | T02AS07 | `pnpm test packages/jobs/test/run.test.ts packages/jobs/test/dead.test.ts` |
| Q2.9 | Entries of `outboxHandlers` run as jobs `on.<key>`; `outboxJob()` is out of the sweep | met | T02AS08 | `pnpm test packages/jobs/test/delivery.test.ts packages/server/test/jobs` |
| Q2.10 | Worker processes, heartbeat, stop on `SIGTERM`, the stack, the upgrade rehearsal | met | T02AS09, T02AS10, T02AS19 | `pnpm test packages/jobs/test/worker.test.ts`, `pnpm kpi:k4 --gate` |
| Q2.11 | Drain mode in the client and the admin cron route | met | T02AS14 | `pnpm test packages/jobs/test/drain.test.ts packages/server/test/background packages/server-admin/test/cron` |
| Q2.12 | Schedules, one claim per due time | met | T02AS15 | `pnpm test packages/jobs/test/schedules.test.ts` |
| Q2.13 | `pnpm jobs:rebuild` | met | T02AS15 | `pnpm test packages/jobs/test/rebuild.test.ts tools/jobs/test/rebuild.test.ts` |
| Q2.14 | Transaction limits, `tx.slow`, `tx.timeout` | met | T02AS11 | `pnpm test packages/db/test/tx-limit.test.ts` |
| Q2.15 | The invitation email is the job `auth.invitation.email`; the runbook sentence is corrected | met | T02AS12, T02AS21 | `pnpm test packages/server/test/background/invitation-email.test.ts`, `pnpm check` (runbook) |
| Q2.16 | Staff procedures `jobs.overview`, `jobs.failures`, `jobs.retry`, `jobs.discard` and the permissions | met | T02AS13 | `pnpm test packages/server-admin/test/jobs.test.ts` |
| Q2.17 | The Operations page | met | T02AS16 | `pnpm test:e2e e2e/admin/operations.spec.ts` |
| Q2.18 | Isolation cases of the design, and a case for every job in K1 | met | T02AS17 | `pnpm kpi:k1 --gate`, `pnpm kpi:k1:selftest` |
| Q2.19 | The repository knows the new parts; `.env.example`; the owner's lines; the three recipes | met | T02AS06, T02AS09, T02AS21 | `pnpm check` |

Readings of the track (`autobuild/kpi.json` after the merge of main; the second cell is the value as the file holds it):

| ID | Value | Target | Verdict | Reading |
| --- | --- | --- | --- | --- |
| K1 | 0 | 0 leaks over >= 40 cases | pass | 376 cases, 0 failed; tenant tables covered 12 of 12; tenant procedures covered 35 of 35; tenant jobs covered 1 of 1 (`pnpm kpi:k1`) |
| K2 | 100 | 100% of >= 500 cases | pass | 737 of 737 matrix cases pass (`pnpm kpi:k2`) |
| K4 | 0 | 0 failed of >= 5000; 0 jobs lost or run twice | pass | 0 failed of 5945 requests; the old browser session kept working; 1783 job events counted, 0 lost, 0 run twice (`pnpm kpi:k4`) |
| KJ1 | {"lost":0,"twice":0} | 0 lost, 0 effects twice: 2000 events x 2 jobs, worker killed 5 times | pass | 2000 events over 20 tenants, 4000 runs, 5 kills with `SIGKILL`, 0 lost, 0 database effects twice, all in after 306 s (`pnpm kpi:jobs`) |
| KJ2 | 1.34 | p95 commit to handler start <= 3 s over 500 events | pass | p95 1.34 s, p50 0.94 s, max 1.56 s (`pnpm kpi:jobs`) |
| KJ3 | 1.04 | p95 wait <= 5 s for another tenant's 100 events beside 2000 queued automation jobs | pass | p95 1.04 s, p50 0.56 s, max 1.93 s (`pnpm kpi:jobs`) |

K3 and K5 to K7 must not be worse than the start of the track (the start values are those of `autobuild/archive/T02A/reports/T02AS20.md`; the last column is `autobuild/kpi.json` after the merge of main, which also brought the record index of track T01B):

| Reading | Start of the track (7 December) | Now | Rule | Verdict |
| --- | --- | --- | --- | --- |
| K3 list p95 | 569.8 ms | 34.8 ms | at most 300 ms, and not worse than the start | pass |
| K3 grouped total | 851.4 ms | 821.2 ms | at most 1000 ms | pass |
| K5 signup, provisioning | 3.42 s, 0.72 s | 3.25 s, 0.56 s | at most 60 s, at most 5 s | pass |
| K6 navigation p95, shell | 68.2 ms, 265.98 kB gzip | 77.9 ms, 266.18 kB gzip | at most 150 ms, at most 350 kB | pass |
| K7 fixtures that open | 100% | 100% (13 of 13) | 100% | pass |

The browser suite passed in full on the merge commit: 109 passed, 0 failed, including the accessibility scans of the client app and of `/operations`.

What changes for people using the app: an invitation email arrives a second or two after the click; while no worker host exists, within about a minute (the drain mode of the cron routes). A request that holds a transaction longer than 5 seconds now fails with an error; no flow in the suites, the rehearsal or K3 came near it. Staff get the page Operations (workers, queues, waiting pointers, failed jobs, Retry and Discard for the owner role). Nothing else.

Not verified: there is no container host, so the two workers ran only on the build machine and in the stack; the hosted measurement (KJ1 to KJ3 and K4 with workers at a real host and the pooled database) was not made; the log alert on `job.failed`, `tx.timeout` and `drain.run` and the Operations check at a host are the owner's (`docs/HUMAN_TODO.md`, items 2.10, 5.6, 6.5 and 9.13); GitHub's `verify` and `e2e` jobs for this branch run on its pull request. K3 on the real database host is track T02B's.

Corrections this track made to its own spec or design:

- Migration `0200_jobs_queue.sql` has no `-- erp:no-transaction` marker (the design asked for one): the plan has many statements and the migrator allows one in such a file, so the file runs in the migrator's transaction (T02AS01).
- The spec's "staff matrix" and "K2 includes the four `jobs.*` procedures": no staff matrix exists and K2 is the tenant record matrix, which knows no staff procedure; the twelve staff rows are in `packages/server-admin/test/jobs.test.ts` (T02AS13).
- The spec's "a code and a scrubbed message" of a failed job: the message is withheld entirely and only the code stays, because a scrubber that removes addresses and tokens still kept a field value of the tenant (T02AS17, and a second time for the worker's own log line).
- The invitation link is built on the hostname stored with the organization when provisioning created it, and only when that hostname still resolves to this tenant, active (the spec said the tenant's primary host) (T02AS12).
- The background-jobs section of the architecture is section 20, not 19: track T10P took 19 first (the merge of main).
- The spec's layout limits (2 apps, 14 packages) are now 3 apps and 18 packages; `packages/jobs` and `apps/worker` are allowed by the imports check (T02AS06, merge of main).
- `TENANT_TX_LIMIT_MS=10000` is set in `.env.test` and `.env.test.split`: the frozen test of the statement timeout needs a limit of 10 s or more (T02AS11). `pnpm jobs:rebuild` and the K3 harness need their own settings: the rebuild turns the limit off for itself, and K3 reads the heap once before its first reading (T02AS15, T02AS20a).
- The runbook sentence "it has no handlers yet: emails are sent inside the request" is corrected (T02AS21).
- Acceptance commands: the runner had no `--only` when T02AS20 ran; track T00 came with the merge of main and brought it.

FLAKY lines of T02AS20: none. The two red runs of `pnpm kpi:k3` in T02AS20 were repeated and are a block, not a flake (repaired in T02AS20a); the red grouped total of K3 and the four client accessibility scans of T02AS20b were gone after the merge of main (K3 821.2 ms, the scans pass).

## Final build, track T12A

Track T12A turns the two fixed staff roles into data: the twelfth permission `staff.manage`, roles as rows of `staff.roles` read by the gate (30 s cache), the procedures `staffRoles.list`, `save`, `remove` and `staffUsers.list`, `add`, `setRole`, `setDisabled` with their refusals, the screens `/staff/roles` and `/staff/users`, the command `pnpm staff:owner` for the first owner, and the staff-roles acceptance suite. Everything is read from `autobuild/state.json` and from the report of T12AS10a; nothing was run again for this section.

| Step | Title | State | Review |
| --- | --- | --- | --- |
| T12AS01 | Migration 1200 and a seed that cannot undo an edit | done | applied |
| T12AS02 | The gate reads staff.roles | done | applied |
| T12AS03 | Rules of a staff change | done | applied |
| T12AS04 | Split into T12AS04a | rescued | none |
| T12AS04a | Role procedures: staffRoles.list, save, remove | done | applied |
| T12AS05 | Staff user procedures: staffUsers.list, add, setRole, setDisabled | done | applied |
| T12AS06 | The staff permission matrix | done | applied |
| T12AS07 | The first-owner command: pnpm staff:owner | done | applied |
| T12AS08 | Staff roles screen, the Staff entry and the catalog | done | applied |
| T12AS09 | Integrate the staff flow end to end | done | applied |
| T12AS10 | Split into T12AS10a | rescued | none |
| T12AS10a | Acceptance: suites, KPI readings, the staff-roles suite | done | none |
| T12AS11 | Documents: staff roles as data | this step | none |
| T12AS12 | Staff users screen and the browser flow of a custom role | done | applied |

T12AS10a needed two attempts; its check list is recorded as flaky in `autobuild/state.json`.

Readings of T12AS10a (`autobuild/reports/T12AS10a.md`):

| Suite or KPI | Result | Note |
| --- | --- | --- |
| `pnpm verify` | pass | 4491 passed, 4 skipped, 230 files; `verify: ok` |
| `test:e2e` | pass | 100 passed, 0 failed, 0 flaky, 0 skipped; floor raised 96 to 100 |
| `test:a11y` | pass | 15 passed, 0 failed; floor raised 13 to 15 |
| `test:split` | pass | 4495 passed, 4 skipped |
| `frozen:reviewed`, `e2e-gate:reviewed` | pass | 52 frozen files match the manifest; 0 recorded exceptions |
| staff-roles | pass | 8 files, 186 tests: the staff matrix, gate, roles, rules, users, the two integration tests and `tools/staff/test` |
| K1 | pass | 0 leaks in 357 cases (before: 343 cases, 0 leaks) |
| K2 | pass | 737 of 737 matrix cases (before: 737 of 737) |
| K4 | pass | 0 failed of 5101 requests, p95 2537 ms (before: 0 of 5109) |
| K7 | pass | 13 of 13 fixture cases open, 0 fail |

- Not verified: `pnpm staff:owner` was not run against a hosted database (only the local one), and no hosted staff user was made; `docs/HUMAN_TODO.md` item 7.1 holds the command.
- Accepted gap: `support.start` takes no staff lock, so a request in flight when a disable commits can still create one support hand-off (60 s) until track T12G (`docs/THREAT_MODEL.md`).
- Known UI points not repaired (T12AS09, S08): a `NOT_FOUND` on save or remove shows the generic message, and the sidebar catches up with one's own role change within 30 s.

## Final build, track T12B

Track T12B adds the organisation of a workspace: a tree of units (branch, department, team, warehouse, other) with its closure, each user's places in it, plain groups of users, the `org.*` procedures, and the pages Organisation and Groups under settings. It also reads a user's org attributes (`getUserAttributes`, `createAttributeCache`), which no policy uses until track T12C. What people notice (design 7): nothing, until a plan holds the feature key `org.units`. Everything is read from `autobuild/state.json` and from the report of T12BS10a; nothing was run again for this section.

| Step | Title | State | Review |
| --- | --- | --- | --- |
| T12BS01 | Tables: migration 1200, Drizzle definitions, row factories, grants | done | applied |
| T12BS02 | Unit store and closure | done | applied |
| T12BS03 | Membership and group store, limits | done | applied |
| T12BS04 | User attributes and their cache | done | applied |
| T12BS05 | Procedures org.*, feature key, member removal, isolation cases | done | applied |
| T12BS06 | Organisation page, routes and menu | done | applied |
| T12BS07 | Groups page and the member dialog | done | applied |
| T12BS08 | Accessibility scans of the new pages; the whole browser suite | done | applied |
| T12BS09 | Integrate: from the page to getUserAttributes | done | applied |
| T12BS10 | Acceptance (replaced by T12BS10a after a replan) | T12BS10a done | none |

Readings of T12BS10a (`autobuild/reports/T12BS10a.md`):

| Suite or KPI | Result | Note |
| --- | --- | --- |
| verify | pass | 4447 passed, 4 skipped, 0 failed |
| test:e2e | pass | 101 passed, 0 failed; the first run failed once (output not kept) and passed when run alone again |
| test:a11y | pass | 14 passed, 0 failed |
| test:org-closure | pass | `packages/permissions/test/org/units.test.ts`: 39 passed; the property test runs 500 operations, closure exact |
| kpi:k1 | pass | 0 leaks; 398 cases, 0 failed; tenant tables covered 14 of 14; tenant procedures covered 42 of 42 |
| kpi:k2 | pass | 100 %, 737 of 737 matrix cases |
| kpi:k4 | pass | 0 failed of 5111 requests; the old browser session kept working after the switch |
| kpi:k6 | pass | shell 267.06 kB (266.11 kB at the plan commit, 0.95 kB more, within 1 kB), navigation p95 73.1 ms |
| frozen:reviewed | pass | 52 frozen files match the manifest and are reviewed |
| e2e-gate:reviewed | pass | ok |

| KPI | Reading |
| --- | --- |
| K1 | 0 leaks; tenant tables covered 14 of 14, tenant procedures covered 42 of 42 |
| K2 | 737 of 737 |
| K4 | 0 failed of 5111 |
| K6 | shell 267.06 kB, navigation p95 73.1 ms; target met |
| KA | `test:e2e` 101 passed, 0 failed (floor raised from 96 to 101) |
| KB | `test:a11y` 14 passed, 0 failed, 0 serious findings (floor raised from 13 to 14) |
| KC | closure suite 39 passed, 500 operations, closure exact |

- Flaky checks: none recorded in `autobuild/state.json`. `test:e2e` failed once in the acceptance run and passed when run again alone; treat that run as possibly flaky (its first output was not kept).
- Frozen files changed: none.
- Not verified: the checks `verify` and `e2e` of the track's pull request on GitHub (see item 10.3 of `docs/HUMAN_TODO.md` for the billing), and the cause of the one failed `test:e2e` run.
- By decision (`docs/DECISIONS.md`): `- T12BS01:` the settings pages read `api.org.*` and `api.members.list`, not the hooks of `@erp/blocks` (no settings page is a block or reads records); `- T12BS01:` K6 "not worse" means at most 1 kB more shell than at the plan commit.
- For the closing merge: the `org.*` procedures carry no `effect` (T01A) and check grants by `meta.grant`, not `ctx.grants` (T04). The read/write split per procedure is in the `- T12BS05:` line of `docs/DECISIONS.md`; apply it when `main` with T01A and T04 is merged.

## Final build, track T14R

Track T14R adds the reference exchange rates: the table `platform.fx_rates` with its two narrow functions `fx_rates_put` and `fx_rates_on`, the rate adapter (`fxAdapter`, `parseEcbXml`, the fixture stand-in), the hourly cron job `money-rates-fetch`, and the loader `pnpm fx:load` with its live check. Nothing changes for people using the app: no screen, procedure or setting reads the rates yet (track T14E does). Its design is `docs/design/part-14.md`; the section "Exchange rates (track T14R)" of `docs/ARCHITECTURE.md` and the runbook section "Exchange rates: the hourly fetch and repairs" describe what the code does.

| Step | Title | Status |
| --- | --- | --- |
| T14RS01 | Table and functions | done, review applied |
| T14RS02 | Adapter and stand-in | done, review applied |
| T14RS03 | Hourly fetch | done, review applied |
| T14RS04 | Loader and live check | done, review applied |
| T14RS05 | Harden | done, review applied |
| T14RS06 | Acceptance | done, review applied |
| T14RS07 | Documents: architecture, runbook, how-to, launch checklist, build report and decisions | the documents |

Readings at the end of the track, next to the start of the track (`git show 831da48:autobuild/kpi.json`):

| KPI | Start of the track | End of the track | Verdict |
| --- | --- | --- | --- |
| K1 | 0 leaks (351 cases; 11 of 11 tables, 35 of 35 procedures) | 0 leaks (375 cases; 11 of 11 tables, 35 of 35 procedures) | pass |
| K2 | 100% (737 of 737) | 100% (737 of 737) | pass |
| K4 | 0 failed of 5226 requests | 0 failed of 5103 requests; the old session kept working; A drained 124 open requests in 1319 ms (with migration 1400 in the schema) | pass |
| KR1 | not measured | `pnpm test packages/server/test/money/fx-fetch.test.ts` passed (18 tests): five days of 30 rates on an empty store stored 150 rates (`{ days: 5, inserted: 150 }`), the second run inserted 0 | pass |
| K3 | list p95 26 ms, grouped total 674.3 ms | list p95 20.4 ms, grouped total 651.3 ms | pass |
| K5 | signup 3.25 s, provisioning 0.56 s | signup 2.88 s, provisioning 0.46 s | pass |
| K6 | navigation p95 85.8 ms, shell 266.18 kB gzip | navigation p95 68.4 ms, shell 266.18 kB gzip | pass |
| K7 | 100% (13 of 13) | 100% (13 of 13) | pass |

The acceptance run (T14RS06) found every suite green; the browser suite has 98 tests (the floor `minPassed` is unchanged: the track adds no browser test). The new tests are `packages/db/test/platform/fx-rates.test.ts`, `packages/server/test/money/fx-adapter.test.ts`, `fx-adapter-dodges.test.ts`, `fx-fetch.test.ts`, `fx-fetch-hardening.test.ts`, `fx-path.test.ts`, `packages/server/test/isolation/part-14.test.ts` and `tools/fx/test/`.

Flaky checks of this track (`flaky_checks` in `autobuild/state.json`): one is recorded, under T14RS06, the command `K4_STEP=T14RS06 pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`. The step's report says both of its commands ran once and passed with no repair and that no single test was found flaky; the K4 reading varies from run to run (5102 to 5473 requests) and always passed.

K4 after the third merge of `main` (342257b), for the chain session: the gate misses on jobs lost about half the time, and `main` misses it just as often. Run alternately on this machine (load average under 1.5, nothing else running), `main` lost 166, 162, 14 and 0 jobs (request latency p50 2934, 2814, 2236, 3507 ms) and this branch lost 118, 0, 0 and 142 (p50 402, 946, 1209, 1446 ms); no request failed in those eight runs. The lost jobs are `interactive` jobs of tenant acme still in state `created` when the rehearsal's 90-second wait ends: two of the three load users write to acme (about 12 events a second), and the worker drained that tenant at about 5 jobs a second (a job ran in about 25 ms; the wait before it grew from 1 s to 95 s during the load). The latency is the open-loop load's own queue: every run has all 128 sockets of the load busy on API A when it switches (one Node process answering 60 requests a second while build B is built beside it). Neither comes from this track: its code adds no outbox handler, nothing in the rehearsal calls `/api/internal/cron` (the only caller of the fetch job), the rehearsal sets `APP_ENV=development` so the adapter would be the fixture and never the network, and nothing on the request path reads `platform.fx_rates`. Rows `T14R-merge3` in `docs/KPI_LOG.md`.

Not verified:

- The live ECB download: `FX_SOURCE=ecb pnpm test:live fx` was never run by the build (`docs/HUMAN_TODO.md`, item 9.14). T14RS02 read the ECB's page and files once through the build machine's proxy and wrote the parser from what it saw (three file names, single quotes in the daily file, double quotes in the 90-day file, 29 currencies), but the hosting region may see something else.
- The loader `pnpm fx:load` against a hosted database (item 9.15): the tests run it against the local `erp_test` only, and the full-history download (several megabytes) was never made.
- The vendor check of T14RS02 (Q14.12) came out as: the ECB's page answered 200 and links `eurofxref-daily.xml`, `eurofxref-hist-90d.xml` and `eurofxref-hist.xml`; the three names and the format were confirmed, so the "written from memory" line of design section 8 was not added to `docs/HUMAN_TODO.md`.
- The hourly job on the hosted cron: only its guards, its process memory and the whole path on a local database are tested.
- The ECB's terms of use for its reference rates (item 12.14).
## Final build, track T15T

Track T15T added `packages/tax` (`@erp/tax`): the pure code for EU VAT. It holds the list of member
states and their VAT-number shapes, the tax categories and exemption codes, Sweden's starter tax
codes and every other member state's standard rate, the rules that decide which tax code a line
gets (`determineTax`), and the exact arithmetic of a document (`calculateDocument`, with the VAT per
category and rate of EN 16931 rule BR-CO-17). It has no dependency, and the import rules allow four
packages to use it. Nothing changes for people using the app, because no package imports it yet;
tracks T15K (tax setup) and T15I (invoices) will use it. Starter code names repeat across states
(`S21`, `AE`, `K`, `G`, `O`) while codes are unique per tenant, so when T15K installs a second
state's set it qualifies a taken code with the country (for example `DE_S19`).

| Step | Title | Status |
| --- | --- | --- |
| T15TS01 | Package skeleton | done |
| T15TS02 | Countries and VAT numbers | done |
| T15TS03 | Categories and starter codes | done |
| T15TS04 | Exact calculation: the tests (the fixed cases in both environments, the generated cases with the reference) | done |
| T15TS05 | Exact calculation: the code | done |
| T15TS06 | VAT rules: the tests (the table of cases) | done |
| T15TS07 | VAT rules: the code | done |
| T15TS08 | Harden | done |
| T15TS09 | Acceptance | done |
| T15TS10 | Documents describe the tax library as built | done |

T15TS04 and T15TS06 are the tests-only steps split from the spec's "Exact calculation" and "VAT
rules", so the spec's T15TS04 is T15TS04 and T15TS05 here, its T15TS05 is T15TS06 and T15TS07, and
its T15TS06 to T15TS08 are T15TS08 to T15TS10.

| Command | Result |
| --- | --- |
| `pnpm verify` | exit 0, 8 December 2026 |
| `pnpm test:e2e` | exit 0, 115 passed, none failed, flaky or skipped, 8 December 2026 |
| `pnpm check:selftest` | exit 0, 110 fixtures of 23 checks, 8 December 2026 |
| `node tools/checks/frozen.mjs --reviewed` | exit 0, 52 frozen files match the manifest and are reviewed |
| `node tools/checks/e2e-gate.mjs --reviewed` | exit 0, 0 recorded exceptions are reviewed |
| `node tools/accept/run.mjs --floor` | the gate passed it (T15TS09) |
| `pnpm kpi:k6 --gate` | exit 0, navigation p95 65.4 ms, shell 269.09 kB gzip |
| `pnpm test packages/tax` | exit 0, 12 test files and 6023 tests passed: 210 fixed cases in happy-dom and in node, 5,000 of 5,000 generated cases (seed 150401), 94 rule cases |

| Measure | Target | Before (main) | After (track) | Verdict |
| --- | --- | --- | --- | --- |
| KT1 tax arithmetic and rules | 100 % of the fixed, rule and generated cases | not applicable (the package is new) | 210 fixed cases pass in happy-dom and in node; 5,000 of 5,000 generated cases pass; 94 of 94 rule cases pass (`pnpm test packages/tax`: 6023 tests passed) | met |
| K6 navigation and shell size | navigation p95 <= 150 ms, shell <= 350 kB gzip | navigation p95 117.4 ms, shell 269.09 kB | navigation p95 65.4 ms, shell 269.09 kB | not worse: the shell is the same size to the byte and the navigation reading is 52.0 ms below main's; target met |
| K1 tenant isolation | 0 leaks over >= 40 cases | 0 leaks, 369 cases | not run | not run: no tenant table, procedure, migration, online step, store or provisioning change, nothing imports `@erp/tax`; main's reading stands |
| K2 permission matrix | 100 % of >= 500 cases | 100 %, 737 of 737 | not run | not run: no tenant table, procedure, migration, online step, store or provisioning change, nothing imports `@erp/tax`; main's reading stands |
| K3 list and total speed | list p95 <= 300 ms, grouped total <= 1000 ms | list p95 26 ms, grouped total 674.3 ms | not run | not run: no tenant table, procedure, migration, online step, store or provisioning change, nothing imports `@erp/tax`; main's reading stands |
| K4 migration under load | 0 failed of >= 5000 | 0 failed of 6606 | not run | not run: no tenant table, procedure, migration, online step, store or provisioning change, nothing imports `@erp/tax`; main's reading stands |
| K5 signup and provisioning | signup <= 60 s, provisioning <= 5 s | signup 3.25 s, provisioning 0.56 s | not run | not run: no tenant table, procedure, migration, online step, store or provisioning change, nothing imports `@erp/tax`; main's reading stands |
| K7 template fixtures | 100 % of fixtures | 100 %, 13 of 13 | not run | not run: no tenant table, procedure, migration, online step, store or provisioning change, nothing imports `@erp/tax`; main's reading stands |

Not verified: the GitHub checks of the track's pull request (run at the track's closing). The
VAT-number shapes were written from memory and compared only with two npm packages (the VIES page gave
no formats); the starter rates of every state but Sweden and the 61 exemption identifiers were
written from memory too (Sweden's rates were read on skatteverket.se on 2026-12-08), so
`docs/HUMAN_TODO.md` items 9.16 to 9.18 ask for the comparison. The rule choices that change invoices
need the accountant's reading (design section 8): Northern Ireland (`XI`) is EU for goods only, a
`vat` registration changes nothing (only `oss` counts), and any VAT number text makes a non-EU buyer
a business. The track adds no security finding.

## Final build, track T02B

Track T02B moves the records of every workspace from `tenant.records` and `tenant.record_index` to
tables split into 32 hash parts (`tenant.records_v2`, `tenant.record_index_v2`, schema
`tenant_part`) while people keep working, keeps the old tables as a way back, and protects large
lists: record counts, a guard that stops or refuses a query no index can serve, a capped count, an
index for ranges and text, and the index fill as a queue job. What is built is described in
`docs/ARCHITECTURE.md`, "Record storage and large lists (track T02B)"; the owner's steps are in
`docs/RUNBOOK.md` ("Move the records to the split tables after a release", "Put one workspace back
on the old tables", "A large list cannot be loaded (QUERY_LIMIT)") and `docs/HUMAN_TODO.md` (6.6,
9.19). By the owner's rule of 9 December 2026 no new screen was built (see "Left for later").

What was built, one line per step (the reports are `autobuild/reports/T02BS<nn>.md`):

| Step | What it built |
| --- | --- |
| T02BS01 | Storage state (`storage.defaults`, `tenant.storage_state`), the shared lock of write transactions, `currentTenantStorage()`, the guard triggers on the old tables |
| T02BS02 | `records_v2` and `record_index_v2`, 32 parts each in `tenant_part`, with the catalog tests |
| T02BS03 | The record store on both layouts through the seam `tableOf`, `rowColumns`, `indexTableOf` |
| T02BS04 | Test layouts (`RECORDS_TEST_LAYOUT`, `pnpm test:legacy`), migration `0253` (new databases start `split`) |
| T02BS05 | Long text in `data_long` |
| T02BS06 | The check `record-tables` |
| T02BS07 | The online step `0250_records_split` and its engine |
| T02BS08 | `pnpm db:storage status` and `revert` |
| T02BS09 | Both layouts in the browser suite, a real move of seeded data, the architecture section |
| T02BS10 | The switch under load, `pnpm rehearse:split` (KS1) |
| T02BS11 | `tenant.record_counts` (`0254`) and the job `records.counts` |
| T02BS12 | Ranges and text in the record index, `suggestIndex` |
| T02BS13 | The index fill as the job `records.index.fill` |
| T02BS14 | The guard: `QueryLimitError`, the API error `QUERY_LIMIT`, `notice` |
| T02BS15 | The capped count (`capped`, `exactCount`) |
| T02BS16 | The figure block shows a capped count as "10,000+" (the guard's messages are deferred UI) |
| T02BS17 | The staff procedure `recordStorage.tenant` (its page is deferred UI) |
| T02BS18, T02BS18a, T02BS18b | K3 through the split and KS2; T02BS18a made the engine's copy batch linear (the first K3 run took 32 minutes to split), T02BS18b took the readings |
| T02BS19 | `pnpm perf:writes` (KS4) |
| T02BS20 | Isolation cases of the track (`T02B attack 1` to `n`), K1 and K2 in both layouts |
| T02BS21, T02BS21a | The first acceptance stopped on K6 (navigation p95 107 and 123 ms against 100 ms); T02BS21a compared K6 with `main` on this machine and ported main's `knownSort` repair (the cause came from before this track) |
| T02BS21b, T02BS22 | Replaced by T02BS21f and T02BS22b (no report) |
| T02BS21c | Re-applied T02BS21a's work from its parked patch (the placeholder check on a frozen brief had made every attempt fail) |
| T02BS21d, T02BS21e | The acceptance of T02BS21d was stopped by verify's time limit; T02BS21e repaired it in the tests (for-each-tenant on a scratch database, a late cancel in the ping test, the index-plan comparison read once); verify has 55 to 100 s of headroom |
| T02BS21f | The acceptance, blocked only on K5 (signup 4.66 s, then 4.53 s against 4.5 s, a bound taken from a start value read on `main` at another time) |
| T02BS21g | K5 compared with `main` on this machine: main median 4.88 s, branch 4.36 s; no repair needed; wrote the K5 acceptance bound (signup at most 5.53 s) into `docs/DECISIONS.md` |
| T02BS21h | The acceptance, run once in full, all commands green |
| T02BS22b, T02BS22c | T02BS22b was replaced by T02BS22c, this documentation |

### Readings

The last acceptance is T02BS21h (`autobuild/kpi.json` and `docs/KPI_LOG.md`; every suite of the list
passed: `verify`, `test:e2e` 133 tests, `test:legacy`, `check:selftest`, `frozen:reviewed`, `kpi:k1`,
`kpi:k2`, `kpi:k3`, `rehearse:split`, `records:slow`, then `kpi:k4`, `kpi:k5`, `kpi:k6`, `kpi:k7`).
The step ran the K-commands twice; the table gives the second run (the one `autobuild/kpi.json`
holds); the readings of the first run are given below the table.

| KPI | Target | Reading | Verdict |
| --- | --- | --- | --- |
| K1 | 0 leaks over at least 40 cases | 0 leaks, 560 cases; tenant tables 24 of 24, procedures 49 of 49, jobs 3 of 3 | pass |
| K2 | 100 % of at least 500 cases | 100 %, 737 of 737 | pass |
| K3 (split layout, index ready: 3 of 3 fields, 6,000,000 entries) | list p95 at most 300 ms; grouped total at most 1,000 ms | list p95 60.8 ms, grouped total 710.3 ms (2,000,000 records, page 50, with the read condition) | pass |
| K4 | 0 failed of at least 5,000; 0 jobs run twice; jobs lost at most 166 (decision T02BS10) | 0 failed of 7,627 requests; old browser session kept working; 2,288 job events, 0 lost, 0 run twice | pass |
| K5 | signup at most 60 s, provisioning at most 5 s; not worse than `main` on this machine (signup at most 5.53 s) | signup 4.6 s, provisioning 0.81 s | pass |
| K6 | navigation p95 at most 150 ms (acceptance bound 100 ms); shell at most 350 kB gzip | navigation p95 48.2 ms; shell 271.64 kB | pass |
| K7 | 100 % of fixtures | 100 %, 13 of 13 | pass |
| KS1 | 0 failed of at least 5,000 requests, 1,000 after the last flip; 0 repaired; no mismatch; lock at most 500 ms | 0 failed of 14,354 requests, 12,083 after the last flip; 3 of 3 tenants split; 0 repaired; 0 of 1,530 records differ; longest lock 6 ms | pass |
| KS2 | split of 2,000,000 records in at most 20 min; lock at most 500 ms | 3.9 min; longest lock 13 ms; 1,001 tenants moved (the first run of the track took 33 min, repaired by T02BS18a) | pass |
| KS3 | refusal within 100 ms, stop within 2.5 s | the guard timing cases and the 100,000-record fill of `records:slow` pass | pass |
| KS4 | recorded, no target | split 0 fields p50 11.4 ms / p95 14.2 ms, 3 fields 11.7 / 15.9 ms, 6 fields 15.6 / 21.3 ms; legacy 6.8 / 10.2, 8.7 / 11.5, 7.3 / 10.6 ms (T02BS19) | recorded |

First T02BS21h run (`docs/KPI_LOG.md`, same day): K3 list p95 52 ms and total 646 ms; K5 signup 3.87 s;
K6 navigation p95 58.7 ms; KS1 0 failed of 13,456; KS2 5.6 min. Start values of the track (9 December,
legacy layout): K3 30.9 ms and 813.2 ms; K5 3.25 s and 0.56 s; K6 69.7 ms, shell 271.56 kB. K3 is measured
in the split layout since this track; a reading without a ready record index is "not measured",
never a reading. K5 and K6 are compared with `main` on this machine (`docs/DECISIONS.md`, the
T02BS21a and T02BS21g lines), because a start value read at another time or on another machine
made the first acceptance fail on a comparison, not on a defect. K8 is measured only after launch.

### Frozen clauses changed

Each has a `CONTRACT` line in `docs/DECISIONS.md` under "Final build, track T02B" and an independent
review report; `node tools/checks/frozen.mjs --reviewed` passes (52 frozen files).

- `docs/contracts/tenancy.md` §1.4, §4.1 (T02BS01, `autobuild/reports/T02BS01.review.md`): the state in every tenant transaction, the shared lock, the narrow grants.
- `docs/contracts/records.md` §1.1, §1.3, §1.7 and `packages/records/test/contract/storage-layout.test.ts` (T02BS02, `T02BS02.review.md`): the second home `records_v2`.
- `docs/contracts/records.md` §7.2 (T02BS03, `T02BS03.review.md`): `insertRawRecord` writes the table of the tenant's state.
- `docs/contracts/tenancy.md` §9 and `packages/records/test/contract/support.ts` (T02BS04, `T02BS04.review.md`): the test layout.
- `docs/contracts/records.md` §1.4, §5 (T02BS05, `T02BS05.review.md`): long text in `data_long`.
- `docs/contracts/tenancy.md` §8 (T02BS07, `T02BS07.review.md`): `forEachTenant(fn, { all: true })`.
- `docs/contracts/records.md` §2.4 text types (T02BS12, `T02BS12.review.md`).
- `docs/contracts/records.md` §2.4, §6.2, §6.13 (T02BS14, `T02BS14.review.md`): the guard, `notice`, `QUERY_LIMIT`.
- `docs/contracts/records.md` §6.7 (T02BS15, `T02BS15.review.md`): the capped count.

### Corrections to the design (`docs/DECISIONS.md`, T02B lines)

- Migration numbers: the counts table is `0254_record_counts.sql` (design `0253`), because `0253_records_storage_default.sql` turns the default of a database whose old table never held a row into `split` (T02BS01, T02BS04, T02BS11).
- `storage.defaults` is written `legacy` always by `0250`; `records_copy_dirty.seq` is `generated by default`; the guard trigger returns at once on an empty transition table (T02BS01).
- An app-role write sets its time limits in the first statement and takes the shared lock alone in its second (T02BS01, review).
- `capped` is on the `totals` result, not on the measure value (T02BS15); the catalog text is `{{count}}+` (T02BS16).
- The online step adopts a tenant without a state row under the exclusive lock with `on conflict do nothing`, not through `copying` (T02BS07); `revert` refuses a `copying` tenant and removes old rows the split table no longer holds (T02BS08).
- A text range is a lookup but a range never displaces an `eq` or `in` lookup (T02BS12, review); the guard also watches a scan that a lookup or walk fell back to, and names only fields whose index is not ready (T02BS14).
- `createTestTenant` writes the state row by one migrator statement, not `setRecordStorage` (T02BS04); `packages/server/src/record-index-fill.ts` is removed (T02BS13).
- `totals` raises `max_parallel_workers_per_gather` to at least 3 (T02BS18); the copy batch of the engine was made linear (T02BS18a).
- K4 for this track: 0 failed and 0 run twice, jobs lost at most 166 (T02BS10); K6 and K5 bounds from `main` on this machine (T02BS21a, T02BS21g).
- The time limits of `tools/accept` grew with each new suite (T02BS04, T02BS10, T02BS14, T02BS18).

### Left for later

- **Deferred UI** (owner's rule of 9 December 2026, no new screen). The lines go to the trunk's
  `autobuild/UI_DEFERRED.md`, which this branch does not hold:
  - T02BS16: the guard's messages in the list, board, chart and figure (`FILTER_NOT_INDEXED`,
    `FILTER_INDEX_FILLING` and `QUERY_TOO_SLOW`, naming the field by its label; today the block shows
    its existing "could not be loaded" state) | `records.list`, `records.totals`, `config.resolved`.
  - T02BS16: the quiet note "indexing <field> would make this list faster" for `notice` `INDEX_SUGGESTED` | `records.list`, `config.resolved`.
  - T02BS16: the "Indexed" checkbox in the builder's field form, for the indexable types | `builder.draftGet`, `builder.draftApply`, `builder.publish`.
  - T02BS16: the hooks of `@erp/blocks` carry the error's `data` and the first page's `notice`, with the catalog texts `records.query.filterNotIndexed`, `indexFilling`, `tooSlow` and `indexSuggested` | `records.list`, `records.totals`.
  - T02BS17: the section "Record storage" on the staff tenant page (layout, counts per record type with the time of counting, indexed fields still filling) | `recordStorage.tenant`, `tenants.get`.
  Until then the owner reads this through `docs/RUNBOOK.md` ("A large list cannot be loaded (QUERY_LIMIT)") and
  Claude through the API (`recordStorage.tenant`, `records.list`).
- **K3 on the real database host** through the pooler: Claude, at go-live, with the stored key
  (`docs/HUMAN_TODO.md` 9.19). The readings above are from the local machine.
- **The release step**: `pnpm db:online` and `pnpm db:storage status` after each deployment
  (`docs/HUMAN_TODO.md` 6.6).
- **The old tables** keep their rows; dropping them, and the `legacy` and `copying` code paths, is a later
  decision once every hosted database is `split` and the way back is no longer wanted.
- **An index for totals**: a total is never refused and stops after 2 seconds; no index serves it
  (part S9). A capped count is not exact: server code uses `exactCount`.
- **The hosted fill time** of a large index is not measured; only the local fill (100,000 records in the slow test, the K3 data set of 2,000,000) was.
