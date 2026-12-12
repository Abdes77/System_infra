# TPERFS03 review

Findings: `pnpm verify` failed on today's date in `packages/db/test/platform/fx-rates.test.ts` "a second put of a stored day returns 0…": the "exactly 10 days earlier" case picks the first Monday or Tuesday after w[2] for its QAL row, which today is w[5], the same day the "never changes a stored day" case checks with a day-only filter. It is a date-dependent collision between two cases of the same file and has nothing to do with this step's code. Fixed by having that case compare only its own codes QAH and QAI (same assertions, same rows); the file passes (59 of 59), and there is a `- TPERFS03 (review):` line in docs/DECISIONS.md [medium fixed]

What I checked
- The step's own changes under `packages` and `tools` (`git diff 8ec52c4a 9eeefb1f -- packages tools`) are only two new test files, `packages/records/test/scope-index-review/agreement.test.ts` and `implies.test.ts`. Nothing under `packages/records/src` changed, so `Changed sensitive files: none` in `autobuild/reports/TPERFS03.md` is correct.
- The new tests make real assertions:
  - Agreement with `RECORD_INDEX=off`.
  - Lookup, walk and scan counts.
  - Tenant and field binding of every index statement.
  - No unit id in the statement text.
  - Probe results that hold only `plan_<n>` integers.
  - Writes committed between the probe and the page.
  - A generative implication check over 4,000 rules, with lower bounds on both outcomes.
  - None is skipped or marked todo.
- The report has `Item 1:` to `Item 12:`, a `Findings:` line with one `[low open]` entry and no `[high open]` entry, and `Changed sensitive files:`.
- Other changes in the step: `docs/acceptance/k3-scoped.json` and `autobuild/kpi.json` were re-measured with the K3 value only (K1 and K2 details are unchanged), plus `docs/KPI_LOG.md` lines.
- No frozen contract file changed. `node tools/checks/frozen.mjs` reports "frozen ok: 52 frozen files match the manifest".
- No files were copied, so there is nothing for `THIRD_PARTY.md`.
- The working tree held no earlier review edits to keep (only `autobuild/state.json`, which belongs to the orchestrator).

Changed by this review
- `packages/db/test/platform/fx-rates.test.ts`: the "never changes a stored day" case filters on its own codes.
- `docs/DECISIONS.md`: one line added at the end.

Commands
- `pnpm vitest run packages/db/test/platform/fx-rates.test.ts`: 59 passed.
- `pnpm verify`: "verify: ok", exit 0 (791 files passed, 15 skipped; 30947 tests passed).
