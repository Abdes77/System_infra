# Spec of track T07D: computed fields, validation rules and number patterns

Part 7 of `docs/plan/BUILD_ORDER.md`, second half of work group F4 of `docs/plan/ROADMAP.md`;
decision record 017. The design is `docs/design/part-07.md` (sections 2.20 to 2.28, 3.3, 4.6 to
4.8, 5, 6, 10.3); it holds the exact names and the wording of the frozen clauses, and this spec
points at them. Step ids are `T07DS01` to `T07DS17`. Migrations of this track: tenant `0740` to
`0742`; no platform migration, no online step. Branch `claude/final-build-t07d`. Needs merged:
T07B (the language and `@erp/records/formula`), T02A (jobs), T02B (record tables through
`tableOf`, both layouts), T03 (the order inside `create` and `update`, `autoNumber`,
`invalid_setting`, history), T04 (configuration format 2, the grant `config.edit.data`, the
rewritten builder).

Words: a *computed field* is a field whose value comes from a formula. Its *mode* is `save`
(stored when the record is saved), `read` (computed when read) or `job` (stored by a job,
for values from other records). A *rule* is a formula that must be true for a save. A *plan*
is a checked formula. *Ready* means the stored values of a field match its current formula for
every record.

## Where the track starts

- `@erp/formula` and `@erp/records/formula` (`formulaEnv`, `planFormula`, `evalOnRecords`,
  `toFValue`, `fromFValue`) exist; nothing uses them.
- The store writes in `packages/records/src/store/write.ts` in the order T03 left; record
  tables are named through `tableOf`; `maintainIndex` and `syncSearchIndex` keep the indexes.
- A field body has T03's optional members; `schemaIssues` knows `invalid_setting`.
- `autoNumber: { prefix?, digits? }` takes numbers from `tenant.record_counters`.
- The builder edits fields in `packages/builder/src/schema-editor/FieldForm.tsx` and conditions
  in `forms/ExprEditor.tsx`, as T04 left them.

## Requirements

- **Q7.53 Members.** `FieldDef` and the field body take `computed`, `defaultValue`, `showWhen`
  and the three new members of `autoNumber`; `RecordTypeDef` and the record type body take
  `rules` (design 4.6). `toSchemaView` carries them. A draft operation that adds or changes one
  of them for a tenant without `records.formulas` is refused with `feature_off`.
- **Q7.54 Checks at draft and publish.** `formulaIssues` gives the codes of design 4.6 through
  `schemaIssues`: `invalid_formula`, `formula_type`, `formula_cycle`, `too_many_formulas`,
  `needs_index`, and `invalid_setting` for every case listed there.
- **Q7.55 Plans.** `plansOf(schema)` returns the plans, modes, dependency order and sources of
  design 4.6 and is cached by schema object and by the hash of the formula texts; a test proves
  that 1,000 store creations on one schema parse each formula once.
- **Q7.56 Modes.** The mode is derived as the table of design 2.21 says; `stored: true` is
  accepted only for a formula that reads other records and nothing volatile.
- **Q7.57 Hidden is inherited.** `effectivePolicy` (design 2.25) hides a computed field for a
  role when an input is hidden, directly, through another computed field or through a relation,
  and makes every computed field read-only; `createRecordStore` applies it.
- **Q7.58 Readiness.** `tenant.computed_fields` (design 3.3); `fieldReady`; while a `save`
  field is not ready `get`, `getMany` and `list` return the value computed from the row; a
  filter, sort, grouping or total on a stored field that is not ready throws
  `FieldNotReadyError`, mapped to `VALIDATION` with code `field_not_ready`; a `read` field is
  `unknown_field` for them.
- **Q7.59 Stored at save.** `dropComputed` and `computeStored` at the points of design 4.7; the
  values are written with the record, appear in the audit changes and in the history row;
  `currency_mix` refuses the save; other value errors store nothing. Both storage layouts.
- **Q7.60 Defaults.** `applyDefaults` on create only, for fields without a sent value, also for
  fields the creator may not write; an error gives no default.
- **Q7.61 Rules.** `checkRules` after `computeStored`, on create and on the merged row of an
  update, evaluated as the system; a result other than true refuses with
  `{ path, code: 'rule_failed', ruleId }`, an error with `rule_error`; the refusal carries no
  value. `computed.ts` is on the list of files that may import `systemPolicy`.
- **Q7.62 Recalculation.** `formula.reconcile` and `formula.recalc` (design 4.7, 2.22, 2.23): a
  new or changed stored formula becomes `filling`, is recalculated in slices in `id` order
  without new versions, events or history rows, keeps the record index and search index right,
  ends `ready`, or `failed` after five failed runs. A second change during a run restarts it.
  `writeComputed` writes computed fields only.
- **Q7.63 Computed on read.** `RecordStore.computed` and procedure `records.computed` return
  `read` fields (and unready `job` fields with `stale`) for at most 200 ids under the caller's
  permissions with `partial`; unreadable ids are absent; the number of store calls does not
  depend on the number of ids.
- **Q7.64 Stored from other records.** `tenant.formula_links`; `formula.recompute` on record
  events recomputes the targets of design 4.7, including the old target of a moved source row;
  `RecordStore.recompute` does the same at once for given ids; `needs_index` is enforced.
- **Q7.65 Number patterns.** `tenant.record_counter_scopes`; `nextPatternNumber` with the
  pattern grammar and scopes of design 4.7; a field without a pattern behaves as before; a
  refused save takes no number.
- **Q7.66 Procedures.** `formulas.check`, `functions`, `plans`, `status`, `retry` as design
  4.7. `formulas.check` works against the caller's draft and returns `expr` for purpose
  `showWhen` when `toExpr` succeeds. `formulas.plans` leaves out every plan with an input the
  caller may not see.
- **Q7.67 Runtime.** `BlockRuntime.formulas` with `usePlans` and `useComputed`, the wrappers,
  the runtime wiring keyed by `configVersion`. The frozen hooks test is untouched.
- **Q7.68 Forms.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the screens
  built later: The form block shows live values of `save` fields read-only, hides fields whose
  `showWhen` is false without changing their value, shows rule messages before saving when every
  input is visible and after a `rule_failed` refusal otherwise, and fills defaults in a new
  record's form.
- **Q7.69 Lists and details.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the
  screens built later: Computed fields are read-only in `list`, `detail` and `board`; `read`
  fields come from `useComputed`; `partial`, `stale` and "being calculated" are shown with
  catalog texts; `read` fields are not offered for sorting, filtering or grouping.
- **Q7.70 Formula editor.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the
  screens built later: `FormulaEditor` as design 2.28: suggestions of fields and functions as a
  combobox, the signature of the function at the cursor, the first error with its position
  marked, checking through `formulas.check` after 300 ms.
- **Q7.71 Builder forms.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the
  screens built later: The four sections of the field form, the stored switch with its
  confirmation, the rules editor of a record type, the status line with retry, and the "Formula"
  tab of the condition editor that stores a version 1 condition.
- **Q7.72 Other features see computed fields rightly.** CSV export contains stored computed
  values and CSV import drops a column mapped to a computed field with a notice; search finds
  stored text values; history shows them; page actions `createRecord` and `updateRecord` cannot
  set them.
- **Q7.73 Browser proof.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the
  screens built later: `e2e/formulas.spec.ts` (make a field computed, see it in form and list, a
  rule refuses with its message, a default fills, show-when hides, a number pattern numbers two
  records, a changed formula on 3,000 records shows "being calculated" and then sorts) and
  `e2e/a11y/formula-editor.spec.ts` pass.
- **Q7.74 Isolation and permissions hold.** The eight attack cases of design section 5 (T07D)
  and the three job cases are in the isolation suite;
  `packages/permissions/test/matrix/part-07d.test.ts` has at least 120 cases in both storage
  settings and K2 counts them.
- **Q7.75 Frozen clauses are recorded.** Every clause of design section 6 is changed in the
  step named below, with its `- CONTRACT` line and review report; no frozen test file other
  than `system-importers.allow.json` changes.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K1 isolation | 0 leaks, with three tables, six procedures, three jobs | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 %, with `part-07d.test.ts` | `pnpm kpi:k2 --gate` |
| K3 lists | not worse; and KD3 below | `pnpm accept:run --only kpi:k3` |
| K4 upgrade | passes with `0740` to `0742` | `pnpm kpi:k4 --gate` |
| K5, K6, K7 | not worse | `pnpm accept:run --only kpi:k5,kpi:k6,kpi:k7` |
| KD1 `create` with 10 `save` fields and 10 rules, p95 | at most 5 ms more than without | `pnpm test packages/records/test/store/computed-kpi.test.ts` |
| KD2 recalculation of 20,000 records, 3 `save` fields | at least 1,000 records per second | `pnpm test packages/server/test/jobs/formula-recalc-kpi.test.ts` |
| KD3 list p95 on a type with 5 ready `save` fields | not worse than the same type without | the first file |

## What changes for people using the app

With `records.formulas` on, administrators with the right to edit data can make a field
computed, give default values, show a field only under a condition, add rules with their own
message and number records by pattern. Everyone sees computed values as read-only fields, rule
messages when a save is refused, and "being calculated" on a field while a changed formula is
recalculated on a large record type; publishing does not wait. Values from other records can
lag a few seconds. Nothing changes for a tenant without the feature key.

## Frozen clauses changed

The table of design section 6. In short: `docs/contracts/records.md` §1, §2.4, §3.1, §3.2, §6.8,
§6.9, new §6.15; `docs/contracts/permissions.md` §3 (one new clause at its end) and §6;
`packages/permissions/test/contract/system-importers.allow.json` (one path);
`docs/contracts/configuration.md` §2.2, §2.3, §3.6, §4.2. Each file changed by a step gets its
record line in that step (`pnpm contract:record`), also when two steps change the same file.
Not changed: records.md §2.1, §4, §5, `expr-cases.json`, `store-cases.json`. If another frozen
test fails, the step stops and reports.

## Out of scope

A field type `formula`. A version 2 of the condition format. Block `visibleWhen` with a record
in scope. Required-when (a rule covers it). Gap-free numbers. Renumbering existing records.
Classification tags (F10). Formulas in workflows and reports (parts 8 and 10 use the language
directly). A computed `reference` field. Recalculating `read` fields (they are never stored).

## Decisions taken by default

- The configuration stores formula text only; plans are derived and cached (design 2.13).
- Publish is immediate; a state per field holds back SQL use, not the publish (design 2.22).
  The threshold question "small types inside the publish" is decided as no: every recalculation
  is the job, also for ten records, so there is one path.
- Recalculation is not an edit (design 2.23).
- Rules read as the system and return only their id (design 2.24).
- A `job` value is visible to everyone who may see the field once the author confirmed; only
  type-level and field-level hiding is inherited (design 2.25).
- The editor is a text area with suggestions, no editor library (design 2.28).
- Evaluation of published formulas does not depend on the feature key; editing does.
- If T03 put the counter code in a file of its own, `nextPatternNumber` goes there; otherwise
  into the new `packages/records/src/store/numbers.ts`.
- If an assumption of design 10.5 about T02B, T03 or T04 does not hold, the step stops and
  reports.

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T07DS14 | Form block: live read-only values of `save` fields, fields hidden by `showWhen` (value kept), rule messages before saving or after `rule_failed`, defaults filled in a new record's form | `usePlans`, `useComputed` (runtime `BlockRuntime.formulas`); record save refusal `rule_failed` |
| old T07DS15 | `list`, `detail`, `board` blocks: computed fields read-only, `read` fields from `useComputed`, `partial`/`stale`/being-calculated shown with catalog texts, `read` fields not offered for sort, filter or group; the settings forms | `useComputed`, records list and get |
| old T07DS16 | Builder `FormulaEditor`: field and function suggestions as a combobox, signature at the cursor, first error with its position, checking after 300 ms | `formulas.check` |
| old T07DS17 | Builder forms: four sections of the field form, the stored switch with confirmation, rules editor of a record type, status line with retry, "Formula" tab of the condition editor storing a version 1 condition | `formulas.check`, `formulas.retry`, configuration draft save procedures |
| old T07DS19 | Browser suites `e2e/formulas.spec.ts` and `e2e/a11y/formula-editor.spec.ts` (computed field in form and list, rule message, default, show-when, number pattern, recalculation of 3,000 records shown then sorted) | as old T07DS14 to T07DS17 |

Step ids were renumbered when the screens were taken out (the design may still name the old ones): T07DS18 → T07DS14, T07DS20 → T07DS15, T07DS21 → T07DS16, T07DS22 → T07DS17; removed: T07DS14, T07DS15, T07DS16, T07DS17, T07DS19.

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T07DS01 | Members, checks and plans in the record model | build | `FieldDef` and `RecordTypeDef` members in `contract.ts`; `packages/records/src/formula/{issues,plans}.ts` (`formulaIssues`, `plansOf`, modes); the call in `model/schema.ts`; records.md §3.1, §3.2 with a record line; `packages/records/test/formula/{issues,plans}.test.ts`. Proven by the tests, `pnpm test:contract`, `pnpm check` | opus, high | opus, high | Q7.54, Q7.55, Q7.56, Q7.75 |
| T07DS02 | Members in the configuration | build | The optional members in `packages/config/src/format/schema.ts`; `toSchemaView`; issue `feature_off`; feature key `records.formulas`; configuration.md §2.2, §2.3, §3.6, §4.2 with a record line; `packages/config/test/formula-members.test.ts`. Proven by the test, `pnpm test:contract` | opus, high | opus, high | Q7.53, Q7.75 |
| T07DS03 | Hidden is inherited | build | `packages/records/src/formula/classify.ts` (`effectivePolicy`), its export and its use in `createRecordStore`; permissions.md §3 clause with a record line; `packages/records/test/formula/classify.test.ts`. Proven by the test, `pnpm kpi:k2 --gate` | opus, high | fable, high (permissions) | Q7.57, Q7.75 |
| T07DS04 | Readiness | build | Migration `0740`, Drizzle, row factory, extras line; `fieldReady`, `overlayFilling`, `FieldNotReadyError` in `store/computed.ts` and `contract.ts`; the calls in `get.ts`, `list.ts`, `totals.ts`; the server mapping; records.md §2.4 with a record line; `packages/records/test/store/not-ready.test.ts`. Proven by the test in both layouts, `pnpm kpi:k1 --gate` | opus, high | opus, high | Q7.58, Q7.75 |
| T07DS05 | Stored at save | build | `dropComputed`, `computeStored` and their calls in `write.ts`; records.md §6.8, §6.9 with a record line; `packages/records/test/store/computed.test.ts` (order of dependent fields, merge of a stale save, audit, history, `currency_mix`). Proven by the test in both layouts (`pnpm test:legacy`) | opus, high | opus, high | Q7.59, Q7.75 |
| T07DS06 | Defaults | build | `applyDefaults` and its call; `packages/records/test/store/defaults.test.ts`. Proven by the test | opus, medium | opus, medium | Q7.60 |
| T07DS07 | Rules | build | `checkRules`; `ValidationIssue.ruleId`; permissions.md §6 and `system-importers.allow.json` with record lines; `packages/records/test/store/rules.test.ts` (a hidden input, an error, a rule over a relation, the merged row). Proven by the test, `pnpm test:contract` | opus, high | fable, high (permissions) | Q7.61, Q7.75 |
| T07DS08 | Recalculation | build | `writeComputed` (export in `@erp/records/system`); `packages/server/src/jobs/{formula-reconcile,formula-recalc}.ts`; records.md §6.15 with a record line; `packages/server/test/jobs/{formula-reconcile,formula-recalc}.test.ts` (a save during a run, a second change, failure, both indexes); K1 cases for both jobs. Proven by the tests, `pnpm kpi:k1 --gate` | opus, high | fable, high (isolation) | Q7.62, Q7.75 |
| T07DS09 | Computed on read | build | `RecordStore.computed`; contract and handler `records.computed`; isolation inputs; records.md §1 with a record line; `packages/records/test/store/computed-read.test.ts`; K1 case 1. Proven by the test, `pnpm kpi:k1 --gate` | opus, high | fable, high (permissions) | Q7.63, Q7.75 |
| T07DS10 | Stored from other records | build | Migration `0741`, Drizzle, row factory, extras line; `packages/server/src/jobs/formula-recompute.ts`; `RecordStore.recompute`; the `job` half of `formula.recalc`; `packages/server/test/jobs/formula-recompute.test.ts` (a moved line, a deleted line, a dot path over 500 targets); K1 case for the job. Proven by the test, `pnpm kpi:k1 --gate` | opus, high | fable, high (isolation) | Q7.64 |
| T07DS11 | Number patterns | build | Migration `0742`, Drizzle, row factory, extras line; `nextPatternNumber` and the pattern parser; the `invalid_setting` cases; `packages/records/test/store/numbers.test.ts` (year and month change, per entity, two saves at once, a refused save). Proven by the test | opus, medium | opus, medium | Q7.65 |
| T07DS12 | Procedures | build | Contract `formulas.ts`, handlers `check`, `functions`, `plans`, `status`, `retry`; isolation inputs; `packages/server/test/procedures/formulas.test.ts`; K1 cases 2 and 4. Proven by the test, `pnpm kpi:k1 --gate` | opus, high | fable, high (permissions) | Q7.66 |
| T07DS13 | Runtime | build | `BlockRuntime.formulas` with `usePlans` and `useComputed` (the `read` fields and their `partial`, `stale` and being-calculated states as data), wrappers, runtime wiring; `packages/runtime/test/formulas.test.tsx`. Proven by the test, `pnpm test:contract` | opus, medium | opus, medium | Q7.67 |
| T07DS14 | Other features | test | `packages/server/test/formulas-with-features.test.ts` (CSV export and import, search, history, page actions) and the repairs it needs. Proven by the test | opus, medium | opus, medium | Q7.72 |
| T07DS15 | Hardening | harden | `packages/permissions/test/matrix/part-07d.test.ts`; any attack case not yet present (cases 3, 5, 7, 8); `effect` on the six procedures; `computed-kpi.test.ts`, `formula-recalc-kpi.test.ts`; repairs. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, the kpi tests, `pnpm test:legacy` | opus, high | fable, high (isolation) | Q7.74 |
| T07DS16 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; `pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7`; `node tools/accept/run.mjs --floor`; the kpi tests; `pnpm test:legacy`; the latest run of GitHub job `e2e` read | opus, medium | opus, medium | all |
| T07DS17 | Documents | docs | Added lines only: `docs/ARCHITECTURE.md` (modes, readiness, recalculation, where the store calls `computed.ts`), `docs/HOWTO.md` ("How to add a computed field to a template", "How to read a computed value in a block"), `docs/RUNBOOK.md` (a `failed` field, a slow recalculation, `formulas.retry`), `docs/BUILD_REPORT.md`, `docs/DECISIONS.md` (design 2.22 against `BUILD_ORDER.md`), `docs/plan/BUILD_ORDER.md` sentence of design section 11. Proven by `pnpm verify` | sonnet, medium | opus, medium | all |

Order and dependencies: T07DS01, T07DS02, T07DS03 in that order. T07DS04 after T07DS01.
T07DS05 after T07DS03 and T07DS04; T07DS06 and T07DS07 after T07DS05, in that order (all three
edit `write.ts` and `computed.ts`). T07DS08 after T07DS05. T07DS09 after T07DS04. T07DS10 after
T07DS08 and T07DS09. T07DS11 after T07DS05 and independent of T07DS06 to T07DS10 except for
`write.ts`, so it runs after T07DS07. T07DS12 after T07DS02 and T07DS08. T07DS13 after T07DS09 and T07DS12; the client step T07DS13 touches no server file and may run beside T07DS10 and T07DS11. T07DS14 after T07DS11. T07DS15, T07DS16, T07DS17
last, in that order. `docs/contracts/records.md` is changed by five steps (T07DS01, 04, 05, 08,
09) and `permissions.md` by two (T07DS03, 07), each with its own record line. The Fable reviews
sit on the steps that change who can see or write what (inheritance, reading as the system,
writing as the system, reading under the reader's permissions, plans sent to browsers, the
final pass); they are placed by dependency, not first.
