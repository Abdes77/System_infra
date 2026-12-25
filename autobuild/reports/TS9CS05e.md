STATUS: DONE

# TS9CS05e: Repairs of the Fable review of TS9CS05c

## Done when

- `pnpm test packages/server/test/reports packages/server/test/csv packages/server/test/print packages/server/test/isolation/reports.test.ts packages/server/test/isolation/reports-copy.test.ts`: `Test Files 39 passed | 2 skipped (41)`, `Tests 402 passed | 2 skipped (404)`, 106.61 s.
- `node tools/checks/frozen.mjs`: `frozen ok: 54 frozen files match the manifest`.
- `node tools/verify.mjs --only typecheck`: `verify: pnpm typecheck ok in 40.1 s`.
- `node tools/verify.mjs --only lint`: `verify: pnpm lint ok in 14.6 s`.
- `node tools/verify.mjs --only check`: `verify: pnpm check ok in 79.8 s`.
- No full `pnpm verify` was run, as the brief says. `pnpm test:replica` was not run either; the brief does not ask for it.

## What was built

- `packages/server/src/reports/export.ts`: a build that met `TenantBusyError` gives no document, whoever holds the places, with or without a copy (`crowded` and `bothRun` are gone). A copy's build that ended alone after such a refusal begins no second build. `busyOf` also sees a refusal that ended a build outside its store (names of companies). `now` is fixed once per export.
- `packages/server/src/reporting-as-of.ts`: `trackingAsOf(db, own)` throws for a handle of another tenant; the comment of `giveUp` says that a waiting read still begins its transaction.
- `docs/THREAT_MODEL.md`: two sentences of the row of TS9CS05c. `docs/DECISIONS.md`: four lines at the end.
- `packages/server/test/reports/export-reporting.test.ts`: `copy-cap-other:` (2), `copy-refused-late:`, `one-now:`, `own-tenant:`, one more `copy-cap:`, and `copy-late-refusal:` made stricter.

None of these faults had been repaired by TS9CS05c's own review. It had closed only finding 7 (the "list only" cases of `copy-cap:`), which was not touched.

Reused: `noticing`, `begin`, `firstWhole`, `trackingAsOf`, `TenantBusyError`, `setTenantWorkLimit`, `setTenantWorkWaitMs`, and the test helpers `holding`, `withOnePlace`, `latch`. Platform-specific code, so no outside code was searched for.

Red first:
- `copy-cap-other:`, both cases (on the copy, without a copy), on the old code: `AssertionError: promise resolved "{ …(3) }" instead of rejecting`; the export gave a file.
- `one-now:` on the old code: `expected undefined to be defined` (each build was given no instant and took its own).
- `own-tenant:` on the old code: `expected [Function] to throw an error`.
- The added `copy-cap:` case on the old code: `expected ReportExportError: report_too_large to be an instance of TenantBusyError`.
- `copy-refused-late:` and the stricter `copy-late-refusal:` pass on the old code: they pin what holds. Trial: without `!onCopy.refused()` in `ofCopy` both fail (`expected true to be false`: the export ended on the refused build of the copy). The source was restored.
- After the change the `copy-cap`, `copy-late-refusal`, `copy-refused-late` and `one-now` cases ran three more times: 12 of 12 passed each time.

Deviations:
- When either build met the work limit and no document comes, the export fails with `TenantBusyError` also when the second build failed for another reason. TS9CS05c gave the second build's error the last word there. Interface 1 of this brief says otherwise, and `report_too_large` would fail the row at once. Consequence: an export that is really too large and whose copy build is refused by the cap each time is tried again up to the job's last attempt, and then fails with the general code.
- When the copy's build met both "still being prepared" and the work limit before it ended alone, no second build begins (the brief's words); before, one did.
- `copy-late-refusal:` holds the last read of the second build (before: the first) until the refusal has settled. From the refusal on, the test stops `Date.now` at 50 ms before the deadline. Otherwise the second build would have under 50 ms of real time to end in, and the case would fail on a loaded machine. It now also asserts that the second build was at its last read when the refusal came and that the export had not ended by then.
- `one-now:` reads the instant where `buildPrint` is called (a pass-through mock of `print/build.ts`), because the store's queries carry `today` only.
- The threat model row names images, as the brief asks. By reading, no report block asks for an image today.
- `autobuild/state.json` was already modified when the step began; it was not touched.

Skipped: none
