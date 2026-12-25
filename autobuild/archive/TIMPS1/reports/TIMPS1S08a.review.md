# Review of TIMPS1S08a · The rules propose a plan, in a job

Three problems found and repaired, each with a test. No frozen contract file changed, none of the paths closed to the builder, no file copied from elsewhere.

## Found and repaired

1. **SHOULD, high: the last call counted tables with a type as free** (`packages/server/src/intake/propose.ts`, `jobs/intake-propose.ts`). `proposePlan` still holds each header of such a table against its own type. 50 tables of 400 headers, half of them new survey questions, against one type of 500 similar questions took 14.3 s at a counted work of 0; 11 tables of the new slow case took 12.5 s, so its 50 would take near a minute (calculated). Nothing can stop that call. Now `typedWork` counts the headers a type does not name, and the job asks it with the tables in hand, before the rules begin.
2. **SHOULD, medium: the cost of a header could be counted too low.**
   - `headerWork` looked at 100 sampled names, so a small group of long, similar labels among thousands could be missed. My example: 13,562 counted, 45,742 with the new count. Names are now counted group by group; only groups of very many names are thinned out.
   - A label misspelt at its beginning costs over twice what was assumed: 500 such headers took 16.9 s at 93 % of the bound. Pairs of letters weigh 2.5 times as much now, and `CALL_WORK_MAX` went from 500 to 400 million. The dearest call measured at the bound comes to about 10 s.
   - The price: such wide projects are refused sooner, e.g. at some 60 instead of 180 headers without a type against 3,000 nearly equal questions, and at 8 instead of 13 open tables in the case with 50 types.
3. **SHOULD, medium: an empty plan could replace the earlier one.** The erasure of a person makes every staged table `stale` without asking for active runs. Between the list of tables and their reading, the job left such tables out and saved a plan without them as `done`. Now the slice ends with `again`, and the next one fails as `nothing_staged`; the earlier plan stays.

Also changed: the row in `docs/ARCHITECTURE.md`, two lines in `docs/DECISIONS.md`, the figures of TIMPS1-08a-1 in `autobuild/FINDINGS.md`, and in the builder's report the lines `Verify:` and `Added to verify:` and the part `Slices:`.

Two existing tests changed because the bound now counts more: `too wide` checks one unit too little and exactly enough, with the typed tables in it; the test of the rights gives its call room for the typed table. The slow test takes its number of open tables from both counts, and misspells the survey labels at the beginning.

## What I ran

- `pnpm verify`, whole, after the last change of code: exit 0 in 2729.9 s, 85,473 passed, 62 skipped. The copy is refreshed; `timps1-gate.mjs verify` and `report`: ok.
- `propose-job.test.ts` with `intake-tables.test.ts`, the restore, sweep and isolation tests and `packages/api-contract`: 15 files, 795 tests passed. `timps1-gate.mjs cases 1 3 16`: ok.
- `ERP_SLOW_TESTS=1` `propose.slow.test.ts`: 5 passed, longest slice 6.1 s.
- `--only typecheck`, `lint`, `check`: exit 0. `check` once more after the reports were edited, apart from this file and the line `Added to verify:`.
- `timps1-gate.mjs added` answers 0.0 s now, because the test files are committed. 13.9 s is the time of `propose-job.test.ts` in the copy.

## What I tried

- Took conditions out and put them back. Leaving stale tables out, not counting typed tables, and counting headers over 200 characters: one test failed each time.
- Not caught: with only one name looked at in each group of `headerWork`, all tests stayed green, since the labels in the test are one group. The old sampling does fail the new assertion.

## Only read

- The migration, the contract, `startPropose`, `savePlan` with `ends`, `moveRun`, `intake-run.ts` against the old `intake-collect.ts`, the sweep, the inputs of the isolation tests, and `proposePlan` with its headers. Nothing to change.
- By design: after a cancel that the job has not taken up yet, `intake.plan.propose` answers the run that is about to end as `cancelled`. The brief asks for the same run; a screen should wait for its end before it asks again.
