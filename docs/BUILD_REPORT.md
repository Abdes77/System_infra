# Build report: core (R1 to R56)

Written by step S092 from the readings that step S105 recorded on 7 December 2026:
`autobuild/kpi.json` (KPIs), `docs/acceptance/suites.json` (suites), `autobuild/state.json`
(steps), `docs/security/findings.json` (security findings) and the reports in
`autobuild/reports/`. Nothing was run again for this report. `node tools/checks/report.mjs`
checks that this file matches the readings.

## In short

- The core is built: 101 steps are done, none is left blocked. Three steps were blocked once and
  were replaced by rescue steps that finished (see "Steps").
- Six of the seven measured KPIs meet their target. **K3 (speed at volume) misses its target**:
  a list page at 2,000,000 records takes 569.8 ms at p95 against a target of 300 ms. The grouped
  total meets its own target (851.4 ms against 1,000 ms). K8 is measured only after launch.
- Every suite passed except `kpi:k3`, which fails because K3 is missed. The two live checks
  (email, Stripe) were skipped because no account or key exists.
- Every requirement R1 to R56 has a command that proves it, and it passed. R30 is "met with
  exception" (the sign-in library's own tables, see below); the owner must confirm that
  exception first in `docs/HUMAN_TODO.md`.
- Security: 16 findings, 12 closed by a test, 4 accepted, none open.
- Nothing is deployed. `docs/HUMAN_TODO.md` is the ordered launch checklist.

## KPIs

Verdicts are exactly those of `autobuild/kpi.json`. Rerun all seven measured KPIs with
`pnpm kpi` (long: run it in the background), or one with the command in the last column.

| ID | KPI | Target | Reading | Verdict | How to rerun |
| --- | --- | --- | --- | --- | --- |
| K1 | Tenant isolation leaks | 0 leaks over >= 40 cases | 0 leaks: 291 cases, 0 failed; tenant tables covered 8 of 8; tenant procedures covered 27 of 27 | pass | `pnpm kpi:k1` (and `pnpm kpi:k1:selftest` to see it go red on three planted leaks) |
| K2 | Permission correctness | 100% of >= 500 cases | 100%: 737 of 737 matrix cases pass, 0 fail | pass | `pnpm kpi:k2` |
| K3 | Speed at volume | list p95 <= 300 ms, grouped total <= 1000 ms | list p95 569.8 ms (missed by 269.8 ms); grouped total 851.4 ms (met); 2,000,000 records, page 50, with the read condition; page 1 p95 542.5 ms, page 21 p95 569.8 ms; count and money sum by status 851.4 ms, count by month 752.2 ms | fail | `pnpm kpi:k3` (needs `pg_ctlcluster 16 main start`; seeds `erp_perf` once) |
| K4 | Failed requests during an upgrade | 0 failed of >= 5000 | 0 failed of 5471 requests (60/s over 97 s; build A 782, build B 4689; latency p50 5240 ms, p95 6811 ms); the old browser session kept working after the switch; migration under load, A drained 128 open requests in 1493 ms | pass | `pnpm kpi:k4` (runs `pnpm rehearse:upgrade`) |
| K5 | Signup to usable workspace | signup <= 60 s, provisioning <= 5 s | signup 2.99 s end to end, provisioning 0.66 s (mock payment, `e2e/signup.spec.ts`) | pass | `pnpm kpi:k5` |
| K6 | Feel after first load | navigation p95 <= 150 ms, shell <= 350 kB gzip | navigation p95 77.7 ms (visited 26.8 ms over 60, hovered 77.7 ms over 20, 7 pages); shell 259.49 kB gzip (production build) | pass | `pnpm kpi:k6` |
| K7 | Saved configuration still opens | 100% of fixtures | 100%: 13 of 13 fixture cases open, 0 fail | pass | `pnpm kpi:k7` |
| K8 | Signup completion (live only) | >= 60% of started signups reach a first opened workspace | no reading: K8 can only be measured on real signups after launch; the build proves the three funnel events fire (R56, `pnpm test packages/server/test/signup`) | not built (S065) | after launch, from the three funnel events per tenant (R56); no build command |

### K3: what was tried and what is left

The K3 target was missed in every reading of `docs/KPI_LOG.md`. The history of the list p95:
676 ms (S025, without the read condition) to 659 ms (S026, query shape and planner settings) to
780 ms (S027 baseline, once the read and write rules were enforced in the store) to 575 ms
(S027: read condition after the query filter, page ids picked in an inner query) and 569.8 ms in
the acceptance run. The grouped total went from 5,413 ms to 851 ms and meets its target.
What is left is a parallel sequential scan of about 1.4 GB (about 490 ms) that only an index can
remove: the shared index table for filtered fields that SPEC section 3 names, or fields marked
`indexed` (the flag exists but has no effect yet). This is an owner decision in
`docs/HUMAN_TODO.md` (item 1.4). The miss does not affect correctness: the same list is correct,
only slower than the target at 2,000,000 records of one type.

## Suites

From `docs/acceptance/suites.json` (one run of `pnpm accept:run` by S105). Rerun all with
`pnpm accept:run`, or one with its command.

| Suite | Command | Result | Seconds | What it covers |
| --- | --- | --- | --- | --- |
| verify | `pnpm verify` | pass | 146.3 | typecheck, lint, the 21 registered checks, every fast test (no test is pending) |
| test:e2e | `pnpm test:e2e` | pass | 568.7 | the browser suite of the client and admin apps |
| test:a11y | `pnpm test:a11y` | pass | 70.6 | accessibility scan of the main screens (R27) |
| test:pwa | `pnpm test:pwa` | pass | 20.3 | installability, offline shell, service worker rules (R25, R45) |
| test:split | `pnpm test:split` | pass | 85.3 | the test suite with platform, tenant and one tenant in three databases (R30) |
| check:selftest | `pnpm check:selftest` | pass | 6.7 | every check goes red on a planted fault |
| rehearse:restore | `pnpm rehearse:restore` | pass | 7.8 | dump, restore as a copy, compare row counts, export and delete one tenant (R52) |
| kpi:k1 | `pnpm kpi:k1` | pass | 11.3 | K1 |
| kpi:k2 | `pnpm kpi:k2` | pass | 5.7 | K2 |
| kpi:k3 | `pnpm kpi:k3` | fail | 20.5 | K3: exits 1 because the list target is missed (see K3 above) |
| kpi:k4 | `pnpm kpi:k4` | pass | 104.3 | K4 (upgrade rehearsal, R51) |
| kpi:k5 | `pnpm kpi:k5` | pass | 15.8 | K5 |
| kpi:k6 | `pnpm kpi:k6` | pass | 32.4 | K6 |
| kpi:k7 | `pnpm kpi:k7` | pass | 1.7 | K7 |
| kpi:k1:selftest | `pnpm kpi:k1:selftest` | pass | 42.4 | the isolation suite turns red on each of three planted leaks |
| pending:none | `node tools/checks/pending.mjs --none` | pass | 0 | no contract test is left pending |
| findings:schema | `node tools/checks/findings.mjs --schema` | pass | 0 | findings, their lock file and the threat model agree |
| findings:closed:S089 | `node tools/checks/findings.mjs --closed S089` | pass | 0 | every finding of S089 is closed by its test |
| findings:closed:S090 | `node tools/checks/findings.mjs --closed S090` | pass | 0 | every finding of S090 is closed by its test |
| live:email | `pnpm test:live email` | skipped | 0 | live email through Resend; needs `RESEND_API_KEY`, `LIVE_EMAIL_TO` |
| live:stripe | `pnpm test:live stripe` | skipped | 0 | live Stripe test mode; needs `STRIPE_SECRET_KEY` |

## Requirements

"pass" means the command passed in the acceptance run: tests under `packages/` and `tools/` and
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
| R18 | Plans, features, limits as data, staff overrides | `pnpm check:feature-keys`; `pnpm test packages/server-admin/test/overrides`; `pnpm test:e2e e2e/admin/overrides.spec.ts` | pass |
| R19 | Non-payment alert, grace period, lock, restore | `pnpm test packages/server/test/billing/nonpayment.test.ts packages/server/test/billing/webhooks.test.ts`; `pnpm test:e2e e2e/nonpayment.spec.ts` | pass |
| R20 | Staff admin app at `admin.<domain>` | `pnpm test packages/server-admin/test`; `pnpm test:e2e e2e/admin` | pass |
| R21 | Staff second factor, own secret, 12 h, client sessions refused, two staff roles | `pnpm test packages/server-admin/test/auth packages/server-admin/test/boundary`; `pnpm test:e2e e2e/admin/signin.spec.ts` | pass |
| R22 | Support sign-in by one-time link, at most 1 h, banner, both identities audited | `pnpm test packages/server/test/contract/session-handoff.test.ts packages/server-admin/test/support packages/server/test/handoff.test.ts`; `pnpm test:e2e e2e/support.spec.ts` | pass |
| R23 | Second save of the same record is a conflict | `pnpm test packages/records/test/contract/store-write.test.ts` | pass |
| R24 | Polling every 30 s and on focus, optimistic changes corrected | `pnpm test packages/runtime/test/data/polling.test.tsx packages/runtime/test/data/changes.test.tsx`; `pnpm test:e2e e2e/live-data.spec.ts` | pass |
| R25 | Installable web app, offline shell | `pnpm test:pwa` | pass |
| R26 | Catalogs, language maps, logical layout, right-to-left test language | `pnpm check:logical-css`; `pnpm check:literal-text`; `pnpm test packages/i18n/test`; `pnpm test:e2e e2e/rtl.spec.ts` | pass |
| R27 | No serious or critical accessibility findings | `pnpm test:a11y` | pass (automated scan; a person with a screen reader is still on the checklist) |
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
| R42 | Every block type and procedure names a feature key, new keys off | `pnpm check:feature-keys` | pass |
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

Security finding F-01 (high, accepted) describes the fix if the owner does not accept the
exception: functions in `platform_api` for exactly the reads and writes the sign-in adapter does,
and no table grant on `auth` for `erp_client`. It changes frozen contract files, so it needs the
owner's approval (checklist item 1.1).

## Steps

From `autobuild/state.json` (status and review of each step), not from the first line of a report.

| Step | State | What happened |
| --- | --- | --- |
| S002 | blocked, replaced | marked rescued; its work was rebuilt and finished as S002a (done, review applied) |
| S042 | blocked, replaced | marked rescued; finished as S042a (done) |
| S056 | blocked, replaced | marked rescued; finished as S056a (done). The blocked attempt left a test edit for a person (checklist item 11.1); the test as it is now passes |
| S048, S065, S108 | done on attempt 2 | S065's first attempt timed out in `pnpm verify` because the fake inbox folder had grown to about 4,700 files; the test setup now clears old messages |
| S093 to S099, S110, S100 | not run yet | the extras (R57 to R63) and the final acceptance come after this report |

No step was skipped. No review was dropped: all 26 reviews in the plan were held where the step
has run (23 with the outcome "applied", on S002a, S003, S006, S008, S010, S014, S020, S022, S023,
S028, S038, S039, S041, S059, S064, S069, S070, S075, S087, S088, S089, S090 and S106); the other
three belong to the extras S096, S097 and S099, which have not run. The remaining 78 finished
steps had no review in the plan.

## Flaky checks

| Step | Check | Note |
| --- | --- | --- |
| S038 | `pnpm verify` | recorded as flaky in `autobuild/state.json` |
| S064 | `pnpm verify` | recorded as flaky in `autobuild/state.json` |
| S074 | `pnpm verify` | recorded as flaky in `autobuild/state.json` |
| S056a | `pnpm test:e2e` | S056's report: `e2e/blocks-board.spec.ts` "the keyboard lifts a card" failed in one full browser run and passed alone; it passed in the acceptance run |

## Security findings

From `docs/security/findings.json`. None is open.

| Finding | Severity | Title | State |
| --- | --- | --- | --- |
| F-01 | high | The client database role reads and writes schema `auth` directly | accepted: needs an owner-approved contract change (the R30 exception, checklist item 1.1) |
| F-02 | low | `erp_client` may call `platform_api.branding_set` for any tenant | accepted: needs an owner-approved contract change (checklist item 1.2) |
| F-03 | high | No shared rate limit on sending and trying sign-in codes | closed by S089 (`packages/server/test/security/F-03-rate-limit.test.ts`) |
| F-04 | medium | Acceptance of an invitation by a signed-in user who is not its recipient is unproven | closed by S089 (`F-04-foreign-invitation.test.ts`) |
| F-05 | medium | A support session can open the Stripe billing portal of the tenant | closed by S089 (`F-05-support-billing-portal.test.ts`) |
| F-06 | low | Sign-in by GET hand-off link allows login CSRF into the attacker's own workspace | accepted: the link works once for 60 seconds and lands only in the attacker's own workspace; GET is fixed by the contract (checklist item 1.3) |
| F-07 | medium | No content security policy, frame or transport headers | closed by S090 (`F-07-headers.test.ts`) |
| F-08 | medium | No origin check on state-changing API calls | closed by S090 (`F-08-origin.test.ts`) |
| F-09 | medium | No request body size limit on the APIs | closed by S090 (`F-09-body-limit.test.ts`) |
| F-10 | medium | No statement timeout on tenant transactions | closed by S090 (`packages/db/test/security/F-10-statement-timeout.test.ts`) |
| F-11 | medium | Invitations can be sent without a daily limit | closed by S090 (`F-11-invitation-limit.test.ts`) |
| F-12 | medium | Error reports and logs carry addresses, tokens and keys unfiltered | closed by S090 (`F-12-scrub.test.ts`) |
| F-13 | low | Hand-off and support tokens travel in the URL query | accepted: single use, 60 seconds, stored hashed, `no-referrer`; GET is fixed by the contract (checklist item 1.3) |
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
| Screen-reader walk-through (S080) | needs a person | NVDA or VoiceOver over the main screens | 9.5 |
| K8 signup completion | needs real signups | funnel events after launch | 12.7 |

## Other gaps the owner should know

- The `staff` entitlement of tenant number one (SPEC section 5) does not exist as a feature key
  in this build (the keys are `core`, `builder` and `admin.core`). Checklist item 1.5.
- There is no packaged command to create the first staff owner on the hosted database; `pnpm
  seed` is for local data only. Checklist item 7.1 gives the one-off a developer runs.
- Deleting a tenant does not cancel its Stripe subscription (S075). Checklist item 12.8.
- Staff sign-in codes are emailed by the admin API, so the admin project also needs
  `RESEND_API_KEY` and `EMAIL_FROM`; `.env.example` marks both "client" only. Checklist item 5.2.
