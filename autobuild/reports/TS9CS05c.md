STATUS: DONE

# TS9CS05c: The copy never costs an export its file

## Done when

- `pnpm test packages/server/test/reports packages/server/test/csv packages/server/test/isolation/reports.test.ts packages/server/test/isolation/reports-copy.test.ts`: `Test Files 24 passed | 1 skipped (25)`, `Tests 272 passed | 1 skipped (273)`, 72.84 s. The skipped file is `export.replica.test.ts`, which only `pnpm test:replica` runs.
- `pnpm test:replica`: passes, see `Replica:`.
- `node tools/verify.mjs --only typecheck`: `verify: pnpm typecheck ok in 64.6 s`. Run before the last edits (a comment in `export.ts`, tests and documents); the full verify after them contains it.
- `node tools/verify.mjs --only lint`: `verify: pnpm lint ok in 12.3 s`.
- `node tools/verify.mjs --only check`: `verify: pnpm check ok in 73.2 s` (`selftest ok: 217 fixtures of 41 checks`).
- Full `pnpm verify`, one run, to its end: `Test Files 2370 passed | 34 skipped (2404)`, `Tests 96951 passed | 63 skipped (97014)`, `verify: ok in 2567.5 s`, `TS9C-EXIT 0`. That is longer than the 1,150 to 2,200 s the common brief names.

Verify: exit 0

## What was built

- `packages/server/src/reports/export.ts`: `REPORT_COPY_SHARE` (a third). `firstWhole` runs the copy's build alone for its part, then the second build on the database itself beside it; the first whole document is the file. `noticing` replaces `noticingRefusal` and also remembers a `TenantBusyError`. `readsGivenUp` keeps a tenant's next export off the copy until every read given up has ended.
- `packages/server/src/reporting-as-of.ts`: `giveUp()`, and the optional second argument `own` (see Deviations).
- `onStandby` and the `standbyUrl` it needs are now in `packages/db/test/replica-support.ts`; no case of `reporting.replica.test.ts` changed.
- One row in `docs/THREAT_MODEL.md` after "Reporting copy (track TS9A)", four lines in `docs/DECISIONS.md`.

Reused: `trackingAsOf`, `stillPreparing`, `exportAccess`, `buildPrint` with its `deadline` and `dataAsOf`, `reportingState`, `TenantBusyError`, `setTenantWorkLimit`, `setTenantWorkWaitMs`, `reportingStandInEnv`, `setReportingProbeForTests`, `caughtUp`, `onStandby`, `formatDateTime`. No outside code was needed and none was searched for (platform-specific).

Red first:
- `copy-late-refusal:` on the old code: `ReportExportError: report_too_large` after 7.9 s. My first version of the case passed on the old code, because this small build fits in the 50 ms that are left. The case now holds the first read of the second build for 200 ms; with that it was seen red.
- `copy-slow:` on the old code, both cases (inside and before the transaction): `ReportExportError: report_too_large` after 8.1 s.
- Also seen red on the old code, though they test what only the new code has: `copy-little-slow:` (`report_too_large`; it waits for a second build that never began), `copy-given-up:` (two `report_too_large`, the one before the transaction a test timeout), `copy-cap:` first case (`report_too_large` instead of `TenantBusyError`) and second case (test timeout).
- Passed on the old code, so they pin what holds today: `copy-own-error:` and the two held cases of `no-copy-time:`.
- Never run on the old code: the third `copy-cap:` case (a list refused while a read given up is held), the third `no-copy-time:` case (a copy that comes back after the first read) and `replica-rights:`. No red run is claimed for them. `replica-rights:` failed once on the new code because the test looked for the amount as `100` and the file has `100.00`; the test was corrected.

Replica: run on a real hot standby, about 32 s for the whole of `pnpm test:replica` (limit 120 s): 2 tests of `export.replica.test.ts` (`replica-export:`, `replica-rights:`), 2 of `store.replica.test.ts`, 6 of `reporting.replica.test.ts`, all passed. After that run only a comment changed in `export.ts`.

Deviations:
- An export whose first transactions ran on the database itself stays there to its end (`trackingAsOf(db, own)`). The brief gives such a build the whole time alone; if the copy came back in the middle and hung, that build would have waited for the copy past its deadline. The CSV export passes no `own` and reads as before.
- `reportingState` is asked at the end of the part only when no transaction began, as the brief says, but its answer is not waited for beyond the current turn of the event loop. `not_configured` needs no I/O and is known by then; the check of a configured copy may take 2 s, which would come off the second build. `no-copy-time:` would fail if that stopped being true.
- `TenantBusyError` fails the export instead of giving an empty table also when the build on the database itself runs after a refusal of the copy, or alone because of a read given up. The brief asks for it while both builds run; in these cases a read of the copy may hold places too. The copy's build also gives no document once the second runs when it met that error earlier. An export without a copy is unchanged.
- When the copy's build met `TenantBusyError` and the second build fails for another reason, the error of the second is the export's (the brief's "last word").
- `standbyUrl` moved with `onStandby`, which calls it; one case of `reporting.replica.test.ts` uses it too.
- `autobuild/state.json` was already modified when the step began; it was not touched.

Skipped: none
