STATUS: DONE

TADGS02, attempt 2. `packages/ads-wire-google` (`@erp/ads-wire-google`) exists with the contract copy, a type-only
`src/index.ts`, the two tests, and its entries in `tools/checks/layout.mjs`, `.dependency-cruiser.cjs` and
`pnpm-lock.yaml`.

Verify: exit 0 in 1069 s

## Done when

- `cmp autobuild/specs/part-41/wire.ts.txt packages/ads-wire-google/src/wire.ts`: silent.
- `pnpm test packages/ads-wire-google`: `Test Files 2 passed (2)`, `Tests 91 passed (91)`.
- `node tools/checks/layout.mjs`: `layout ok: 4 apps, 34 packages`.
- `pnpm check:imports`: `imports ok: 3340 files, 16283 imports`.
- `pnpm install --frozen-lockfile`: `Lockfile is up to date ... Already up to date`. The diff of `pnpm-lock.yaml` is
  16 added lines, the importer entry `packages/ads-wire-google` only.
- `pnpm verify`: `verify: ok in 1068.2 s`, `Test Files 1384 passed | 26 skipped (1410)`,
  `Tests 50529 passed | 46 skipped (50575)`; log in `.tmp/TADGS02.log`.
- Also run: `node tools/verify.mjs --only typecheck` ok; `pnpm exec biome check --write packages/ads-wire-google`
  changed nothing.

## Verify runs in this attempt

1. First run: exit 1 in 1104 s. One test failed, outside this package:
   `packages/server/test/connectors/call.test.ts` > "callConnector: no transaction open during the gate call" >
   "takes an exclusive lock on the connection and call tables while the server answers",
   `expected '40P01' to be 'free'` (a PostgreSQL deadlock). Run alone right after: 22 of 22 passed.
2. Second run, same tree: exit 0 in 1069 s.

That test is flaky under the full suite. It is not this step's to change.
`packages/server/test/limits/import-start.test.ts` was run alone before the first run: 9 of 9 passed.

## About attempt 1's failure

This attempt edited nothing under the protected paths; `git status` shows none of them changed. The guard keeps one
hash over all protected paths and names every path when it differs, so the long list does not mean they were all
edited. The likely cause is the merge commit `a0bb3ced` (00:36:32, it changes files under `packages/server/test`),
which landed on the branch while attempt 1 ran. This is read from the reflog and `autobuild/ab.mjs`, not proven.
The orchestrator should avoid merging into the branch while a step is running.

## What changed in this attempt

Attempt 1's work was kept. `test/imports.test.ts` got two more refusals, each with cases: `format(undefined)`,
`format(void 0)` and `formatToParts(...[])` (they format the present moment), and `AbortSignal` (its `timeout` is a
timer).

## Existing code (rule 14)

Used the two catalog dependencies the brief names (`@noble/hashes` for SHA-256 in `wire-copy.test.ts`;
`libphonenumber-js` is declared for later steps), the package pattern of `packages/stock`, and `parseAst` from the
installed `vitest/node` to read the sources. No Google SDK was opened, nothing copied, no dependency added beyond the
brief's.

Deviations:
- `imports.test.ts` parses the sources instead of matching patterns as `packages/stock` does, and refuses more than the
  brief lists (`docs/DECISIONS.md`, the two TADGS02 lines; plus `AbortSignal` above).

Skipped: none.
