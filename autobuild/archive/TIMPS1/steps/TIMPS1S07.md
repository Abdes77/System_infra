# TIMPS1S07 · Targets, and checking and saving a plan

> **Needs the packages.** This step imports `@erp/intake`, so it runs after
> TIMPS1S06b has wired them in. Never write a stand-in of either package.

## Outcome

A person sees which record types and fields they may import into, and only those, and can save a plan that says which
column goes where. A plan with an error is refused whole, with every error named.

## Read

- autobuild/SPEC.md Q40.107, Q40.112; docs/design/part-40-core.md 4.3 (`plan.get`, `plan.save`), 5.2, C14, C18, sections 6
  (case 3) and 10 (TIMPC, TIMPD); docs/design/part-40.md 14.3 whole; autobuild/reports/TIMPS1S06b.md
- packages/server/src/procedures/csv-import.ts (`visibleFields`, `lockedFields`, `isComputed`, `mayImport`, `policyOf`)
- packages/permissions/test/matrix/part-07c.test.ts (a matrix that imports a server function by path), tools/kpi/k2.mjs

## Owns

- packages/server/src/intake/{targets,plan,store}.ts, packages/server/test/intake/plan.test.ts
- packages/server/src/intake/stage.ts (`placeOf` only) and packages/server/test/intake/{stage,collect}.test.ts, for the small repair below
- packages/api-contract/src/contract/intake/{plan,index}.ts, packages/server/src/procedures/intake/{plan,index}.ts
- packages/server/test/isolation/intake-cases/plan.ts (new) and intake.test.ts (mount it), isolation-inputs/intake.ts,
  packages/server/test/billing-stage/matrix.test.ts, docs/ARCHITECTURE.md section 10 (row)
- packages/permissions/test/matrix/part-40-oracle.ts, part-40.test.ts (new; TIMPS adds its outcomes to them)

## Do not change

- `packages/intake/**`, `packages/intake-files/**` (other tracks'); make nothing under
  `packages/server/src/intake/sources/` and no file `sources.ts` in `packages/server/src/intake/` (track TIMPV1).
- `procedures/files.ts`, `procedures/csv.ts`, `procedures/csv-import.ts`, `jobs/file-jobs.ts`, `jobs/records-import.ts`,
  `files/detect.ts`, `adapters/object-store.ts`, `adapters/scan.ts` of `packages/server/src`; `packages/records/src/store/history.ts`.
- `docs/contracts/**`, `**/test/contract/**` (no frozen clause changes; if one seems needed, report BLOCKED);
  `apps/**` and every other screen (builder rule 16).
- `packages/permissions/src/**`, `packages/intake*/**`; the other files of `packages/server/test/isolation/intake-cases/`.

## Interfaces

- **From the chain session, 22 December 2026.** `proposePlan` of `@erp/intake` gets an optional input `types?:
  Readonly<Record<string, string>>` (table name to `typeKey` of a target; step TIMPKS09E, read it in the package): a table named there is not ranked,
  the rest is proposed as if the rules had found that type; an unknown `typeKey` gives no object and an `open` entry
  `{ kind: 'type_unknown', table, given }`. When a person corrects the type of a table, the fields are proposed again through
  it, never by code of our own.
- The rules alone leave about half of the columns open and one table in three without a type on tables nobody had seen
  (measured by TIMPK). Open columns and tables without a type are the ordinary case: the answers say clearly what is
  open, and the tests use such tables, not only clean ones.
- **From the review of S06b** (autobuild/reports/TIMPS1S06b.review.md, note 1; read it): `planSchema` refuses an unknown member at every depth and has limits the
  design does not name (`from.columns` 1 to 20, `join` 20, `separator` 1 to 10, `label` and `newOption` 1 to 200). `format.currency` of a profile may be a sign (`kr`), while
  `currency: { fixed }` needs a code; a number profile may have no `decimal`. In `packages/api-contract` write `import type` from `@erp/intake`: no check enforces it.
- **TIMPK as merged (chain session, 23 December 2026)**: a known kind fills a field only when the column has no header; a named, unknown header
  comes back `column_unmatched`. A two-digit birthday year and a number column with an unproven thousands or decimal sign come back open.
  `applyPlan` reads a plan as fixed after its first call: change a copy, never the plan itself.
- The `path` of a `planSchema` (zod) error still holds the text of a cell: never log it, audit it or put it in an event, and test that.
  `planIssues` names an entry of a choice map by its number.
- A small list with only Name, Status and Amount is taken for sales with nothing open. So `plan.get` shows the type of **every** table
  plainly, also when nothing is open; a test uses such a table.
**First case 3**, in `intake-cases/plan.ts`: for a role with a hidden field and a read-only one, a plan naming the hidden field
gets the very body that a made-up key in its place gets (the key aside); a read-only one is `field_not_writable`; neither the
hidden field nor a type the role may neither create nor update shows in `targets`, in `issues` or in `needs`.

**`targetsFor(access: { schema, policy }): TargetType[]`**, pure: the types for which `mayImport(rule, 'upsert')` holds; fields by
`visibleFields`; `writable: false` for computed, numbered and read-only ones; labels of every language; `required`,
`indexed`, `options`, `referenceTo` (left out when the person may not see that type). A field type `TargetField` does not know is left
out, and a test names each type of the record model with its answer. `concepts` come from TIMPP: if `templates/crm/intake/` is not in the tree, one line marked
`// TIMPP:` stands where they go.

**`checkPlan({ plan, objects, targets })`** → `{ plan, issues }`: `planSchema` (a failure is issues, not a throw), `planIssues`, and
what only the server knows: `match_by_field_not_ready` (error, until TIMPD), `reference_type_mismatch` (error),
`reference_cycle` from `loadOrder` when `planIssues` did not say it. Issue paths name the plan's own members, never a label
or key the person cannot see. TIMPS calls the same function at the load with the rights of then.

**`intake.plan.get`**: plan, version, `open`, `stillToAsk` (from `plan_to_ask`), issues against `ready` objects and the rights of now (a
column that is gone: `unknown_column`), targets, `needs` (numbers of new types, fields, options). **`intake.plan.save`**: in this order preview
refused, `ownProject`, `run_active`, `version`, then `VALIDATION` with every error and nothing saved; else `plan_version` + 1,
`preview_run_id` cleared, `plan_open` kept to what is still open, `plan_to_ask` kept as it is (its entries are opaque; `[]` means done) and emptied only when nothing is open any more.
`savePlan(db, actor, { projectId, expectedVersion, plan, open?, toAsk? })` in `intake/store.ts` does the writing (S08, TIMPC use
it). `plan.get` also answers `stillToAsk`, so that a client that lost the answer can go on: write this and any other choice as `- TIMPS1S07:`.

In the contract the plan is a type import of `@erp/intake` with a zod form of the outside only (`version`, at most 50 objects):
the package's code stays out of the client's bundle; `checkPlan` judges the inside. The plan holds option names from the file, so
neither it nor an issue goes into an audit entry or event.

**K2 case**, `part-40.test.ts` with its oracle: for roles with every mix of create and update on a type, a hidden field, a
read-only field and "own records only", `targetsFor` gives exactly the types and fields, and `writable` exactly the fields, that
`create` and `update` of the record store accept for that role, on both storage settings. Import the function by relative path.

**One small repair besides** (review of S06e, `autobuild/reports/TIMPS1S06e.review.md`, "Seen, not changed"): in `placeOf` of `intake/stage.ts`, of several tables with the same
columns and equally near files, the one whose key is the new table's own name wins, only then the oldest. A workbook with the sheets `Orders_2` and `Orders` in that order, both with the same
columns, sent again with `Orders` alone, then replaces `Orders`. Add that test to `stage.test.ts` or `collect.test.ts`, see it fail first, and check that `replacedBy` agrees.

**Rule 14.** The rights are read with the import's own helpers; `planIssues` and `loadOrder` are the package's.

## Done when

- `pnpm test packages/server/test/intake/plan.test.ts packages/permissions/test/matrix/part-40.test.ts` passes: every issue
  code of 14.3 once through `plan.save`, the server's three, two saves at once, 500 columns, a plan at its size limit
- `node autobuild/steps/timps1-gate.mjs cases 1 3 16` exits 0; `pnpm kpi:k2 --gate` exits 0
- `pnpm test packages/server/test/isolation/procedures.test.ts packages/api-contract packages/server/test/billing-stage` passes
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the report has the `Verify:` line

## Out of scope

- `plan.propose` (S08); creating what `needs` counts (TIMPC); resolving references and people (TIMPS).

## Note for the reviewer

Permissions (section 12): look for any way to learn a hidden field's or type's key, label, options or existence.

## Your full run and the gate

The gate does not run the whole `pnpm verify` (it takes 1,150 to 1,370 s here; `autobuild/CHAIN_C.md`
difference 8). It runs the checks named in "Done when" and typecheck, lint and check. You run the whole one
yourself, once, after your last change of code:

- `pg_ctlcluster 16 main start`, then `pnpm verify` in the background, to its end.
- At its end, before any `--only` run empties the folder:
  `cp .tmp/verify/vitest.json .tmp/timps1-verify-TIMPS1S07.json`.
- One line of your report: `Verify: exit 0 in <s> s`, with the seconds measured. No other form is accepted and no failing
  file is excused. A test outside this track that fails only under load: run it alone, then the whole run once more, report both.
- `node autobuild/steps/timps1-gate.mjs added TIMPS1S07` reads from that copy what your new test files cost. Write its line into the
  report: `Added to verify: <s> s`. Keep it small: set up once per file, few rows, long measures in `*.slow.test.ts`.
- `node autobuild/steps/timps1-gate.mjs verify TIMPS1S07` tells whether the gate will accept it: the line, the copy with
  `success: true`, and no code changed after the run.
- **A reviewer who changes no code** does not run the whole `pnpm verify`: the tests of "Done when" and the three `--only` phases
  are enough. **A reviewer who changes code** runs it again to its end, refreshes the copy and the two lines above.
