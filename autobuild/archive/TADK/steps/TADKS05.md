# TADKS05 · Changes, keys, markers, landing addresses

## Outcome

Every change has one key and every created object one marker, both the same whenever they are
computed again, so a repeat can never create a thing twice. Landing addresses carry the marker out and
are read back without ever throwing.

## Read

- autobuild/steps/TADK-common.md
- autobuild/SPEC.md lines 159 to 166 (Q41.107) and 605 to 614 (Q41.133)
- docs/design/part-41.md lines 1864 to 1922 (`Change`, keys, markers) and 2044 to 2056 (landing)
- packages/ads/src/change.ts, src/landing.ts, src/hash.ts

## Owns

- packages/ads/src/change.ts, src/landing.ts, src/index.ts, test/change.test.ts, test/landing.test.ts,
  test/fixtures/keys.json, test/exports.test.ts; docs/DECISIONS.md (new lines at the end)

## Do not change

- packages/ads/package.json, tsconfig.json, test/imports.test.ts, any other package or tool

## Interfaces

- `changeKey`, `objectMarker`, `parseLanding`, `landingUrl`: signatures of design 14.5.
- Also internal, for TADKS06 and TADKS07: the paths (`c1`, `c1/g1`, `c1/g1/a1`,
  `c1/g1/<match>:<text>`) and the content hash of a `PlanAd`, each from one function.
- Base 32 is a few lines (RFC 4648 alphabet in lower case, no padding): look for it in
  `@noble/hashes` first; do not add a package for it.
- `landingUrl` works on the text of the address, not through `URL`, so that every other byte stays.

## Done when

- `test/fixtures/keys.json` holds at least 20 values over every kind of action and basis; the test
  (Node environment) computes each a second time with `node:crypto`, without the package's code
- tests show: another version of the plan gives the same key for creates and another for a budget;
  the order of keywords does not matter; a new text gives another marker for the ad only
- `parseLanding` is run on at least 1,000 generated texts and hostile addresses without a throw;
  `landingUrl` run twice gives the same bytes; every row of Q41.133 has a case
- `node autobuild/steps/tadk-checks.mjs spot keys landing`,
  `... signatures changeKey objectMarker parseLanding landingUrl` and `... exports TADKS05` pass
- `pnpm test packages/ads/`, typecheck, lint and check pass; the report lines of TADK-common.md

## Out of scope

- Making changes from a plan (TADKS06, TADKS07).
