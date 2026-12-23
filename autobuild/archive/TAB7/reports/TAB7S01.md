STATUS: DONE

`packages/experiment-rules` (`@erp/experiment-rules`) holds the contract types, the constants and three guard tests; no functions.

Done when:

1. `pnpm install --frozen-lockfile` -> exit 0 ("Lockfile is up to date"). `pnpm check:licences` -> exit 0, "licences ok: 812 packages".
2. `pnpm test packages/experiment-rules` -> "Test Files 3 passed (3), Tests 43 passed (43)".
3. `node tools/verify.mjs --only typecheck` -> "verify: ok" (42 of 42 tasks); `--only lint` -> "verify: ok"; `--only check` -> "verify: ok", all checks including layout, pins, imports, no-eval. No full `pnpm verify` (rules section 12).
4. `node -e "import('./packages/experiment-rules/src/contract.ts')"` and the same for `src/index.ts` -> exit 0.
5. Exported types, each once:
   - Total: 7.2
   - StageTotals: 7.2
   - Key: 7.2
   - GoalRules: 7.2
   - Lead: 7.2
   - VerdictInput: 7.2 (member `watching` added, [S1])
   - Verdict: 7.2
   - ForecastInput: added name [S22] for the input of `forecast` in 7.2 (members `hitShare` [S2] and `challengers` [S29] added)
   - FactValue: 7.2
   - Facts: 7.2
   - LimitSpec: 7.2
   - StaffLimits: 7.2
   - LimitAnswer: 7.2
   - GuardInput: 7.2
   - GuardAnswer: 7.2
   - MoveInput: added [S3]
   - Move: added name [S22] for the return type of `nextMove` in 7.2

Existing code (rule 14): nothing generic is written here, so no search was needed. The import test reuses the `specifiers` reader of `packages/ads-signals/test/imports.test.ts`, and both guard tests import `packages/ads-signals/test/source-tokens.ts` (the repository's own code).

Deviations:
- The guard tests import that token reader across packages instead of keeping their own; the catalog's TypeScript 7 has no parser API.
- `src/constants.ts` holds the 3 of rules section 11 twice (`MIN_REFUSALS`, `REFUSAL_RATIO`), for its two uses in section 9; 10 seconds is `MAX_READ_AGE_MS = 10_000`.
- The doc comments that 7.2 puts on functions are left to the steps that export those functions.

Skipped: none.
