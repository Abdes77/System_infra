# Spec of track T12B: org units and groups

Part 12 of `docs/plan/BUILD_ORDER.md`, the data half of work group F10 (a tree of branches and
departments, and groups of users). The design is `docs/design/part-12.md`, sections 2.5, 2.8
(the attribute reader), 3.2 (`1200_org_units.sql`), 4.1, 4.3, 4.5 and 5.2. Step ids
`T12BS01` to `T12BS10`. Migration `tenant/1200`; no online step. Branch
`claude/final-build-t12b`.

Nothing here changes what anyone may see: the rules that use units and groups are track T12C.

## Where the track starts

Main holds the MVP and track T00. This track needs nothing else and starts at once.

What is true in the code: members live in the sign-in library's tables (`auth.member`) and
are reached through `packages/server/src/auth/members.ts`; their roles are
`tenant.user_roles`, written by `setUserRoles` (`@erp/permissions/server`) in one
`commitChange`; the members page is `apps/client/src/views/settings/members.tsx`; procedures
carry `meta.grant` (`manageMembers`) and a feature key; the isolation suite
(`packages/server/test/isolation`, inputs in `packages/server/test/isolation-inputs/`) fails
for a tenant table or procedure without cases. If T01A is merged when this track starts,
procedures also carry `effect` (T01A), and if T04 is merged, grants are read from `ctx.grants`;
otherwise the step adds them when it merges `main` (`autobuild/CHAIN.md`, rule 10).

## Requirements

- **Q12.11 Tables.** Migration `tenant/1200_org_units.sql` with the five tables, keys and
  indexes of design 3.2, each protected with `tenant_fn.protect` and the default grants of a
  tenant data table; Drizzle definitions; row factories in `packages/db/test/tenant-rows.ts`.
  `pnpm db:migrate` twice and the migration check pass.
- **Q12.12 A store for units and groups.** `packages/permissions/src/server/org.ts`, exported by
  `@erp/permissions/server`: `listOrgUnits(db)`, `saveOrgUnit(db, actor, input)`,
  `getMembership(db, userId)`, `setMembership(db, actor, userId, units)`, `listGroups(db)`,
  `saveGroup(db, actor, input)`, `setGroupMembers(db, actor, groupId, userIds)`; each write one
  `commitChange` with an audit row (detail `{ before, after }`) and an event
  (`org_unit.changed`, `org_membership.changed`, `user_group.changed`). `ORG_UNIT_KINDS` in
  `packages/permissions/src/org.ts` (browser-safe) is `['branch','department','team','warehouse','other']`.
- **Q12.13 The tree stays a tree and its closure stays exact.** Moving a unit under itself or a
  descendant is `cycle`; depth over 12 is `too_deep`; an unknown or another tenant's parent is
  `unknown_org_unit`; a `code` used twice is `code_taken`; a stale version is `CONFLICT`.
  After every create and move, `org_unit_closure` equals the recomputation from `parent_id`: a
  property test performs 500 random creates and moves and compares after each.
- **Q12.14 Archiving.** An archived unit stays in the tree and the closure; it cannot be newly
  assigned to a member (`archived_org_unit`); unarchiving is a save with `archived: false`.
  Groups archive the same way.
- **Q12.15 Membership rules.** At most one primary unit per member; `include_below` defaults to
  true; the user must be a member of the tenant (`NOT_FOUND`); limits `org.unitsMax` (10000),
  `org.groupsMax` (1000), `org.unitsPerUser` (50) from the tenant's limits with these defaults
  (`out_of_range`). Removing a member (`members.remove`) also removes their units and groups in
  the same request.
- **Q12.16 Attributes for the rules.** `getUserAttributes(db, userId)` returns `{ orgUnits,
  orgUnitsBelow, groups, colleagues, primaryOrgUnit }` exactly as the table of design 2.7
  defines them (ascending, no duplicates, archived units included in the closure, colleagues
  including the user, at most 10,001 entries each: one more than the cap, so T12C can tell
  "over"), in one read transaction; `createAttributeCache({ ttlMs, now, maxEntries })` behaves
  as `createRoleCache` (permissions §7.4). Nothing calls it yet besides tests.
- **Q12.17 Procedures.** `org.unitsList`, `org.unitSave`, `org.membershipGet`,
  `org.membershipSet`, `org.groupsList`, `org.groupSave`, `org.groupMembersSet` in
  `packages/api-contract/src/contract/org.ts` and `packages/server/src/procedures/org.ts`, with
  the grants and feature `org.units` of design 4.3; the feature key is added, starting off.
  Without the key every procedure answers `NOT_FOUND`.
- **Q12.18 Isolation.** The cases of design 5.2 for T12B, and every new table and procedure
  covered by K1.
- **Q12.19 Screens.** `apps/client/src/views/settings/organisation.tsx` (tree: add, rename, move
  by a "Parent" select, kind, code, archive), `settings/groups.tsx` (create, rename, archive,
  members), and a "Units and groups" section on the member page; data through hooks of
  `@erp/blocks`; text from the catalogs; `start`/`end` only; links shown only with the feature
  and `manageMembers`. `e2e/org-units.spec.ts` builds a three-level tree, assigns a member and a
  group, and passes the accessibility scan.
- **Q12.20 Documents.** Added lines only: `docs/ARCHITECTURE.md` (sections 3 and 7: the tables
  and the store), `docs/HOWTO.md` ("Add an org unit kind"), `docs/HUMAN_TODO.md` (which plans
  hold `org.units`).

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| K1 isolation leaks | 0; five more tenant tables and seven more procedures, all covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % (no case added) | `pnpm kpi:k2 --gate` |
| K4 requests failed during an upgrade | 0 of at least 5,000 | `pnpm kpi:k4 --gate` |
| K6 shell size | not worse than at the start | `pnpm kpi:k6` |
| KA, KB | 100 % pass; 0 serious findings | `pnpm test:e2e`, `pnpm test:a11y` |
| Closure exact | 500 of 500 random operations | `pnpm test packages/permissions/test/org` |

## What changes for people using the app

Nothing until a plan holds `org.units`. Then admins see Organisation and Groups pages and a
units section on each member. Nobody's access changes.

## Frozen clauses changed

None (new tenant tables go through the non-frozen files `tenant-rows.ts` and
`client-role.extras.json`, if the latter needs a line).

## Out of scope

Rules that use units and groups, the `orgUnit` field type (T12C); mapping directory groups
(T12E); warehouses' own data (part 16).

## Decisions taken by default

- Units and groups are tenant tables, not records or configuration (design 2.5).
- Kinds are checked in code, so a later part adds one without a migration.
- Archived units stay in the closure: a rule "my branch and below" keeps covering records of an
  archived department until they are moved.
- Limits are fair-use limits that staff raise per tenant.

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T12BS01 | Tables | build | Migration `tenant/1200_org_units.sql`, Drizzle definitions, row factories, isolation registry entries for the tables. Proven by `pnpm db:migrate` (twice), `pnpm check`, `pnpm test packages/db`, `pnpm kpi:k1 --gate` | sonnet, high | Fable | Q12.11 |
| T12BS02 | Unit store and closure | build | `org.ts` (units part), `ORG_UNIT_KINDS`; `packages/permissions/test/org/units.test.ts` with the property test. Proven by `pnpm test packages/permissions/test/org` | opus, high | opus | Q12.12, Q12.13, Q12.14 |
| T12BS03 | Membership and groups store | build | `org.ts` (membership, groups), limits; `test/org/membership.test.ts`, `groups.test.ts`. Proven by the tests | opus, medium | opus | Q12.12, Q12.14, Q12.15 |
| T12BS04 | Attributes and their cache | build | `getUserAttributes`, `createAttributeCache`; `test/org/attributes.test.ts`. Proven by the test | opus, high | Fable | Q12.16 |
| T12BS05 | Procedures | build | Contract, handlers, feature key `org.units`, `members.remove` cleanup, isolation inputs; `packages/server/test/procedures/org.test.ts`; the K1 cases of design 5.2. Proven by the test, `pnpm kpi:k1 --gate` | opus, medium | Fable | Q12.15, Q12.17, Q12.18 |
| T12BS06 | Organisation and groups pages | build | The two pages, member section, catalog text, `e2e/org-units.spec.ts`. Proven by `pnpm test:e2e e2e/org-units.spec.ts`, `pnpm kpi:k6` | sonnet, high | opus | Q12.19 |
| T12BS07 | Accessibility and the whole browser suite | test | The new pages in `e2e/a11y`; repairs. Proven by `pnpm test:e2e`, `pnpm test:a11y` | sonnet, medium | opus | Q12.19 |
| T12BS08 | Integration | integrate | End to end from the page to `getUserAttributes`; repairs. Proven by `pnpm verify` | sonnet, high | opus | Q12.11 to Q12.19 |
| T12BS09 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; K6 read; the closure suite added to `tools/accept/suites.json`; `--floor --raise` | sonnet, medium | none | all |
| T12BS10 | Documents | docs | The added lines of Q12.20 | sonnet, medium | sonnet | Q12.20 |

Order: S01, then S02 and S03 (S03 after S02), S04 after S03, S05 after S04, S06 after S05,
then S07 to S10.
