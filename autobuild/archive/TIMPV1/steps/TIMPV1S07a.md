# TIMPV1S07a · Large and long: 25,000 rows and 100 random stops

## Gate note

The gate runs the slow and the ordinary test, reads the figures and runs `node tools/verify.mjs --only
typecheck`, `--only lint` and `--only check`. The report has a line that begins with `Runner changes:`.

- `Runner changes: none`: no file under packages/server/src changed (the gate looks). No full verify.
- Anything else: one full `pnpm verify`, last, in the background, then
  `cp .tmp/verify/vitest.json .tmp/timpv1-verify-TIMPV1S07a.json` and the line `Verify: exit 0 in <s> s` at the
  start of a line of the report. If the **only** failing file is
  `packages/server/test/limits/import-start.test.ts` (not this track's; never touch it), write exactly
  `Verify: exit <code> in <s> s, only packages/server/test/limits/import-start.test.ts failed`. If other files
  outside this track fail, run them alone; if they pass, run the full verify once more and name both runs.

This step has no review of its own. S08 reads your measurements and every runner change (its row A13), so
say plainly how each number was measured.

## Outcome

Numbers show that a read of ordinary size stays right, quick and small when it is interrupted often.

The spec (`autobuild/SPEC.md`) and design section 4 are extended by the lines V1 to V11 of
`docs/design/part-40-sources-review.md`, section 1. Where they differ, the V line wins. Your report has
a table with one row per V line this step carries: `| V1 | where it is, and the test that proves it |`.

This step carries no V line of its own; it measures V4 (time).

## Read

- autobuild/SPEC.md Q40.202, Q40.205 and the row of this step; docs/design/part-40-sources.md section 4
- packages/server/src/intake/sources/run.ts; packages/server/test/intake/sources/kit.ts, fakes/sample.ts
- packages/server/test/limits/import-job.slow.test.ts (the pattern of a slow test); docs/HOWTO.md "Write a
  test that runs beside the whole suite" and "Keep pnpm verify under its limit"

## Owns

- packages/server/test/intake/sources/long.slow.test.ts, long.test.ts, and a shared helper `long.ts`
- repairs in run.ts, pipedrive.ts and answer.ts, each with a test, under `Runner changes:` (or "none")
- kit.ts and the fakes, for additions only; docs/DECISIONS.md: `- TIMPV1S07a:` lines

## Do not change

`cases.ts`, `breakers.ts`, `kit.test.ts`, `define.ts`, `table.ts`, S02's tests, the connector (protected).

## Interfaces

- `long.slow.test.ts` is collected only with `ERP_SLOW_TESTS=1`, because the full suite is near its time
  limit. The gate runs it here and in S09. `long.test.ts` does the same with about 1,000 rows and 10 stops
  inside the ordinary suite, in a few seconds.
- The fake makes its 25,000 rows by number as they are asked for, about 1 KB each, and holds no list of
  them. Pages are small enough that 100 stops fall in different places (250 pages or more).
- Stops: 100, places from a seeded generator (the seed is in the test and in every failure message), of
  all kinds: `onPage` throws before saving, the process "dies" after saving (the state is taken back from
  the store), and the budget ends the slice. After each stop the read goes on from the saved JSON state.
- Saving is modelled as staging will do it: rows by id and the state together, or neither. `repeated` comes
  from an append log of (page, id) for each commit: ids committed more than once. `missing` are those never
  committed.
- Time is measured two ways: real milliseconds of each slice, and slices under an injected clock whose calls
  take up to their whole timeout. In both, no slice is over 18,000 ms, and no page ends after 15,000 (V4).
- Memory: growth over the start of `heapUsed + external + arrayBuffers`, sampled at every page after the
  first ten, largest value. The saved ids of the test itself are kept small and counted in.
- Figures go to `.tmp/intake-sources/long.json`: `rows`, `missing`, `repeated`, `pages`, `stops`, `slices`,
  `longestSliceMs`, `memoryGrowthBytes`, measured by the slow test only.

## Done when

- `ERP_SLOW_TESTS=1 pnpm exec vitest run packages/server/test/intake/sources/long.slow.test.ts` passes, with
  titles holding "25,000 rows", "100 random stops", "no slice over 18 s" and "memory"
- the figures: at least 25,000 rows, 0 missing, 0 repeated, 100 stops, slice at most 18,000 ms, memory growth
  under 268,435,456 bytes; quoted in the report by name
- `pnpm test packages/server/test/intake/sources` passes, `long.test.ts` ("random stops") within it
- a missed number is repaired in the code, never in the target; the report has `Runner changes:`
- the decisions lines are written
- the three `--only` phases exit 0; a full `pnpm verify` when the gate note asks for it

## Out of scope

Raising any limit; a slow suite in tools/accept/suites.json (a shared file); database staging (TIMPS).
