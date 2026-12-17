STATUS: DONE

TS9MS02: the match (`matchRollup`, rule 2's range alignment, advice order, `empty`) and the definition hash (`defHash`).

Files: `packages/records/src/rollup/match.ts` (new), `packages/records/src/rollup/sha256.ts` (new, a reduced copy of noble-hashes, MIT), `packages/records/src/rollup/index.ts` (exports), `packages/formula/src/eval/index.ts` (re-exports `addDays`, `dateToDays`, `daysToDate` and nothing else), `packages/records/package.json` (`@erp/workflow` `workspace:*`), `.dependency-cruiser.cjs` (`T('workflow')` for records, with the comment the brief asks for), `pnpm-lock.yaml`, `THIRD_PARTY.md` (one row), `docs/DECISIONS.md` (new TS9MS02 lines at the end), and the tests `packages/records/test/rollup/match.test.ts`, `match-generated.test.ts`, `def-hash.test.ts`.

What attempt 3 fixed: the gate looks for the `MATCH:` line in the test run's output. The test printed it with `console.log`, and the runner hides console output from passing tests in the shared-worker node project. (The `KM1:` line of TS9MS08's `generated.test.ts` is hidden the same way.) The summary now goes through `process.stdout.write`, as `packages/config/test/merge-laws.test.ts` does. The test's assertions did not change.

## Done when

- `pg_ctlcluster 16 main start` ran first. It printed "Cluster is already running."
- `pnpm verify` exits 0. I ran it in full, in the background, with output in `.tmp/ts9ms02-verify.log`:
  `Tests 32760 passed | 30 skipped (32790)`, `verify: ok in 874.9 s`, `EXIT 0`. That run's log also shows `MATCH: 1791 plans, 42984 pairs, 0 differences`.
- `pnpm test packages/records/test/rollup` passes: `Test Files 5 passed (5)`, `Tests 346 passed (346)`. The TS9MS01/08 files are unchanged: `git diff --stat` on `constraints.ts`, `constants.ts`, `constraints.test.ts`, `generated.test.ts` and `gen.ts` prints nothing.
- The gate's MATCH command (`pnpm test packages/records/test/rollup/match-generated.test.ts` plus the grep) exits 0 and prints:
  `MATCH: 1791 plans, 42984 pairs, 0 differences`
  `MATCH coverage: 362 empty, 340 day and 44 hour plans with buckets (166 with days), 1016 with dimension sets, 10819 pairs selected, 2624 pairs in years below 100, 1038 on 9999-12-31, 481 unstorable date values dropped; advice {"scope":2546,"filter":1542,"group":82,"measure":39}`
- The browser bundle command from TS9MS01's brief, `node -e "require('esbuild').buildSync({entryPoints:['packages/records/src/rollup/index.ts'],bundle:true,platform:'browser',format:'esm',write:false,logLevel:'error'})"`, exits 0.
- `node tools/checks/pins.mjs` exits 0 (`pins ok: 82 catalog entries, 26 manifests`). `node tools/checks/licences.mjs` exits 0 (`licences ok: 770 packages`). `pnpm check:imports` exits 0 (`imports ok: 2237 files, 10838 imports`).

## Deviations

- **SHA-256 source.** `defHash` does not use the catalog dependency `@noble/hashes`. It uses a reduced copy of noble-hashes 2.4.0 (MIT), `packages/records/src/rollup/sha256.ts`, with a `THIRD_PARTY.md` row and the copyright notice kept. The reason: `tools/checks/pins.mjs` refuses catalog entries outside its SPEC section 4 list, and that file is outside this step's Owns. `node:crypto` is not browser-safe. This is recorded in `docs/DECISIONS.md`. So `pnpm-workspace.yaml` is unchanged and `packages/records/package.json` has no `@noble/hashes`. A later step that may change pins.mjs can swap the copy for the package.
- **Further choices**, each with a DECISIONS line:
  - A definition with more than `TOTALS_MAX_DIMS` dims or more than `TOTALS_MAX_MEASURES` measures is refused.
  - A day-grain `gt 9999-12-31` gives `empty`, and an upper bound past 9999-12-31 is open.
  - A field that is both a dimension and the date field is handled one way for sets and another for ranges.
  - How rules 1 and 2 decide whether a failure is advice `scope` or `filter`.
  - The generated test drops raw date values of another class, which the store never writes.
- **Test output.** The generated test prints its summary through `process.stdout.write` instead of `console.log` (see the fix above).

## Skipped

None. This step has no live check.

## Searched and used (rules 14 and 15)

- Canonical JSON: `canonicalJson` of `@erp/workflow`, used.
- SHA-256: noble-hashes 2.4.0 (MIT), already in the lock file; copied and reduced, as described under Deviations.
- Dates: `addDays`, `dateToDays` and `daysToDate` of `@erp/formula/eval`, re-exported from `dates.ts`.
- Nothing from n8n or the SPEC section 4 projects. Nothing in this step is ported from Customer-Support.

## UI deferred (line for autobuild/UI_DEFERRED.md)

- TS9M, TS9MS02: no screen was built. An author's preview of a totals block will show the advice reason `matchRollup` returns (`none`, `preparing`, `behind`, `scope`, `filter`, `group`, `measure`). It is reached through the totals procedures of TS9B, which are not built yet.

## For the reviewer

A section-12 independent review is owed for design 5.2. It should examine:
- rule 2's range alignment, for every operator on both grains and at the year edges;
- that no plan is returned when any check fails;
- that invalid staff definitions are refused;
- the advice order and whether `scope` or `filter` is named;
- `empty`;
- that the generated test honestly compares each plan with `holds`.

A Fable look is also owed (`autobuild/CHAIN.md`, "Fable reviews wait for the owner").
