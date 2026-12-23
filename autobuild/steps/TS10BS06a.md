# TS10BS06a · one mapping from values to columns for every write of the record store

**When: early.** Needs nothing of tracks TS10A and TS10S, which are not in `main` yet: never read, copy or name a
file, table, trigger, function or type that exists only on their branches, nor the database target `moved`. Everything
below exists on this branch today.

## Do this first

The work of this step is written already. The builder of TS10BS06 finished it and stopped only because the first check
of that step counted four tests as failures that `main` itself skips; the check is corrected. You take the work over,
look at it and finish it:

1. `git apply --check autobuild/failed/TS10BS06.patch && git apply autobuild/failed/TS10BS06.patch`. It brings
   `packages/records/src/store/row-values.ts`, the changes of `write.ts`, `links.ts`, `numbering.ts` and
   `computed.ts`, and `packages/records/test/store/row-values.test.ts`. If it does not apply, say so in the report and
   build the step from this brief.
2. Read `autobuild/reports/TS10BS06.md` (what was built, the differences that were kept) and compare the work with
   this brief, point by point. Repair what is wrong; do not write it anew.
3. The line `- TS10BS06: ...` is in `docs/DECISIONS.md` already: leave it. Add this one after it, as one line:

    - TS10BS06a: the test check of a gate accepts the tests that `main` itself skips, each by file and full name (four in `packages/records`, three in `packages/jobs/test`; the list is `KNOWN_SKIPS` in `autobuild/steps/ts10b-tests.mjs`), because they need a variable or another storage and no builder may change them. The old check counted them as failures (TS10BS06), so the check was wrong, not the work. A new skip, a known test that is gone, a failure, a missing title and too few passed tests still fail.

4. Run everything under "Done when" yourself, also the full `pnpm verify`; the older report is no proof for you.

## Outcome

Five places of the record store each decide for themselves whether a value goes into a column, `extra`, `data` or
`data_long`: `write.ts`, `links.ts`, `numbering.ts` and two in `computed.ts`. Afterwards one module decides, and all
five call it. A type that lives in another table, and a field written twice for a while, then need a change in that
one module only. No statement, result or test changes.

## Gate note (CHAIN_C.md, difference 8)

The gate runs this step's own checks and `node tools/verify.mjs --only typecheck`, `lint` and `check`, not the full
`pnpm verify` (longer than its 1,000 s limit here); it asks for proof that you ran it. Last, when all else under "Done
when" passes, run `pnpm verify` once to its end (in the background, then wait; 15 to 30 minutes). Only when it exits
0, write a line of its own in the report, exactly:

    Verify: exit 0

A failing test is not `exit 0`: fix the cause when it is yours; run one you did not touch alone, and when it passes
alone, name it in the report and run `pnpm verify` again. Change nothing after the green run. `pg_ctlcluster 16 main
start` before any database command; leave no process of yours running. **A reviewer** who changed something runs this
step's tests and the three `--only` commands instead.

## Read

- `packages/records/src/store/write.ts` lines 60 to 135 (`splitValues`), 305 to 360 and 520 to 565 (its two uses)
- `packages/records/src/store/links.ts` lines 295 to 350 (`linkSets`, `writeRow`);
  `packages/records/src/store/numbering.ts` lines 255 to 285
- `packages/records/src/store/computed.ts` lines 560 to 630 (`computedSets`) and 755 to 845 (`updateComputed`)
- `packages/records/test/store/write-statements.test.ts`; `docs/contracts/records.md` §1.4, §1.5

## Owns

- `packages/records/src/store/row-values.ts` (new), `packages/records/test/store/row-values.test.ts` (new)
- `packages/records/src/store/{write,links,numbering,computed}.ts`: only the lines that map a value to its place
- `packages/records/test/store/write-statements.*`: the reviewer alone, for a case the recording lacks
- `docs/DECISIONS.md`: at its end the section `## Final build, track TS10B` (the first step that writes makes it),
  lines `- TS10BSnn: ...`; other tracks add sections there too, and both sides are kept when `main` is merged

## Do not change

- Files that tracks TS10A or TS10S also change
  (`packages/db/src/{contract,index,env,migrate,platform-api,queue,testing,tenant-tables}.ts`,
  `packages/jobs/src/{dead,drain,testing,worker}.ts`, `docs/contracts/**`, `vitest.config.ts`, `package.json`)
- `autobuild/**` but for your report; every existing test and the recording of TS10BS05 (the gate puts them back)
- `packages/records/src/store/get.ts`, `packages/records/src/sql/field-sql.ts`, `packages/records/src/testing.ts`
  (`insertRawRecord` writes rows as given, on purpose)

## Interfaces

**Existing code** is the whole step: `splitValues` of `write.ts` is the fullest version and becomes the module; the
others lose their copies of `CASTS`, `IDENT` and `columnOf`. No package search. `row-values.ts` exports exactly:

- `interface ColumnPart { column: string; cast: string; value: unknown }` (money gives two);
- `interface RowValues { columns: ColumnPart[]; json: Record<string, unknown>; jsonColumn: 'data' | 'extra'; long:
  Record<string, unknown>; cleared: string[] }`;
- `columnOfField(type: RecordTypeDef, field: FieldDef): string | null`: the one place that asks whether a value has a
  column;
- `rowValues(type, patch: ValuesPatch, split: boolean): RowValues`: what `splitValues` answers today;
- `columnSets(columns: ColumnPart[], params: unknown[]): string[]`: `<column> = $n::<cast>`, the parameters pushed in
  order;
- `elementSets(type, fields: FieldDef[]): { sets: string[]; valuesOf(patch): unknown[] }`: the same as `SET` items
  over the JSON element `e.x` of `updateComputed`.

A field id outside the type throws; a column name is checked against the identifier pattern; nothing of a value
becomes SQL text; no other file of the package decides by `field.column` where a value is written. Where two of the
five differ today (a cast, a null rule, the order of the parameters), the difference stays, as an argument with a
comment, and is listed in the report.

Titles starting as written: "the statements of every write path are the same as recorded" (it exists and stays); "a
field outside the type is refused"; "a column name outside the pattern is refused"; "money takes two columns and one
cast each"; "a cleared long text leaves both columns".

## Done when

- `pnpm test:contract packages/records packages/permissions/test/contract` and `pnpm test:legacy` pass, and no test
  file but the new one changed
- the line `- TS10BS06a: ...` is in `docs/DECISIONS.md`
- `grep -nE "field\.column|\.column [!=]==" packages/records/src/store/{write,links,numbering,computed}.ts` finds
  nothing
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0, and the report has the line `Verify:
  exit 0`

## Out of scope

- Placements, reading, writing twice (later steps).
- No screen, no new browser test, no change under `apps/` or `e2e/` (builder rule 16); no limit raised, no test or
  check made weaker or skipped.

## For the reviewer

Read the commit of TS10BS05 too: it had no review. Does the recording hold every write path with every field type, or
could a changed cast slip through? Then compare old and new code (`git show HEAD~1:<file>`): look for a difference
between the five copies that was silently unified.
