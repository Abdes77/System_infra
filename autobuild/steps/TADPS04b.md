# TADPS04b · [after TADS] The full daily budget, asked from the kernel
Mark: after TADS. It needs `largestMovableDaily` and the type `AdsPlatform` of `@erp/ads` (TADK), and the line that lets
`packages/server` import `@erp/ads`, which TADS brings (TADSS07b).

Requirements: Q41.1302, Q41.1303. Print them: `node autobuild/steps/tadp-checks.mjs req Q41.1302 Q41.1303`

## Outcome

`pace.ts` is complete and is, word for word, the file the specs of TADP and TADA share.

## Read

- autobuild/steps/TADP-contract.md, all of it (gate, free and waiting steps, rules of the track)
- autobuild/SPEC.md, with `req`: Q41.1302, Q41.1303
- the declaration and the tests of `largestMovableDaily` in packages/ads
- packages/server/src/advertising/pace.ts, packages/server/test/advertising/pace.test.ts,
  packages/server/test/advertising/policies/cases/pace.json

## Owns

- packages/server/src/advertising/pace.ts, packages/server/test/advertising/pace.test.ts
- docs/DECISIONS.md: lines at the end (contract section 4)

## Do not change

- packages/server/test/advertising/policies/cases/**
- What contract section 3 lists; files of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- Add the import (`@erp/ads` only) and `fullDaily` exactly as in the block; nothing else of the file changes. The comparison with
  the block in `pace.test.ts` now has no exception.
- The smallest of `largestMovableDaily({ platform, limitMinor, spentThisMonthMinor: 0, startDay, moveBy: 3 })` for the 1st of each
  of the 12 months after the month of `today`.
- If TADA's `pace.ts` is in `main`, delete ours, keep our test and run it against TADA's.

## Done when

- every case of `pace.json` with `"step": "TADPS04b"` passes: 60,000 at Google gives 1,714
- for each platform of `CAPABILITIES` and limits of 0, 1, 1,000, 60,000 and 500,000: the answer passes the guard on the 1st of
  each of the 12 months, one unit more does not in at least one of them, and `today` on the 1st and the 31st is tried
- `node autobuild/steps/tadp-checks.mjs tests packages/server/test/advertising/pace.test.ts
  packages/server/test/advertising/policies` passes
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadp-checks.mjs scope`,
  `needs` exit 0; the report has the lines `Rule 14:`, `Provides:`
- last, **builder only**: `node autobuild/steps/tadp-checks.mjs save TADPS04b` (a full `pnpm verify` to its end; contract section
  1) prints `Verify: exit 0 in <s> s`, and the report has that line

## Out of scope

- The callers (TADPS05b, TADPS07c).

## Review

By an agent that did not see the work, on Opus at high effort. A reviewer does not run the full `pnpm verify` (contract section
1).
