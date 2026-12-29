# Review of TS9CS09: Independent review of the whole track

One fault in the step's own repair, repaired with a test that was red first. Everything else in the diff holds.

## Found and changed

1. **An export past its deadline was tried again instead of failing at once (low to medium, repaired).** The step's second repair makes any failed read of a list the
   error of the export. That also took in a list which a time limit of the database (SQLSTATE 57014, `TransactionTimeoutError`) ends *after* the export's 15 s. Before the
   step such an export was `report_too_large` at once, as the brief of TS9CS05c asks. After it, the export was run again up to the last attempt (3 for a PDF, 5 for a
   spreadsheet), a long statement on the database each time, and the person was told `print_failed`. It fits the default limits: a copy that hangs gives the second build
   its start at 5 s, and a statement stopped after 10 s then ends past the deadline.
   - Repair: `resultOf` in `packages/server/src/reports/export.ts`. A build that ended after the deadline because of a time limit of the database is `report_too_large`.
     A time limit met before the deadline, a lost connection at any time and `TenantBusyError` stay as the step left them.
   - The same rule now holds for a total. That one was tried again before the track too; one rule for both is simpler than two.
   - Test `late-time-limit:` in `packages/server/test/reports/export-reporting.test.ts`, 5 cases. Red on the step's code: the 3 that expect `report_too_large` (list without a
     copy, total without a copy, list of the second build beside a copy that hangs). On the code before the step both list cases passed, so this was a regression. The other 2
     pin what is still tried again; they passed on the step's code too.
   - One line in `docs/DECISIONS.md`, which narrows the second TS9CS09 line.

## Checked, by reading unless a run is named

- **The second build has the last word:** as the brief asks. The copy's document is looked at before any error is thrown; `TenantBusyError` is thrown only when the only build, or the second
  one, met the limit. The replaced `copy-cap:` case pinned the old order, which the brief allows to change; the other `copy-cap:` and `copy-cap-other:` cases are untouched.
- **`whyEmpty` as the rule for a failed read:** the refusals the store gives for a query (unknown or hidden field, no right, over a limit, still being prepared) are all in it. A type whose labels
  or records the person may not read gives an empty answer, not an error, so no export that worked for that reason fails now.
- **No empty table in a file:** none found. Images swallow a failed read, but no report block asks for one.
- **The policy test in `copy-export:`** compares each build's policy with the export policy, and checks first that this differs from the read policy.
- **Findings 4 to 6 of the builder** are described correctly. Finding 4 (an export whose only or second build the work limit refuses in every run) is a rule of the job runner and stays open.
- **Spot checks of the attack list:** only `export.ts` and `csv.ts` ask for a reporting handle; only `exportReport` passes `rollups`; the age and `computedAt` of a stored total are bound to `tx.asOf`;
  a store on a reporting handle skips the totals memory and the kept readiness; `reporting.status` returns named members only. I did not repeat the builder's trials or read the whole track again.

## Runs after the change

Verify: exit 0

- Full `pnpm verify`, begun after the last change of code: 114,402 tests passed, 63 skipped, 3,467 s. It contains typecheck, lint and check, so I did not run those three separately.
- The "Done when" test paths: 107 files, 2,050 tests passed, 1 file with 1 test skipped (`export.replica.test.ts`, which `test:replica` runs).
- `pnpm test:replica`: 2 + 2 + 6 tests passed. `pnpm test:rollups`: 685 tests, 5,129 comparisons, 0 differences.
- `pnpm kpi:k1 --gate`: 0 leaks, 3,972 cases, 221 s. `pnpm kpi:k2 --gate`: 24,026 of 24,026, 76 s.
- `node tools/checks/frozen.mjs`: 54 files match.

Changed code:
- `packages/server/src/reports/export.ts`
- `packages/server/test/reports/export-reporting.test.ts`
- Document: `docs/DECISIONS.md` (one added line)
- Frozen files: none. Files copied from elsewhere: none.
