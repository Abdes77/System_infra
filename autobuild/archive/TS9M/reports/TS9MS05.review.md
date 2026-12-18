# Review of TS9MS05

## Problems found

1. **Minor (test robustness): the browser bundle test depended on the working directory.**
   `packages/records/test/rollup/browser-bundle.test.ts` called esbuild `buildSync` without
   `absWorkingDir`. esbuild writes metafile input paths relative to `process.cwd()`. If the test
   ran from any directory other than the repository root (for example from `packages/records`),
   a reached `@erp/db` file would show up as `../db/src/...`. The forbidden-path regexes
   (`(^|/)packages/db/`, ...) would then miss it, and the check would pass without testing
   anything.
   **Change:** the test now passes `absWorkingDir` set to the repository root, taken from
   `import.meta.url`. The input paths no longer depend on where the test runs. This only
   strengthens the test; nothing in it was loosened.

## Checked, no change needed

- **`records-rollup-browser` in `.dependency-cruiser.cjs`.**
  - `from` matches the rollup folder.
  - `to` matches every workspace folder other than records, in both its `@erp/x` form and its
    `packages/x/` form. It also matches the records files the brief lists:
    `src/store|sql|formula/`, `src/testing|index|index-fill|system.ts`, plus their `@erp/records`
    package names. That addition prevents a bypass.
  - `pathNot` lets through only `@erp/workflow` and `@erp/formula/eval`.
  - `src/contract.ts`, `src/expr/`, `src/model/`, `@noble/hashes` and `zod` stay allowed.
  - Today's rollup imports pass: `pnpm check:imports` reports
    `imports ok: 2243 files, 10859 imports`.
- **`records-rollup-browser-core`** uses `dependencyTypes: ['core']`, as the brief requires.
- **Fixtures.** Both follow the existing fixture layout. The store fixture's extra target file
  is needed so the import resolves (dependency-cruiser leaves an unresolved relative path as
  written). It is recorded in DECISIONS.
  - The self-test prints `imports/rollup-browser-store fails as expected` and
    `imports/rollup-browser-core fails as expected`, then `selftest ok: 159 fixtures of 28 checks`.
- **Does the bundle test bite?** I ran a scratch esbuild script (in the scratchpad, outside the
  repo) with the same options on an entry next to the rollup folder:
  - importing `../index.ts`, the records root that reaches the store and `@erp/db`, fails with
    `Could not resolve "stream"`;
  - importing `node:crypto` fails;
  - the real entry bundles 155 inputs, none of them under db, server, store or sql.

  So an indirect server import makes the test fail.
- **Exports test.** It checks the 4.2 function names and all 12 constants of 2.16 against their
  design values. `index.ts` is unchanged.
- **Frozen files and scope.** No file under "Do not change" was touched, and no frozen contract
  file (`packages/*/test/contract/**`, `docs/contracts/**`) changed. Nothing was copied, so
  `THIRD_PARTY.md` needs no row.
- **DECISIONS.** One line was appended at the end.
- **Plan changes.** "none" is accurate: TS9MS07 already names the two rules and the bundle test.

## Commands run after the fix

- `pg_ctlcluster 16 main start`: "Cluster is already running."
- `pnpm test packages/records/test/rollup packages/server/test/totals`: `Test Files 8 passed (8)`,
  `Tests 433 passed (433)`.
- `pnpm check:imports`: ok.
- `pnpm check:selftest`: ok, and both rollup fixtures fail as expected.
- `pnpm verify`: `Tests 32847 passed | 30 skipped`, `verify: ok in 883.9 s`, exit 0.
