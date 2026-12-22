# TADNS01 · Package, contract types and input checks

## Outcome

`packages/ads-signals` (`@erp/ads-signals`) exists, is known to the layout check and the import rules,
and holds everything the seven function files need: the types, `DEFAULTS`, the input checks with exact
messages, `round6`, text order and day numbers. Two tests guard the package from now on: `src` imports
nothing outside itself, and `src` uses nothing whose last digit or answer can differ between machines.
Later steps only add functions.

## Read

- autobuild/SPEC.md: "Where the track starts", Q41.201, Q41.202, Q41.203, and the first two points of
  Q41.210
- autobuild/steps/TADN-contract.md (all; sections 1, 3 and 6 are what you build and run)
- packages/stock/package.json, packages/stock/tsconfig.json, packages/stock/test/imports.test.ts,
  packages/stock/test/numbers.test.ts and numbers.node.test.ts (one body under happy-dom and node)
- tools/checks/layout.mjs lines 1 to 45; tools/checks/pins.mjs lines 90 to 150; .dependency-cruiser.cjs lines 1 to 90; pnpm-workspace.yaml
  lines 1 to 120

## Existing code this track uses

| Need | Use | Step |
| --- | --- | --- |
| Shape of a package without imports | `packages/stock`, `packages/purchasing` | S01 |
| Import test; surface test | `packages/stock/test/imports.test.ts`; `packages/purchasing/test/surface.test.ts` | S01; S07 |
| One test body in two environments | `packages/stock/test/numbers-run.ts` and its two test files | S01, S02 |
| Seeded generator | `mulberry32` in `packages/tax/test/calc-generate.ts` | S02 |
| Median, MAD, Poisson for the reference | `simple-statistics` 8.0.0 (npm, ISC), development only | S02 |
| Exact fractions for the reference | JavaScript's `bigint`; pattern `packages/purchasing/test/fraction.ts` | S02 |
| SHA-256, child processes in tests | `node:crypto`, `node:child_process` | S07 |
| The functions themselves | own code: `src` may import nothing (design 14.6 and 13.3) and the libraries use `Math.exp` | S03, S05, S06 |

Confirm the table in the report under `Reuse:` (a better fitting piece you find is used and named).

## Owns

- packages/ads-signals/** (new)
- one entry each: `'ads-signals'` in `expected.packages` of tools/checks/layout.mjs;
  `'packages/ads-signals'` in `folders` and `'packages/ads-signals': [],` in `allowed` of
  .dependency-cruiser.cjs; `simple-statistics: 8.0.0` in the catalog of pnpm-workspace.yaml;
  `'simple-statistics': '8',` with a comment (track, ISC, development only) in `allowedMajor` of
  tools/checks/pins.mjs, which refuses a catalog entry it does not know; pnpm-lock.yaml by `pnpm install`
- docs/DECISIONS.md: the section `## Final build, track TADN` at the end of the file

## Do not change

- Any other line of the shared files: tracks of part 41 and part 40 add their own entries to the same
  lists. The line `packages/server` of .dependency-cruiser.cjs belongs to TADP. The script-sdk loop
  stays as it is.
- vitest.config.ts (an unnamed package lands in the happy-dom project by itself); packages/ads,
  packages/ads-text, packages/ads-wire-*, packages/server.

## Interfaces

- `package.json`: the shape of `packages/stock`, no `dependencies`; `devDependencies`
  `simple-statistics`, `typescript`, `vitest`, each `"catalog:"`.
- `src/types.ts`: the types of Q41.202, word for word. `src/defaults.ts`: `DEFAULTS`, inner objects
  frozen too. `src/check.ts`, `src/number.ts`, `src/day.ts`: the functions of contract section 1 (not
  `twoShareZ`, which is S05's). `src/index.ts`: `DEFAULTS` and the eleven types.
- Do not create files or exports for the functions that do not exist yet.
- `test/imports.test.ts` (from stock), also with a refused `simple-statistics` import.
- `test/source.test.ts` (node): reads every file under `src` without its comments and fails on each
  thing refused by Q41.210, with one failing example per rule and one accepted example for the allowed
  members; `Date.UTC` and `new Date(n)` pass in `src/day.ts` only. Text inside strings must not hide or
  cause a finding wrongly.
- `test/basics-run.ts`, `basics.test.ts`, `basics.node.test.ts`: the rounding table of Q41.203 with `-0`
  told from 0, the 2^52 border; `dayNumber` over leap days, years 1970 and 9999 and refused days; both
  sides of every limit through `wholeAt`, `finiteAt`, `insideAt`, `idAt`, `seriesAt` and `paramsAt` with
  the exact messages of contract section 3 (order, index of the input, missing, unknown and `null`
  parameters); `addWhole` above `MAX_SAFE_INTEGER`; inputs left unchanged; `-0` becomes 0; `DEFAULTS`
  equals the table and is frozen.

Rule 14 (autobuild/RULES.md): the only generic pieces here are the calendar check and rounding; `src`
may import nothing, so write them; no search needed. Say so under `Rule 14:`.

## Done when

- `node autobuild/steps/tadn-checks.mjs package`, `… round6` and `… exports DEFAULTS` exit 0
- `node autobuild/steps/tadn-checks.mjs tests imports.test.ts:6 source.test.ts:12 basics.test.ts:40 basics.node.test.ts:40` exits 0
- `pnpm install --frozen-lockfile` and `pnpm check:licences` exit 0
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0
- docs/DECISIONS.md has the track's section with `- TADNS01:` lines (simple-statistics 8.0.0 and why
  not 8.0.1; own `mulberry32` instead of `fast-check`; whatever you settled)
- the report has the lines `Reuse:` and `Rule 14:`
- last: a full `pnpm verify` exits 0, with its proof, as contract section 6 says

## Out of scope

- The nine functions (S03, S05, S06), case files and reference (S02), the surface test (S07),
  documents other than docs/DECISIONS.md (S10).
