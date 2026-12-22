# TADFS02 · Package and contract

## Outcome

The package exists, stands alone, and holds the contract file and the constants. Nothing imports it.

## Read

- autobuild/steps/TADF-common.md (all of it)
- `node autobuild/steps/tadf-checks.mjs show 702 703 704`
- packages/stock/package.json, tsconfig.json, test/imports.test.ts (the shape to copy)
- tools/checks/layout.mjs lines 1 to 50; .dependency-cruiser.cjs lines 1 to 80

## Owns

- packages/ads-wire-meta/** (new): `package.json`, `tsconfig.json`, `src/{wire,constants,registry,index}.ts`, `test/{imports,wire,constants}.test.ts`
- tools/checks/layout.mjs: one added line `'ads-wire-meta',` in `expected.packages`
- `.dependency-cruiser.cjs`: `'packages/ads-wire-meta',` in `folders` (before `'packages/ai-evals'`) and `'packages/ads-wire-meta': [],` in `allowed`, without a comment
- pnpm-lock.yaml (by `pnpm install`); docs/DECISIONS.md (at its end)

## Do not change

- any other line of the two shared lists; `autobuild/steps/tadf-checks.mjs`; `tools/checks/no-crm-code.mjs`; `pnpm-workspace.yaml`; every other package

## Interfaces

- `package.json` as `@erp/stock`, plus `"dependencies": { "@noble/hashes": "catalog:" }`.
- `src/wire.ts`: `cp autobuild/specs/part-41/wire.ts.txt packages/ads-wire-meta/src/wire.ts`; nothing else.
- `src/constants.ts`: `PLATFORM` 'meta', `API_VERSION` 'v27.0', `API_VERSION_SUNSET` null, `HOSTS`
  ['graph.facebook.com'], `MEDIA_BY` 'bytes', `MAX_RESULTS` 250 (common file, 2.1, with the reason beside it).
- `src/registry.ts` as the common file's 2.14, both objects empty. `src/index.ts`: `export type * from
  './wire.ts';` for now; no half-built `wire`.
- `docs/DECISIONS.md`: under the heading `## Final build, track TADF` (it is there already) one short line `- TADFS02: ...` for each of
  the 21 points of the common file's section 2, with its reason.

## Rules

Rule 14 needs no search here: the package is a copy of the shape of `packages/stock`.

## Tags

- `wire-hash:` the SHA-256 of `src/wire.ts`, computed from the file, is `c8a2010cc9f43ae96cf7d0761c33f1a683dbcd4ac89e49c36532fb1b07d764b3` (the value stands in the test; nothing under `autobuild/` is read)
- `imports:` `src` imports only relative paths that stay in `src` and `@noble/hashes/*`; in-memory cases break each rule
- `no-clock:` no file of `src` holds `fetch(`, `XMLHttpRequest`, `Date.now`, `new Date()` without argument or `Math.random`; an in-memory case breaks each

## Done when

- `node autobuild/steps/tadf-checks.mjs package` and `node autobuild/steps/tadf-checks.mjs cases s02` pass
- `pnpm install --frozen-lockfile` exits 0
- the report has the lines `Verify: exit 0`, `Rule 14:` and `Copied files:`

## Out of scope

- Fixtures and tables (TADFS03a on); `packages/server` in the dependency rules (track TADF2).
