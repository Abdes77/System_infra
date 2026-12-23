> The step outline below (ids T14KS01 to T14KS11) is superseded by `autobuild/plan.json`, which has eight steps; everything else here stands.

# Spec of track T14K: country packs in a workspace

Part 14 of `docs/plan/BUILD_ORDER.md`, work group L1, added by the country packs re-cut of 9 December
2026. The design is `docs/design/part-14.md`, section "Country packs re-cut (9 December 2026)" (P1, P2,
P4, P10 "Packs in a workspace", P11 isolation, P12 interfaces); it holds the exact names and this spec
points at them. Step ids are `T14KS01` to `T14KS11`. Migration: tenant
`1420_money_country_packs.sql`. No online step. Branch `claude/final-build-t14k`. Needs: T14E (legal
entities) and T14C (the pack package). T14S and T14U are not needed: the tests use the fixture packs
`xa` and `xu` of `@erp/country-packs/testing`, and the real packs once merged.

Words: an entity's *pack* is the pack of its country (`packFor(entity.country)`); the *workspace pack*
is the pack of the default entity. *Applying* a pack to an entity runs every registered *applier*
(T15K adds the tax applier, T18L the chart applier) in one change, and records the pack and version.
*Admin* means a member holding the grant `customize`.

## Where the track starts

- From T14E: `tenant.legal_entities` (with `country`, `fiscal_year_start_month`, `base_currency`,
  `time_zone`, `currency_locked_at`), `getEntity`, `listEntities`, `defaultEntity` from
  `@erp/records/entities`; `packages/server/src/money/entities.ts` and its update rules; the `money`
  procedures in `packages/api-contract/src/contract/money.ts`, `schemas/money.ts`,
  `packages/server/src/procedures/money.ts`; the K1 file `packages/server/test/isolation/part-14.test.ts`
  and `packages/server/test/isolation-inputs/money.ts`; the K2 file
  `packages/permissions/test/matrix/part-14.test.ts`.
- From T14C: `packFor`, `resolvePack`, `listPacks`, `defaultsOf`, `createRegistry`, `fixtureRegistry`.
- Every write is one `commitChange` on `getTenantDb(tenantId)`; procedures name a feature key and may
  name `grant: 'customize'`; new feature keys start off.
- The planner compares every name above with the merged code; where one differs, the merged name is
  used and the behaviour of the design stays.

## Requirements

- **Q14.90 Table.** `1420_money_country_packs.sql`: `tenant.country_pack_entities` exactly as design
  P10 (`tenant_id`, `legal_entity_id`, `pack_id`, `pack_version`, `parts jsonb` with a check that it is
  an object, `applied_at`, `applied_by`, `version`; primary key `(tenant_id, legal_entity_id)`;
  `tenant_fn.protect`; grants `SELECT, INSERT, UPDATE`, no `DELETE`). Drizzle description, row factory,
  extras line. `pnpm db:migrate` passes twice; the migration check passes.
- **Q14.91 The server module.** `packages/server/src/packs/` (`index.ts`, `registry.ts`, `apply.ts`) as
  design P10: `packRegistry()` (the shipped registry; tests replace it with `usePackRegistryForTests`),
  `entityPack(db, entityId)` (`{ ok: true, pack, applied }` or `{ ok: false, reason: 'no_country' |
  'no_pack' | 'unknown_entity' }`), `requirePack(ctx, entityId, area)` (throws `VALIDATION` with one
  issue at `legalEntityId`, code `no_country_pack` or `entity_country_missing`; and `pack_not_applied`
  when the entity's pack has not been applied), `definePackApplier({ part, apply })` and
  `packAppliers()`; exported from `@erp/server` for the later tracks.
- **Q14.92 Procedures.** In the `money` group, feature `money.packs` (in `packages/config/src/
  features.ts`, in no plan), with the inputs, outputs, rights and effects of design P10:
  `money.packs.list` (member, read), `money.packs.status` (member, read; `legalEntityId` optional, the
  default entity otherwise; statuses `ready`, `not_applied`, `outdated`, `no_pack`, `no_country`),
  `money.packs.defaults` (member, read; `{ country }` → the pack's locale and fiscal defaults, for the
  entity form built later), `money.packs.apply` (admin, change; `{ legalEntityId, expectedVersion? }`;
  runs every applier and writes the row in one `commitChange`, audit `money.pack.applied`, event
  `money.pack.applied` `{ legalEntityId, packId, packVersion }`; applying the same version again changes
  nothing and answers the row).
- **Q14.93 The country is fixed once a pack is applied.** `money.entities.update` (T14E's
  `entities.ts`) refuses a change of `country` for an entity with a row in
  `tenant.country_pack_entities` (`VALIDATION`, path `country`, `locked`); a change of
  `fiscalYearStartMonth` outside the pack's `allowedStartMonths` is `VALIDATION` `not_in_pack`.
- **Q14.94 No country, no accounting.** `requirePack` is the one gate later tracks call; a test proves
  that an entity in a country with no pack (fixture registry, country `FR`) answers `no_country_pack`,
  an entity without a country `entity_country_missing`, and that `money.packs.status` says which.
- **Q14.95 Isolation and permissions.** K1 cases of design P11 (the table read and written only through
  the tenant's own database; `apply` on another tenant's entity is `NOT_FOUND`; an applier receives only
  the transaction of the caller's tenant); isolation inputs for the four procedures; K2: `apply` needs
  `customize`, the three reads need membership. Reviewer items of P11 examined by an agent that did not
  see the work.
- **Q14.96 Documents.** `docs/ARCHITECTURE.md` (a section "Country packs": packages, registry,
  appliers, the gate), `docs/HOWTO.md` ("Add a country pack" gains the workspace part), `docs/RUNBOOK.md`
  (an entity whose country has no pack; re-applying after a pack update), `docs/BUILD_REPORT.md`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| K1 isolation leaks | 0; one more tenant table and four procedures covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 upgrade | 0 failed requests of at least 5,000 with the migration | `pnpm kpi:k4 --gate` |
| K6 bundle | not worse than at the start | `pnpm kpi:k6 --gate` |
| KA browser suite | 100 % pass (existing files; no new screen) | `pnpm test:e2e` |

## What changes for people using the app

At the release: nothing. With `money.packs` on, an admin can see which pack each company uses and apply
it; a company in a country without a pack is told that accounting and invoicing are not available there
yet (the screen comes later from the owner's mockups).

## Frozen clauses changed

| File | Clause | Step |
| --- | --- | --- |
| `docs/contracts/tenancy.md` | §1.4 (`tenant.country_pack_entities` `SELECT, INSERT, UPDATE`) | T14KS01 |

With a `- CONTRACT` line in `docs/DECISIONS.md` and the review report of the step naming the file.

## Out of scope

- What each applier installs (T15K tax settings, T18L chart). Pack content (T14S, T14U).
- Changing the pack of a country for one tenant, or a tenant-made pack (design P2).
- The pages (Screens for later).

## Decisions taken by default

- The pack follows the entity's country; there is no separate pack choice (design P1).
- Rates and other pack data are read live from the shipped pack, never copied into tenant tables; the
  row records which version was applied (design P2).
- Applying never removes: a newer pack version adds what is new; `status` says `outdated` until applied.

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. These rows go to `autobuild/UI_DEFERRED.md`.

| Step | What the screen must do | API procedures |
| --- | --- | --- |
| T14K (new) | In Settings, Company: the pack of each company (name, version, status), "Apply" with the list of what it installs, the notice for a country without a pack; the entity form pre-filled with the pack's currency, time zone and fiscal year default | `money.packs.list`, `money.packs.status`, `money.packs.defaults`, `money.packs.apply` |

## Step outline

Tier and effort are suggestions. T14KS01, T14KS03, T14KS04 and T14KS06 add a tenant table, decide who
may apply and run code in the caller's transaction; their review is by Fable at `high`, an agent that
did not see the work. Each step leaves `pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T14KS01 | Table | build | `1420`, Drizzle, factory, extras, tenancy.md §1.4 with its record line. Proven by `pnpm db:migrate` (twice), `pnpm test packages/db`, `node tools/checks/frozen.mjs` | opus, high | fable, high | Q14.90 |
| T14KS02 | Key and contract | build | `money.packs`; the four procedures in the contract and schemas (handlers answer `NOT_FOUND` until built). Proven by `pnpm verify` | sonnet, high | opus, medium | Q14.92 |
| T14KS03 | Server module | build | `packages/server/src/packs/`, the export from `@erp/server`, `packages/server/test/packs/packs.test.ts` (fixture registry, every reason). Proven by the test | opus, high | fable, high | Q14.91, Q14.94 |
| T14KS04 | Procedures | build | The four handlers, isolation inputs, `procedures.test.ts` (apply twice, outdated, an applier that throws rolls back everything), K1 cases. Proven by `pnpm test packages/server/test/packs`, `pnpm kpi:k1 --gate` | opus, high | fable, high | Q14.92, Q14.95 |
| T14KS05 | Entity rules | build | The two rules in `entities.ts`, tests. Proven by `pnpm test packages/server/test/money/entities.test.ts` | sonnet, high | opus, high | Q14.93 |
| T14KS06 | Permission matrix | test | K2 cases in `part-14.test.ts`. Proven by `pnpm kpi:k2 --gate` | sonnet, high | fable, high | Q14.95 |
| T14KS07 | Harden | harden | Repairs the reviews left open. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `node tools/checks/frozen.mjs --reviewed` | opus, high | opus, high | Q14.90 to Q14.95 |
| T14KS08 | Integration | integrate | Through the API: a tenant with entities in `XA`, `XU` and `FR` (fixture registry); status, apply, the gate; the shipped registry loads without issue; repairs. Proven by `pnpm verify` | opus, medium | opus, medium | all |
| T14KS09 | Upgrade measurement | test | `pnpm kpi:k4 --gate` with the migration; result in the report | sonnet, medium | none | Q14.90 |
| T14KS10 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4,kpi:k6 --strict`; `node tools/accept/run.mjs --floor` | sonnet, medium | none | all |
| T14KS11 | Documents | docs | The lines of Q14.96. Proven by `pnpm verify` | sonnet, medium | sonnet, medium | Q14.96 |

Order: T14KS01, then T14KS02; T14KS03 after T14KS01; T14KS04 after T14KS02 and T14KS03; T14KS05 after
T14KS03; T14KS06 after T14KS04; then T14KS07 to T14KS11 in order.
