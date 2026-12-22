# TADPS04a · [free] The pace, without the function that asks the kernel
Mark: free. It needs nothing that is missing: `fullDaily`, the one function of the file that calls `@erp/ads`
(`largestMovableDaily`, `AdsPlatform`), is left out and added by TADPS05b.

Requirements: Q41.1301, Q41.1302, Q41.1303. Print them: `node autobuild/steps/tadp-checks.mjs req Q41.1301 Q41.1302 Q41.1303`

Beside: TADPS02c (disjoint files).

## Outcome

The limits of pace exist as constants with the pure functions that answer what may run and how much a budget may grow. Nothing
calls them yet.

## Read

- autobuild/steps/TADP-contract.md, all of it (gate, free and waiting steps, rules of the track)
- autobuild/SPEC.md, with `req`: Q41.1301, Q41.1302, Q41.1303
- packages/server/test/advertising/policies/cases/pace.json and cases.ts

## Owns

- packages/server/src/advertising/pace.ts
- packages/server/test/advertising/pace.test.ts
- docs/DECISIONS.md: lines at the end (contract section 4)

## Do not change

- packages/server/test/advertising/policies/cases/** — the cases of TADPS02a are the specification for this step
- What contract section 3 lists; files of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- The code block of Q41.1302 is shared word for word with autobuild/specs/TADA/SPEC.md (Q41.1411): names, comments, members,
  order. Write all of it but two things: the line `export function fullDaily(…)` and any import. A comment of one line says that
  TADPS05b adds `fullDaily` with the kernel.
- `pace.test.ts` holds the spec's block as a string and compares every exported declaration of the file with it (without white
  space, commas and semicolns, which the formatter moves), `fullDaily` listed as the one that is missing.
- Q41.1303 lines 2 to 7 say what the functions answer. Helpers stay private. Products and shares are computed so that no part of a
  unit is lost: `Math.floor(x * 1200 / 1000)` on safe integers, `BigInt` where a product can pass 2^53.
- A wrong input (a negative or fractional amount, a broken instant, an unknown `id`) throws `RangeError` naming the member, never
  the value.
- Property test with the generator pattern of packages/ads-signals/test/random.ts (import it by relative path): `mostDaily` is
  never below the present budget; when every item is raised to its `mostDaily` one after another, the sum never passes the higher
  of `mostAccount` and the present sum; the order of `items` changes nothing.

## Done when

- every case of `pace.json` with `"step": "TADPS04a"` passes
- the constants are frozen: a write to `PACE` throws
- `node autobuild/steps/tadp-checks.mjs tests packages/server/test/advertising/pace.test.ts` passes
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadp-checks.mjs scope`,
  `free`, `frozen` exit 0; the report has the lines `Rule 14:`, `Provides:`
- last, **builder only**: `node autobuild/steps/tadp-checks.mjs save TADPS04a` (a full `pnpm verify` to its end; contract section
  1) prints `Verify: exit 0 in <s> s`, and the report has that line

## Out of scope

- `fullDaily` (TADPS05b), the recorded sums and the verdict (TADPS05a), everything that reads rows.

## Review

By an agent that did not see the work, on Opus at high effort. TADA's spec holds the same block: a changed name or signature is a
MUST. A reviewer does not run the full `pnpm verify` (contract section 1).
