# Spec of track T01A: launch items, sign-in and tenancy

Part 1 of `docs/plan/BUILD_ORDER.md`, first of three tracks. It does `docs/HUMAN_TODO.md` items
1.1, 1.2, 1.8, 1.10, 1.11, 1.13 and 10.2. The design is `docs/design/part-01.md`; it holds the
exact names (tables, columns, functions, files) and this spec points at its sections. Step ids
are `T01AS01` to `T01AS17`. Migrations of this track: platform `0100` to `0106`, tenant `0110`;
online step `0100`.

## Where the track starts

The MVP is built. Track T00 is merged, and this track uses what it added: the frozen-contract
guard (`pnpm contract:record`, `- CONTRACT` lines in `docs/DECISIONS.md`, check `frozen`,
`node tools/checks/frozen.mjs --reviewed`); `--gate` on each `pnpm kpi:k<n>`;
`pnpm accept:run --only <ids> --strict`; `node tools/checks/findings.mjs --closed <step>` with
chain step ids; the job `e2e` in `.github/workflows/ci.yml`. `pnpm verify`, `pnpm test:e2e` and
`pnpm test:a11y` exit 0. Item 1.4 (accessibility) was done by T00.

Readings of 7 December 2026: K1 0 leaks in 343 cases, 9 tenant tables, 35 procedures; K2 737
of 737. Findings F-01 (high) and F-02 are open (`docs/security/findings.json`). Nothing is
deployed; no account exists.

**This track does not depend on T01B or T01C, and must not assume either is merged.**

- T01B adds `tenant.record_index` and `tenant.record_index_fields`. K1 counts 10 tenant tables
  on this branch, 12 once both are merged.
- T01C adds the key `staff`, puts the six extras into plan `standard`, and adds `select 1` to
  the health routes. A test of this track that needs an extra (`domains.custom`) switches it
  on with an override, as the seeds do today.
- Both other tracks add lines to `packages/server/src/cron.ts`,
  `packages/db/test/client-role.extras.json`, `packages/db/test/tenant-rows.ts`,
  `packages/server/src/routes/health.ts` and the shared documents. A conflict when `main` is
  merged is resolved by keeping both sides.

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
  do. F-01 is closed in `docs/security/findings.json` and its lock the way T00 defines (the
  finding's `step` becomes the closing step id, with `closedBy` naming a test file that holds
  the finding's id); the R30 row of `docs/BUILD_REPORT.md` says "met" and
  `tools/checks/report.mjs` expects that.
- **Q1.2 `branding_set` is staff only (F-02, item 1.2).** Migration `0102`; the call as
  `erp_client` fails with 42501; `pnpm seed` still sets the acme logo; F-02 is closed the same
  way.
- **Q1.6 A read-only stage before the workspace is shut (item 1.8).**
  `platform_api.billing_stage` returns `ok`, `past_due`, `restricted` or `shut` with both
  dates, by the formula of design 2.5 (defaults 14 and 30 days; a grace extension moves the
  shut date; `shut_until` sets it). In `restricted`, every procedure whose `effect` is not
  `read` and that is not `lockExempt` answers `TENANT_READ_ONLY` (402), a procedure without
  `effect` included, and accepting an invitation is refused; reading, search and CSV export
  work. In `shut`, only `lockExempt` procedures answer. The app shows a banner in `restricted`
  and hides what cannot be used. Staff can set `shutDays` and `shutUntil`.
  `platform_api.tenant_runtime` is unchanged.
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
  fixtures that prove they fail. The `vercel.json` property and the command line were written
  from memory: the builder checks them against Vercel's documentation if it can be reached;
  if it cannot, the files stay as designed and a line in `docs/HUMAN_TODO.md` (item 10.2) says
  that both are unverified and are checked on the first push.

Every requirement except Q1.13 changes isolation, sign-in or permissions: it ships with the
attack cases of design section 5 and an independent review.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| K1 isolation leaks | 0; every tenant table (10 on this branch) and 36 procedures covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 requests failed during an upgrade | 0 of at least 5,000 | `pnpm kpi:k4 --gate` |
| K3, K5 to K7 | not worse than on `main`; measured only if a step touched what they measure | `pnpm kpi:k3`, `pnpm kpi:k5` to `pnpm kpi:k7` |
| KA browser suite | 100 % pass, none skipped, tenants on the second domain | `pnpm test:e2e` |
| KB accessibility | 0 serious or critical findings, the new pages included | `pnpm test:a11y` |
| KE stage matrix | 100 % of procedure and stage pairs | `pnpm test packages/server/test/billing-stage/matrix.test.ts` |
| KG open findings | F-01 and F-02 closed, none open at high | `node tools/checks/findings.mjs --closed <closing step>` |

## What changes for people using the app

A workspace past day 14 of a failed payment can be read, searched and exported, with a banner,
instead of being locked; from day 30 it is shut as before. A tenant's admins get an email at
each staff sign-in and a page listing them, and warnings about a failing custom domain.
Workspace addresses are under the tenant domain. Nobody is signed out.

## Frozen clauses changed

Each with a `- CONTRACT` line and the review report of its step (design section 6 has the
wording).

| File | Clause | Step |
| --- | --- | --- |
| `packages/db/test/contract/client-role.allow.json` | tenancy §1.4 (`branding_set`) | T01AS01 |
| `packages/db/test/contract/platform-api.test.ts` | tenancy §3 (`branding_set` grant and cases) | T01AS01 |
| `docs/contracts/tenancy.md` | §1.4 | T01AS01 |
| `packages/db/test/contract/client-role.allow.json` | tenancy §1.3 (functions in, table grants out) | T01AS02, T01AS04 |
| `packages/db/test/contract/client-role.test.ts` | §1.3, §1.5 (stricter) | T01AS04 |
| `docs/contracts/tenancy.md` | §1.3 | T01AS04 |
| `docs/contracts/tenancy.md` | §3 reserved names, §4.2, §9 | T01AS06 |
| `docs/contracts/tenancy.md` | §6 (a session records its host) | T01AS08 |

`resolve-tenant.test.ts` and the reserved-name cases of `platform-api.test.ts` are expected to
pass unchanged; a needed change is recorded the same way.

## Out of scope

- Items 1.3 (T01B), 1.5, 1.6, 1.9, 1.12, 12.9, 12.12 (T01C), 1.4 (done by T00), 1.7 (nothing).
- Trials, plan changes, later billing stages (F16, T06B). New sign-in methods (T05).
- The job worker (S2): everything scheduled runs in the every-minute route.
- Any account, deployment, DNS change, hosted database or paid resource. The live steps are
  lines in `docs/HUMAN_TODO.md` (design section 8).
- Running online steps from CI.

## Decisions taken by default

- Keyed access functions for the sign-in library, not one generic function and not one per
  query shape (design 2.1). The staff instance keeps the old adapter.
- The auth functions are in the frozen allow-list, not in the extras.
- `tenant_runtime` stays; the stage is a second function; a procedure without `effect` counts
  as a change. AI chat (`ai.ask`, effect `spend`) is refused in the read-only stage.
- Sessions get a `host` column; deactivating a domain ends only the sessions of that host.
- Outside production `TENANT_DOMAIN` may lie under `APP_DOMAIN` (`ws.localhost`).
- A migration that would reserve the subdomain of an existing tenant stops with a message.
- CI deploys with the Vercel command line; no deploy hook.
- The email about a staff access can arrive twice after a retry.

## Step outline

Tier and effort are suggestions. "Review" is the step's independent review. No step builds on
Fable. Steps T01AS01 to T01AS08 are the ones with a Fable review and come first; each leaves
`pnpm verify` green on its own.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T01AS01 | F-02: `branding_set` is staff only | build | Migration `0102`; the three client-role callers moved to `admin`; allow-list, `platform-api.test.ts`, tenancy §1.4 with record lines; K1 case; F-02 closed. Proven by `pnpm test packages/db/test/contract`, `pnpm seed` | sonnet, medium | fable, high | Q1.2 |
| T01AS02 | F-01, part 1: the 38 sign-in functions | build | Migration `0100` (functions, `auth.session.host`); `packages/db/test/auth-functions.test.ts`: each function as `erp_client`, keys, writable columns, error codes; the allow-list gains the `EXECUTE` entries, with a record line. Nothing uses them yet | opus, high | fable, high | Q1.1 |
| T01AS03 | F-01, part 2: the function adapter | build | `adapter-functions.ts`, `keys.ts`; `instance.ts`, `members.ts`, `rate-limit.ts`, `billing/store.ts` switched; census test; every server suite and `pnpm test:e2e e2e/signin.spec.ts e2e/members.spec.ts e2e/seats.spec.ts e2e/support.spec.ts` pass while the grants still exist | opus, high | fable, high | Q1.1 |
| T01AS04 | F-01, part 3: revoke, contract, finding closed | build | Migration `0101`; allow-list, `client-role.test.ts`, tenancy §1.3 with record lines; `sign-in-tables.test.ts` rewritten with the attack cases; `docs/THREAT_MODEL.md` lines; F-01 closed; R30 "met" in `docs/BUILD_REPORT.md` and `tools/checks/report.mjs`. Proven by `pnpm test packages/db/test/contract/client-role.test.ts`, `pnpm kpi:k1 --gate`, `pnpm test:e2e e2e/signin.spec.ts` | opus, high | fable, high | Q1.1 |
| T01AS05 | Billing stage: database and enforcement | build | Migration `0103`; `effect` on every client procedure; `TENANT_READ_ONLY`; `tenant-state.ts`, `rpc.ts`, the invitation hook, `grace.ts`; `me.get` and `billing.status` fields; stage matrix test (KE); K1 case | opus, high | fable, high | Q1.6 |
| T01AS06 | Tenant domain: setting, resolution, reserved names | build | Migration `0105`; `domain.ts`, `resolve-tenant.ts`, `reserved-subdomains.ts`, host middleware, provisioning, signup, start-up refusal and health reason; online step `0100` with `tools/domains/backfill.ts`; tenancy §3, §4.2, §9 with record lines; attack cases. All suites pass with `TENANT_DOMAIN` unset, and the new tests with it set | opus, high | fable, high | Q1.9 |
| T01AS07 | Staff access: the row, the email, the list procedure | build | Migrations `0106` (platform) and `0110` (tenant); `support.start` writes `staff_name`; `redeemSupport` writes first; `tenant-admins.ts`; outbox handler; `staffAccess.list`; grants in the extras, row factory, isolation inputs; tests incl. "no session when the write fails" | opus, high | fable, high | Q1.12 |
| T01AS08 | Custom-domain safety: expiry, hourly check, deactivation | build | Migration `0104`; `session.host` set at creation and hand-off; the job on `domain_due`; `domain_deactivate` in every removal path; three outbox handlers; the CNAME rule; tenancy §6 with a record line; `custom-domains-safety.test.ts` with a fake clock; attack cases | opus, high | fable, high | Q1.8 |
| T01AS09 | Integrate the reviewed work | integrate | `pnpm verify`, `pnpm test:e2e`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `node tools/checks/frozen.mjs --reviewed`, `pnpm db:online` twice on the dev target; repairs of what the steps broke between them | opus, high | none | Q1.1, Q1.2, Q1.6, Q1.8, Q1.9, Q1.12 |
| T01AS10 | Billing stage in the apps | build | Client banner, read-only mapping of `config.resolved`, toast, locked screen from `stage`; staff overrides (`shutDays`, `shutUntil`, stage) in the staff packages and `apps/admin`; catalog text; `e2e/nonpayment.spec.ts` with the two new cases | sonnet, high | opus, high | Q1.6 |
| T01AS11 | Tenant domain across the stack | build | `tools/dev/stack.mjs`, `playwright.config.ts`, `e2e/helpers.ts`, `apps/client/src/host.ts`, admin links on `ws.localhost`; `.env.example`; decision 015 and `docs/HUMAN_TODO.md` lines; the hand-over check in `e2e/signin.spec.ts`. Proven by `pnpm test:e2e` | sonnet, high | opus, high | Q1.9 |
| T01AS12 | Staff access page | build | `apps/client/src/views/settings/staff-access.tsx`, its hook, catalog text, email texts in every language; `e2e/support.spec.ts` finds the email and the entry; the page is added to an accessibility scan | sonnet, medium | opus, high | Q1.12 |
| T01AS13 | Custom domains page shows the state | build | `domains.list` fields `failingSince`, `expiresAt`; the page; email texts; `e2e/extras/domains.spec.ts` (the extra switched on by an override) | sonnet, medium | opus, high | Q1.8 |
| T01AS14 | A release waits for its migration | build | `ci.yml` job `deploy`, both `vercel.json`, the two checks with fixtures, RUNBOOK and `docs/HUMAN_TODO.md` lines; the vendor documentation checked as Q1.13 says; proven by `pnpm check` and `pnpm check:selftest` | sonnet, medium | opus, high | Q1.13 |
| T01AS15 | Integrate, and the upgrade rehearsal | integrate | `pnpm verify`, `pnpm test:e2e`, `pnpm test:a11y`, `pnpm kpi:k4 --gate`, `pnpm rehearse:restore`, `pnpm db:online` twice; repairs | opus, high | none | all |
| T01AS16 | Acceptance: run and record | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4,rehearse:restore --strict` plus the suites this track adds to `tools/accept/suites.json` (`findings:closed:<step>` for both findings, the stage matrix) | sonnet, medium | none | all |
| T01AS17 | Documents | accept | Added lines only: `docs/ARCHITECTURE.md` (sign-in functions, billing stage, tenant domain, staff access, domain safety, release), `docs/BUILD_REPORT.md`, `docs/RUNBOOK.md` (release; run `pnpm db:online` after a release with an online step), `docs/HOWTO.md` (the `effect` field, a new auth function, `tenantDomain()`), the `docs/HUMAN_TODO.md` lines of design section 8 for items 4.2, 5.1, 5.2, 5.5, 8.3 and 10 | opus, high | none | all |

Order and dependencies: T01AS02 to T01AS04 in that order; T01AS07 after T01AS03 (the support
session goes through the new adapter); T01AS08 after T01AS07 (`tenantAdmins`, the first outbox
handler) and after T01AS02 (`session.host`); T01AS10 after T01AS05; T01AS11 after T01AS06;
T01AS12 after T01AS07; T01AS13 after T01AS08. T01AS01, T01AS02, T01AS05, T01AS06 and T01AS14
depend on no other step of the track.
