# Spec of track T01: launch items

Part 1 of `docs/plan/BUILD_ORDER.md`: the work of `docs/HUMAN_TODO.md` items 1.1 to 1.3 and 1.5
to 1.13, item 10.2, and what is code or a written procedure of items 12.9 and 12.12. The design
is `docs/design/part-01.md`; it holds the exact names (tables, columns, functions, files) and
this spec points at its sections. Step ids are `T01S01` to `T01S26`. Migration block: `0100` to
`0199`.

## Where the track starts

The MVP is built. Track T00 is merged: `pnpm verify`, `pnpm test:e2e` and `pnpm test:a11y` exit
0; the frozen-contract guard exists (`pnpm contract:record`, `- CONTRACT` lines in
`docs/DECISIONS.md`, check `frozen`, `node tools/checks/frozen.mjs --reviewed`); each
`pnpm kpi:k<n>` takes `--gate`; the acceptance run records a miss as `missed` and takes
`--only` and `--strict`; `node tools/checks/findings.mjs --closed <step>` takes a chain step
id; `.github/workflows/ci.yml` has the job `e2e`. Item 1.4 (accessibility) was done by T00.

Readings of 7 December 2026 (`autobuild/audit/health-run.md`): K1 0 leaks in 343 cases, 9
tenant tables, 35 procedures; K2 737 of 737; K3 list p95 597 to 627 ms (target 300), grouped
total 850 to 935 ms (target 1,000). Findings F-01 (high) and F-02 are open
(`docs/security/findings.json`). Nothing is deployed; no account exists.

## Requirements

- **Q1.1 The client role holds no table privilege on schema `auth` (F-01, item 1.1).** The
  client sign-in instance reaches its tables only through the 38 functions
  `platform_api.auth_*` of design section 3.1, each keyed by one value, through a new adapter
  (`packages/server/src/auth/adapter-functions.ts`) that fails closed on a query without a
  listed key (`packages/server/src/auth/keys.ts`). No file under `packages/server/src` names a
  table of schema `auth`. Migration `0101` revokes every table grant and the schema usage.
  As `erp_client`, `select` on `auth.user`, `auth.session` and `auth.member` fails with 42501.
  Sign-in by email code, invitations, members, seats, the Stripe webhook and support sign-in
  work as before. Tenancy §1.3 lists the functions and states what a caller of them can still
  do. F-01 is closed in `docs/security/findings.json` and its lock the way T00 defines; the
  R30 row of `docs/BUILD_REPORT.md` says "met" and `tools/checks/report.mjs` expects that.
- **Q1.2 `branding_set` is staff only (F-02, item 1.2).** Migration `0102`; the call as
  `erp_client` fails with 42501; `pnpm seed` still sets the acme logo; F-02 is closed.
- **Q1.3 A filtered, sorted list answers within 300 ms at p95 at 2,000,000 records (item
  1.3).** Tables `tenant.record_index` and `tenant.record_index_fields` (design 3.2); entries
  written in the record's own transaction; a fill by the scheduled job `record-index-fill` and
  the online step `0101_launch_record_index_fill`, stoppable and resumable; `list` uses the
  lookup plan or the walk plan of design 2.3 only for ready fields. `list` with the index
  returns exactly what it returns with `RECORD_INDEX=off`, for every filter, sort, cursor and
  page size tested. `pnpm test:contract:indexed` passes.
- **Q1.4 `pnpm kpi:k3` records something on every run.** A reading with the step tag
  (`K3_STEP`, else the current step id, else `manual`), or a row "no reading: <reason>" in
  `docs/KPI_LOG.md` with exit 1. No default tag `S025`.
- **Q1.5 The key `staff` exists and plan `standard` holds the six extras (items 1.5, 1.6).**
  `FEATURES` has `staff`; no plan has it. `pnpm seed:platform` on a fresh and on an existing
  database gives plan `standard` exactly `core`, `builder`, `editor.visual`, `records.csv`,
  `ai.chat`, `domains.custom`, `records.pdf`, `records.search`.
- **Q1.6 A read-only stage before the workspace is shut (item 1.8).**
  `platform_api.billing_stage` returns `ok`, `past_due`, `restricted` or `shut` with both
  dates, by the formula of design 2.5 (defaults 14 and 30 days; a grace extension moves the
  shut date; `shut_until` sets it). In `restricted`, every procedure whose `effect` is not
  `read` and that is not `lockExempt` answers `TENANT_READ_ONLY` (402), a procedure without
  `effect` included, and accepting an invitation is refused; reading, search and CSV export
  work. In `shut`, only `lockExempt` procedures answer. The app shows a banner in `restricted`
  and hides what cannot be used. Staff can set `shutDays` and `shutUntil`.
  `platform_api.tenant_runtime` is unchanged.
- **Q1.7 Checkout calculates tax (item 1.9).** Every Checkout session carries
  `automatic_tax.enabled`, `tax_id_collection.enabled`, `billing_address_collection:
  'required'` and, with a customer, `customer_update`. The stand-in returns a tax line and the
  seat and signup suites pass against it.
- **Q1.8 Custom domains are safe (item 1.10).** A pending request expires after 7 days. An
  active domain is checked when its last check is older than 60 minutes. The first failure
  warns the tenant's admins by email; 48 hours of unbroken failure deactivate the domain,
  remove it at the hosting adapter, write an audit row and end every session created on that
  hostname, and no other. An adapter error is not a failure. With `HOSTING_API_TOKEN` set in
  production the API refuses to start without `HOSTING_CNAME_TARGET`, and tenants are shown
  only that name.
- **Q1.9 Workspaces live on `TENANT_DOMAIN` (item 1.11).** The rules of design 2.8: workspace
  hosts are `<name>.<TENANT_DOMAIN>`; with two domains nothing at or under `APP_DOMAIN`
  resolves to a tenant; unset outside production it equals `APP_DOMAIN`; in production a
  missing, equal or nested setting stops both APIs and turns `/api/health` to 503. The
  reserved names are the table `platform.reserved_subdomains` (at least 300 names) plus the
  look-alike rule, enforced at signup, at provisioning and when a host is resolved, identically
  in SQL and TypeScript. The online step `0100_launch_tenant_domain_hosts` gives existing
  tenants their new host. The browser suite runs with tenants on `ws.localhost:<port>`, and
  sign-in on `app.<APP_DOMAIN>` hands the user to `<name>.<TENANT_DOMAIN>`.
- **Q1.10 Every database is copied every night (item 1.12).** `pnpm backup:run` writes one
  consistent copy per database to the store, with its checksum and row counts; daily and
  monthly keys; the store refuses overwrite and early deletion; the heartbeat is called only
  after full success; a role that cannot read past row-level security stops the run.
  `pnpm backup:verify` restores the latest copy into a scratch database and fails on a
  checksum or row-count difference. The `s3` driver sets Object Lock retention (30 days daily,
  93 days monthly) and the Standard-IA class. `tools/backup/Dockerfile` and
  `tools/backup/aws/backup.yml` describe the job and the bucket.
- **Q1.11 The platform can come back at another host (items 1.12, 12.9).** `docs/RUNBOOK.md`
  has "Come back at another host from the nightly copy" (new database, roles,
  `pnpm backup:restore`, variables, redeploy, no DNS change) and "Timed restore on the hosted
  database". `pnpm rehearse:recovery --log` runs the first locally and writes its time into
  `docs/KPI_LOG.md`; `pnpm rehearse:hosted-restore` checks a restored copy and logs the time.
- **Q1.12 Tenants see staff access (item 1.13).** Redeeming a support sign-in writes a row of
  `tenant.staff_access` through `commitChange` before the session exists; without the row
  there is no session. The tenant's admins (members holding `manageMembers`; else the person
  responsible for payment) get an email naming the staff member, the user and the time, sent
  by the outbox handler `staff_access.started`. `staffAccess.list` (grant `manageMembers`)
  and the page `/settings/staff-access` show every access, newest first.
- **Q1.13 A release waits for its migration (item 10.2).** Both `apps/*/vercel.json` switch
  off automatic deployment of `main`. `.github/workflows/ci.yml` has a job `deploy` that needs
  `verify`, `e2e` and `migrate`, shares a concurrency group with `migrate`, skips itself
  without its secrets, and fails when they are set and the migration did not run.
  `tools/checks/ci-workflow.mjs` and `tools/checks/deploy-config.mjs` require this, with
  fixtures that prove they fail.
- **Q1.14 Uptime can be measured from outside (item 12.12).** `/api/health` of both apps asks
  the database on every call. `tools/uptime/monitors.json` lists the monitors, heartbeats and
  the status page; `docs/RUNBOOK.md` has "Uptime from outside".

Every item that changes isolation, sign-in or permissions (Q1.1, Q1.2, Q1.6, Q1.8, Q1.9,
Q1.12) ships with the attack cases of design section 5 and an independent review.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| K1 isolation leaks | 0; 12 tenant tables and 36 procedures covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K3 list page, filtered and sorted | p95 at most 300 ms; grouped total at most 1,000 ms | `pnpm kpi:k3 --gate` |
| K4 requests failed during an upgrade | 0 of at least 5,000 | `pnpm kpi:k4 --gate` |
| K5 to K7 | not worse than on `main` | `pnpm kpi:k5`, `pnpm kpi:k6`, `pnpm kpi:k7` |
| KA browser suite | 100 % pass, none skipped, tenants on the second domain | `pnpm test:e2e` |
| KB accessibility | 0 serious or critical findings | `pnpm test:a11y` |
| KD index agrees with the scan | 0 differing pages | `pnpm test packages/records/test/index-plan.test.ts` |
| KE stage matrix | 100 % of procedure and stage pairs | `pnpm test packages/server/test/billing-stage/matrix.test.ts` |
| KF recovery rehearsal | restored copy equals the source; sign-in works; time recorded | `pnpm rehearse:recovery --log` |
| KG open findings | F-01 and F-02 closed, none open at high | `node tools/checks/findings.mjs --closed <closing step>` |

## What changes for people using the app

A workspace past day 14 of a failed payment can be read, searched and exported, with a banner,
instead of being locked; from day 30 it is shut as before. A tenant's admins get an email at
each staff sign-in and a page listing them, and warnings about a failing custom domain.
Checkout asks for an address and shows tax. New tenants have the six extras. Workspace
addresses are under the tenant domain. Large sorted lists are faster. Nobody is signed out.

## Frozen clauses changed

Each with a `- CONTRACT` line and the review report of its step (design section 6 has the
wording).

| File | Clause | Step |
| --- | --- | --- |
| `packages/db/test/contract/client-role.allow.json` | tenancy §1.4 (`branding_set`) | T01S01 |
| `packages/db/test/contract/platform-api.test.ts` | tenancy §3 (`branding_set` grant and cases) | T01S01 |
| `docs/contracts/tenancy.md` | §1.4 | T01S01 |
| `packages/db/test/contract/client-role.allow.json` | tenancy §1.3 (functions in, table grants out) | T01S02, T01S04 |
| `packages/db/test/contract/client-role.test.ts` | §1.3, §1.5 (stricter) | T01S04 |
| `docs/contracts/tenancy.md` | §1.3 | T01S04 |
| `docs/contracts/tenancy.md` | §3 reserved names, §4.2, §9 | T01S06 |
| `docs/contracts/tenancy.md` | §6 (a session records its host) | T01S08 |
| `docs/contracts/records.md` | §2.4, Deviation on `indexed` | T01S16 |

`resolve-tenant.test.ts` and the reserved-name cases of `platform-api.test.ts` are expected to
pass unchanged; a needed change is recorded the same way.

## Out of scope

- Item 1.4 (done by T00) and item 1.7 (nothing to do).
- Index use for ranges, text, boolean and money; totals from the index; the records split
  (S1, T02B). The grouped total is not made faster.
- Trials, plan changes, later billing stages (F16, T06B). New sign-in methods (T05).
- The job worker (S2): everything scheduled runs in the every-minute route.
- Any account, deployment, DNS change, hosted database or paid resource. The live steps are
  lines in `docs/HUMAN_TODO.md` (design section 8).
- Creating uptime monitors through an API; terms, privacy notice and the other documents of
  section 12 of the checklist.
- Running online steps from CI.

## Decisions taken by default

- Keyed access functions for the sign-in library, not one generic function and not one per
  query shape (design 2.1). The staff instance keeps the old adapter.
- The auth functions are in the frozen allow-list, not in the extras.
- `tenant_runtime` stays; the stage is a second function; a procedure without `effect` counts
  as a change.
- AI chat (`ai.ask`, effect `spend`) is refused in the read-only stage.
- Text, email, phone, URL, boolean, money, multi-choice and long text fields are not indexed
  yet. The index is filled by the scheduled job, never inside a user's save.
- Sessions get a `host` column; deactivating a domain ends only the sessions of that host.
- Outside production `TENANT_DOMAIN` may lie under `APP_DOMAIN` (`ws.localhost`).
- A migration that would reserve the subdomain of an existing tenant stops with a message.
- The nightly copy dumps directly inside one snapshot, not from a database branch; the bucket
  deletes old copies, the job cannot.
- CI deploys with the Vercel command line; no deploy hook.
- The email about a staff access can arrive twice after a retry.

## Step outline

Tier and effort are suggestions. "Review" is the step's independent review. No step builds on
Fable. Steps T01S01 to T01S08 are the ones with a Fable review and come first; each leaves
`pnpm verify` green on its own.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T01S01 | F-02: `branding_set` is staff only | build | Migration `0102`; the three client-role callers moved to `admin`; allow-list, `platform-api.test.ts`, tenancy §1.4 with record lines; K1 case; F-02 closed. Proven by `pnpm test packages/db/test/contract`, `pnpm seed` | sonnet, medium | fable, high | Q1.2 |
| T01S02 | F-01, part 1: the 38 sign-in functions | build | Migration `0100` (functions, `auth.session.host`); `packages/db/test/auth-functions.test.ts`: each function as `erp_client`, keys, writable columns, error codes; the allow-list gains the `EXECUTE` entries. Nothing uses them yet | opus, high | fable, high | Q1.1 |
| T01S03 | F-01, part 2: the function adapter | build | `adapter-functions.ts`, `keys.ts`; `instance.ts`, `members.ts`, `rate-limit.ts`, `billing/store.ts` switched; census test; every server suite and `pnpm test:e2e e2e/signin.spec.ts e2e/members.spec.ts e2e/seats.spec.ts e2e/support.spec.ts` pass while the grants still exist | opus, high | fable, high | Q1.1 |
| T01S04 | F-01, part 3: revoke, contract, finding closed | build | Migration `0101`; allow-list, `client-role.test.ts`, tenancy §1.3 with record lines; `sign-in-tables.test.ts` rewritten with the attack cases; `docs/THREAT_MODEL.md` lines; F-01 closed; R30 "met" in `docs/BUILD_REPORT.md` and `tools/checks/report.mjs`. Proven by `pnpm test packages/db/test/contract/client-role.test.ts`, `pnpm kpi:k1 --gate`, `pnpm test:e2e e2e/signin.spec.ts` | opus, high | fable, high | Q1.1 |
| T01S05 | Billing stage: database and enforcement | build | Migration `0103`; `effect` on every client procedure; `TENANT_READ_ONLY`; `tenant-state.ts`, `rpc.ts`, the invitation hook, `grace.ts`; `me.get` and `billing.status` fields; stage matrix test (KE); K1 case | opus, high | fable, high | Q1.6 |
| T01S06 | Tenant domain: setting, resolution, reserved names | build | Migration `0105`; `domain.ts`, `resolve-tenant.ts`, `reserved-subdomains.ts`, host middleware, provisioning, signup, start-up refusal and health reason; online step `0100` with `tools/domains/backfill.ts`; tenancy §3, §4.2, §9 with record lines; attack cases. All suites pass with `TENANT_DOMAIN` unset and with it set in the new tests | opus, high | fable, high | Q1.9 |
| T01S07 | Staff access: the row, the email, the list procedure | build | Migrations `0106` (platform) and `0110` (tenant); `support.start` writes `staff_name`; `redeemSupport` writes first; `tenant-admins.ts`; outbox handler; `staffAccess.list`; grants in the extras, row factory, isolation inputs; tests incl. "no session when the write fails" | opus, high | fable, high | Q1.12 |
| T01S08 | Custom-domain safety: expiry, hourly check, deactivation | build | Migration `0104`; `session.host` set at creation and hand-off; the job on `domain_due`; `domain_deactivate` in every removal path; three outbox handlers; the CNAME rule; tenancy §6 with a record line; `custom-domains-safety.test.ts` with a fake clock; attack cases | opus, high | fable, high | Q1.8 |
| T01S09 | Integrate the reviewed work | integrate | `pnpm verify`, `pnpm test:e2e`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `node tools/checks/frozen.mjs --reviewed`, `pnpm db:online` twice on the dev target; repairs of what the steps broke between them | opus, high | none | Q1.1, Q1.2, Q1.6, Q1.8, Q1.9, Q1.12 |
| T01S10 | Billing stage in the apps | build | Client banner, read-only mapping of `config.resolved`, toast, locked screen from `stage`; staff overrides (`shutDays`, `shutUntil`, stage) in the three staff packages and `apps/admin`; catalog text; `e2e/nonpayment.spec.ts` with the two new cases | sonnet, high | opus, high | Q1.6 |
| T01S11 | Tenant domain across the stack | build | `tools/dev/stack.mjs`, `playwright.config.ts`, `e2e/helpers.ts`, `apps/client/src/host.ts`, admin links on `ws.localhost`; `.env.example`; decision 015 and `docs/HUMAN_TODO.md` lines; the hand-over check in `e2e/signin.spec.ts`. Proven by `pnpm test:e2e` | sonnet, high | opus, high | Q1.9 |
| T01S12 | Staff access page | build | `apps/client/src/views/settings/staff-access.tsx`, its hook, catalog text, email texts in every language; `e2e/support.spec.ts` finds the email and the entry | sonnet, medium | opus, high | Q1.12 |
| T01S13 | Custom domains page shows the state | build | `domains.list` fields `failingSince`, `expiresAt`; the page; email texts; `e2e/extras/domains.spec.ts` | sonnet, medium | opus, high | Q1.8 |
| T01S14 | Record index: tables and the write path | build | Migration `0111`; `index-entries.ts` called by create, update, remove, restore and import; grants in the extras, row factories; tests of entries per field type, deletion, un-flag and re-flag | opus, high | opus, high | Q1.3 |
| T01S15 | Record index: the fill | build | `packages/records/src/index-fill.ts`, job `record-index-fill`, online step `0101` with `tools/records/index-fill.ts`; `index-fill.test.ts` (stop and resume, a save during a fill, the 60-second rule with a fake clock) | opus, high | opus, high | Q1.3 |
| T01S16 | Record index: `list` uses it | build | `index-plan.ts`, `list.ts`, `RECORD_INDEX=off`; `index-plan.test.ts` (KD); `pnpm test:contract:indexed`; the Deviation in `docs/contracts/records.md` with a record line | opus, high | opus, high | Q1.3 |
| T01S17 | K3 measured | build | `tools/perf/model.ts`, `seed.ts`, `tools/kpi/k3.mjs`; proven by `pnpm kpi:k3 --gate` (reading in `autobuild/kpi.json` and `docs/KPI_LOG.md`). If the list still misses, the step reports the plan PostgreSQL chose and stops; it does not tune the target | sonnet, high | none | Q1.3, Q1.4 |
| T01S18 | The `staff` key and the plan's extras | build | `features.ts`, `tools/seed/platform.mjs`, a seed test (fresh and existing database); proven by `pnpm check` and the test | haiku, medium | opus, high | Q1.5 |
| T01S19 | Tax in Checkout | build | `checkout.ts`, `tools/stripe-mock`, tests; `tools/test/live` Stripe check expects a tax line and creates its price with `tax_behavior: 'exclusive'` | sonnet, medium | opus, high | Q1.7 |
| T01S20 | Nightly copy: store and run | build | `tools/backup/store.mjs`, `run.mjs`, `Dockerfile`, `aws/backup.yml`, scripts `backup:run`; `tools/backup/test/`; the `backup` live check | opus, high | opus, high | Q1.10 |
| T01S21 | Restore check and the recovery rehearsal | build | `verify.mjs`, `restore.mjs`, `tools/rehearse/recovery.mjs`, scripts; the RUNBOOK section "Come back at another host from the nightly copy"; proven by `pnpm rehearse:recovery --log` | sonnet, high | opus, high | Q1.10, Q1.11 |
| T01S22 | Hosted restore command, monitors, health | build | `tools/rehearse/hosted-restore.mjs`; `tools/uptime/monitors.json`; `select 1` in both health routes with tests; RUNBOOK sections "Timed restore on the hosted database" and "Uptime from outside"; `docs/HUMAN_TODO.md` lines | sonnet, medium | none | Q1.11, Q1.14 |
| T01S23 | A release waits for its migration | build | `ci.yml` job `deploy`, both `vercel.json`, the two checks with fixtures, RUNBOOK lines; proven by `pnpm check` and `pnpm check:selftest` | sonnet, medium | opus, high | Q1.13 |
| T01S24 | Integrate, and the upgrade rehearsal | integrate | `pnpm verify`, `pnpm test:e2e`, `pnpm test:a11y`, `pnpm kpi:k4 --gate`, `pnpm kpi:k5`, `pnpm kpi:k6`, `pnpm kpi:k7`, `pnpm rehearse:restore`; repairs | opus, high | none | all |
| T01S25 | Acceptance, part 1: run and record | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k3,kpi:k4,rehearse:restore --strict` plus the suites this track adds to `tools/accept/suites.json` (`rehearse:recovery`, `findings:closed:<step>` for both findings, KD, KE) | sonnet, medium | none | all |
| T01S26 | Acceptance, part 2: documents | accept | `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`, `docs/RUNBOOK.md`, `docs/HOWTO.md` (the `effect` field, the auth functions, `tenantDomain()`), `docs/HUMAN_TODO.md` lines of design section 8, in line with the code; added lines only | opus, high | none | all |

Order and dependencies: T01S02 to T01S04 in that order; T01S07 after T01S03 (the support
session goes through the new adapter); T01S08 after T01S07 (`tenantAdmins`, the first outbox
handler) and after T01S02 (`session.host`); T01S10 after T01S05; T01S11 after T01S06; T01S14 to
T01S17 in that order. Steps T01S18 to T01S22 need nothing of T00 and nothing of the other
steps (design section 11 proposes them as a track of their own).
