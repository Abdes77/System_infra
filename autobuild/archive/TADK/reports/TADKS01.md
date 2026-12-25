STATUS: DONE

Done when:
- package, types, exports checks: `node autobuild/steps/tadk-checks.mjs package` / `types` / `exports TADKS01`: "package and shared lists ok", "35 types word for word", "0 values and every type"
- package tests: `pnpm test packages/ads/`: 2 files, 38 tests passed (`tadk-checks.mjs time 30`: 38 tests in 0.0 s of 30)
- licences: `pnpm check:licences`: "licences ok: 811 packages"
- imports: `pnpm check:imports`: "imports ok: 3348 files, 16298 imports"
- lock file: `pnpm install --frozen-lockfile`: Done
- typecheck, lint, check: `node tools/verify.mjs --only typecheck|lint|check`: each "ok"

Verify: exit 0
Verify time: 1404 s
Rule 14: nothing new was searched for; the table below is the brief's, each entry checked to exist. `fast-check` 5.0.1 and `get-east-asian-width` 1.7.0 are installed from the npm registry (both MIT, `pnpm check:licences` passes). No file was copied.

| Need | Used |
| --- | --- |
| Stable JSON to hash | `canonicalJson` of `@erp/workflow/canonical` |
| SHA-256 | `@noble/hashes`, as `packages/records/src/rollup/match.ts` imports it |
| Shapes of plans | `zod` 4 |
| Currencies, digits, rates, zones | `currencyDigits`, `isCurrency`, `isRate`, `RATE_DIGITS`, `isTimeZone` of `@erp/money` |
| First instant of a day in a zone | own code to adapt: `startOfDay` of `packages/print/src/report/range.ts` (TADKS08) |
| Width of a character | `get-east-asian-width` |
| Generated histories | `fast-check` |
| KPI command | `tools/kpi/lib.mjs`, `logRow` of `tools/kpi/k3.mjs`, the pattern of `tools/kpi/limits.mjs` |

Settled details: the types are split as the brief lists them (the model's unions sit in `src/model.ts`); the import test refuses any import of `src/simulate` from outside it, counts only `import type` / `export type` as a type import, and also refuses `process`, `Buffer`, `require`, `performance.now`, `randomUUID` and `getRandomValues` (docs/DECISIONS.md).
Deviations: none
Skipped: none
