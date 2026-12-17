# TS9MS07 · Documents: the matcher in the architecture, the track in the build report

## Outcome

A reader of `docs/ARCHITECTURE.md` learns, in one short section, what the totals matcher reduces,
why its answer equals the live one, and that nothing calls it before track TS9B; the build report
records what track TS9M delivered and with which readings. Only lines are added: what other tracks
wrote stays as it is (`autobuild/CHAIN.md`, rule 4).

## Read

- `autobuild/SPEC.md` (Q32.17 and the requirements list)
- `docs/design/part-32.md` sections 2.4, 2.5, 2.7, 2.17, 4.2
- `packages/records/src/rollup/index.ts` and the doc comments of `constraints.ts`, `match.ts`,
  `plan.ts`; `packages/server/src/totals/shapes.ts` (the exported names only)
- `.dependency-cruiser.cjs` (the rules `records-rollup-browser`, `records-rollup-browser-core` and
  records' allowed list)
- `docs/ARCHITECTURE.md` section 2 (the dependency table) and section 6 ("Records and
  expressions", the headings only)
- `docs/BUILD_REPORT.md` section "Final build, track TVSP" (the shape of a track section)
- `docs/DECISIONS.md` section "Final build, track TS9M"
- `autobuild/reports/TS9MS01.md` to `TS9MS09.md` and the `.review.md` files present
- `autobuild/FABLE_OWED.md` (the rows whose step starts with `TS9MS`, written by the track session)

## Owns

- `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`: added lines only
- `autobuild/reports/TS9MS07.md`

## Do not change

Code, tests, checks, tools and configuration (`packages/`, `apps/`, `tools/`, `templates/`, `e2e/`,
`package.json`, `pnpm-lock.yaml`), `docs/KPI_LOG.md` (TS9MS09 wrote its rows), `autobuild/kpi.json`, `autobuild/FABLE_OWED.md`,
`docs/acceptance/`, `docs/HUMAN_TODO.md`.

## What to write

- `docs/ARCHITECTURE.md`, a new section `## Stored totals: the matcher (track TS9M)` placed after
  the last section, with the sentence "Used from track TS9B on: nothing calls it before." Contents,
  each a few lines, every name taken from the code: the entry `@erp/records/rollup-plan` and why it
  is browser-safe (the rules `records-rollup-browser` and `records-rollup-browser-core`, and
  `packages/records/test/rollup/browser-bundle.test.ts`); the reducible nodes (design 2.4 table) and
  that everything else, money fields and null-valued variables are not reducible; why a stored
  answer is exact (each accepted node means "the stored value is in this set or range", the same
  `fieldSql` builds stored and live values; tested by KM1 against `evaluate`; TS9B compares with
  the live answer); the five rules of `matchRollup` on the intersection of read and filter, bucket
  alignment (dates through `@erp/formula/eval`), buckets never including records without a date,
  `empty`, and the advice order; `defHash` (canonical JSON of `@erp/workflow`, SHA-256 of
  `@noble/hashes`); `scopeFieldsOf` and
  `planRollups` only choose what is stored (they cannot widen a scope; role rules arrive expanded
  with placeholder attributes); `defineTotalsShapes` /
  `totalsShapesOf` in `packages/server/src/totals/shapes.ts`.
- `docs/ARCHITECTURE.md` section 2: added lines under the dependency table: `records` may import
  `workflow` (canonical JSON for `defHash`, track TS9M), so `packages/workflow` must stay free of
  workspace imports; `src/rollup/` of records imports no server code and no Node built-in
  (`records-rollup-browser`, `records-rollup-browser-core`).
- `docs/BUILD_REPORT.md`, a new section `## Final build, track TS9M` at the end: one paragraph on
  what the track delivered; a table `Requirement | Result | Evidence` with one row each for Q32.10 to
  Q32.17; the KPI readings of TS9MS09 (KM1, K1, K2, K5 to K7); what is not verified; "Owed
  reviews": every row of `autobuild/FABLE_OWED.md` whose step starts with `TS9MS`, copied with its
  step and what Fable is to do (if there is none yet, write that the track session lists them at
  closing for TS9MS01, TS9MS08 and TS9MS02).

## The report

Besides the usual items, it has the line `UI_DEFERRED: none` (this track has no screen; the
author's note is TS9B's). The track session writes `autobuild/FABLE_OWED.md` itself.

## Done when

- `pnpm verify` exits 0.
- `git diff` of `docs/` against the commit before this step shows added lines only.
- `docs/ARCHITECTURE.md` has the heading `## Stored totals: the matcher (track TS9M)`, the words
  "Used from track TS9B on", and the names `toConstraints`, `matchRollup`, `defHash`,
  `planRollups`, `scopeFieldsOf`, `totalsShapesOf`, `records-rollup-browser`, and section 2 the
  words "workspace imports".
- `docs/BUILD_REPORT.md` has `## Final build, track TS9M` with a row for each of Q32.10 to Q32.17 and
  the word `KM1`, and names every `TS9MS` step of `autobuild/FABLE_OWED.md`.
- The report has the `UI_DEFERRED:` line.

## Out of scope

New readings (TS9MS09), `docs/HUMAN_TODO.md` (nothing for the owner: no account, key or
production step), `docs/RUNBOOK.md` (nothing runs yet), any code.
