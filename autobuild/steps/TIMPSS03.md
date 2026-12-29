# TIMPSS03 · The row step

## Outcome

One function turns a staged row into the cells an import reads. Preview and load both call it, so what a person sees before the import is what is written.

## Read

- autobuild/steps/_common.md; autobuild/SPEC.md, the lines Q40.130 to Q40.132; the design C8, C10 to C14, section 3 (`4002`, `4003`), 5.3 phases 1 and 2, 5.4 "`prepareRow`"; reports/TIMPSS01.md
- packages/intake/src/{apply,types}.ts (`applyPlan`, `loadOrder`); packages/server/src/procedures/csv-import.ts (`readRow`, `columnsOf`, `neutralise`, `restore`, separators)
- packages/server/src/intake/{store,targets,settle}.ts; packages/server/src/intake/decide (only `normalizeEmailKey`'s place); `listTenantMembers`

## Owns

- packages/server/src/intake/rows.ts (new); packages/server/test/intake/rows.test.ts (new)

## Do not change

- packages/intake; T06C's files; intake/settle.ts (S07).

## Interfaces

```ts
interface PreparedRow {
  cells: Record<string /* T06C column */, string>;
  leftOut: string[];                 // columns that are NOT in the header for this row, sorted
  issues: { field: string; column?: string; code: string }[];   // at most 20, no value
  clears: string[];                  // field keys an update would empty
  skip?: string;                     // the code
}
prepareRow(ctx, object, row, pass: 1 | 2, action: 'create' | 'update'): PreparedRow
contentHash(projectId, prepared, later: PreparedRow | null): string   // both passes
outcomeOf({ prepared, link, record, onChangedHere }): { outcome: 'create'|'update'|'unchanged'|'skip'; reason?: string }
```

- `ctx` is made once a slice and holds what is read in bulk: members by e-mail, options, keys, links. One query per kind and page of rows, never one per row; prove it by counting statements.
- **Keys** (C12): `i:<id>`, `s:<sha256>` over 200 characters, `h:<sha256 of raw cells>:<n>`; a repeated `sourceId` keeps the last row, the others are `duplicate_source_id`. `intake_keys` as section 3.
- **References**, people and options with the codes of 5.4. A target of another project, another workspace or one that `getMany` does not give the person is never written.
- **Empty cells** (C10). A **create** with an empty or blank cell of a field that has a `defaultValue` hands over **no such column**; the same when the value was dropped for an issue. An **update** hands over the empty cell, which clears the
  field, and lists it in `clears`; an update whose value was dropped for an issue leaves the column out.
- **Money**: minor units and `<key>_currency`. A plan with a foreign fixed currency gives that currency, never a converted amount.
- **A link to another type** than the plan's target now: `skip` with `linked_other_type`. Making a new record would leave it without a link, and each later import would make it again.
- A text goes through `neutralise` and comes back whole through `readRow`'s `restore`.
- **The hash** covers the cells that are handed over in **both passes**, with the reference to the own table resolved. When pass 2 was dropped or refused, the caller stores no hash (S07), so that a parent that comes later is written by the next import. `onError: 'skip_row'` on such a reference is a `skip` of the **row**, so callers prepare pass 2 before pass 1 is written.
- A cell that is a record id, of this workspace or another, stays text or a source key. It never becomes `record_id` (case 6).

## Done when

- `pnpm test packages/server/test/intake/rows.test.ts` passes: every transform kind to the exact cell and back through T06C's own `readRow`; each code of 5.4; C10 for create and update, blank cell and dropped value; a default of `false` and of 0; C11's four
  outcomes with both values of `onChangedHere`; `linked_other_type`; foreign currency; legal-entity and document-table columns as S01 found them; the hash differs when only the parent changed
- The number of statements for 1,000 rows with 3 references equals that for 100 rows, plus pages
- typecheck, lint and check pass; `node autobuild/steps/timps-gate.mjs owns TIMPSS03` passes
- Reviewer's faults, each red: hand the empty column on a create; leave it out on an update; `defaultValue` tested for truth instead of presence; the first of two equal source ids kept; the project left out of a key lookup; a currency converted; the hash over pass 1 only. A reviewer never runs the full verify

## Out of scope

- The full verify: S05's run covers this step.
- Reading staging in slices (S04), batches (S06), owner handling beyond `owner_kept_for_later` (C13).
