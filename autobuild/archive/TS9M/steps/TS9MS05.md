# TS9MS05 · The browser-safe import rules of the rollup module, and the seams

## Outcome

The rule that `packages/records/src/rollup/` stays browser-safe (design 4.2, Q32.10) is enforced
permanently inside `pnpm verify`, not only by review: two `pnpm check:imports` rules refuse a direct
import of server code or of a Node built-in from that folder, their self-test fixtures prove they
bite, and a test bundles the entry for the browser so an indirect import through another file fails
too. The whole track's pure code is run together once (records and server tests, the entry's
exports, the constants, the bundle).

## Read

- `autobuild/SPEC.md` (Q32.10); `docs/design/part-32.md` section 4.2 (first paragraph)
- `.dependency-cruiser.cjs` (whole file: `allowed`, `forbidden`, the `browser-server-subpath` rules,
  `subpaths`, `inFolder`, `options.tsPreCompilationDeps`)
- `tools/checks/imports.mjs`, `tools/checks/selftest.mjs`, one fixture such as
  `tools/checks/fixtures/imports/browser-server/` (its files and `expect.txt`)
- `packages/records/src/rollup/index.ts` and the `import` lines of every file in that folder
- `packages/formula/test/bundle.test.ts` (how a test there runs esbuild), `packages/records/package.json`

## Owns

- `.dependency-cruiser.cjs`: two new `forbidden` rules, `records-rollup-browser` (paths) and
  `records-rollup-browser-core` (`to: { dependencyTypes: ['core'] }`, Node built-ins)
- `tools/checks/fixtures/imports/rollup-browser-store/**` and `rollup-browser-core/**` (new)
- `packages/records/test/rollup/browser-bundle.test.ts` (new)
- `packages/records/src/rollup/index.ts` (exports only)
- `docs/DECISIONS.md`: new lines at its end

## Do not change

- Every other file under `packages/records/src/rollup/` (types, constants, constraints, match,
  plan), every test and helper under `packages/records/test/rollup/` of earlier steps,
  `packages/server/src/totals/**`, `packages/server/test/totals/**`: reviewed. A needed change there
  is reported as BLOCKED with the failing case and the change it needs, not made here.
- `tools/checks/imports.mjs`, `selftest.mjs`, `layout.mjs` (no change needed: `layout.mjs` checks the
  folder list only), `tools/checks/index.json`, `packages/*/test/contract/**`, `docs/contracts/**`.

## The rules

- `records-rollup-browser`: `from` `^packages/records/src/rollup/`; `to` `@erp/db` (any subpath),
  `packages/db/`, any other workspace package except `@erp/workflow` and `@erp/formula/eval`, and
  inside records `src/store/`, `src/sql/`, `src/formula/`, `src/testing.ts`, `src/index.ts`,
  `src/index-fill.ts`, `src/system.ts`. Allowed: `src/contract.ts` (its `@erp/db` import is
  type-only, as for `@erp/records/expr`), `src/expr/`, `src/model/`, the folder itself,
  `@erp/workflow`, `@erp/formula/eval`, `@noble/hashes`, `zod`.
- `records-rollup-browser-core`: the same `from`, any Node built-in (`dependencyTypes: ['core']`).
- Comments short, naming design part 32, 4.2. Each fixture is a minimal tree under
  `tools/checks/fixtures/imports/<case>/packages/records/src/rollup/` with one file (one imports
  `../store/get.ts`, the other `node:crypto`) and an `expect.txt` naming its rule; mirror the
  existing fixtures so `imports.mjs` (which also checks the folder list) fails for that rule.
- `browser-bundle.test.ts`: esbuild `buildSync` of `packages/records/src/rollup/index.ts`,
  `platform: 'browser'`, `bundle`, `metafile`, `write: false`; asserts no error and that no input
  of the metafile lies under `packages/db/`, `packages/records/src/store/`, `src/sql/` or
  `packages/server`. Keep it under 2 s.

## Existing code first (RULES.md rules 14 and 15)

No search: the rules extend the existing dependency-cruiser set, the fixtures follow the existing
ones, esbuild is already a root dev dependency.

## Done when

- `pg_ctlcluster 16 main start` ran first (verify and tests need the local database).
- `pnpm verify` exits 0.
- `pnpm check:imports` and `pnpm check:selftest` exit 0, and the self-test prints
  `imports/rollup-browser-store fails as expected` and `imports/rollup-browser-core fails as expected`.
- `pnpm test packages/records/test/rollup packages/server/test/totals` passes.
- `@erp/records/rollup-plan` exports every name of design 4.2 and 2.16 that TS9MS01, TS9MS08, TS9MS02 and TS9MS03 built,
  with the constants' values of 2.16 (the plan's checks import and compare them).
- The report has a line `Plan changes needed:` (kind `integrate`): the upcoming briefs (TS9MS06,
  TS9MS07) that no longer match the code, with the correction, or "none".

## Out of scope

New behaviour of the matcher, planner or extractors; TS9B's `rollup-importers` check; documents.
