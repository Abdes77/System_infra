STATUS: DONE

# TIMPSS03: The row step

`packages/server/src/intake/rows.ts` and `packages/server/test/intake/rows.test.ts` are new.

## Done when

**The tests.** `pnpm test packages/server/test/intake/rows.test.ts`: `Test Files 1 passed (1)`, `Tests 33 passed (33)`. Against a real database and record store. By item:

- Every transform kind to the exact cell and back through `readHeader` and `readRow`: "gives every kind of value as the cell T06C reads back as that value" (`reference`: "leads by id or by a column …").
- Each code of 5.4: "names what a value is dropped for …" (`needs_option`, `unknown_option`, `unknown_person`), "says why there is no record …" (`reference_not_found`, `reference_not_imported`, `reference_gone`), "by a column that two rows hold is ambiguous …". Each with both values of `onError`, but for `ambiguous_reference` (`skip_value` only).
- C10 for create and update, blank and dropped: the four tests of "an empty cell"; a default of `false` and of 0 is stored through the real store when the column is left out.
- C11 with both values of `onChangedHere`, `linked_other_type`: the two tests of "the outcome".
- Foreign currency; a line whose document is a reference (`invoiceSchema`); `row_too_large` (in bytes); pass 2 without the right to update, with both values of `onError`: one test each.
- The hash: "changes when only the parent does, and with a value that is valid, empty or dropped", "is of the row as a create, also where an update hands over more".
- Another project, another workspace under the same project id, a cell that is a record id: "never leaves its project or its workspace …", "that is the id of a record, here or elsewhere …".

**Statements.** "do not grow with the rows, but for the pages of records": 1,000 rows with 3 references (plus a person) take exactly the statements of 100 rows and 4 more `getMany` pages (5 instead of 1). `prepareRow` sends none.

**Checks.** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. `node autobuild/steps/timps-gate.mjs owns TIMPSS03`: `timps-gate owns: ok`. The full verify was not run (out of scope).

**Faults.** Planted one at a time and removed; each turned tests of this file red: the empty column handed over on a create; left out on an update; `defaultValue` tested for truth; the first of two equal ids kept; the project left out of each of the three lookups (id, column, link); a currency converted; the hash over pass 1 only; over the cells handed over; `dropped` left out of the hash. Also: `getMany` not asked, the right of pass 2 not asked, a link to another type taken, `neutralise` left out, characters counted instead of bytes.

## What the next steps call

- `rowContext({ db, projectId, plan, options, access: { store, schema, policy } })` once a slice. In a transaction `db` may be `{ read: (fn) => fn(tx) }`.
- `writeKeys(tx, ctx, object, { after, limit })`, then `markDuplicates(…)` once **all** pages of the table have keys. `last: null` ends. `writeKeys` answers `identical` (for `identicalRows`). Clearing earlier keys is the caller's (S04, phase `clear`).
- `loadRows(ctx, object, rows)` reads a page and replaces the page before. `prepareRow`, `linkedOf` and `hashOfRow` take the same row objects and throw for others.
- `action` is what the **row** is, in both passes: `update` with a link, else `create`. A header is the keys of `cells`. `leftOut` names only columns of that pass, so a self-reference is not in it in pass 1.
- `bytesOfCells` is the count that `row_too_large` uses; S06 should bound a batch with it (it does not count the `id` cell).

**S04, before you begin:** a reference to a staged row that has neither a link nor a `record_id` and is not skipped **throws** ("no record id yet"). So the rows of a table need their `record_id` before pass 2 of any row of it is prepared, since a child may stand before its parent, and `hashOfRow` prepares pass 2 too.

**S06, S08:** a row with outcome `create` and no `result` counts as "will be made". So a level may only be handed over once every row of the levels before it has its `result`.

**For every query on staging:** the planner takes a new project for one with hardly any rows and then walks a whole table for each key. My first version ran into the 10 s limit of a transaction at 20,000 to 100,000 rows. See `inIndexOrder` in `rows.ts`. Measured once with a throwaway test, 5,000 rows a page, with and without statistics: 100,000 rows get their keys in 1.2 to 4.9 s and their duplicates marked in 0.5 to 3.3 s; `loadRows` takes 50 to 80 ms for 1,000 rows, without the time of `getMany` (stand-in). No test in the repository guards this; S10 measures it.

Deviations:
- `outcomeOf` also takes `hash` (C11 cannot be judged without it) and, optional, `later` (its `skip_row` skips the row).
- New beside the brief's three functions: `rowContext`, `writeKeys`, `markDuplicates`, `loadRows`, `linkedOf`, `hashOfRow`, `bytesOfCells`. `hashOfRow` prepares both passes as a create, so that no caller can hash the cells handed over.
- A skipped row has empty `cells`, `leftOut` and `clears`; its issues and dropped columns stay.
- In pass 2 a `create` hands over no empty cell, also for a field without a default: there is nothing to write.
- Codes beyond 5.4: the issue `field_not_writable`, the skips `needs_new` and `forbidden`. They appear only for a plan that `checkPlan` would refuse by now, or an object with a new type.
- C12 says nothing of a blank id in a table with a `sourceId`: such a row gets its key from its content. This and four other choices are in `docs/DECISIONS.md`.
- `writeKeys` and `markDuplicates` change rows through `insert … on conflict do update`, on rows they have locked, so nothing is ever inserted.
- The default of "`false`" in the store is the formula `FALSE`. A default that is itself `false`, 0 or empty cannot occur by the type `FieldDef`; one test gives it all the same, so that a check for truth is seen.

Outside Owns: docs/DECISIONS.md, five lines at its end (rule 1).

Skipped: none; no live check belongs to this step.

Existing code (rule 14): nothing was searched and no dependency added; the step is specific to this platform. Reused: `applyPlan`, `loadOrder`, `targetsFor`, `columnsOf`, `neutralise`, `normalizeEmailKey`, `listTenantMembers`, `getMany`. `inIndexOrder` follows `forLookups` of `packages/records/src/store/rollup/maintain.ts`, which is kept for its own folder.
