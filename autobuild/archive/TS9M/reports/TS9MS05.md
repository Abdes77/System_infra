STATUS: DONE

Step TS9MS05: browser-safe import rules of `packages/records/src/rollup/`, their self-test fixtures, a browser bundle test, and the seams run together.

## Done when

- `pg_ctlcluster 16 main start` ran first: "Cluster is already running."
- `pnpm verify` exits 0: ran in the background (about 13 minutes), log ends with
  `Test Files 896 passed | 17 skipped (913)`, `Tests 32847 passed | 30 skipped`, `verify: ok in 801.5 s`, exit 0.
- `pnpm check:imports`: `imports ok: 2243 files, 10859 imports`.
  `pnpm check:selftest`: `selftest: imports/rollup-browser-core fails as expected`,
  `selftest: imports/rollup-browser-store fails as expected`, `selftest ok: 159 fixtures of 28 checks`.
  Direct runs: store fixture -> `packages/records/src/rollup/index.ts -> packages/records/src/store/get.ts: records-rollup-browser`;
  core fixture -> `packages/records/src/rollup/index.ts -> crypto: records-rollup-browser-core`.
  I also ran a scratch fixture (deleted afterwards). It confirmed that `@erp/db`, `@erp/formula` (root), `@erp/server` and `../system.ts` are refused, and that `@erp/formula/eval`, `@erp/workflow` and `../contract.ts` pass.
- `pnpm test packages/records/test/rollup packages/server/test/totals`: `Test Files 8 passed (8)`, `Tests 433 passed (433)`. These include the new `packages/records/test/rollup/browser-bundle.test.ts`, which uses esbuild `buildSync` with platform browser and finishes in well under 2 s. It checks that the build gives no errors and that no metafile input lies under `packages/db/`, `records/src/store/`, `records/src/sql/` or `packages/server`.
- `@erp/records/rollup-plan` exports every name of design 4.2 and 2.16. The same test checks that each 4.2 function is exported (`toConstraints`, `intersect`, `holds`, `matchRollup`, `defHash`, `scopeFieldsOf`, `planRollups`, plus `constrainedFields` and `fieldTypeIn`). It also checks that all 12 constants of 2.16 have their design values. `index.ts` already exported all of these, so it is unchanged.
- `Plan changes needed:` is below.

## Changes
- `.dependency-cruiser.cjs`: two new rules, `records-rollup-browser` (paths, with `pathNot` for `@erp/workflow` and `@erp/formula/eval`) and `records-rollup-browser-core` (`dependencyTypes: ['core']`).
- `tools/checks/fixtures/imports/rollup-browser-store/**` and `tools/checks/fixtures/imports/rollup-browser-core/**`: the two fixtures, each with an `expect.txt` naming its rule.
- `packages/records/test/rollup/browser-bundle.test.ts`.
- `docs/DECISIONS.md`: one line at the end.

Deviations:
- The `rollup-browser-store` fixture has two files, not one. It also holds the import target `packages/records/src/store/get.ts`. dependency-cruiser leaves an unresolved relative import as written (`../store/get.ts`), so no path rule can match it. Recorded in `docs/DECISIONS.md`.
- The path rule also refuses bare `@erp/records`, `@erp/records/testing`, `/system` and `/formula`, which are the same files when named by package. I added these so the rule cannot be bypassed.

Skipped: none.

Rule 14 search: none was done. The brief says no search is needed: the rules extend the existing dependency-cruiser set, and esbuild is already a root dev dependency.

UI deferred: none.

Plan changes needed: none. The TS9MS06 and TS9MS07 briefs already name `records-rollup-browser`, `records-rollup-browser-core` and `browser-bundle.test.ts` as built.
