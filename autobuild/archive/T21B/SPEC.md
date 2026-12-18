# Spec of track T21B: offline settings and device grants

Part 21 of `docs/plan/BUILD_ORDER.md`, work group V1 of `docs/plan/ROADMAP.md`. The design is
`docs/design/part-21.md` (sections 2.4, 2.5, 2.7, 2.19, 3.1, 4.2, 5, 9, 10.4); it holds the exact
names, and this spec points at its sections. Step ids `T21BS01` to `T21BS07`. Migration of this
track: tenant `2100` (numbers `2100` to `2109` are this track's). No online step. Branch
`claude/final-build-t21b`.

Words: the tenant's *consent* is its admin's choice to allow offline use; a *grant* is the record
that a user enrolled one device for offline use; the *window* is how many days a device may show
its copy without a connection; a *working set* is the records of one type an enrolled device keeps
whole (every record the user may read, or the user's own), newest first, up to a row limit.

## Where the track starts

Track T00 is merged (frozen-contract guard, `--gate` on KPI commands, `pnpm accept:run --only …
--strict`, the findings check). Nothing else is needed: this track adds three tenant tables, nine
procedures and one settings page, and touches no file of T13A, T03 or T06A. Track T21C later adds
`offline.check`, the device-copy conditions of eligibility and the browser side; T21A runs beside
this track.

Today: procedures are declared in `packages/api-contract/src/contract/*.ts` with
`procedure({ feature, scope, grant? })` (`packages/api-contract/src/meta.ts`) and implemented in
`packages/server/src/procedures/*.ts` (pattern: `domains.ts`, with `tenantContext(context)`);
`GRANT_KEYS` are `customize` and `manageMembers`; tenant writes go through `commitChange`; the
request context has `session` (with `supportStaffId` for a support sign-in), `features`,
`config`, `schema`, `policy`, `store`, and the preview flag decided in
`packages/server/src/context.ts` (`withAccess`), which also loads the user's role ids.
Expressions are checked with `parseExpr` of `@erp/records/expr` and the record model's
expression check against a schema view. The settings pages live in
`apps/client/src/views/settings/` with routes in `apps/client/src/router.tsx`.

If `effect` exists in `ProcedureMeta` on `main` (part 1), the new procedures carry it (design
4.2); if not, they omit it and the track that merges second adds it. If part 4 renamed the grants,
the settings procedures carry the grant of the custom-domain procedures and the device list of
all members the grant of the members procedures. If the matrix of procedure grants (part 4)
exists, the procedures get their rows there.

## Requirements

- **Q21.15 Data.** Tenant migration `2100_offline.sql` creates `tenant.offline_settings`,
  `tenant.offline_working_sets` and `tenant.offline_devices` exactly as design 3.1 (columns,
  checks, the partial index, `tenant_fn.protect` on each, grants `select, insert, update` to
  `erp_client`, no delete), with Drizzle definitions, row factories and client-role grants;
  `tenant_fn.purge_tenant`'s test covers the three tables. `pnpm db:migrate` passes twice; the
  migration check passes.
- **Q21.16 Feature key.** `offline.use` exists in `packages/config/src/features.ts` with the
  description of design 4.2 and is in no plan.
- **Q21.17 Settings.** `offline.settingsGet` and `offline.settingsSet` (design 4.2; grant
  `customize`): no row reads as `allowed: false, maxDays: 3, roleIds: null`; `maxDays` 1 to 13;
  `roleIds` null or at most 100 ids that are roles of the published configuration, else
  `VALIDATION` `unknown_role`; turning `allowed` on sets `consent_at` and `consent_by`; turning it
  off revokes every active device of the tenant in the same `commitChange`
  (`revoked_reason = 'settings'`). Audit `offline.settings_set` with `{ before, after }`, event
  `offline.settings_changed`.
- **Q21.18 Working sets.** `offline.workingSetSet` and `offline.workingSetRemove` (grant
  `customize`): `typeId` must be a type of the published schema (`unknown_type`); `filter` null or
  an expression document that `parseExpr` accepts and that checks against the type's schema view
  (the codes of those functions, path `filter`); `maxRows` 1 to 2,000; at most 20 types
  (`too_many_types`) and 5,000 rows summed over types (`too_many_rows`). Audit
  `offline.working_set_set` and `offline.working_set_remove`.
- **Q21.19 Eligibility and policy.** `offlineEligibility(ctx)` in
  `packages/server/src/offline/eligibility.ts` returns `{ eligible, reason }` with the reasons of
  design 4.2 (`not_allowed`, `role`, `support`, `preview`), computed from the server's own session,
  preview flag and role ids, never from input. `offline.policy` answers it with `maxDays` and the
  working sets of the types the caller may read (`read.allow` of the caller's policy).
- **Q21.20 Enrolment.** `offline.enroll { label }` (1 to 80 characters): when not eligible,
  `FORBIDDEN` with `data.reason`; beyond 10 active devices of the user, `VALIDATION`
  `too_many_devices`; else one `commitChange` (audit `offline.device_enroll`, event
  `offline.device_enrolled`) inserts the row with `id = newId()` and answers `{ deviceId, until:
  now + maxDays, maxDays }`.
- **Q21.21 Device lists.** `offline.devices` lists the caller's own devices; `offline.devicesAll`
  (grant `manageMembers`) lists the tenant's devices with `userId`, newest first, at most 500.
- **Q21.22 Revocation.** `offline.deviceRevoke { deviceId }` revokes the caller's own device
  (reason `user`) or, with `manageMembers`, any device of the tenant (reason `admin` when it is
  not the caller's own); anything else is `NOT_FOUND` and writes nothing. Audit
  `offline.device_revoke`, event `offline.device_revoked`. Revoking a revoked device answers its
  existing `revokedAt`.
- **Q21.23 Effects and refusals.** Read procedures carry effect `read`, the others `change` (when
  part 1's `effect` exists). Every refusal is one of the codes above; no refusal names another
  user's device or another tenant's type.
- **Q21.24 Isolation and permissions.** `packages/server/test/isolation-inputs/offline.ts` covers
  the nine procedures; the isolation suite covers the three tables; the attack cases T21B 1 to 8 of
  design 5.2 pass (`packages/server/test/isolation/offline.test.ts`). K2 gains the grant rows of design 5.3
  where the matrix of procedure grants lives on `main`.
- **Q21.25 Admin page.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the
  screens built later: `apps/client/src/views/settings/offline.tsx`, route `/settings/offline`,
  one line in the settings menu for members with `customize`: the consent text of design 7
  (shown before the switch can be turned on, and accepted with it), the window, the roles (all,
  or chosen from the roles of the configuration), the working sets (record type, scope "every
  record the user can see" = `filter: null` or "records the user owns" = the expression of
  design 2.7, row limit), and, for members with `manageMembers`, the devices with user, label,
  last check and revoke (asks once). Texts in catalog namespace `offlineSettings`; logical
  directions.
- **Q21.26 Browser tests.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the
  screens built later: `e2e/offline-settings.spec.ts`: an admin allows offline use, sets 5 days,
  adds a working set "records the user owns" with 300 rows, sees it after a reload, revokes a
  device enrolled through the API; a member without `customize` has no menu line and gets
  `FORBIDDEN` from the procedures. The page is in the scans of `e2e/a11y`.
- **Q21.27 Measurements.** K1, K2 and K4 at target (KPIs below).
- **Q21.28 No job.** No job, schedule or `outboxHandlers` entry is added; the events have no
  handler.
- **Q21.29 Documents.** Added lines only: `docs/ARCHITECTURE.md` (the three tables and nine
  procedures), `docs/HOWTO.md` ("How a tenant allows offline use"), `docs/RUNBOOK.md` (how staff
  switch `offline.use` on for a tenant; what a revocation does and does not do to a lost device),
  `docs/THREAT_MODEL.md` (the consent and the device list), `docs/DECISIONS.md` (the defaults
  below, one line each).

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K1 isolation leaks | 0; three more tenant tables and nine more tenant procedures than at the start, all covered; the 8 cases of design 5.2 (T21B) | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 requests failed during an upgrade | 0 of at least 5,000 | `pnpm kpi:k4 --gate` |
| KA browser suite, KB accessibility | 100 % pass, none skipped; 0 serious or critical (existing screens; no new screen, owner 9 December 2026) | `pnpm test:e2e`, `pnpm test:a11y` |
| K3, K5, K6, K7 | not worse than `autobuild/kpi.json` at the start | `pnpm kpi:k3`, `pnpm kpi:k5`, `pnpm kpi:k6`, `pnpm kpi:k7` |

## What changes for people using the app

At the release: nothing (`offline.use` is in no plan). When staff switch it on for a tenant: its
admins see Settings, "Offline use", off, where they can allow it after reading the consent text,
choose the window, the roles and the working sets, and see and revoke devices. No device can use
the app offline until track T21C is merged; the enrolment procedure exists but nothing in the app
calls it yet.

## Frozen clauses changed

None. Expected unchanged: every test under `packages/*/test/contract/` (the client-role grants of
the new tables go to `packages/db/test/client-role.extras.json`, which is not frozen).

## Out of scope

`offline.check`, the device-copy conditions of eligibility (`device.copy`, device mode), the feed
subject on an admin revocation, the user's device page and everything in the browser (T21C); a
free expression editor for working sets (the procedure accepts any valid expression; the page
offers two scopes); deleting device rows.

## Decisions taken by default

Each is decided in the design with its reason.
- Consent is a tenant setting by an admin with `customize`, after a consent text; no row means not
  allowed (2.4).
- The window: 1 to 13 days, default 3 (2.5).
- Roles: null means every member (2.4).
- At most 10 active devices per user (2.4).
- Working sets: at most 20 types and 5,000 rows in all, 2,000 per type, newest change first; two
  scopes on the page (2.7).
- Turning offline use off revokes every device at once (reason `settings`) (Q21.17).
- Device rows are never deleted by the app (3.1).
- `last_check_at` is written by T21C's `offline.check` at most once a day (4.3).

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T21BS05 | Client `/settings/offline` (settings-menu line for `customize`): consent text before the switch, the window, the roles, the working sets (type, scope, max rows), the devices with revoke; `e2e/offline-settings.spec.ts`; the page in `e2e/a11y` | `offline.settingsGet`, `offline.settingsSet`, `offline.workingSetSet`, `offline.workingSetRemove`, `offline.devicesAll`, `offline.deviceRevoke` |

Step ids were renumbered when the screens were taken out (the design may still name the old ones): T21BS06 → T21BS05, T21BS07 → T21BS06, T21BS08 → T21BS07; removed: T21BS05.

## Step outline

Tier and effort are suggestions. "Review" is the step's independent review, by an agent that did
not see the work. No step builds on Fable. Each step leaves `pnpm verify` green on its own.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T21BS01 | Tables and the feature key | build | Migration `2100`; Drizzle definitions, row factories, client-role grants, the purge test; `offline.use`. Proven by `pnpm db:migrate` twice, `pnpm test packages/db`, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, medium | fable, high | Q21.15, Q21.16 |
| T21BS02 | Settings and working sets | build | `packages/api-contract/src/contract/offline.ts` (four procedures), `packages/server/src/offline/settings.ts`, `procedures/offline.ts`, both index files; isolation inputs for them; `packages/server/test/offline/settings.test.ts` (every validation code, the revocation by settings, audit rows). Proven by that test, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | fable, high | Q21.17, Q21.18, Q21.23 |
| T21BS03 | Eligibility, enrolment, devices, revocation | build | `eligibility.ts`, `devices.ts`, the other five procedures, their isolation inputs; `packages/server/test/offline/devices.test.ts`. Proven by that test, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | fable, high | Q21.19 to Q21.23, Q21.28 |
| T21BS04 | Attack cases and the matrix | test | The cases T21B 1 to 8 of design 5.2 in `packages/server/test/isolation/offline.test.ts`; the K2 rows of design 5.3. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | fable, high | Q21.24 |
| T21BS05 | Harden | harden | A read of the procedures against design 4.2 and 5.4; repairs with tests; `docs/THREAT_MODEL.md` lines. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm test packages/server/test/offline` | opus, high | fable, high | Q21.17 to Q21.24 |
| T21BS06 | Acceptance: run and record | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; `node tools/accept/run.mjs --floor --raise`; `pnpm kpi:k3`, `pnpm kpi:k5`, `pnpm kpi:k6`, `pnpm kpi:k7` compared with the start | sonnet, medium | none | Q21.27, all |
| T21BS07 | Documents | docs | The added lines of Q21.29 | sonnet, medium | sonnet, medium | Q21.29 |

Order and dependencies: T21BS01, T21BS02, T21BS03, T21BS04 in that order. T21BS05 after T21BS04. T21BS06, T21BS07 last.
