# Spec of track T12G: staff access grants and the tenant's audit log

Part 12 of `docs/plan/BUILD_ORDER.md`, work group F12: staff enter a tenant only through a
time-limited grant with a reason, of which the tenant's admins are always told; prior approval
is an option on enterprise plans (`docs/REQUIREMENTS.md` section 14, B5). Tenants read and
export their own audit log, which staff will reach only under a grant from T12H on. The design
is `docs/design/part-12.md`, sections 2.24 to 2.28, 3.1 (`1201`), 3.2 (`1220`), 4.2 to 4.5,
5, 6 (rows T12G). Step ids `T12GS01` to `T12GS13`. Migrations `platform/1201`, `tenant/1220`; no
online step. Branch `claude/final-build-t12g`.

## Where the track starts

Merged before it: T00; T01A (`tenant.staff_access` written first by `redeemSupport`, the email
to the tenant's admins, `staffAccess.list` and its page, `effect` in procedure meta,
`tenantAdmins`, `handoff_staff`); T04 (`ctx.grants`, `readOnlyPolicy`); T05 (session columns
`methods`, limits, the rule that support sessions never extend); T11A (the dated audit table
`tenant.audit_log_v2`, `AUDIT_LOG_SOURCE` in `packages/db/src/logs.ts`, the `log-tables` check);
T12A (staff permissions are rows of `staff.roles`; `owner` holds every name, design 2.2). The planner compares
design section 10 with the code first.

What is true before it: `support.start` (staff permission `support.signin`) makes a one-hour
support hand-off into a member's session without asking anyone; the tenant learns of it
afterwards (item 1.13); `erp_client` cannot read `tenant.audit_log` (tenancy §5.3) and the staff
API serves it (`audit.list`).

## Requirements

- **Q12.73 Data.** `platform/1201_staff_grants.sql` and `tenant/1220_staff_access.sql` exactly as
  design 3.1 and 3.2; the six functions in `platformApi()` with typed wrappers; tenancy §3 and
  `client-role.allow.json` with record lines; `pnpm db:migrate` twice; migration check.
- **Q12.74 Staff permissions.** `STAFF_PERMISSIONS` gains `grants.open` and `grants.write`
  (`owner` holds both by definition); a migration line adds `grants.open` to `support` (design
  2.2).
- **Q12.75 Opening.** `grants.open` (design 4.2): the user must be a member; `write` needs
  `grants.write`; reason at least ten characters after trimming; 5 to 60 minutes; the tenant
  active. Status `ready`, or `requested` with `approve_by = now + 24 h` when the tenant requires
  approval (2.25: a missing or wrongly signed policy row counts as required). One staff audit
  row. At most three open grants per staff member and tenant (`too_many_grants`).
- **Q12.76 Signed decisions.** `packages/server/src/grants/signature.ts` (client side) and
  `packages/server-admin/src/grants/signature.ts` (staff side) compute and check design 2.25's
  HMAC with `GRANT_DECISION_SECRET` (both projects; missing: decisions and "require approval"
  cannot be saved, and every tenant counts as requiring approval). Tests: a tampered field, a
  wrong secret, another grant id, all refused.
- **Q12.77 Starting.** `grants.start` only by the opener, only `ready`, within `approve_by` when
  approval applied and after checking the signature; it sets `started`, `ends_at`, and returns
  the hand-off URL (`platform.handoffs` kind `support` with `grant_id`). `support.start` keeps its
  input and opens and starts a `read` grant of 60 minutes; with approval required it answers
  `FORBIDDEN` with reason `approval_required`.
- **Q12.78 The grant session.** The redeem refuses a support hand-off whose grant is not
  `started`, has ended, is for another tenant or another member; the session gets `grant_id` and
  `expires_at = ends_at`; `tenant.staff_access` gets `grant_id`, `reason`, `level`. The session
  middleware checks every support session's grant (`staff_grant_get`, 15-second cache per
  process) and ends the session (`401`) when it is not `started` or past `ends_at`.
- **Q12.79 Read-only grants.** With level `read` the request's policy is
  `readOnlyPolicy(policy)` and every procedure with `effect: 'write'` answers `FORBIDDEN` with
  reason `grant_read_only`; builder drafts and publishes are writes. `matrix/grant-read.test.ts`
  runs the matrix's writes under a read grant and finds every one refused.
- **Q12.80 The tenant decides.** `staffAccess.pending`, `staffAccess.decide`, `staffAccess.end`,
  `staffAccess.policyGet`, `staffAccess.policySet` (design 4.3): grant `manageMembers`; writes
  need a fresh sign-in; `policySet` with `true` needs feature `staffaccess.approval` (added,
  starting off); each write signs its call and writes one tenant audit row. Ending a started
  grant cuts the staff member off within 15 seconds (a test with a fake clock).
- **Q12.81 People are told.** Event `staff_access.requested` with handler
  `on.staff_access.requested` emails the tenant's admins (who, the reason, the level, a link to
  the page); the email of item 1.13 at the start now names the reason and the level; staff get the decision in `grants.list` (showing it on their list is deferred with the staff screens, owner 9 December 2026).
- **Q12.82 The staff access page.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept
  for the screens built later: T01A's `views/settings/staff-access.tsx` shows reason, level,
  state, start and end, approve, deny and end buttons, and the "require approval" switch (shown
  with the key); the support banner names the level.
- **Q12.83 Staff screens.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the
  screens built later: `apps/admin/src/views/tenants/access.tsx`: open a grant (member, level,
  reason, minutes), the list with states, "Start" (opens the link in a new tab), "End";
  `e2e/admin/grants.spec.ts` covers open, start, read-only refusal, end by the tenant.
- **Q12.84 Tenants read the audit log.** `tenant/1220` grants `SELECT` on `tenant.audit_log` and
  `tenant.audit_log_v2` to `erp_client`; the readers use `AUDIT_LOG_SOURCE` (no table name
  outside `packages/db`); `audit.list` and `GET /api/audit/export` (design 4.3) with grant `manageMembers`
  and feature `audit.log` (added, starting off), keyset paging on `(at, id)`, filters, at most
  366 days per export, CSV and JSON lines; a record's detail cut to the fields the reader may see
  now (2.28); each export writes an `audit.export` row. Tenancy §1.4, §1.5, §5.3 and
  `write-path.test.ts` with record lines.
- **Q12.85 The audit log page.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for
  the screens built later: `views/settings/audit-log.tsx` with filters, paging and export; text
  from the catalogs; accessibility scan; `e2e/audit-log.spec.ts`.
- **Q12.86 Isolation.** The cases of design 5.2 for T12G, including a grant of B redeemed on A,
  a forged signature, a decision with another tenant's id, a session after the tenant ended the
  grant, and audit rows of B never in A's list or export.
- **Q12.87 Frozen clauses.** Each clause of design section 6 marked T12G, changed in the step
  named below, with its record line and review.
- **Q12.88 Documents.** Added lines: `docs/ARCHITECTURE.md` sections 11 and 13,
  `docs/RUNBOOK.md` (opening a grant; `GRANT_DECISION_SECRET` must match in both projects),
  `docs/THREAT_MODEL.md`, `docs/HUMAN_TODO.md` (set the secret; which plans hold
  `staffaccess.approval` and `audit.log`), `.env.example`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| K1 isolation leaks | 0; the new procedures and the handler covered; the cases of Q12.86 | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 %, with `grant-read.test.ts` | `pnpm kpi:k2 --gate` |
| K4 requests failed during an upgrade | 0 of at least 5,000 | `pnpm kpi:k4 --gate` |
| K6 shell size | not worse | `pnpm kpi:k6` |
| K7 staff screens | not worse | `pnpm kpi:k7` |
| KA, KB | 100 % pass; 0 serious findings | `pnpm test:e2e`, `pnpm test:a11y` |

## What changes for people using the app

Staff give a reason and a level for every entry; a read grant cannot change anything. Tenant
admins see the reason and level, can end a grant, and on plans with the key can require their
approval first. With `audit.log`, admins can read and export the audit log, with record values
they may not see left out.

## Frozen clauses changed

Design section 6, rows T12G: tenancy.md §1.4, §1.5, §3, §5.3;
`packages/db/test/contract/write-path.test.ts`; `packages/db/test/contract/client-role.allow.json`.

## Out of scope

Removing `erp_admin`'s tenant reach and the staff `audit.list` and `tenantConfig.*` procedures
(T12H); a staff principal that is not a member; extending a running grant; the audit chain
(T12I).

## Decisions taken by default

- A grant names a member to act as, plus a level (design 2.24).
- Tenant decisions are signed with a secret the database does not hold (2.25).
- A missing or broken approval setting counts as "approval required" (fail closed).
- 15-second cache of the grant state per process.
- Tenants read the audit log with `manageMembers`, cut to visible fields (2.28).

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T12GS09 | Client staff access page (T01A's `settings/staff-access`): reason, level, state, start and end, approve, deny and end buttons, the "require approval" switch with the key; the support banner names the level; `e2e/staff-access.spec.ts` | `staffAccess.list`, `staffAccess.pending`, `staffAccess.decide`, `staffAccess.end`, `staffAccess.policyGet`, `staffAccess.policySet` |
| old T12GS10 | Client `settings/audit-log` with filters, paging and export; `e2e/audit-log.spec.ts` | `audit.list`, `audit.export` |
| old T12GS11 | Admin `tenants/access`: open a grant (member, level, reason, minutes), list with states and the tenant's decision, "Start" (link in a new tab), "End"; `e2e/admin/grants.spec.ts` | admin `grants.open`, `grants.list`, `grants.start`, `grants.end` |
| old T12GS13 | Accessibility scan and whole browser suite with the screens above | as above |

Step ids were renumbered when the screens were taken out (the design may still name the old ones): T12GS12 → T12GS09, T12GS14 → T12GS10, T12GS15 → T12GS11, T12GS16 → T12GS12, T12GS17 → T12GS13; removed: T12GS09, T12GS10, T12GS11, T12GS13.

## Step outline

"Fable": independent review of a change to sign-in, isolation or permissions (`fable`,
`high`). No step is built by Fable.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T12GS01 | Tables and functions | build | Migrations `1201`, `1220` (without the audit grant), Drizzle, row factory changes, `platformApi()` wrappers, the staff permission lines; tenancy §3 and `client-role.allow.json` with record lines; `packages/db/test/staff-grants.test.ts`. Proven by `pnpm db:migrate` (twice), `pnpm test packages/db`, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | sonnet, high | Fable | Q12.73, Q12.74 |
| T12GS02 | Signatures | build | The two `signature.ts` files and their tests. Proven by `pnpm test packages/server/test/grants/signature.test.ts packages/server-admin/test/grants/signature.test.ts` | opus, high | Fable | Q12.76 |
| T12GS03 | Opening and starting | build | `grants.open`, `grants.list`, `grants.start`, `grants.end`, `support.start` rewritten; `packages/server-admin/test/grants/`. Proven by `pnpm test packages/server-admin` | opus, high | Fable | Q12.75, Q12.77 |
| T12GS04 | The grant session | build | Redeem checks, `grant_id` on the session, the middleware check with its cache, `staff_access` columns; `packages/server/test/grants/session.test.ts`. Proven by the test, `pnpm test packages/server/test/handoff.test.ts` | opus, high | Fable | Q12.78 |
| T12GS05 | Read-only grants | build | The policy and the `effect` refusal; `matrix/grant-read.test.ts`. Proven by the test, `pnpm kpi:k2 --gate` | opus, high | Fable | Q12.79 |
| T12GS06 | The tenant decides | build | `staffAccess.*` procedures, feature key, events, handler; tests with a fake clock. Proven by `pnpm test packages/server/test/grants`, `pnpm kpi:k1 --gate` | opus, high | Fable | Q12.80, Q12.81 |
| T12GS07 | The audit log for tenants | build | The `SELECT` grant in `1220`; `audit.list`, the export route, masking, the feature key; tenancy §1.4, §1.5, §5.3 and `write-path.test.ts` with record lines; `packages/server/test/procedures/audit.test.ts`. Proven by the test, `pnpm test:contract`, `pnpm kpi:k1 --gate` | opus, high | Fable | Q12.84, Q12.87 |
| T12GS08 | Isolation cases | test | The cases of Q12.86. Proven by `pnpm kpi:k1 --gate` | sonnet, high | opus | Q12.86 |
| T12GS09 | Emails | build | The request email and the start email with reason and level; tests. Proven by `pnpm test packages/server/test/grants/emails.test.ts` | sonnet, medium | opus | Q12.81 |
| T12GS10 | Harden | harden | The cases of design 5.2 and 5.4 for T12G; repairs of what the reviews left open; `docs/THREAT_MODEL.md` lines. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `node tools/checks/frozen.mjs --reviewed` | opus, high | Fable | Q12.75 to Q12.86 |
| T12GS11 | Integration | integrate | Open, approve, start, read-only refusal, end by the tenant, and the audit rows of all of it read through the tenant's audit procedures, through the API; repairs. Proven by `pnpm verify`, `pnpm test:e2e` (existing suites) | opus, medium | opus | all |
| T12GS12 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; K6, K7 read; suites registered; `--floor --raise` | sonnet, medium | none | all |
| T12GS13 | Documents | docs | The added lines of Q12.88 | sonnet, medium | sonnet | Q12.88 |

Order: S01, S02; S03 after S02; S04 after S03; S05 after S04; S06 after S02 and S01; S07 after
S01; S08 after S04, S06, S07; S09 after S06; then S10 to S13.
