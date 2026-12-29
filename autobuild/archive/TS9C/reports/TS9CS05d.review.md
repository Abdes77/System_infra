# Review of TS9CS05d

One fault fixed, one proof tightened. No frozen contract file was changed, by the step or by this review.

## Found and changed

1. **SHOULD, fixed: the queries on the database itself had changed.** The new comparison was switched on by `tx.asOf`. A reporting handle has an `asOf` on the database itself too (`mainRoute` in `packages/db/src/tenant-db.ts`: `source: 'main'`, and `asOf` is the app's clock when the transaction began). That is every report export without a usable copy, and every run repeated after a cancel on the copy. There the statement of `rollupsOf` got the other text and a fourth parameter, and the age was measured on the clock of the app. An app clock that is ahead sent good stored totals to the live path. No wrong figure could come of it, only slower answers. But the brief asks that no query on the database itself changed, both contracts give the rule only for "read on the reporting copy", and the step's report and its line in `docs/DECISIONS.md` said the statement was unchanged there.
   - Changed: `packages/records/src/store/rollup/directory.ts` and `store-totals.ts` take the later time only where `tx.source` is `reporting`.
   - Test: a third `computed-at-copy-clock:` case in `packages/records/test/rollup/store-answer.test.ts`. A handle with `source: 'main'` and an `asOf` over an hour ahead gives the same `computedAt`, statements and parameters as a plain handle. It failed on both storages before the fix.
   - One line added at the end of `docs/DECISIONS.md`.
2. **NICE, tightened: `stored-each:`** in `packages/server/test/reports/export-reporting.test.ts` checked the number of totals and that each kind occurred. A missing total row could hide behind another total asked twice. It now compares the exact four, with the feature off and on.

## Checked, no change needed

- The later of the two times is taken, never the earlier, in the SQL and in the code. With both turned round for a moment, the first two `computed-at-copy-clock:` cases fail on both storages.
- `stored-each:` fails when the total rows go live: all 6 cases, and nothing else in the file.
- `computedAt` is still the earlier of the two times. The changed `computed-at-copy:` case (50 minutes for 60) follows from the hour rule and asserts what it did.
- `print-stays-live:` the control does read the rollup. The PDF and the e-mail do not, their figures are right, and all callers of `exportAccess` are counted. The deviation (no print block asks for `totals`) is described truthfully.
- Row `ST-4` of `docs/THREAT_MODEL.md` says what the brief asks. No stub, secret, copied file or scope leak.

## Commands run on the final code

- `pnpm test packages/records/test/rollup packages/server/test/reports packages/server/test/print`: 928 passed, 2 skipped (run by their own command only).
- `node tools/checks/frozen.mjs`; `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: ok.
- `pnpm test:replica`, `pnpm test:rollups`, `pnpm test packages/records/test`, `pnpm kpi:k2`: exit 0.
- `pnpm kpi:k1`: four runs with this code, **two red and two green**; the last two were green, and `autobuild/kpi.json` holds the last one (3,837 cases, 0 failed).
- No full `pnpm verify`: the brief leaves it to TS9CS05c.

## Open, not of this step

**K1 is red now and then.** In both red runs the same single case failed: `packages/server/test/isolation/lifecycle.test.ts`, "no lifecycle procedure answers a record value", line 1097, `expected 'queued' to be 'running'`.

- The export operation was not claimed by `runOperationInline`. No value was leaked.
- The claim is one update of `platform.tenant_operations` and reaches none of the code of this step. The file alone passed 2 of 2.
- One full run with the two source files as they were before the step was green. One run is too few to show that the old code never fails, so the link to this step is excluded by reading, not by measurement.
- The cause is not found. `autobuild/FINDINGS.md` (TIMPCO-F6, F7) names this case, but as a 5 s timeout, which is a different failure.
- `pnpm kpi:k1` exits 0 when red; only `--gate` exits 1. TS9CS05c may meet this in its full verify.
