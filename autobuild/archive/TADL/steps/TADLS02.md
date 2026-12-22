# TADLS02 · Package, contract, constants

## Outcome

The package `@erp/ads-wire-linkedin` exists, holds the shared contract byte for byte, exports its
constants, and is proven to import nothing but `@noble/hashes`. No operation is built yet, and nothing
pretends to be.

## Read

- autobuild/steps/TADL-contract.md (sections 1 to 3)
- autobuild/SPEC.md lines 60 to 135 (Q41.1001 to Q41.1006)
- packages/stock/package.json and tsconfig.json (copy the shape); packages/country-packs/test/imports.test.ts
  (copy and adapt); tools/checks/layout.mjs; .dependency-cruiser.cjs lines 1 to 85
- the last interfaces of autobuild/specs/part-41/wire.ts.txt (lines 306 to 470)

## Owns

- packages/ads-wire-linkedin: `package.json`, `tsconfig.json`, `src/wire.ts`, `src/constants.ts`,
  `src/notes.ts`, `src/adapter.ts`, `src/index.ts`, `test/imports.test.ts`, `test/contract-copy.test.ts`,
  `test/surface.test.ts`, `test/operations.ts`
- tools/checks/layout.mjs: the line `'ads-wire-linkedin',` at the end of `expected.packages`
- .dependency-cruiser.cjs: `'packages/ads-wire-linkedin',` in `folders` (before `'packages/ai-evals'`) and
  `'packages/ads-wire-linkedin': [],` in `allowed` (beside `'packages/stock': []`). Exactly these two lines
- pnpm-lock.yaml through `pnpm install`

## Do not change

- Every other line of the shared files; `pnpm-workspace.yaml` (`@noble/hashes`, `typescript` and `vitest`
  are in its catalog); `vitest.config.ts` (the package's tests land in the `browser` project on their own;
  with `// @vitest-environment node` as first line they run in Node); `tools/checks/no-crm-code.mjs`.
  Do not make a folder `test/contract`: the frozen-contract guard would freeze it.

## Interfaces

- `src/wire.ts`: `cp autobuild/specs/part-41/wire.ts.txt packages/ads-wire-linkedin/src/wire.ts`. SHA-256
  `c8a2010cc9f43ae96cf7d0761c33f1a683dbcd4ac89e49c36532fb1b07d764b3`. The `awk` line of Q41.1003 with
  Biome 2.6.10 gives the same file. `pnpm exec biome check` must want no change. If the sum differs, stop:
  `STATUS: BLOCKED`.
- `package.json`: `version` `0.0.0`, `private`, `"type": "module"`, `"sideEffects": false`, `exports`
  `{ ".": "./src/index.ts" }`, script `typecheck` `tsc --noEmit`, `dependencies` only `@noble/hashes`
  `catalog:`, `devDependencies` `typescript` and `vitest` `catalog:`.
- `src/constants.ts`: `linkedin`; `202611`; `2027-11-16`; hosts `api.linkedin.com`, `www.linkedin.com`;
  `uploadUrl`; `maxResults` 250 (TADLS12 replaces it with the measured number). `src/notes.ts`: `WIRE_NOTES`, typed as in Q41.1004, empty for now.
- `src/adapter.ts`: as section 3 of the contract file shows, with the type `Unfinished`.
- `src/index.ts`: `export type * from './wire.ts'`, `export { wire }`, `export { WIRE_NOTES }`. No other
  export, now or later.
- `test/contract-copy.test.ts` holds the sum over the bytes of `src/wire.ts` (`node:crypto` in the test). It
  does not read `autobuild/`.
- `test/operations.ts` exports the 23 names of Q41.1005, the 5 manager names, the 13 names the spec excludes, and the
  `effect` of each of the 28 (contract, section 3). It is the one list by hand; later tests import it.
- `test/surface.test.ts`: the exported values are exactly `wire` and `WIRE_NOTES`; the constants; every key
  of `wire.operations` is one of the 23 names and every key of `wire.manager` one of the 5; none of the 13
  excluded names is present; every operation that exists has the `effect` of `test/operations.ts`. (TADLS14 turns "one of" into "exactly".)
- `test/imports.test.ts`, over every file in `src`: allowed are relative paths that stay in `src`, a `.json`
  file under `src/vendor/` with `with { type: 'json' }`, and `@noble/hashes/<file>.js`. Refused: any other
  package, `@erp/*`, `node:*`, dynamic `import()`, `require`. Also refused in the code without its comments:
  `fetch(`, `XMLHttpRequest`, `WebSocket`, `Date.now`, `new Date()` and `Date()` without an argument,
  `performance.now`, `Math.random`, `crypto`, `process`, `globalThis`. Each rule has a small case that breaks it, so the
  test is known to bite.

## Done when

- `node autobuild/steps/tadl-checks.mjs contract`, `package` and `scope` pass
- `node autobuild/steps/tadl-checks.mjs tests imports.test.ts contract-copy.test.ts surface.test.ts` passes
- `pnpm install --frozen-lockfile` passes; `node tools/checks/no-crm-code.mjs` passes
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0
- **builder only**, last: `node autobuild/steps/tadl-checks.mjs save TADLS02` (the full `pnpm verify`) ends with exit 0
  and your report has its line `Verify: exit 0 in <s> s` (contract, section 1). A reviewer does not run it, also after
  a change: it runs the step's own checks and the three `--only` phases, and names what it changed under
  `Changed after the full run:`

## Out of scope

- Any operation or helper (TADLS04 on); fixtures (TADLS03); documents (TADLS15).
