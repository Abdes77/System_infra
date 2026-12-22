# TADKS02 · Capability data

## Outcome

`CAPABILITIES` holds what each of the six platforms can do and how it may spend, with the page each
rule was read on. The guard's safety rests on these numbers: a platform that may spend more than the
table says could pass a limit.

## Read

- autobuild/steps/TADK-common.md
- autobuild/SPEC.md lines 84 to 110 (Q41.103)
- docs/design/part-41.md lines 175 to 220 (the spending rules), 295 to 320 (hard limits), 1799 to 1859
  (`Capability` and its table), 2181 to 2195 (the length table)
- packages/ads/src/capabilities.ts, packages/ads/test/exports.test.ts

## Owns

- packages/ads/src/capabilities.ts, src/index.ts (one name), test/capabilities.test.ts,
  test/exports.test.ts
- docs/DECISIONS.md (new lines at the end)

## Do not change

- packages/ads/package.json, tsconfig.json, test/imports.test.ts, any other package or tool

## Interfaces

- `export const CAPABILITIES: Readonly<Record<AdsPlatform, Capability>>`, deep-frozen.
- Read at least one page per platform for the spending rule and the smallest budget: the pages of the
  spec's table first; TikTok as the spec says (search extracts of its help page "Dynamic Daily
  Budget"); Amazon through search. `sources` holds page, day read, and `confirmed: true` only for
  what you read yourself on the vendor's own page.
- A page that allows **more** spending than the table: take the higher value, and write the report
  line `Higher than the table: <platform>: <value, page, quoted words>`. This holds for every value of the
  spending rule and for `figureDelayMinutes`: only upwards. The run stops after this step, and the
  track session then corrects the worked numbers that hang on it. A page that allows
  less: the table stays. A value of the table no page confirms: `confirmed: false`.
- The four edit rules with 1,440 minutes are our own caution, not a vendor's (a comment says so).

## Done when

- `node autobuild/steps/tadk-checks.mjs capabilities` and `... exports TADKS02` pass
- the test holds: deep-frozen; every platform has a spending rule with a source; every kind has
  `texts` (Amazon excepted), `media` and a smallest budget
- the report has the line `Plan changes needed: ` (`none`, or each worked number of Q41.115, Q41.123 and
  Q41.124 for a platform whose value is higher) and the line `Pages read: ` with one entry per platform
  and what stayed unconfirmed
- `pnpm test packages/ads/`, typecheck, lint and check pass; the report lines of TADK-common.md

## Out of scope

- Using the data. The proof that `managed.hardLimit` changes no result (TADKS13).

**Fable owed**: independent review of the spending rules against the vendors' pages. The reviewer opens
at least the pages of Google, Meta, Microsoft and LinkedIn again and compares day factor, period,
start of a new allowance and smallest budget.
A value the reviewer raises gets the lines `Higher than the table: <platform>: ...` and
`Plan changes needed: ...` in the review report.
