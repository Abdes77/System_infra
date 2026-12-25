# TS9CS05c · The copy never costs an export its file

## Outcome

A report export that would succeed on the database itself also succeeds when a reporting copy is configured, however slow, hung or unprepared that copy is; and what a file may say of rights and record changes on a copy that is behind is written down and pinned by a test. Found by the second independent review of TS9CS05a (25 December 2026, by reading; prove each fault with a red test first).

## Read

- autobuild/steps/TS9C-common.md
- packages/server/src/reports/export.ts (whole), packages/server/src/reporting-as-of.ts, packages/server/src/jobs/reports-export.ts (which codes end a row at once, the retries), packages/server/src/print/load.ts (`PrintDeadlineError`, where the deadline is looked at)
- packages/db/src/tenant-db.ts (`read` of a reporting handle, `rerunCause`, the statement times) and packages/db/src/reporting.ts: read only
- packages/server/test/reports/export-reporting.test.ts (the seam, `copy-preparing:`), export.replica.test.ts
- `grep -n 'Reporting copy (track TS9A)' docs/THREAT_MODEL.md` (that row)

## Owns

- packages/server/src/reports/export.ts, packages/server/src/reporting-as-of.ts
- added cases in packages/server/test/reports/export-reporting.test.ts and export.replica.test.ts
- docs/THREAT_MODEL.md: one added row; docs/DECISIONS.md: lines at the end

## Do not change

- `REPORT_EXPORT_MS` (15 s) or any other limit; packages/db/src; the codes of the job and which are tried again; the expectations of the tests that are there; docs/contracts

## Interfaces

- The build on the copy gets a part of the export's time, one named constant with its reason (at most half); the rest belongs to the database itself. When the copy's part ends, during a read too and not only between reads, or a read of it refuses ("still being prepared", as today), the document is built again on the database itself with the time left.
- A read of the copy that is given up must not reject unhandled, and its result is never used: no figure, row or notice of the copy's build reaches the second file, and "Data as of" is absent from it (it says what was read).
- When no copy is usable from the first read on (`databaseOnly()`), the first build has the whole time as today: no export without a copy gets less time or is built twice.
- An export too large for the database itself still ends as `report_too_large` within the 15 s.
- Errors of the first build that are not the copy's fault keep their meaning: no second build for them.
- **Whose state decides** (accepted, order of today's design): membership, roles, attributes, configuration and policy are read on the database itself when the export runs; record values, and the conditions of rules on them, come from the copy, at most `REPORTING_MAX_LAG_SECONDS` behind, and the file says so with "Data as of". The added row of the threat model says this for report files (rows, figures, totals), its worst case (a record moved away or a field emptied within the lag, printed under rights given since), and names the test.

## Tests, names with these tags

- in export-reporting.test.ts, with a small `deadlineMs`: `copy-late-refusal:` the copy refuses its last read after most of its time: a file, equal to the one without a copy, without "Data as of"; `copy-slow:` a read of the copy that outlasts the export's time: the same, and the export ends within its time; `no-copy-time:` without a copy a build that takes more than half of the time still gives its file, built once
- in export.replica.test.ts `replica-rights:` with replay paused on the standby (`pg_wal_replay_pause()`, always resumed in `finally`): a role taken away counts at once; a record change not yet replayed shows the old value, with "Data as of" at or before the pause

## Done when

- `pnpm test packages/server/test/reports packages/server/test/isolation/reports.test.ts packages/server/test/isolation/reports-copy.test.ts` passes
- `pnpm test:replica` passes under its suite's 120 s. If the sandbox refuses the standby (exit code 3): the line `TS9CS05c: the local standby could not run in this sandbox` in docs/DECISIONS.md, and it is reported as not run
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass
- the report has `Verify: exit 0`, `Reused:`, `Deviations:`, `Red first:` (each new test's failure on the old code), `Replica:`

## Out of scope

- An empty table after a failed list read, the attributes in an output's version, a URL that spreads over several servers: findings in autobuild/FINDINGS.md.

## For the reviewer

Look for a mixed file (one part from the copy, one from the database without "Data as of"), an unhandled rejection of the read given up, a second build after an error that is not the copy's, and time taken from an export without a copy.
