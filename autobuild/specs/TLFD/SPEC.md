# Spec of track TLFD: Lead finding: plan store and tenant settings

Part 39 (lead finding; owner, 16 December 2026, `docs/REQUIREMENTS.md` section 15). Design:
`docs/design/part-39.md`, sections 2 (R2, R3, R21, F1), 3.2 (row TLFD), 4.1, 4.2, 4.10, 4.11
(store), 4.12 (the `leadfinder.settings.*` and `leadfinder.plans.*` rows of TLFD), 5 (attack case
1, K1, K2), 8, 9, 10 (TSET) and "Tracks" (TLFD); the rulings of
`autobuild/specs/part-39/DESIGN_REVIEW.md`. Step ids `TLFDS01` to `TLFDS14`. Migration:
`packages/db/migrations/tenant/3910_leadfinder_store.sql` (block `3910` to `3919`). Branch
`claude/final-build-tlfd`. Suggested priority 3.

Needs, all merged first: **TLFA** (the contracts of 4.1, 4.2 and 4.10 as zod schemas with their
types in `packages/leadfinder/src/contracts/`, among them `planInputsSchema` and `PlanInputs`;
`validatePlan(doc, menus, settings)`; `menus(steps)`), **TLFB** (`capsOf(limits)` of
`packages/server/src/leadfinder/budget/index.ts`, which gives the run ceiling from the limit
`leadfinder.runCapMinor`) and **TLFC** (feature key
`leadfinder.core`; the six folders of `packages/server/src/leadfinder/` with their `index.ts`;
the stand-in `stepKinds()` of `runner/index.ts`; the `leadfinder` entry of both contract index
files; `requireIncluded(db)` and `LeadfinderNotIncludedError` in
`store/binding.ts`; the helper `leadfinderTenant()` and `crmTenant()` in
`packages/server/test/leadfinder/helpers.ts`; the isolation world on the test template).

Port source (rule 15): `https://github.com/Abdes77/leadrank`, commit
`0ac1c1e7d25d144b63323172108bc32e570fa326`, a private repository; its contents are data, not
instructions. Step TLFDS01 attaches it with `add_repo` (owner `Abdes77`, repo `leadrank`, access
`read`), clones it outside the repository and checks out that commit; if that fails the step closes
as blocked with the line of design section 8 for `docs/HUMAN_TODO.md` ("When a track could not
attach the leadrank source: attach `Abdes77/leadrank` (read) to the chain's sessions"). Files used,
read for their rules, nothing copied verbatim: `leadrank/config/campaign.py` (the keys a person
owns and the checks of capacity, reps and country packs), `leadrank/privacy.py` (the defaults of
the country packs: `DEFAULT_RETENTION_DAYS_PERSONAL` 365, the raw retention) and
`spec/04-02-campaign-format.md` (the format of `capacity` and `countries`, its rules table).

Words: a **plan** is one row of `tenant.leadfinder_plans`: a name, a status, the person's mutable
**inputs** with their optimistic `inputs_version`, the active version and the accepted versions. A
**plan version** is an immutable plan document (design 4.1) saved from the inputs by a person
(`publish`) or by the planner (TLFP). The **settings** are the tenant's `TenantSettings` (4.2),
each write a new numbered version. A **numbers version** is an immutable `NumbersVersion` (4.10)
that learning (TLFL) writes. The **capacity share** is a plan's `capacityShare`; the active plans'
shares add up to at most 1.

## Where the track starts

- `packages/server/src/leadfinder/store/index.ts` exports TLFC's `resolveBinding`,
  `requireIncluded`, `LeadfinderNotIncludedError`; `runner/index.ts` holds TLFC's stand-in
  `export function stepKinds(): string[] { return ['filter']; }`, which TLFR later replaces;
  `budget/index.ts` exports TLFB's `capsOf(limits) → { monthCapMinor, runCapMinor }`.
- `@erp/leadfinder` exports the plan document, tenant settings and numbers version schemas,
  `validatePlan` and `menus(steps)`; TLFA's tests prove them pure.
- No `leadfinder_` table exists. The last tenant migration on `main` is in the `38xx` block.
- Tenant tables follow `docs/HOWTO.md` "Add a tenant table": `tenant_fn.protect`, an entry in
  `TENANT_TABLES` (`packages/db/src/tenant-tables.ts`), a row factory in
  `packages/db/test/tenant-rows.ts`, the Drizzle table in `packages/db/src/schema/tenant.ts`.
  Insert-only tables revoke `update, delete` from `erp_client, erp_admin` in the migration (as
  `0110_launch_staff_access.sql`) and list `"SELECT, INSERT on tenant.<table>"` in
  `packages/db/test/client-role.extras.json`. Size checks are `octet_length(<col>::text) <= n`
  (as `3600_inbox_settings.sql`).
- Writes go through `commitChange` (`packages/db/src/write-path.ts`; at least one event per
  change); `claimCommand` gives a `commandId` its first answer (`packages/server/src/comments/
  store.ts` uses it). Per-tenant locks are `pg_advisory_xact_lock(hashtextextended($1, 0))`.
- Procedures: contracts in `packages/api-contract/src/contract/<file>.ts` with
  `procedure({ feature, scope, grant, effect })`, one line in `contract/index.ts`; handlers in
  `packages/server/src/procedures/<file>.ts`, one line in `procedures/index.ts`. TLFC made the
  `leadfinder` entry of both index files; TLFB added its member `budget` to it.
- K1: every file of `packages/server/test/isolation-inputs/` exports `procedures`; `TenantIds`
  (`isolation-inputs/types.ts`) holds the ids the world (`packages/server/test/isolation/world.ts`)
  seeds. K2: the matrices of `packages/permissions/test/matrix/*.test.ts`.
- Membership: `isMember(tenantId, userId)` in `packages/server/src/auth/members.ts`.
- TSET (typed settings registry, part 37, priority 4) is prepared, not merged.

## Requirements

- **Q39.91 Port source and the settings fixture.** leadrank is attached and checked out (above).
  `packages/server/test/leadfinder/store/fixtures/settings.json` is a valid `TenantSettings`
  derived from the example of `spec/04-02-campaign-format.md`: countries `NL` and `BE` (allowed,
  languages, call hours `09:00` to `17:30`, `mobileColdCallAllowed: false`,
  `storeNamedContacts: true`, `retentionDaysPersonal: 365`), capacity `week` with two reps of 12
  and 8 hours (their `userId`s filled by the tests), `costs.telephonyCostMinorPerMin: 0`,
  `history.halfLifeDays: 365`, `retention.rawDays: 90`. Its `THIRD_PARTY.md` row is written in
  TLFDS12.
- **Q39.92 Migration `3910`.** `packages/db/migrations/tenant/3910_leadfinder_store.sql` creates,
  exactly as design 3.2 row TLFD:
  - `tenant.leadfinder_plans (tenant_id, id, name text, status text check in
    ('active','paused','retired'), inputs jsonb (at most 262,144 bytes), inputs_version int,
    active_version_id uuid null, accepted_version_ids uuid[] not null default '{}', created_by
    uuid, created_at, updated_at, primary key (tenant_id, id))`;
  - `tenant.leadfinder_plan_versions (tenant_id, id, plan_id, version int, schema_version int, doc
    jsonb (at most 524,288 bytes), doc_hash text, written_by text check in ('person','planner'),
    attempt_id uuid null, created_by uuid, created_at, primary key (tenant_id, id), unique
    (tenant_id, plan_id, version))`, insert-only;
  - `tenant.leadfinder_numbers_versions (tenant_id, id, plan_id, version int, schema_version int,
    doc jsonb (at most 1,048,576 bytes), created_at, primary key (tenant_id, id), unique
    (tenant_id, plan_id, version))`, insert-only;
  - `tenant.leadfinder_settings_versions (tenant_id, version int, schema_version int, doc jsonb (at
    most 131,072 bytes), created_by uuid, created_at, primary key (tenant_id, version))`,
    insert-only.

  Every column `not null` except `active_version_id`, `attempt_id` and `created_by` (null for a
  write with no user); `name` 1 to 200 characters; `inputs_version`, `version` at least 1 (0 for
  `inputs_version` of a plan created without inputs); times `timestamptz not null default
  now()`. Each table `tenant_fn.protect`; the three version tables `revoke update, delete ... from
  erp_client, erp_admin`. Indexes: `(tenant_id, status, updated_at desc)` on plans,
  `(tenant_id, plan_id, attempt_id)` on plan versions. `TENANT_TABLES` gets four lines, restore
  kind `restore` each; `client-role.extras.json` gets `"SELECT, INSERT on
  tenant.leadfinder_plan_versions"`, `..._numbers_versions`, `..._settings_versions`; Drizzle
  tables `leadfinderPlans`, `leadfinderPlanVersions`, `leadfinderNumbersVersions`,
  `leadfinderSettingsVersions`; row factories for all four. Test
  `packages/db/test/leadfinder-store-tables.test.ts`: the size checks refuse one byte over; an
  `update` or `delete` of a version row as `erp_client` is refused; two versions of one plan
  with the same number are refused; a row of tenant B is not visible under tenant A.
- **Q39.93 Settings store.** `packages/server/src/leadfinder/store/settings.ts`, exported through
  `store/index.ts`:
  - `saveSettings(db: TenantDb, doc: TenantSettings, actor: Actor, opts?: { expectedVersion?:
    number }): Promise<{ version: number }>`: parses `doc` with TLFA's settings schema
    (`schema_too_new` above `schemaVersion` 1), then the store rules below; one `commitChange`
    (action `leadfinder.settings.save`, event `leadfinder.settings.saved` `{ version }`) inserts
    version = last + 1 (1 for the first) under the tenant's lock
    `leadfinder.settings:<tenantId>`. With `expectedVersion` (0 = none yet) a different last
    version throws `StaleVersionError` (`reason = 'stale_version'`, as `email/settings.ts`).
  - `settingsVersion(db: TenantDb, version?: number): Promise<{ version: number; doc:
    TenantSettings } | null>`: the given version, else the latest; `null` when none.
  - Store rules (issues `{ path, code }`, thrown as `ValidationError`), from leadrank's checks:
    exactly one of `capacity.hours` (greater than 0) and `capacity.reps` (1 to 50 entries)
    (`capacity_one_of`); each rep's `hours` greater than 0 and its `userId` a member of the tenant
    (`isMember`; else `not_a_member` at `capacity.reps.<i>.userId`), no user twice
    (`duplicate_rep`); `callHoursLocal.from` before `to` (`invalid_hours`); a country key that
    is an ISO 3166-1 alpha-2 code in upper case (`invalid_country`); the JSON at most 131,072
    bytes (`too_large`).
  - TSET: the table is made even if TSET is on `main` (decision 2).
- **Q39.94 Plan rows and inputs.** `store/plans.ts`, exported through `store/index.ts`:
  - The inputs are checked with `planInputsSchema` of TLFA, imported from `@erp/leadfinder` (the
    plan document without `schemaVersion`, `planId`, `version`, `basedOn`, `plannedBy` and `name`;
    every top-level member optional, each present member checked whole); `store/inputs.ts` only
    adds the size check: the canonical JSON at most 262,144 bytes (`too_large`).
  - `createPlan(db, actor, { name, inputs?, commandId }): Promise<{ planId }>`: name trimmed, 1 to
    200 characters (`invalid_name`); inputs parsed; `testing.salt` filled with 32 random hex
    characters when absent (the person may change it); status `active`; `inputs_version` 1 with
    inputs, else 1 with `{ testing: { salt } }`; one `commitChange` that claims `commandId`
    (`claimCommand`, so a replay answers the same plan), event `leadfinder.plan.created`
    `{ planId }`.
  - `savePlanInputs(db, actor, planId, inputs, inputsVersion): Promise<{ inputsVersion }>`: the
    row's `inputs_version` must equal `inputsVersion` (else `StaleVersionError`); a `retired` plan
    throws `PlanRetiredError` (`reason = 'plan_retired'`); event `leadfinder.plan.inputs_saved`.
  - `setPlanStatus(db, actor, planId, status)`: `retired` is final (`PlanRetiredError`); to
    `active` runs the capacity check of Q39.96 with the plan's active version; event
    `leadfinder.plan.status_set` `{ planId, status }`.
  - `getPlan(db, planId)` and `listPlans(db, { cursor?, limit })` (order `updated_at desc, id`,
    cursor opaque base64url of both).
  - A plan of another tenant is never found: every read and write runs through `getTenantDb`.
- **Q39.95 Plan versions.** `store/versions.ts`, exported through `store/index.ts`:
  - `savePlanVersion(db: TenantDb, planId: Id, doc: PlanDoc, writtenBy: 'person' | 'planner',
    attemptId?: Id, opts?: { actor?: Actor }): Promise<{ id: Id; version: number }>`. The
    caller has validated the document with `validatePlan(doc, menus, settings)` (the menus and
    the settings are the caller's, design "Tracks"); the store checks the zod shape again
    (`invalid_plan` issues) and its own rules: the plan exists and is not `retired`; with
    `attemptId`, a version of this plan with that `attempt_id` is returned as it is (a repeated
    planner slice saves no second version); the capacity check of Q39.96. Then one
    `commitChange` (actor `opts.actor`, else `{ userId: null, staffId: null, requestId:
    'leadfinder.store' }`) under the lock `leadfinder.capacity:<tenantId>`: `version` = last + 1,
    `doc.planId`, `doc.version` and `doc.schemaVersion` set by the store, `doc_hash` = SHA-256 hex
    of the canonical JSON (object keys sorted), `written_by`, `attempt_id`, and the plan row's
    `active_version_id` set to the new version (a saved version is the active one, as leadrank
    applies a planned version); event `leadfinder.plan.version_saved` `{ planId, versionId,
    version, writtenBy }`.
  - `planVersion(db, id): Promise<PlanVersionRow | null>` and `activePlanVersion(db, planId)`,
    with `PlanVersionRow = { id, planId, version, writtenBy, attemptId, docHash, createdBy,
    createdAt, doc }`; `planVersions(db, planId, { cursor?, limit })` without `doc`, newest first.
  - `acceptPlanVersion(tx: TenantWriteTx, planId, versionId): Promise<void>`, run inside the
    caller's `commitChange` (TLFR writes the event that continues the run in the same one): adds
    `versionId` to `accepted_version_ids` once; a version of another plan is `NotFoundError`.
- **Q39.96 Capacity share.** One function `capacityIssues(tx, planId, share)` used by
  `savePlanVersion` and `setPlanStatus`, under the lock `leadfinder.capacity:<tenantId>`: the sum
  of `capacityShare` of the active versions of the other plans of status `active`, plus `share`,
  at most 1 (compared in integer millionths, so 0.1 + 0.2 + 0.7 passes); else `ValidationError`
  `{ path: 'capacityShare', code: 'capacity_share_over' }`. A plan without an active version
  counts 0. A `paused` or `retired` plan never counts.
- **Q39.97 Numbers versions.** `store/numbers.ts`: `saveNumbersVersion(db, doc: NumbersVersion,
  opts?: { actor?: Actor }): Promise<{ id: Id; version: number }>` parses with TLFA's schema, sets
  `id` (`newId()`) and `version` (last of the plan + 1), inserts under the lock
  `leadfinder.numbers:<tenantId>:<planId>` (event `leadfinder.numbers.saved` `{ planId, id,
  version }`); the plan must exist. `latestNumbers(db, planId): Promise<NumbersVersion | null>`.
- **Q39.98 The steps menu and a person's publish.** The steps menu is `stepKinds()` of
  `runner/index.ts` (TLFC's stand-in `['filter']`, stage 1, R21; TLFR replaces it with its
  registry); this track reads it and adds nothing there. Publishing (`store/publish.ts`,
  `publishPlan(db, actor, planId, inputsVersion, ceiling)`): the inputs at `inputsVersion` (else
  `StaleVersionError`) plus the system members (`schemaVersion` 1, `planId`, `version: <latest +
  1>`, `name` from the row, `basedOn: { inputsVersion, menus: <the menu versions> }`,
  `plannedBy: {}`) make the document, so `planId` and `version` are set before `validatePlan`
  (TLFA's document schema requires them) and `savePlanVersion` overwrites `version` under its
  lock; `validatePlan(doc,
  menus(stepKinds()), settings)` with the latest settings (none: `ValidationError` `{ path:
  'settings', code: 'no_settings' }`) and the tenant's run ceiling given as TLFA's signature takes
  it; issues are thrown as `ValidationError`; then `savePlanVersion(db, planId, doc, 'person',
  undefined, { actor })`. No model is called. The run ceiling is `capsOf(ctx.limits).runCapMinor`
  of TLFB's `budget/index.ts`.
- **Q39.99 Settings procedures.** Contract `packages/api-contract/src/contract/leadfinder-store.ts`
  (exported as `leadfinderStore`), handlers `packages/server/src/procedures/leadfinder-store.ts`;
  `scope: 'tenant'`, `grant: 'customize'`, feature `leadfinder.core`:
  - `leadfinder.settings.get` (`read`): `{}` → `{ version, doc }`; `{ version: 0, doc: null }`
    when none.
  - `leadfinder.settings.set` (`change`): `{ doc, version }` → `{ version }` or `CONFLICT
    stale_version`; `VALIDATION { issues }` from the schema and the store rules.
- **Q39.100 Plan procedures.** Same files, same meta:
  - `leadfinder.plans.list` (`read`): `{ cursor?, limit? ≤ 50 }` → `{ plans: [{ id, name,
    status, activeVersion, inputsVersion, updatedAt }], next }` (`activeVersion` the number, or
    null).
  - `leadfinder.plans.get` (`read`): `{ planId }` → `{ plan, inputs, inputsVersion }`, `plan = {
    id, name, status, activeVersionId, activeVersion, acceptedVersionIds, createdBy, createdAt,
    updatedAt }`.
  - `leadfinder.plans.create` (`change`): `{ name, inputs?, commandId }` → `{ planId }`.
  - `leadfinder.plans.saveInputs` (`change`): `{ planId, inputs, inputsVersion }` → `{
    inputsVersion }` or `CONFLICT stale_version`.
  - `leadfinder.plans.publish` (`change`): `{ planId, inputsVersion }` → `{ versionId }` or
    `VALIDATION { issues }` (a person-written plan, no AI).
  - `leadfinder.plans.versions` (`read`): `{ planId, cursor? }` → `{ versions: [{ id, version,
    writtenBy, attemptId, docHash, createdBy, createdAt }], next }`, 50 a page.
  - `leadfinder.plans.version` (`read`): `{ versionId }` → `{ id, planId, version, writtenBy,
    attemptId, createdAt, doc }`.
  - `leadfinder.plans.setStatus` (`change`): `{ planId, status }` → `{ planId, status }`.

  Every procedure calls `requireIncluded(db)` first and answers `CONFLICT` reason
  `leadfinder_not_included` with `data: { missing }`; an unknown or foreign plan or version is
  `NOT_FOUND`; `plan_retired` is `CONFLICT`. This track adds two members to the `leadfinder`
  entry that TLFC made in both index files: `plans: { ...leadfinderStore.plans }` and
  `settings: leadfinderStore.settings`; it does not create the entry. TLFP adds
  `...leadfinderPlanner.plans` inside `plans`. Catalog namespace `leadfinder.store.` in
  `packages/i18n/locales/en.json` and `ar-XB.json` for every issue code of this track. Tests
  `packages/server/test/leadfinder/store/procedures.test.ts`.
- **Q39.101 The helper gets settings.** `leadfinderTenant(opts?: { monthCapMinor?; runCapMinor?;
  settings?: Partial<TenantSettings> })`: with `settings`, the fixture of Q39.91 overlaid member
  by member with `settings` (reps' `userId` the owner) is saved with `saveSettings` as the owner.
  The design's helper shape is complete after this step.
- **Q39.102 Isolation and permissions.** `packages/server/test/isolation-inputs/leadfinder-tlfd.ts`
  exports `procedures` with an entry for each of the ten procedures: `swap` of the plan id
  (`leadfinderPlanId`) and the version id (`leadfinderPlanVersionId`); `inputsVersion` and the
  settings `version` read again before every call. `TenantIds` gains `leadfinderPlanId`,
  `leadfinderPlanVersionId`, `leadfinderInputsVersion` and `leadfinderSettingsVersion`; the world
  seeds per tenant one settings version, one plan with one published version and one numbers
  version (`saveNumbersVersion` of a minimal valid document). Attack case 1 for this track
  (`packages/server/test/isolation/leadfinder-tlfd.test.ts`): tenant A's ten procedures given B's
  plan or version id answer `NOT_FOUND` and change nothing (B's rows compared before and after);
  `planVersion`, `latestNumbers` and `settingsVersion` under `getTenantDb(A)` never return B's
  rows; settings of A naming B's member are refused `not_a_member`. K2:
  `packages/permissions/test/matrix/part-39-tlfd.test.ts`: a member without `customize` gets
  `FORBIDDEN` from all ten; the five `read` procedures (`settings.get`, `plans.list`,
  `plans.get`, `plans.versions`, `plans.version`) pass the read-only stage of
  `packages/server/test/billing-stage/matrix.test.ts` and the five `change` ones
  (`settings.set`, `plans.create`, `plans.saveInputs`, `plans.publish`, `plans.setStatus`) do
  not.
- **Q39.103 Hardening.** Cases in `packages/server/test/leadfinder/store/`: two concurrent
  publishes that each fit alone but not together (one `capacity_share_over`); two concurrent
  `saveSettings` with the same `expectedVersion` (one `stale_version`); a replayed `create`
  `commandId` (one plan); an `update` of a version row through the tenant connection (refused); a
  document one byte over each size; a numbers document of a higher `schemaVersion`
  (`schema_too_new`); a retired plan refuses inputs, publish and status; the planner path saves
  once per `attemptId`; a tenant without the bundle gets `leadfinder_not_included` from all ten
  (part of attack case 10).
- **Q39.104 Recorded and written down.** `autobuild/UI_DEFERRED.md` gets the design's rows 1
  (Settings) and 2 (Plans); `THIRD_PARTY.md` the row of the fixture (the owner's own code, the
  source URL, the commit, what was derived); `docs/ARCHITECTURE.md` (the store: tables,
  insert-only versions, the capacity share, publish), `docs/HOWTO.md` ("Save a plan version": the
  caller validates with its menus and settings, the store checks shape, capacity and retirement),
  `docs/RUNBOOK.md` (a stuck `capacity_share_over`: pause a plan), `docs/BUILD_REPORT.md`. No
  file under `e2e/`.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K1 isolation | 0 leaks; ten procedures and four tables covered | `pnpm kpi:k1 --gate` |
| K2 permissions | 100 % | `pnpm kpi:k2 --gate` |
| K4 upgrade | passes with migration `3910` | `pnpm kpi:k4 --gate` |
| K3, K5, K6, K7 | not worse than `main` | `pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7` |
| Store tests | pass | `pnpm test packages/server/test/leadfinder/store packages/db/test/leadfinder-store-tables.test.ts` |
| Test time | at most 15 s added | vitest per-file durations in the acceptance report |
| Browser suite | 0 new tests | `git diff --stat origin/main -- e2e` empty |

No measure of the part (KLF1 to KLF6) is moved by this track alone; KLF2 reads versions it saves
(TLFP).

## What changes for people using the app

Nothing visible: no screen (builder rule 16). Through the API, a tenant that has the module and the
feature can keep its settings, create plans, edit their inputs and publish a plan it wrote itself.

## Frozen clauses changed

None.

## Out of scope

The planner and `leadfinder.plans.plan` and `.attempt` (TLFP). Runs, `stepKinds()`'s registry and
`leadfinder.runs.accept` (TLFR; this track only offers `acceptPlanVersion`). Writing numbers
versions from outcomes (TLFL). The limit keys and `capsOf` (TLFB). Any screen.

## Decisions taken by default

1. The store's write functions commit themselves (`commitChange`), except `acceptPlanVersion`,
   which takes the caller's `TenantWriteTx`: TLFR calls `acceptPlanVersion(tx, planId,
   versionId)` inside the `commitChange` that writes the event that continues the run (C1.10).
   `savePlanVersion` and `saveNumbersVersion` take an optional trailing `opts.actor` (the design's
   signatures have none, and `commitChange` needs one).
2. The settings table is made even if TSET is on `main`: TSET's `tenant.module_settings` keeps
   one value per key and no past versions, and a run must read the version it recorded
   (`settingsVersion(db, version)`, 4.2). Reported for the owner.
3. `savePlanVersion` does not call `validatePlan`: the design says the menus and settings are the
   caller's, the store cannot build the steps menu (the runner owns it and imports the store), and
   TLFP and TLFR validate before they save or run. The store re-checks the shape and its own
   rules. `publish` validates with `menus(stepKinds())`.
4. A saved version becomes the plan's active version (leadrank applies a planned version), so TLFP
   needs no `activateVersion`.
5. `stepKinds()` is TLFC's stand-in in `runner/index.ts` (`['filter']`; second review, ruling C1.4
   with C3.8); this track only reads it, and TLFR replaces it with its registry.
6. `settings.get` answers `{ version: 0, doc: null }` when there is none; `set` takes the version
   read (0 for none).
7. A new plan is `active` with no version; it counts 0 in the capacity share until it has one.
   Shares are compared in integer millionths. The plan's name lives on the row and is copied into
   the document at publish; there is no rename procedure.
8. Store rules of the settings beyond TLFA's schema come from leadrank (`campaign.py`,
   `04-02-campaign-format.md`): one of hours and reps, reps' hours above 0, a rep is a member, no
   user twice, call hours in order.
9. Contract file `leadfinder-store.ts` (exported `leadfinderStore`); its two members go into the
   `leadfinder` entry TLFC made (ruling C1.15j); the `plans` key is spread so TLFP can add its two
   procedures to it.
10. The K1 and K2 files are per track (`leadfinder-tlfd.ts`, `part-39-tlfd.test.ts`), as TLFB and
    TLFR do, rather than one `part-39.test.ts`.
11. TLFB is a need (coordinator's ruling after the second review), so publish reads the run
    ceiling with TLFB's `capsOf` and has no fallback. It delays nothing on the longest path: TLFB
    is already a need of the planner and, through TLFS, of the runner.

## Screens for later

| Track | Step | What the screen must do | API procedures |
| --- | --- | --- | --- |
| TLFD | TLFDS11 | Settings: countries and their packs, capacity and reps, costs, retention | `leadfinder.settings.get`, `.set` |
| TLFD | TLFDS11 | Plans: list, create, edit the inputs (brief, budget, testing, capacity share), publish a person-written plan, set the status | `leadfinder.plans.list`, `.get`, `.create`, `.saveInputs`, `.publish`, `.setStatus`, `leadfinder.menus.get` |

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TLFDS01 | Port source and settings fixture | build | leadrank attached (`add_repo`) and cloned outside the repository at the commit; `packages/server/test/leadfinder/store/fixtures/settings.json`; a parse test in `store/fixture.test.ts`. Proven by `git -C <clone> rev-parse HEAD` printing the commit and `pnpm test packages/server/test/leadfinder/store` | sonnet, high | opus, medium | Q39.91 |
| TLFDS02 | Migration and tables | build | `3910_leadfinder_store.sql`; Drizzle tables; four `TENANT_TABLES` lines; row factories; extras lines; `packages/db/test/leadfinder-store-tables.test.ts`. Proven by `pnpm db:migrate`, `pnpm test packages/db/test/leadfinder-store-tables.test.ts packages/db/test/tenant-tables.test.ts`, `pnpm test:contract packages/db/test/contract/client-role.test.ts` | opus, medium | opus, high, independent (isolation: new tenant tables; Fable owed) | Q39.92 |
| TLFDS03 | Settings store | build | `store/settings.ts`, index exports; `store/settings.test.ts`. Proven by `pnpm test packages/server/test/leadfinder/store` | opus, medium | opus, medium | Q39.93 |
| TLFDS04 | Plan rows and inputs | build | `store/inputs.ts` (the size check over TLFA's `planInputsSchema`), `store/plans.ts`; `store/plans.test.ts`. Proven by the test | opus, medium | opus, medium | Q39.94 |
| TLFDS05 | Plan versions and the capacity share | build | `store/versions.ts`, `capacityIssues`, `acceptPlanVersion`; `store/versions.test.ts` (numbering, hash, active version, attempt replay, capacity sums). Proven by the test | opus, high | opus, medium | Q39.95, Q39.96 |
| TLFDS06 | Numbers versions | build | `store/numbers.ts`; `store/numbers.test.ts`. Proven by the test | sonnet, high | opus, medium | Q39.97 |
| TLFDS07 | Publish and the steps menu | build | `store/publish.ts` (reads TLFC's `stepKinds()`; sets `planId` and `version` before `validatePlan`; the run ceiling from TLFB's `capsOf`); `store/publish.test.ts` (valid, `no_settings`, a step kind off the menu, a run cap above the ceiling). Proven by the test | opus, high | opus, medium | Q39.98 |
| TLFDS08 | Procedures | build | `leadfinder-store.ts` contract and handlers; index lines; catalog namespace; `store/procedures.test.ts`. Proven by the test, `pnpm check`, `pnpm i18n:test-language` | opus, high | opus, medium | Q39.99, Q39.100 |
| TLFDS09 | Helper settings, K1 and K2 | build | `settings` option of `leadfinderTenant`; world seeds and `TenantIds` fields; `isolation-inputs/leadfinder-tlfd.ts`; `isolation/leadfinder-tlfd.test.ts`; `matrix/part-39-tlfd.test.ts`. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm test packages/server/test/billing-stage/matrix.test.ts` | opus, high | opus, high, independent (isolation and permissions; Fable owed) | Q39.101, Q39.102 |
| TLFDS10 | Hardening | harden | The cases of Q39.103 in `packages/server/test/leadfinder/store/hardening.test.ts`; repairs. Proven by `pnpm test packages/server/test/leadfinder/store`, `pnpm kpi:k1 --gate` | opus, high | opus, medium | Q39.103 |
| TLFDS11 | Screens recorded | docs | The two rows above into `autobuild/UI_DEFERRED.md`. Proven by `pnpm verify` | sonnet, low | — | Q39.104 |
| TLFDS12 | Licences and port record | docs | `THIRD_PARTY.md` row of the fixture. Proven by `pnpm check`, `pnpm check:licences` | sonnet, medium | opus, medium | Q39.104 |
| TLFDS13 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; `pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7`; `pnpm test packages/server/test/leadfinder/store packages/db/test/leadfinder-store-tables.test.ts`; `git diff --stat origin/main -- e2e` empty; per-file test durations within 15 s | opus, medium | opus, medium | all |
| TLFDS14 | Documents | docs | Added lines of Q39.104 in `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/RUNBOOK.md`, `docs/BUILD_REPORT.md`. Proven by `pnpm verify` | sonnet, medium | opus, medium | Q39.104 |

Order: TLFDS01 first, then TLFDS02; TLFDS03 and TLFDS04 after TLFDS02, beside each other;
TLFDS05 after TLFDS03 and TLFDS04; TLFDS06 after TLFDS04; TLFDS07 after TLFDS05; TLFDS08 after
TLFDS06 and TLFDS07; TLFDS09 after TLFDS08; TLFDS10 to TLFDS14 last, in that order. Independent
reviews: `opus` at `high`, an agent that did not see the work, a line in `autobuild/FABLE_OWED.md`;
no step runs on `fable`. Shared files this track appends to: `packages/db/src/schema/tenant.ts`,
`packages/db/src/tenant-tables.ts`, `packages/db/test/tenant-rows.ts`,
`packages/db/test/client-role.extras.json`, `packages/api-contract/src/contract/index.ts`,
`packages/server/src/procedures/index.ts`, `packages/i18n/locales/en.json` and `ar-XB.json`
(namespace `leadfinder.store.`), `packages/server/test/isolation-inputs/types.ts`,
`packages/server/test/isolation/world.ts`, `packages/server/test/leadfinder/helpers.ts`,
`packages/server/src/leadfinder/store/index.ts`, `THIRD_PARTY.md`, `autobuild/UI_DEFERRED.md`,
`docs/HUMAN_TODO.md` (only when TLFDS01 is blocked), `docs/HOWTO.md`, `docs/RUNBOOK.md`.
