# TS9CS05c · The copy never costs an export its file

## Outcome

A report export that would succeed on the database itself also succeeds when a reporting copy is configured, however slow, hung or unprepared that copy is (the one exception is under "Accepted"), and one
that succeeds on the copy today still does. What a file may say of rights and record changes on a copy that is behind is written down and pinned by a test. Found by the second independent review of
TS9CS05a (25 December 2026, by reading; prove each fault with a red test first).

## Read

- autobuild/steps/TS9C-common.md
- packages/server/src/reports/export.ts (whole, as TS9CS05b left it), packages/server/src/reporting-as-of.ts (`databaseOnly()` is true only once a transaction began), packages/server/src/jobs/reports-export.ts
  (which codes end a row at once; any other error is tried again)
- packages/server/src/print/load.ts: `PrintDeadlineError`, `inTime`, `whyEmpty`. The deadline is looked at only between reads, and the loader swallows errors of the store (`get`, labels, formulas; a
  list becomes empty), so an error thrown by a store ends no build: what happened is kept in a flag beside the store, as `noticingRefusal` does
- packages/db/src/tenant-db.ts (`read` of a reporting handle, `copyRouteOf`, `inTenantTransaction`, `rerunCause`, the statement times), packages/db/src/reporting.ts (`reportingState`) and
  packages/db/src/tenant-work.ts (the cap: 4 places per tenant and process, a wait of 2 s, `TenantBusyError`): read only
- packages/server/test/reports/export-reporting.test.ts (the seam, `copy-preparing:`), export.replica.test.ts, packages/db/test/reporting.replica.test.ts (`onStandby`, the case "a standby that is behind")
- `grep -n 'Reporting copy (track TS9A)' docs/THREAT_MODEL.md` (that row); `grep -n 'TS9A-F5' autobuild/FINDINGS.md`

## Owns

- packages/server/src/reports/export.ts, packages/server/src/reporting-as-of.ts
- added cases, and what they need in the seam and the helpers, in packages/server/test/reports/export-reporting.test.ts and export.replica.test.ts
- packages/db/test/replica-support.ts and packages/db/test/reporting.replica.test.ts: only `onStandby` moved from the second to the first and exported (one implementation; no case changes)
- docs/THREAT_MODEL.md: one added row, right after the row "Reporting copy (track TS9A)"; docs/DECISIONS.md: lines at the end

## Do not change

- `REPORT_EXPORT_MS` (15 s) or any other limit; packages/db/src; the codes of the job and which are tried again; the expectations of the tests that are there; docs/contracts; what the CSV export does
  (procedures/csv.ts uses `trackingAsOf` too)

## Interfaces

**Two whole builds, never a mixed one**

- The build on the copy has a part of the export's time to itself: `REPORT_COPY_SHARE`, one named constant with its reason: a third of the export's time, counted from its start (never more than half). When
  that part ends, during a read too and not only between reads, or when a read of the copy refuses ("still being prepared", as today), the document is built again on the database itself with the time left.
- **A copy that is only a little slow loses nothing.** At the end of its part the copy's build is not stopped: it goes on beside the second one, and the first of the two that gives a whole document is the
  file. Without this an export that needs 9 s on the copy and 9 s on the database itself, which works today, would fail. A build that was refused gives no document.
- The other build is then given up: it must not reject unhandled, and its result is never used: no figure, row, notice or `asOf` of one build reaches the file of the other. "Data as of" is in the file of the
  copy's build and absent from the one of the database itself (it says what was read).
- Errors of the first build that are not the copy's fault keep their meaning: no second build is begun for them. Once the second build runs, it has the last word: an error of the copy's build is dropped, and
  an error of the second is the export's error, unless the copy's build gives its document before the deadline.
- An export never waits for the copy past its deadline. An export too large for the database itself still ends as `report_too_large` within the 15 s: a build on the database itself ends at its deadline
  exactly as today (between reads; no new race against a read of the database itself, whose lost connection must stay an error that is tried again).
- Timers are cleared when the export ends.

**No copy, no change**

- When no copy is usable from the first read on (`databaseOnly()`), the first build has the whole time as today: no export without a copy gets less time or is built twice.
- At the end of the part no transaction may have begun yet (a wait for a place of the cap, a connection or the check of the copy): `databaseOnly()` is false then without any copy. Only in that case ask
  `reportingState` (`@erp/db`) for the tenant's database id (`tenant_runtime` was read already): with `not_configured` the first build goes on alone. Do not ask it earlier: tests count the probe's calls.

**What a read that was given up may cost**

- `trackingAsOf` gets a way to give the handle up. From then on it opens no transaction, a run that begins (the rerun on the database itself after a conflict or a lost connection too) ends before its first
  statement of the store, and a running one ends at its next `tx.query`. The statement that is running cannot be cancelled from here: it keeps one connection of the copy's pool and one place of the tenant's
  cap until its own limit (30 s in the worker), and a connection that never answers `begin` keeps them until the network gives up.
- So they may not add up: while such a read of a tenant has not ended in this process, that tenant's next export asks no copy and is built once, on the database itself, with the whole time. The entry goes
  when the read settles, whichever way.
- Side by side the two builds take up to two places of the cap. A read refused with `TenantBusyError` while both run must not become an empty table in a file: a build that met one gives no document, and when no
  other document comes the export fails with that error (tried again, as today for totals).

**Whose state decides** (accepted, order of today's design)

- Membership, roles, attributes, configuration and policy are read on the database itself when the export runs; the process keeps roles and attributes for up to 30 s (context.ts), with or without a copy.
  Record values, links between records, and the conditions of rules on them come from the copy, at most `REPORTING_MAX_LAG_SECONDS` behind, and the file says so with "Data as of".
- The added row of the threat model says this for report files (rows, figures, totals, stored totals), its worst case (a record moved away or a field emptied within the lag, printed under rights given
  since), and names the test: `replica-rights:` in `packages/server/test/reports/export.replica.test.ts` (full path; `node tools/checks/findings.mjs` reads the table).

**Accepted, one line in docs/DECISIONS.md**

- An export that needs more than two thirds of its time on the database itself, while a copy that counts as usable hangs, still ends as `report_too_large`: both do not fit in 15 s. The check of the copy
  (every 10 s, limit 2 s) and the rule for a tenant's next export keep this short. Another line: the share, the two builds side by side, and what a read given up costs.

## Tests, names with these tags

In export-reporting.test.ts, xlsx only (the format plays no part in the build). The seam gets a way to hold a chosen read, before its transaction or inside it, on the copy or on the database itself, until the
test lets it go; `exported` takes a `deadlineMs`. Take 6 to 9 s, so that a loaded machine still leaves the second build seconds. Every case lets go in `finally` and waits until the held
read has settled, before the next case and before `endReportingPools`. A test process ends a transaction after 5 s, the worker after 30 s: stub `TENANT_TX_LIMIT_MS` with `30000` where a read is held inside its
transaction, else that limit ends the read, the loader takes the failed list for an empty one and the copy's build gives a file.

- `copy-late-refusal:` the copy refuses its last read 50 ms before the export's deadline: a file, equal to the one without a copy, without "Data as of"
- `copy-slow:` a read of the copy that outlasts the export's time, once held inside its transaction and once before it: the same, and the export ends within its time
- `copy-little-slow:` a read of the copy takes longer than the part while the reads of the second build are held: the file is the copy's, whole, with "Data as of", and equals the plain one but for that line
- `copy-given-up:` after `copy-slow` has its file, the held read is let go, once to go on and once to fail with a lost connection: no further statement of the store runs, on the copy or on the database
  itself, and nothing rejects unhandled. While it is still held, a second export of the tenant asks no copy, is built once and gives the plain file; after it has settled, the next export reads on the copy again
- `copy-cap:` `setTenantWorkLimit` with one place, enforced, and a short `setTenantWorkWaitMs` (both put back in `finally`), a read of the copy held inside its transaction: the export rejects with
  `TenantBusyError` (at its deadline: until then the copy's build may still give its document) and gives no file with an empty table
- `copy-own-error:` an unexpected error of a totals read on the copy before the part ends: the export fails with that error; the store of the database itself was never asked
- `no-copy-time:` without a copy a build that takes more than half of the time still gives its file, built once: its first read held before its transaction begins, and a later one held

In export.replica.test.ts:

- `replica-rights:` after `caughtUp()`, with replay paused on the standby (`pg_wal_replay_pause()` through `onStandby`; wait until `pg_get_wal_replay_pause_state()` is `paused`; always resumed in `finally`:
  the files after this one need the standby): a role taken away on the database itself (`setUserRoles`, then `resetLoaderCaches()` for the 30 s) counts at once, its field is gone from the file; a record
  change not yet replayed shows the old value; every read ran in recovery, with `tx.asOf` at or before the pause, and "Data as of" says that time (the line has minutes only, so compare `tx.asOf`)

## Done when

- `pnpm test packages/server/test/reports packages/server/test/csv packages/server/test/isolation/reports.test.ts packages/server/test/isolation/reports-copy.test.ts` passes
- `pnpm test:replica` passes under its suite's 120 s. If the sandbox refuses the standby (exit code 3): the line `TS9CS05c: the local standby could not run in this sandbox` in docs/DECISIONS.md, and it is reported as not run
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass
- the report has `Verify: exit 0`, `Reused:`, `Deviations:`, `Red first:`, `Replica:`. `Red first:` gives the failure of `copy-late-refusal:` and `copy-slow:` on the old code; the other cases pin what holds
  today or what only the new code has: it says so for each and never claims a red run that was not seen

## Out of scope

- An empty table after a list read that failed for another reason, the attributes in an output's version, a URL that spreads over several servers: findings for autobuild/FINDINGS.md, not this step's work.
- Cancelling a running statement of a read that was given up (it needs packages/db/src).

## For the reviewer

Look for a mixed file (one part from the copy, one from the database without "Data as of"), an unhandled rejection of the build given up, a second build begun after an error that is not the copy's, time taken
from an export without a copy, an export that waits for the copy past its deadline, and reads given up that add up for one tenant.
