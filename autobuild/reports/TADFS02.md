STATUS: DONE

# TADFS02: Package and contract

`packages/ads-wire-meta` (`@erp/ads-wire-meta`) exists with the contract file, the constants, the empty
registry and its tests. Nothing imports it.

## Done when

- `node autobuild/steps/tadf-checks.mjs package` -> `tadf-checks package : ok`
- `node autobuild/steps/tadf-checks.mjs cases s02` -> `tadf-checks cases s02: ok`
- `pnpm install --frozen-lockfile` -> `Done in 1.7s using pnpm v10.28.0`, exit 0
- The report lines below. The full `pnpm verify` ran on the finished tree and ended with exit 0
  (`verify: ok in 1115.4 s`). `tadf-checks.mjs scope TADFS02` also passes.

Verify: exit 0

A first full run was cut off by a restart of the session before it ended (no `TADF-EXIT` line). It counts
for nothing; the line above is the second run, run from the start.

Rule 14: nothing generic in this step; design 13.2 holds the search

Copied files:
- `packages/ads-wire-meta/src/wire.ts`: a byte copy of `autobuild/specs/part-41/wire.ts.txt` (this repository).
- `packages/ads-wire-meta/test/imports.test.ts`: the reading of specifiers and of the file tree from
  `packages/stock/test/imports.test.ts` (this repository), with `@noble/hashes/*` allowed; `tsconfig.json`
  and the shape of `package.json` are those of `packages/stock`.
- Nothing from outside the repository, so no `THIRD_PARTY.md` row.

Deviations:
- The common file gives no reason for some of the 21 points of its section 2. The reasons in the
  `docs/DECISIONS.md` lines for those points are the builder's reading of the point and of the spec.

Skipped: none
