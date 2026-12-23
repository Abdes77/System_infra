# TIMPS1S06c · Review

One problem found and repaired. No frozen contract file changed in this step.

## Found and repaired

1. **SHOULD, `addSourceInfo` of `packages/server/src/intake/stage.ts`: the names of members were not cleaned.** NUL and halves of surrogate
   pairs were taken out of the values of `items`, but not out of the names of their members. A vendor's field label used as a name, with one
   of these in it, made PostgreSQL refuse the page (`unsupported Unicode escape sequence`): the same page would fail at every try.
   Now names and values are both cleaned (`cleanJson`). The test of `addSourceInfo` in `stage.test.ts` has such a name; it failed before the change.

## Seen, not changed

- `bySignature` compares with every table of the project, also one that the same collect wrote a moment ago. The builder's report says so
  for S06d, which must hand over the keys already taken before it uses the argument with files of more than one table.
- A table that took another one's key is found again by its columns only, not by the name it has now: `december`, read into `november`, becomes
  a new table when its columns change afterwards. So the brief and design section 3 say ("a table's key is its name"); S06d should know it.
- `addSourceInfo` replaces a page, it does not remove pages: a second reading with fewer pages leaves the last ones of the first. `run_id`
  tells them apart; whoever reads the table (TIMPVW, TIMPC, TIMPCP, TIMPF) must go by it.

## Checked

- The lock of the project before anything of its staging is read, in all four functions; run and project belong together; a run that ended writes nothing.
- Numbers of tables, keys and the cut of names; emptying in several commits, with the sweep and `markStagingStale` in between; `deleteRows` moved unchanged.
- The page as one statement: over a limit nothing is written; `rows` and `bytes` with replaced rows; a page repeated; ids twice in one page.
- `endObject` with `detectColumns`: at most about 4 ms a column for 1,000 rows, so some 2 s for the 500 columns a file may have, in a worker's limit of 30 s.
- Audit entries, events and errors hold no cell. No file copied, no stub, no screen, nothing outside the step but what the report names.

## Commands, after the change

- `pnpm verify`: exit 0 in 1787 s, `Tests 65778 passed | 48 skipped (65826)`. The copy and the two lines of the step's report are of this run.
  An earlier run I stopped myself after 238 s, because I had started other checks beside it; nothing of it is used.
- `Added to verify: 9.6 s` is the time of `stage.test.ts` in that run, taken from the copy as `timps1-gate added` does; the command itself
  now prints 0.0 s, since it counts only files not yet committed.
- `pnpm test` of `stage.test.ts` and `collect-job.test.ts`: 51 passed. `timps1-gate` `cases 1`, `fences`, `verify TIMPS1S06c`: ok.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
