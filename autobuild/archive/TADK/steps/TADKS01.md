# TADKS01 · Package and types

## Outcome

`packages/ads` (`@erp/ads`) exists with every type of design 14.4 and 14.5, is known to the shared
lists, and may import only what it needs. Nothing computes yet; every later step fills in functions
against these types.

## Read

- autobuild/steps/TADK-common.md
- autobuild/SPEC.md lines 31 to 63 and 69 to 83 (Q41.101, Q41.102)
- docs/design/part-41.md lines 1685 to 1859 (14.4) and 1861 to 2074 (14.5): the types to copy
- packages/stock/package.json, packages/knowledge/tsconfig.json, packages/stock/test/imports.test.ts
- tools/checks/layout.mjs; tools/checks/pins.mjs lines 1 to 130; .dependency-cruiser.cjs lines 1 to 90
  and 200 to 250; pnpm-workspace.yaml

## Owns

- packages/ads/** (new)
- tools/checks/layout.mjs: `'ads',` in `expected.packages`
- .dependency-cruiser.cjs: `'packages/ads'` in `folders` (alphabetical) and
  `'packages/ads': [T('money'), T('workflow', { subs: ['canonical'] })],` in `allowed`; no other package
  gets `T('ads')` (that line is TADS's)
- pnpm-workspace.yaml: the catalog lines `  "fast-check": 5.0.1` and `  "get-east-asian-width": 1.7.0`,
  exactly so (other tracks add the same lines); pnpm-lock.yaml by `pnpm install`
- tools/checks/pins.mjs, `allowedMajor`, at the end among the companions, each with a comment line that
  says what it is for and `MIT`: `'fast-check': '5',` (development only) and `'get-east-asian-width': '1',`.
  Without them `pnpm check` fails with "not in the SPEC section 4 list" (`autobuild/CHAIN_E.md`,
  difference 10). The spec's table of edited files forgot this file.
- docs/DECISIONS.md: the heading and lines below, at the very end

## Do not change

- Every other file. Do not create `packages/ads/test/contract/` (it would be a frozen contract).

## Interfaces

- `package.json` as Q41.101: exports `.` and `./simulate`; dependencies `@erp/money`, `@erp/workflow`
  (`workspace:*`), `@noble/hashes`, `zod`, `get-east-asian-width` (`catalog:`); development
  `fast-check`, `typescript`, `vitest`; `"sideEffects": false`; script `typecheck` as `@erp/stock`.
- `tsconfig.json` as `packages/knowledge` (`types: ["node"]`, `include: ["src", "test"]`), so that the
  proof's code is type-checked too; the import test keeps Node out of `src`.
- Types word for word, comments included (the gate compares them with the design): the model and the
  plan in `src/model.ts` and `src/plan.ts`, `Capability` and its parts in `src/capabilities.ts`,
  `LiveObject` to `Change` in `src/change.ts`, `PlanDiff` in `src/diff.ts`, the guard's in
  `src/guard.ts`, `WatchVerdict` in `src/watch.ts`, the landing types in `src/landing.ts`,
  `SimPlatform` in `src/simulate/index.ts`. `src/index.ts` exports each type by name, and nothing of
  `simulate`. Files that would be empty are not created.
- `test/imports.test.ts` after the model of `packages/stock`: `src` imports only relative paths inside
  `src`, `@erp/money`, `@erp/workflow/canonical`, `@noble/hashes/...`, `zod`, `get-east-asian-width`;
  `src/index.ts` does not reach `src/simulate`; `src/simulate` may import any file inside
  `src/simulate`, `import type` from any file of `src` (`src/index.ts` included), and values only from
  `capabilities.ts` and `calendar.ts` (and the packages allowed for `src`). Cases in memory that must
  be accepted: `src/simulate/index.ts` importing `./world.ts`, and `import type { Change } from
  '../index.ts'`. Case that must be refused: a value from `../spend.ts`. The forbidden names of TADK-common.md ("Never") are found.
  Each rule has a case in memory that breaks it.
- `test/exports.test.ts`: the exact list of value and type names of `src/index.ts`; later steps add theirs.

**What this track uses instead of writing it** (builder rule 14; check each exists and give the table
in the report under `Rule 14:`):

| Need | Used |
| --- | --- |
| Stable JSON to hash | `canonicalJson` of `@erp/workflow/canonical` |
| SHA-256 | `@noble/hashes`, imported as `packages/records/src/rollup/match.ts` does |
| Shapes of plans | `zod` 4 |
| Currencies, digits, rates, zones | `currencyDigits`, `isCurrency`, `isRate`, `RATE_DIGITS`, `isTimeZone` of `@erp/money` |
| First instant of a day in a zone | own code to adapt: `startOfDay` of `packages/print/src/report/range.ts` (TADKS08) |
| Width of a character | `get-east-asian-width` |
| Generated histories | `fast-check` |
| KPI command | `tools/kpi/lib.mjs`, `logRow` of `tools/kpi/k3.mjs`, the pattern of `tools/kpi/limits.mjs` |

docs/DECISIONS.md: `## Final build, track TADK`, then lines `- TADKS01: ...` for: the two lines in
`pins.mjs`; `include` with `test`; the plan's three split steps (TADKS09B: the guard's and watchdog's
fixed cases apart from the cost cases; TADKS16B: the watchdog alone; TADKS17B: the command and the full
run apart from the checks); no agent runs on Fable, so `plan.models` leaves it out.

## Done when

- `node autobuild/steps/tadk-checks.mjs package`, `... types` and `... exports TADKS01` pass
- `pnpm test packages/ads/` passes; `pnpm check:licences`, `pnpm check:imports` and
  `pnpm install --frozen-lockfile` pass
- typecheck, lint and check pass and the report holds the lines of TADK-common.md, `Verify: exit 0`
  among them

## Out of scope

- Every function and `CAPABILITIES` (later steps). Any line for `packages/server`.
