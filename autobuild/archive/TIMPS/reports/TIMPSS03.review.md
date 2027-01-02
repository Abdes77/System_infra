# TIMPSS03 review: The row step

Two problems found and fixed. No frozen contract file and no file outside "Owns" was changed.

## Found and changed

1. **Low, correctness.** `loadRows` (`packages/server/src/intake/rows.ts`) set `ctx.members` to an empty map before it asked for the members. If that question failed and the same context was used again, every person was `unknown_person`, so an update kept or lost a person without an error. The map is now set only once the list was read whole. New test: "asks for the members again after an error, rather than know nobody".
2. **Medium, missing test.** Nothing guarded that a reference by the source's id leads to the row that is imported when several rows hold that id. The code was right, but with the condition on `duplicate_source_id` taken out of the lookup by id all 33 tests stayed green (only the lookup by a column was covered). New test: "by an id that several rows hold leads to the last of them, the one that is imported".

## Faults planted

One at a time, each removed again. The tests are those of `packages/server/test/intake/rows.test.ts`.

The brief's, all red:

| Fault | A test that saw it |
| --- | --- |
| the empty column handed over on a create | "of a new record leaves out the column …" and 3 more |
| left out on an update | "of an update empties the field and says so …" and 1 more |
| `defaultValue` tested for truth | "asks whether the field has a default …" |
| the first of two equal ids kept | "keeps the last row of an id …" and 1 more |
| the project left out of the lookup by id, by column, of links (three faults) | "never leaves its project or its workspace …" and others, each time |
| a currency converted | "keeps the currency the plan or the source names …" |
| the hash over pass 1 only | "changes when only the parent does …" and 1 more |
| the hash over the cells handed over | "is of the row as a create …" |
| `dropped` left out of the hash | "changes when only the parent does …" |

My own, red: a link written without asking `getMany`; a dropped value that clears on an update; a duplicate seen by a column; a duplicate seen by an id (only with the new test); a locked field without an issue; members' addresses not normalised; `onChangedHere` not asked; `skip_row` of pass 2 ignored; the members kept before they were read (only with the new test); characters counted instead of bytes; a link to another type taken; the right of pass 2 not asked; `neutralise` left out.

## Checked by reading

- C10 to C14 and 5.4 against `prepareRow`, `outcomeOf` and `contentHash`; the transforms of `@erp/intake` give no value that becomes an empty cell, and their address form is that of `normalizeEmailKey`.
- Every query names the workspace and the project, and all values are parameters. Issues hold field, column and code only.
- The five lines in `docs/DECISIONS.md` and the deviations in the report fit the brief. The extra `hash` and `later` of `outcomeOf` are needed.

## Measured once

100,000 rows that all hold one source id, and 1,000 references that name none of them: `loadRows` took about 0.27 s. The throwaway test is removed.

## Commands

- `pnpm test packages/server/test/intake/rows.test.ts`: 35 passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `node autobuild/steps/timps-gate.mjs owns TIMPSS03`: `timps-gate owns: ok`.

## Not checked

- The full verify was not run: `autobuild/steps/_common.md` and the brief leave it to the run of S05.
- The builder's times for `writeKeys` and `markDuplicates` at 100,000 rows of different ids were not measured again; S10 measures them.
- For S04 and S06: the two warnings in the builder's report (a `record_id` before pass 2 is prepared; a level only after the one before has its results) are true of the code and are not guarded by a type.
