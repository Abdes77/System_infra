# TIMPKS08 · Applying a plan to a row, and 5,000 generated rows

## Outcome

`applyPlan` turns one row into values for a record and a list of what could not be read, and never throws for
any text, also when the plan has issues. Generated rows prove it (first half of KIMP9). The server will call it
for every staged row, up to 250,000 a project. (Q40.7, Q40.10)

## Read

- docs/design/part-40.md 14.3: "Applying it"; autobuild/SPEC.md: Q40.7, Q40.10, KIMP9
- packages/intake/src/types.ts, src/transforms.ts, src/plan.ts (its exports), test/plan-samples.ts
- packages/tax/test/calc-generate.ts (`mulberry32`, the seeded pattern of this repository)
- autobuild/steps/TIMPKS07.md, T1, T2 and T6

## Owns

- packages/intake/src/apply.ts, src/index.ts (export `applyPlan`); test/apply.test.ts, test/generate.ts,
  test/generated-rows.test.ts; docs/DECISIONS.md (added lines)

## Do not change

- packages/intake/test/fixtures/**, test/score.ts, every earlier test and source file. A fault you find in
  `src/transforms.ts` is repaired there with a new case in your own test file and named in the report.

## Rules

- **A1 Source text.** `{ column }`: the cell, empty when the column is not among `columns` or the row is too short.
  `{ columns, join }`: the trimmed non-empty cells joined. `{ constant }`: the text itself. Blank gives no value and
  no issue. A repeated name in `columns` means its first.
- **A2 Values.** `values` is keyed by the field key, the new field's key or `ownerId`. It is an object without a prototype
  (`Object.create(null)`), so a field key `__proto__` is an ordinary key and pollutes nothing. If two fields write one
  key (an issue of the plan), the first value stays.
- **A3 Issues.** `to` is that key; `column` only for `{ column }`; `value` is the issue's text cut to 80 characters without
  splitting a surrogate pair. All fields are tried, so a row shows all its issues in the plan's order.
- **A4 `skip`** is true when a field with `onError: 'skip_row'` had an issue; the values are given all the same.
- **A5 `sourceId`**: the trimmed cell of that column, `null` when blank or missing.
- **A6 money with `{ column }`**: the currency cell goes to the transform (T6 of TIMPKS07); a cell `USD` beside `€100` is the
  issue `unknown_currency` of that field and gives no value.
- **A7 Total.** For every object that passes `planSchema`, whatever `planIssues` says of it (unknown columns, bad
  formats, zones or currencies), every list of columns and every row of texts and `null`s, it returns. It does
  not promise anything for an object `planSchema` refuses.
- **A8 Cost.** What can be prepared per object (positions of columns, maps, formats) is prepared once and kept in a
  `WeakMap` keyed by the object, and per `columns` array; the comment says both are read as fixed once passed. No
  input is changed and nothing of the input is shared with the answer.

## Interfaces

- `applyPlan(object: PlanObject, columns: readonly string[], row: readonly Cell[], options?: { defaultCountry?: string;
  defaultCurrency?: string }): AppliedRow`, as design 14.3.
- `test/generate.ts` (pure, seeded, no clock; exports its generator and text pools too, TIMPKS09B builds tables from them):
  `isAppliedRow(x): boolean` (exact shapes: every value one of `IntakeValue`, amounts safe integers with an ISO code,
  dates `YYYY-MM-DD`, issue values at most 80 long, known codes) and
  `runGeneratedRows(count, seed): { rows: number; texts: number; read: number; exceptions: string[]; badShapes: string[] }`
  (`texts`: non-blank source texts tried, `read`: those that gave a value and no issue).
  Plans come from `goodPlan()` with random transforms, columns, broken formats, zones and currencies (each passes
  `planSchema`); texts from readable values of every kind, damaged ones and a hostile pool: lone surrogates,
  `__proto__`, `constructor`, NUL, 100,000 spaces, 100,000 digits, long runs of `@`, `.`, `,`, `(`, right-to-left marks,
  every kind of white space, other digits (`٣`), emoji, a formula. `read × 3 >= texts` in every run
  (assert that, so the run is not empty of meaning; the gate runs 1,000 rows with a seed of its own).
- `test/generated-rows.test.ts`: 5,000 rows in 10 tests of 500 (each far under the default time limit), each asserting
  no exception and no bad shape, titles `rows: seed <n> …`; prints `KIMP9 rows …`.

**Decisions to write:** one line each for A1's join, A2's first value, A7's promise, A8's cache.

## Working on this machine

- `pg_ctlcluster 16 main start` first (the test runner needs the database although this package does not).
- **Order of proof.** First this step's own checks, repaired until they pass. Print them (do not open the long
  autobuild/plan.json, never edit it); those that read your report come after the report:
  `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIMPKS08').checks)console.log(c.cmd||c)"`
  Then the full verify, last and once. After its `exit 0` repeat nothing it contains.
- **Full verify.** `pnpm verify` takes 20 to 25 minutes here and the gate does not run it for this step. In the
  background: `mkdir -p .tmp && nohup sh -c 'pnpm verify; echo "exit $?"' > .tmp/timpk-verify.log 2>&1 &` and wait with
  calls under ten minutes, repeated until the last line is there:
  `timeout 540 sh -c 'until tail -n 1 .tmp/timpk-verify.log | grep -q "^exit "; do sleep 10; done'`. Change nothing
  meanwhile. Only when that line is `exit 0`, write `Verify: exit 0` on a line of its own in your report, and
  `Verify time: <seconds> s`. A failing test of this package: repair the code. A failing test elsewhere: run its file alone; if it passes, start the full verify
  again and name it under `Verify notes:`; if it fails alone, report `STATUS: BLOCKED`. Never a skip, a retry, a raised
  limit or timeout, a loosened test.
- Under `autobuild/` write only `autobuild/reports/TIMPKS08.md`; other files there belong to other tracks.
- Test titles named here are the text of the `it`, not of its `describe`; the counts are minimums.
- Decisions go at the very end of `docs/DECISIONS.md` under `## Final build, track TIMPK`, one line each, starting
  `- TIMPKS08:`. A choice you make that no brief settles gets such a line too.
- Reviewer: do **not** run the full `pnpm verify`, whatever your general instructions say; after a change run this step's
  checks. TIMPKS10 and TIMPKS11 run the full verify on what you leave.

## Done when

- `pnpm verify` exits 0 (run by you as above; the report has `Verify: exit 0`)
- `apply.test.ts` passes: at least 30 tests with titles starting `A1:` … `A8:`, each rule at least twice,
  A7 at least 6 times (one per kind of issue a plan can have); `good: …` once for each of the three objects of
  `goodPlan()`: a full row gives the exact expected `AppliedRow`, written out by hand (`toEqual` on the whole)
- `generated-rows.test.ts` passes: 5,000 rows, 0 exceptions, 0 bad shapes; the same seed gives the same rows
- the report has `KIMP9 rows:` and `Time:` (100,000 rows of `goodPlan()` with a throwaway script; aim under 30 s)

## Out of scope

- The proposal and the generated tables (TIMPKS09, 09B); staging, resolving references and options (TIMPS).
