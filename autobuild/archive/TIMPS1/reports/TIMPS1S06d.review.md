# TIMPS1S06d · Review

One problem found, in two places, and repaired. No frozen contract file changed in this step or in this review. No file was copied.

## Found and repaired

**SHOULD, `packages/server/src/intake/collect.ts`: a slice that was cut off could spoil a table the next run was writing.** The runner gives a
job up after 20 s, but its handler may go on. Design 4.5 asks for a guard on the cursor against this; there was none. It needs a run that
is cut off and still at work when the next try starts (60 s later), so it is rare, but the table then ended `ready` with wrong rows and no error.

1. `beginObject` empties a table in a commit of its own, which did not ask whether the slice was cut off (all other commits do, by
   `commitInSlice`). A slice cut off while it read its file then emptied the table. Now it is refused first (`refuseCutOff`).
2. A page and the end of a table did not look at how many rows the table holds. Rows that another run had emptied were missing, and a page that
   had landed twice stood there twice. Now another number than the run has written means `object_stale`: the table is read again from its first row.

Tests: four new ones in `packages/server/test/intake/collect.test.ts` ("a slice that was cut off while it read empties no table" and "a table that
another run of the job has ... is read again", three cases). All four failed on the code before the change. `docs/ARCHITECTURE.md` and
`docs/DECISIONS.md` have a line each.

## Seen, not changed

- When such a double page also passes the limit of the project, the file fails with `too_many_rows` or `too_many_bytes` instead of being read again.
- A cancelled or failed run forgets which keys it took. A second workbook with the same sheet name, left over for the next collect, then
  replaces the table of the first. It is the case the step's report names for files collected at different times: the name is the key.
- A file with the column `erp_import_problem` alone becomes a table without columns. I tried it: nothing breaks, `tables.get` answers empty rows.

## Checked

- Nothing is read before `scanSource` says clean; case 11 looks through every intake, audit and outbox table for the text of the bad file, with a control.
- `tables.get`: owner in the query, only `ready`, at most 20 rows; examples of a profile are cut at 80 characters by `@erp/intake`.
- Which key a table gets, over cuts and repeats; `replacedBy` against `beginObject`; the limits with what is replaced later in the same file.
- Notices: no key of a JSON text and no name of a zip entry in `detail`. Limits are whole numbers before `readSource` is called.
- One file in memory at a time, freed after an error too; the first quarter rule; the cursor holds ids, numbers and names of tables only.

## Commands, after the change

- `pnpm verify`: exit 0 in 1451 s, 65,843 tests passed, 48 skipped. The copy and the two lines of the step's report are of this run. `Added to
  verify: 17.4 s` is the time of `collect.test.ts` in that copy, worked out by hand: `timps1-gate added` counts only files not yet committed.
- `pnpm test` of the files of "Done when", with `stage.test.ts` and `collect-job.test.ts`: 19 files, 1,270 tests passed. `timps1-gate cases 1 11`: ok.
- `collect.slow.test.ts` with `ERP_SLOW_TESTS=1`: 6 of 6. 250,000 rows in 12.1 s of job time; killed 20 times, the same rows and hash; longest
  slice 7,565 ms, highest peak 873 MB. The step's report keeps the builder's own figures.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. `timps1-gate` `verify TIMPS1S06d`, `fences`, `report`: ok.
