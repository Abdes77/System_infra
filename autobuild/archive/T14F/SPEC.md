# Spec of track T14F: the legal-entity field

Part 14 of `docs/plan/BUILD_ORDER.md`, fourth piece of work group L1 of `docs/plan/ROADMAP.md`.
The design is `docs/design/part-14.md` (D1, D4, D14, sections 4.5, 5, 6, 9, 10 "Entities"); it
holds the exact names and this spec points at them. Step ids are `T14FS01` to `T14FS07`. No
migration, no online step. Branch `claude/final-build-t14f`. Needs: T03 (records, second pass)
and T14E (legal entities).

Words: a *legal entity* is one company of a tenant (`tenant.legal_entities`, T14E). The *default
entity* is the one with `is_default`. A field *type* is one of the keys of `FIELD_TYPE_KEYS`.

## Where the track starts

- From T03: the field types `multiReference` and `attachment`, `FieldDef.unique`, `onDelete`,
  `autoNumber`, the schema code `invalid_setting`, the order of steps inside `create` and `update`
  in `packages/records/src/store/write.ts` (with `assignNumbers` before validation), the K2 folder
  `packages/permissions/test/matrix/` read by `tools/kpi/k2.mjs`, and T03's record lines on
  `records.md` §2 and `field-types.test.ts`. The planner first compares these names with the code
  (`docs/design/part-03.md` section 4); where the merged code differs, the merged name is used.
- From T14E: `@erp/records/entities` (`entitiesIn`, `defaultEntity`, `LegalEntity`),
  `money.context` and `useMoney` (entities with id, code, name, base currency, archived), the
  feature key `money.entities`, the money input's currency rule, the catalog namespace `money`,
  `packages/server/test/isolation/part-14.test.ts` and `isolation-inputs/money.ts`,
  `packages/permissions/test/matrix/part-14.test.ts`.
- Other tracks may have added field types (count them on `main`); the record lines of records.md
  §2 and of `field-types.test.ts` then follow theirs. If T01B is merged, `maintainIndex` keeps the
  record index; if T07D is merged, its schema rules sit in `model/schema.ts` beside T03's.

## Requirements

- **Q14.40 The type.** `legalEntity` in `FIELD_TYPE_KEYS` and `FIELD_TYPES` as design 4.5 (row of
  `user`); the value rule (`model/values.ts`) and the schema rule (`invalid_setting` for `unique`,
  `autoNumber`, `onDelete`, `targetTypeId` on it); `packages/config/src/format/schema.ts` accepts
  the type; the frozen `field-types.test.ts` gets its `TYPES` row and records.md §2, §2.1, §2.2
  and configuration.md §2.3 their wording (design section 6), each with a record line.
- **Q14.41 The save checks entities.** `packages/records/src/store/entity-values.ts` with
  `fillDefaultEntity` and `checkEntityValues` as design 4.5, called from `write.ts` at the points
  named there, inside the write transaction; `unknown_entity` is the same answer for a random id
  and another tenant's id; `archived_entity` only when newly set; the default fill also when the
  field is hidden or read-only for the creator, and never steered by the caller. records.md §6.8
  gets its wording with a record line. Filters (`eq ne in`) and grouping work on both storage
  settings; with `maintainIndex` present the type is indexed like `user`.
- **Q14.42 Widgets.** `format.ts` and `printValue.ts` for the `legalEntity` value, and
  `money:unknownEntity`, as design 4.5. The `legalEntity` input and value widgets, the list
  block's `FilterEditor.tsx`, group labels, and the money input taking the base currency of the
  entity chosen in the form's first `legalEntity` field are deferred to UI_DEFERRED.md (owner, 9
  December 2026).
- **Q14.43 Builder and CSV.** CSV export of the code, import of a code or id of the tenant,
  `unknown_entity` as a row error otherwise (design 4.5). Offering the type in `FieldForm.tsx`
  and `model.ts` of the schema editor only with `money.entities` is deferred to UI_DEFERRED.md
  (owner, 9 December 2026).
- **Q14.44 Isolation and permissions.** K1 cases 10 and 11, K2 cases 3, 4 and 5 of design section 5;
  reviewer item 8 examined by an agent that did not see the work.
- **Q14.45 Documents.** `docs/ARCHITECTURE.md` (the field type in the section of T14E),
  `docs/contracts/` as changed, `docs/BUILD_REPORT.md`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| K1 isolation leaks | 0; cases 10 and 11 | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 %, cases 3 to 5 included | `pnpm kpi:k2 --gate` |
| K3 list page and grouped total | not worse than at the start | `pnpm kpi:k3` |
| K6 navigation and shell size | not worse than at the start (the widgets load with the form) | `pnpm kpi:k6 --gate` |
| KA browser suite | 100 % pass, none skipped (existing files; no new screen, owner 9 December 2026) | `pnpm test:e2e` |

## What changes for people using the app

At the release: nothing. No screen offers the type (the builder option and the widgets are deferred, see
"Screens for later"). A workspace whose published configuration holds a "Legal entity" field gets: a
record can only point at one of its own companies; a required field left empty starts on the default
company; documents, reports, workflow texts and emails show the company's name; CSV shows its code; lists
can filter and group by it. Its forms show the id until the widgets are built.

## Frozen clauses changed

| File | Clause | Step |
| --- | --- | --- |
| `docs/contracts/records.md` | §2 heading, §2.1, §2.2, the Deviations line on §2.4 (`indexed`) | T14FS01 |
| `packages/records/test/contract/field-types.test.ts` | `TYPES` row | T14FS01 |
| `docs/contracts/configuration.md` | §2.3 | T14FS01 |
| `docs/contracts/records.md` | §6.8, §6.9 | T14FS02 |

Wording: design section 6. Each with a `- CONTRACT` line and the review report of its step naming
the file. `sampleSchema()`, `store-cases.json` and `expr-cases.json` are not changed; if a frozen
test fails because it enumerates the types, the step stops and reports.

## Out of scope

- Number patterns per entity (T14N).
- A system column `legal_entity_id` on the record tables (design D4).
- Checking that a referenced entity exists for `reference` fields of other types.
- Limiting members to some entities beyond ordinary rule conditions (F10).

## Decisions taken by default

- A field type, not a system column (design D4).
- The default fill applies to `required` fields only, on create only.
- An archived entity stays on the records that hold it and stays selectable there; it cannot be
  newly set.
- CSV writes the entity code, because people read it; import also takes the id, because exports
  of other tools may carry it.

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T14FS03 (part) | `legalEntity` input and value widgets, the list block's `FilterEditor.tsx` and group labels for the type, the money input taking the base currency of the entity chosen in the form's first `legalEntity` field | `money.context`, `useMoney` |
| old T14FS04 (part) | Schema editor offers the `legalEntity` type in `FieldForm.tsx` and `model.ts` only with `money.entities` | `builder.draftApply` |
| old T14FS05 | `e2e/money-entity-field.spec.ts` (add the field, a record on a second entity, the money currency follows, filter and group) | as above |

Step ids were renumbered when the screens were taken out (the design may still name the old ones): T14FS06 → T14FS05, T14FS07 → T14FS06, T14FS08 → T14FS07; removed: T14FS05.

## Step outline

Tier and effort are suggestions. T14FS02 changes isolation (a value checked against a tenant
table, a value set by the system) and has a Fable review. Each step leaves `pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T14FS01 | The type | build | `contract.ts`, `model/values.ts`, `model/schema.ts`, `format/schema.ts`; `field-types.test.ts` row, records.md §2 to §2.2, configuration.md §2.3, with record lines; `packages/records/test/entity-field/type.test.ts`. Proven by `pnpm test:contract`, `pnpm test packages/records`, `pnpm test packages/config` | opus, medium | opus, high | Q14.40 |
| T14FS02 | The save checks entities | build | `store/entity-values.ts`, the calls in `write.ts`, the index type when present; `packages/records/test/entity-field/save.test.ts` (both storage settings); records.md §6.8 with its record line; K1 case 10. Proven by the test, `pnpm test:contract`, `pnpm kpi:k1 --gate`, `pnpm kpi:k3` | opus, high | fable, high (isolation) | Q14.41 |
| T14FS03 | Formatting | build | `format.ts`, `printValue.ts` for `legalEntity` values; catalog key `money:unknownEntity`; unit tests. Proven by `pnpm test packages/blocks` | sonnet, high | opus, medium | Q14.42 |
| T14FS04 | CSV | build | `csv.ts`; `packages/server/test/csv/legal-entity.test.ts`; K1 case 11. Proven by the tests, `pnpm kpi:k1 --gate` | sonnet, high | opus, high | Q14.43 |
| T14FS05 | Harden | harden | K2 cases 3 to 5 in `matrix/part-14.test.ts`; repairs of what the review of T14FS02 left open. Proven by `pnpm kpi:k2 --gate`, `pnpm kpi:k1 --gate`, `node tools/checks/frozen.mjs --reviewed` | opus, high | fable, high (permissions) | Q14.44 |
| T14FS06 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k6 --strict`; `pnpm kpi:k3` compared with the start; `node tools/accept/run.mjs --floor` | sonnet, medium | none | all |
| T14FS07 | Documents | docs | The added lines of Q14.45. Proven by `pnpm verify` | sonnet, medium | sonnet, medium | Q14.45 |

Order and dependencies: T14FS01, then T14FS02. T14FS03 and T14FS04 after T14FS01 (T14FS04 needs
T14FS02 for the import check). T14FS05 after T14FS03 and T14FS04.
T14FS06, then T14FS07, last.
