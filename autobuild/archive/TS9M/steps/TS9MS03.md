# TS9MS03 · Scope fields and the plan

## Outcome

`planRollups` decides which stored totals a tenant keeps: from the shapes of its published blocks
over large types and the read rules of its roles, it returns the rollups to keep, to create and to
mark unneeded, the same for the same input in any order. `scopeFieldsOf` tells which fields a
role's read rule needs as dimensions. Both only choose what is stored: they can never widen what a
caller sees, because every answer still goes through `matchRollup` (TS9MS02) with the caller's own
read condition. TS9B's job `totals.plan` calls `planRollups` and writes its result.

## Read

- `autobuild/SPEC.md` (Q32.14, Q32.15)
- `docs/design/part-32.md` sections 2.3, 2.5, 2.16, 2.17 (steps 1 to 7), 3.1 (`totals_rollups`:
  `source`, `state`, `reason`, the unique index on active `def_hash`), 5.2
- `packages/records/src/rollup/types.ts`, `constants.ts`, `constraints.ts`, `match.ts` (`defHash`),
  `index.ts`
- `packages/records/src/contract.ts` (`AccessRule` with `when` and `via`, `FIELD_TYPES`)
- `docs/contracts/permissions.md` §1.3, §1.5, §2.2 (roles, rules, link rules; read only)

## Owns

- `packages/records/src/rollup/plan.ts` (new), `src/rollup/index.ts` (add the exports),
  `src/rollup/types.ts` (add members only, if needed)
- `packages/records/test/rollup/plan.test.ts` (new)
- `docs/DECISIONS.md`: new lines at its end

## Do not change

- `packages/records/src/rollup/constraints.ts`, `constants.ts`, `match.ts` and the tests and
  helper of TS9MS01, TS9MS08 and TS9MS02 (`constraints.test.ts`, `generated.test.ts`, `gen.ts`,
  `match.test.ts`, `match-generated.test.ts`, `def-hash.test.ts`): reviewed.
- `packages/records/test/contract/**`, `docs/contracts/**`: frozen.

## Interfaces

- `scopeFieldsOf(read: AccessRule | undefined, type: RecordTypeDef): string[] | 'unmappable'`:
  - `read` absent, `allow` not `true`, or a `via` (link-rule branches admit records the condition
    does not): `'unmappable'` (the planner ignores such a role for the type: it reads nothing, or
    only through the live path);
  - `allow: true` without `when`: `[]`;
  - `when` reduced by `toConstraints` with placeholder values (a fixed UUID for `user.id`, a fixed
    whole-hour instant for `now`, its UTC date for `today`, no `page` or `vars`): not reducible:
    `'unmappable'`; otherwise the sorted ids of the fields whose constraint is a **set** (a range
    field cannot be a dimension: rule 2 of design 2.4 serves it only as the date field). A set on a
    field that is not `groupable` in `FIELD_TYPES`, or on the system field `id`, can never be a
    dimension (as `store/totals.ts` refuses to group by it): `'unmappable'`. Write both choices
    into `docs/DECISIONS.md`.
  - The rules arrive **after** `expandRoleVars` of `@erp/permissions` with placeholder attributes
    (one placeholder id per list variable, one for `user.primaryOrgUnit`), done by the caller
    (TS9B's job; `@erp/records` cannot import permissions), so `in orgUnit [placeholder]` gives the
    `orgUnit` field. A raw role variable that reaches `parseExpr` unexpanded is refused there:
    `'unmappable'`. Add a DECISIONS line saying TS9B must expand the rules this way.
- `planRollups(input: { types: RecordTypeDef[]; shapes: TotalsShape[]; roles: PlanRole[];
  existing: ExistingRollup[] }): { keep: string[]; create: PlannedRollup[]; unneeded: string[] }`
  (`PlanRole` is the structural subset of `RoleDef` in types.ts; `@erp/records` must not import
  `@erp/permissions`).

## Design 2.17, as built here

1. Shapes: only plannable shapes of a type in `types`; a shape with more than 4 dims or 10
   measured fields alone is skipped; identical shapes are kept per occurrence (each block counts
   for step 5's ranking).
2. Scope fields per role and type with `scopeFieldsOf`; "roles that read the type" are those whose
   rule gives `[]` or fields.
3. Groups per type and date field: shapes in ascending number of dims, then by `canonicalJson` of
   the shape; a shape joins the first group whose union of dims stays at most `TOTALS_MAX_DIMS` and
   of measured fields at most `TOTALS_MAX_MEASURES`, else starts a new group.
4. Scope dims: each group adds the scope fields of the roles that read the type, the field needed by
   most roles first (then by field id), while the dims stay at most 4; a field that does not fit is
   left out (those roles get advice `scope` at answer time; nothing to return here).
5. Limits: at most `TOTALS_ROLLUPS_PER_TYPE` per type and `TOTALS_ROLLUPS_PER_TENANT` in all, the
   groups with more shapes first (ties by `canonicalJson` of the definition).
   After step 4, two groups with the same definition (same `defHash`) become one: the later is
   dropped and its shapes count for the first, so `create` never holds two definitions with one
   hash.
6. Grain from the date field's type: `date` gives `day`, `dateTime` (custom or `createdAt`,
   `updatedAt`) gives `hour`, none gives `none`. Dims and measures of a definition sorted by id, so
   the same set gives the same `defHash`.
7. Diff by `defHash`: equal to an existing `building` or `live` rollup: its id in `keep`; else in
   `create`, except when an existing `disabled` rollup with the same hash has `reason` `no_saving`
   or `staff` (recreating it would undo that decision every day; write this into DECISIONS); an
   existing `source: 'plan'` rollup in `building` or `live` that is not kept: its id in `unneeded`
   (TS9B dates it and switches it off after `TOTALS_UNUSED_DAYS`); `source: 'staff'` rollups are
   never in `unneeded`. `keep` and `unneeded` sorted by id; `create` in the order of step 5.

## Existing code first (RULES.md rules 14 and 15)

This is platform-specific code: no npm or GitHub search. Reuse `toConstraints`, `defHash`,
`fieldTypeIn` and the constants of TS9MS01/02, `canonicalJson` of `@erp/workflow` for stable
ordering and `FIELD_TYPES` for grain; write no second reduction, hash or canonical form.

## Tests (`plan.test.ts`)

Each step of 2.17 with its own case: merge order and joining, the 4-dim and 10-measure limits,
scope dims by number of roles then id, a role with `via`, with `allow: false`, with an unexpanded
role variable, with an expanded `in orgUnit [placeholder]` (gives `orgUnit`), with a set on `id`
or on a non-groupable field (`'unmappable'`), with `page.x`, with a range rule; identical shapes
counted per occurrence; two groups ending with one hash give one definition; 8 per type and 24 per tenant with the ranking; grain
for `date`, `dateTime`, `createdAt` and none; keep, create, unneeded, staff untouched, the
`no_saving` and `staff` disabled cases; determinism: the same input with shapes, roles, types and
existing rollups shuffled (fixed seed, at least 50 shuffles) gives a deep-equal output.

## For the reviewer (independent review, `docs/REQUIREMENTS.md` section 12)

Examine from design 5.2 that `scopeFieldsOf` and `planRollups` cannot widen a scope: they only
choose what is stored, every answer still passes `matchRollup` with the caller's own read
condition; no rule with `via`, `allow` not true, an unreducible `when` or a non-dimension set yields
fields; staff rollups are never in `unneeded`; the output does not depend on input order. Your
report states it is the section-12 independent review.

## Done when

- `pg_ctlcluster 16 main start` ran first (verify and tests need the local database).
- `pnpm verify` exits 0.
- `pnpm test packages/records/test/rollup` passes, TS9MS01's and TS9MS02's tests unchanged.
- The browser bundle command of TS9MS01's brief still exits 0.
- `scopeFieldsOf` never returns fields for a rule with `via`, `allow` not true, or a `when` that
  `toConstraints` does not reduce (cases in `plan.test.ts`).

## Out of scope

Shape extraction from blocks (TS9MS04); reading pages, roles or record counts, writing rollups, the
7-day switch-off and jobs (TS9B); the import rule (TS9MS05).
