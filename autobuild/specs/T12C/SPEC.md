# Spec of track T12C: rules by unit, group and link; roles without a cap

Part 12 of `docs/plan/BUILD_ORDER.md`, work group F10: row scopes over the tree of units
("my branch and below"), over groups and colleagues, along links ("contacts of accounts I can
see"), a field type that points at a unit, and any number of roles per user. The design is
`docs/design/part-12.md`, sections 2.6 to 2.11, 4.1, 4.5, 5 and 6 (rows T12C). Step ids
`T12CS01` to `T12CS15`. No migration, no online step. Branch `claude/final-build-t12c`.

## Where the track starts

Merged before it: T00, T01B (the record index and `maintainIndex`), T03 (field types
`multiReference` and `attachment`, `tenant.record_links`, history; the record store's write
path), T04 (`ctx.grants`, the seven grant keys, configuration format 2, the rewritten builder
and role editor, `readOnlyPolicy`), T12B (org units, groups, `getUserAttributes`,
`createAttributeCache`). The planner first compares design section 10 ("Assumed about parts not
built") with the code.

What is true before it: a role's action is `{ allow, when? }` with `when` a version-1
condition that may use the variable `user.id` only; `buildAccessPolicy(roles, user)` unions
roles (permissions §2); the store compiles conditions in `packages/records/src/store/condition.ts`
with the scope `{ user.id, now }`; `setUserRoles` refuses more than 20 roles
(`USER_ROLES_MAX`, permissions §7.3); `withAccess` (`packages/server/src/context.ts`) builds the
policy from the role cache and the configuration.

## Requirements

- **Q12.21 Role variables.** `packages/permissions/src/vars.ts`: `ROLE_VARIABLES` (the five of
  design 2.7), `expandRoleVars(when, attrs): unknown` and `parseRoleCondition(when): Expr`,
  exactly as 2.7 says (replacement, false for an empty list, chunks of 200 under an `or`, the
  cap `ROLE_VARS_MAX_IDS` = 10,000, every misuse refused). Pure and browser-safe. A table test
  covers every rule, including a variable inside `not`, a list variable on the left, an unknown
  `user.*` name, 0, 1, 200, 201 and 10,001 ids.
- **Q12.22 The policy takes attributes.** `PolicyUser` gains optional `orgUnits`,
  `orgUnitsBelow`, `groups`, `colleagues`, `primaryOrgUnit`; `buildAccessPolicy` expands every
  condition with them before `parseExpr`; absent attributes count as empty lists and null. A
  role whose condition is refused after expansion allows nothing for that action
  (permissions §2.6). The frozen policy tests still pass with no attributes given.
- **Q12.23 Link rules.** An action may carry `via` (design 2.9, 2.10): `buildAccessPolicy`
  builds branches; `TypePolicy` actions carry them; the store compiles them for `reference`
  and `multiReference` fields with the target type's combined read condition (no second step;
  a target whose read rule is not readable gives a false branch); reads (`list`, `get`,
  `getMany`, `totals`, `labels`) and writes (`create` and `update` on the new row, `update` and
  `remove` on the stored row) apply them as they apply `when`. Tested on both storage settings,
  with a `multiReference` field, with a hidden reference field, and with more than 20 branches
  (refused).
- **Q12.24 Field type `orgUnit`.** `FIELD_TYPE_KEYS` and `FIELD_TYPES` gain `orgUnit` (design
  2.6); value rule as `user`; `checkOrgUnitValues` and `fillDefaultOrgUnit` in
  `packages/records/src/store/org-units.ts` called by `create` and `update` like part 14's entity
  checks (`unknown_org_unit`, `archived_org_unit`; a value that stays as stored is not checked
  again); field option `orgUnitDefault: 'creator'` with the creator's primary unit from the
  store option `actorOrgUnitId`; `orgUnit` joins the index types (`v_id`). Tested on both
  storage settings.
- **Q12.25 The request path.** `withAccess` loads attributes through one process-wide
  attribute cache (30 s) only when the published configuration has a role that uses a variable
  (a flag computed once per configuration version), passes them to the policy and
  `actorOrgUnitId` to the store; `permissionsVersion(roleIds, configVersion, attrsHash)`. An
  ordinary request of a tenant without such roles runs no extra statement (counted in a test).
- **Q12.26 Configuration.** The role body check of configuration §2.8 accepts the variables
  (`parseRoleCondition`) and `via` (a field of the type, `reference` or `multiReference`, whose
  target type exists; at most 20 per action); the field body of §2.3 accepts `orgUnit` and
  `orgUnitDefault`. A publish with a broken rule is refused as today. Templates and upgrades
  carry the new members unchanged.
- **Q12.27 Roles without a cap.** `setUserRoles(db, actor, userId, roleIds, { max? })`; no
  check above 20; `members.setRoles` and invitations check the limit `roles.perUser` (default
  200, from the tenant's limits) with `out_of_range`. `USER_ROLES_MAX` stays exported, marked
  deprecated.
- **Q12.28 The builder.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the
  screens built later: With feature `access.rules` (added, starting off): the role editor's
  scope picker of design 4.5 writes the conditions and `via` entries; the advanced condition
  editor accepts the variables; the field editor offers `orgUnit` and its default option. The
  `orgUnit` input and display widgets in `packages/blocks` (a searchable select over
  `org.unitsList`, archived hidden; the unit's name) work without the key, because a template
  may bring such a field.
- **Q12.29 The matrix grows.** `packages/permissions/test/matrix/scopes.test.ts` (design 5.3)
  with its own reference model, at least 400 cases, on both storage settings; K2 reads it.
- **Q12.30 Isolation.** The cases of design 5.2 for T12C.
- **Q12.31 Large types.** A report-only reading: K3's list page with a role "my units and below"
  over an indexed `orgUnit` field on the K3 data set, written into the step report and
  `docs/KPI_LOG.md`; K3 itself is not worse than at the start.
- **Q12.32 Frozen clauses.** Each clause of design section 6 marked T12C changed in the step
  named below, with its `- CONTRACT` line and the step's review report.
- **Q12.33 Screens and text.** All built-in text from the catalogs; `start`/`end`; the client shell does not grow (the accessibility scan of the role editor and the `orgUnit` widgets is deferred with them, owner 9 December 2026)
  (K6; the builder chunk may).
- **Q12.34 Documents.** Added lines only: `docs/ARCHITECTURE.md` sections 6 and 7,
  `docs/HOWTO.md` ("Add a role variable"), `docs/THREAT_MODEL.md` (scopes and link rules).

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| K1 isolation leaks | 0; the new cases | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 %, the frozen cases plus `scopes.test.ts` | `pnpm kpi:k2 --gate` |
| K3 list page | not worse than at the start; the scoped reading reported | `pnpm kpi:k3` |
| K4 requests failed during an upgrade | 0 of at least 5,000 | `pnpm kpi:k4 --gate` |
| K6 shell size | not worse | `pnpm kpi:k6` |
| KA, KB | 100 % pass; 0 serious findings | `pnpm test:e2e`, `pnpm test:a11y` |
| Statements per ordinary request | unchanged for a tenant without variable rules | `pnpm test packages/server/test/request-path/access-attributes.test.ts` |

## What changes for people using the app

Nothing until a plan holds `access.rules`. Then role editors offer "my units", "my units and
below", "my groups", "colleagues' records" and "linked through a field", and the field editor
offers an org-unit field. A user can hold more than 20 roles. A change of someone's units
reaches what they see within 30 seconds, like a change of roles.

## Frozen clauses changed

Design section 6, rows T12C: records.md §2 heading, §2.1, §2.2, §3.4, §6.8, §6.9;
`field-types.test.ts`; configuration.md §2.3, §2.8; permissions.md §1.3, §1.5, §2.1, §2.2, §3.2,
§4.2, §4.3, §7.3; `role-cache.test.ts` (the cap case). The frozen matrix and its oracle are not
changed; the new cases live in `scopes.test.ts`.

## Out of scope

Tags, the delegation rule, named actions and the explain page (T12D); directory mapping (T12E);
a second step along links; deny rules; per-record sharing.

## Decisions taken by default

- Variables are replaced before the condition is checked; the expression format stays at
  version 1 (design 2.7).
- `via` follows one step and uses the reader's own read rule for the target (2.9).
- A record points at a unit through a field type, not a system column (2.6).
- Attributes are cached 30 seconds, like role assignments (2.8).
- The cap on roles per user becomes a fair-use limit of 200 that staff can raise (2.11).

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T12CS11 | `orgUnit` input and display widgets in `packages/blocks`: searchable select over the units (archived hidden), the unit's name; work without the key | `org.unitsList` |
| old T12CS12 | Builder with feature key `access.rules` (added with the screens, starting off): role editor scope picker of design 4.5 writing conditions and `via` entries; advanced condition editor accepting the role variables; field editor offering `orgUnit` and its default | `builder.draftApply`, `org.unitsList` |
| old T12CS13, T12CS17 | `e2e/access-scopes.spec.ts` (a branch manager sees their branch's deals and not another's; a contact through its account) and the accessibility scan of the role editor and widgets | records list through the scoped roles |

Step ids were renumbered when the screens were taken out (the design may still name the old ones): T12CS14 → T12CS11, T12CS15 → T12CS12, T12CS16 → T12CS13, T12CS18 → T12CS14, T12CS19 → T12CS15; removed: T12CS11, T12CS12, T12CS13, T12CS17.

## Step outline

"Fable": independent review of a change to permissions or isolation (`fable`, `high`). No step
is built by Fable.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T12CS01 | Role variables | build | `vars.ts`, `packages/permissions/test/vars.test.ts`. Proven by the test | opus, high | Fable | Q12.21 |
| T12CS02 | The policy takes attributes | build | `PolicyUser` members, expansion in `buildAccessPolicy`; permissions.md §1.5, §2.1 with record lines; tests. Proven by `pnpm test packages/permissions`, `pnpm test:contract` | opus, high | Fable | Q12.22, Q12.32 |
| T12CS03 | Field type `orgUnit` | build | records contract and model, `org-units.ts`, write path calls, index type; records.md §2, §2.1, §2.2, §6.8, §6.9 and `field-types.test.ts` with record lines; `packages/records/test/org-unit-field/`. Proven by `pnpm test packages/records`, `pnpm test:contract`, `pnpm test:contract:indexed` | opus, high | Fable | Q12.24, Q12.32 |
| T12CS04 | Link rules in the policy | build | `via` on actions and `TypePolicy`, the union of 2.10; records.md §3.4, permissions.md §1.3, §2.2 with record lines; policy tests. Proven by `pnpm test packages/permissions`, `pnpm test:contract` | opus, high | Fable | Q12.23, Q12.32 |
| T12CS05 | Link rules in the store | build | `condition.ts`, `access.ts`, `get.ts` compile branches (reference and multi-reference); permissions.md §3.2, §4.2, §4.3 with record lines; `packages/records/test/via/` on both storage settings. Proven by `pnpm test packages/records`, `pnpm test:contract:indexed` | opus, high | Fable | Q12.23, Q12.32 |
| T12CS06 | Configuration accepts the new members | build | Role body check with `parseRoleCondition` and `via`; field body `orgUnit`, `orgUnitDefault`; configuration.md §2.3, §2.8 with record lines; config tests. Proven by `pnpm test packages/config`, `pnpm test:contract` | opus, medium | Fable | Q12.26, Q12.32 |
| T12CS07 | The request path | build | `withAccess` with the attribute cache, the flag, `actorOrgUnitId`, `permissionsVersion`; `packages/server/test/request-path/access-attributes.test.ts` (statement count). Proven by the test, `pnpm kpi:k1 --gate` | opus, high | Fable | Q12.25 |
| T12CS08 | Roles without a cap | build | `setUserRoles` option, `members.setRoles` and invitation limit; permissions.md §7.3 and `role-cache.test.ts` with record lines. Proven by `pnpm test packages/permissions packages/server/test/procedures`, `pnpm test:contract` | sonnet, high | Fable | Q12.27, Q12.32 |
| T12CS09 | The scope matrix | test | `matrix/scopes.test.ts` with its reference model; K2 reads it. Proven by `pnpm kpi:k2 --gate` | opus, high | Fable | Q12.29 |
| T12CS10 | Isolation cases | test | The cases of design 5.2 for T12C in `packages/server/test/isolation`. Proven by `pnpm kpi:k1 --gate` | sonnet, high | opus | Q12.30 |
| T12CS11 | Large types reading | test | The scoped K3 reading of Q12.31 (a variant of the K3 harness, report only), written into the step report and `docs/KPI_LOG.md`. Proven by `pnpm kpi:k3` | sonnet, medium | opus | Q12.31 |
| T12CS12 | Harden | harden | Every case of design 5.2 and 5.4 for T12C present; repairs of what the Fable reviews of S01 to S09 left open; `docs/THREAT_MODEL.md` lines. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `node tools/checks/frozen.mjs --reviewed` | opus, high | Fable | Q12.21 to Q12.30 |
| T12CS13 | Integration | integrate | The whole path through the API, from a configuration with scope conditions and `via` entries to a list read; repairs. Proven by `pnpm verify`, `pnpm test:e2e` (existing suites) | opus, medium | opus | all |
| T12CS14 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; K3 and K6 read; the new suites in `tools/accept/suites.json`; `--floor --raise` | sonnet, medium | none | all |
| T12CS15 | Documents | docs | The added lines of Q12.34 | sonnet, medium | sonnet | Q12.34 |

Order: S01, S02; S03 after S02 (independent of S04); S04 after S02; S05 after S03 and S04; S06
after S04 and S03; S07 after S05 and S06; S08 after S02; S09 after S05; S10 after S07; S11 after S07; then S12 to S15.
`records.md` and `permissions.md` are changed by several steps, each with its own record line.
