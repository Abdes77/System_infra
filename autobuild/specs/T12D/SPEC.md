# Spec of track T12D: field tags, the delegation rule, named actions, the explain page

Part 12 of `docs/plan/BUILD_ORDER.md`, work group F10: classification tags on fields that hide
every tagged field, the rule that nobody can hand out more than they hold, finer rights (named
actions, `export` first) and a "why can this person see this?" page. The design is
`docs/design/part-12.md`, sections 2.12 to 2.15, 4.1, 4.3, 4.5, 5 and 6 (rows T12D). Step ids
`T12DS01` to `T12DS13`. No migration, no online step. Branch `claude/final-build-t12d`.

## Where the track starts

Merged before it: T12C (and with it T03, T04, T12B: role variables, link rules, the `orgUnit`
type, attributes in the request path) and T07D (computed fields: the effective schema knows the
fields a formula reads). The planner compares design section 10 with the code first.

What is true before it: a role holds `grants` (seven keys, T04) and `rules` per type with four
actions, `via` branches and per-field `hidden`/`readonly`; nothing stops an admin from giving a
role more than they hold; CSV export and PDF download need only `read`; nobody can see why a
person can or cannot see a record.

## Requirements

- **Q12.35 Tags on fields.** The field body (configuration §2.3) gains `tags?: string[]` (at most
  20; built-in `personal`, `financial`, `secret`; tenant tags `^[a-z][a-z0-9_]{0,39}$`);
  `toSchemaView` fields carry `tags` (§3.6). A computed field's effective tags are the union of
  the tags of the fields it reads, computed when the effective schema is built.
- **Q12.36 Tag rules.** A role may carry `tagRules?: Record<tag, 'hidden'|'readonly'>` and per
  type `TypeRule.tags?`; `expandTagRules(roles, schema)` (`packages/permissions/src/tags.ts`,
  pure) turns them into `fields` entries before `buildAccessPolicy`, the stricter entry winning
  within one role (design 2.12). The loader (`loadAccess`) and `resolveConfig` call it, so the
  policy, the store and the matrix keep their shape. A new field with a tag is hidden at once
  for a role with that tag rule.
- **Q12.37 Named actions.** `TypeRule.actions?: Record<key, AccessRule>` (keys
  `^[a-z][a-z0-9_]{0,39}$`), `TypePolicy.actions` as the union per key; `export` absent in a
  role equals that role's `read`; `store.allows(typeId, action, recordId?)` answers with the
  same conditions and branches. CSV export (`packages/server/src/procedures/csv.ts`) lists only
  records the reader may `export`; PDF download (`records.pdf`) needs `export` on the record.
- **Q12.38 `covers`.** `packages/permissions/src/delegation.ts`: `covers(actorRoles, target):
  { ok: true } | { ok: false, reasons: { path, code }[] }`, pure, exactly as design 2.13 (grants;
  each action and named action; equal conditions and branches by canonical JSON; visible and
  writable fields after tag expansion; holding the target covers it). A table test covers every
  shape, including a narrower condition written differently (refused) and tag rules.
- **Q12.39 Delegation on assignment.** `members.setRoles` and invitations refuse each added or
  removed role the actor does not cover (`exceeds_own_rights`) and the removal of the last
  holder of `manageMembers` (`last_admin`). Staff (support sessions under a `write` grant act as
  the member they enter) are checked as that member.
- **Q12.40 Delegation on publish.** Publishing a tenant's draft refuses each new or changed role
  the publisher does not cover (`VALIDATION`, `{ path: 'objects.<id>', code:
  'exceeds_own_rights' }`), in `packages/config/src/server/tenant-store.ts`'s publish (or where
  T04 put it); staff publishing a template and staff upgrades are not checked. A test tries every
  order of draft operations that ends in a wider role and finds every one refused.
- **Q12.41 The explain page.** `access.explain` (design 2.15; `packages/server/src/access-explain.ts`
  and `packages/api-contract/src/contract/access.ts`), grant `manageMembers`, feature
  `access.explain` (added, starting off). Output per role and in total: actions, conditions as a
  readable list, whether each holds on the record, branches, variable sizes, hidden fields with
  the reason (explicit or tag), refusals. The admin must be able to read the record; a field the
  admin cannot see is named only as hidden-from-you.
- **Q12.42 The builder.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the
  screens built later: With feature `access.tags` (added, starting off): tags in the field
  editor, tag rules in the role editor, named actions (the `export` switch) per type; the role
  editor shows `exceeds_own_rights` at the role it concerns.
- **Q12.43 The matrix grows.** `matrix/tags.test.ts`, `matrix/actions.test.ts`,
  `matrix/delegation.test.ts` (design 5.3), each with its own reference model; K2 reads them.
- **Q12.44 Isolation.** The cases of design 5.2 for T12D.
- **Q12.45 Screens.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the screens
  built later: `apps/client/src/views/settings/access-explain.tsx`, opened from a member ("Check
  access") and a record's menu ("Who can see this?"); text from the catalogs; `start`/`end`;
  accessibility scan; `e2e/access-explain.spec.ts`.
- **Q12.46 Frozen clauses.** Each clause of design section 6 marked T12D, changed in the step
  named below, with its record line and review.
- **Q12.47 Documents.** Added lines: `docs/ARCHITECTURE.md` section 7, `docs/HOWTO.md` ("Add a
  named action"), `docs/THREAT_MODEL.md` (delegation), `docs/HUMAN_TODO.md` (plans holding the
  two keys).

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| K1 isolation leaks | 0; the new cases and the new procedure | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 %, with the three new suites | `pnpm kpi:k2 --gate` |
| K3 list page | not worse than at the start | `pnpm kpi:k3` |
| K6 shell size | not worse | `pnpm kpi:k6` |
| KA, KB | 100 % pass; 0 serious findings | `pnpm test:e2e`, `pnpm test:a11y` |

## What changes for people using the app

Admins can no longer give or take away a role with rights they do not hold themselves, and
cannot publish a role wider than their own (the build order names this). With the keys: tags on
fields, tag rules, an "export" switch per type, a "Check access" page. Existing roles keep
exporting what they can read.

## Frozen clauses changed

Design section 6, rows T12D: permissions.md §1.3, §1.4, §2.2, new §2.9; records.md §3.4;
configuration.md §2.3, §2.8, §3.6.

## Out of scope

Keeping tagged fields off the device (part 13 reads `tags`); module actions such as `post`
(their parts); deciding whether one condition implies another.

## Decisions taken by default

- Tags are expanded into field rules before the policy is built (design 2.12).
- Conditions are compared by structure; a differently written narrower condition is refused
  (2.13).
- `export` equals `read` until a role says otherwise (2.14).
- The explain page never names what the asking admin cannot see (2.15).

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T12DS09 | Builder with feature key `access.tags` (added with the screens, starting off): tags in the field editor, tag rules in the role editor, named actions (the `export` switch) per type; `exceeds_own_rights` shown at the role it concerns | `builder.draftApply`, draft issues |
| old T12DS10, T12DS11 | Client `settings/access-explain` opened from a member ("Check access") and a record's menu ("Who can see this?"): per role and in total actions, readable conditions with whether each holds, branches, variable sizes, hidden fields with reason, refusals; `e2e/access-explain.spec.ts` and the accessibility scan | `access.explain` |

Step ids were renumbered when the screens were taken out (the design may still name the old ones): T12DS12 → T12DS09, T12DS13 → T12DS10, T12DS14 → T12DS11, T12DS15 → T12DS12, T12DS16 → T12DS13; removed: T12DS09, T12DS10, T12DS11.

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T12DS01 | Tags in the field body and the schema | build | Field `tags`; computed fields' union; `toSchemaView` `tags`; configuration.md §2.3, §3.6 with record lines; tests. Proven by `pnpm test packages/config`, `pnpm test:contract` | opus, medium | Fable | Q12.35, Q12.46 |
| T12DS02 | Tag rules | build | `tags.ts`, role body members, calls in the loader and `resolveConfig`; permissions.md §1.3, §1.4, configuration.md §2.8 with record lines; tests. Proven by `pnpm test packages/permissions packages/config`, `pnpm test:contract` | opus, high | Fable | Q12.36, Q12.46 |
| T12DS03 | Named actions | build | `actions` in rules and policy, `store.allows`, union; records.md §3.4, permissions.md §2.2 with record lines; CSV and PDF use `export`; tests on both storage settings. Proven by `pnpm test packages/records packages/permissions packages/server/test/csv`, `pnpm test:contract:indexed` | opus, high | Fable | Q12.37, Q12.46 |
| T12DS04 | `covers` | build | `delegation.ts`; permissions.md new §2.9 with a record line; `packages/permissions/test/delegation.test.ts`. Proven by the test | opus, high | Fable | Q12.38, Q12.46 |
| T12DS05 | Delegation on assignment | build | `members.setRoles` and invitations; `last_admin`; tests. Proven by `pnpm test packages/server/test/procedures` | opus, high | Fable | Q12.39 |
| T12DS06 | Delegation on publish | build | The publish check; the every-order test. Proven by `pnpm test packages/config packages/server/test/procedures` | opus, high | Fable | Q12.40 |
| T12DS07 | The matrix grows | test | The three suites with their reference models. Proven by `pnpm kpi:k2 --gate` | opus, high | Fable | Q12.43 |
| T12DS08 | The explain procedure | build | `access-explain.ts`, contract, feature key, isolation inputs; `packages/server/test/procedures/access-explain.test.ts`; K1 cases. Proven by the test, `pnpm kpi:k1 --gate` | opus, high | Fable | Q12.41, Q12.44 |
| T12DS09 | Harden | harden | The cases of design 5.2 and 5.4 for T12D; repairs of what the reviews left open; `docs/THREAT_MODEL.md` lines. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `node tools/checks/frozen.mjs --reviewed` | opus, high | Fable | Q12.38 to Q12.44 |
| T12DS10 | Integration | integrate | Tags, actions, delegation and explain together through the API; repairs. Proven by `pnpm verify` | opus, medium | opus | all |
| T12DS11 | K3 check | test | `pnpm kpi:k3` not worse (tag expansion runs once per configuration version and role set; a cache if needed) | sonnet, medium | opus | Q12.36 |
| T12DS12 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2 --strict`; K3, K6 read; suites registered; `--floor --raise` | sonnet, medium | none | all |
| T12DS13 | Documents | docs | The added lines of Q12.47 | sonnet, medium | sonnet | Q12.47 |

Order: S01, S02 after S01, S03 independent of S01; S04 after S02 and S03; S05 and S06 after S04;
S07 after S06; S08 after S02 and S03; then S09 to S13.

## Added 11 December 2026 (owner's conversation, from the TK3 independent review; autobuild/archive/TK3/reports/TK3-merge-check.md)

These guard tenant isolation and access in the record store's totals, which T12D's field tags affect:

- **QT12D-TK3.1** A committed test runs grouped and by-period totals with parallel workers actually launched (`Workers Launched >= 1` in EXPLAIN ANALYZE, forced plan) on a shared table holding rows of another tenant, and proves the sums and counts equal those computed from the caller tenant's rows only (both storage layouts).
- **QT12D-TK3.2** Committed tests for grouped and by-period totals under a read condition (e.g. own records only) and with a hidden field (tagged by T12D): a hidden field cannot be a measure or a grouping (refused), and the groups and sums match those computed from the visible rows only.
- **QT12D-TK3.3** The settings-reset test of `readSettings` (packages/records/src/store/get.ts) checks the reset on the same connection (one pinned client), and the comment at get.ts:194-197 is corrected.
- **QT12D-TK3.4** The test "a stored date that is no date" passes under `SAMPLE_FORCE_INDEXED=1` (stub the variable off like the other tests, or make the fixture valid in indexed mode).
