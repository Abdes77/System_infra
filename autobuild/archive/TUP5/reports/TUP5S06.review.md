# TUP5S06 · Review: the audit log keeps quiet

The code is right as built; no file under `src` changed. One test claimed more than it proved and is repaired. One small disclosure outside this step's rule is named below and left as it is.

## Found

1. **Minor, fixed (test).** `quiet totals: the end of a dry run writes the tenant's row and its event without them ...` looked at the row and the staff row, never at the event its title names. It now reads the event `tenant.restore.previewed` from the outbox and holds its payload to the cut totals. With the full sums planted in the event alone the case goes red. File: `packages/server-admin/test/logs/quiet.test.ts`.
2. **Minor, not changed.** The row `lifecycle.sweep` tells an admin how many events of the old outbox table were deleted, all topics in one number. In a database whose log flag is still `legacy`, that number would include events `personal.changed` of 14 days earlier, so on a quiet day it could hint that somebody did something, without saying who or what. It is not a count by table or topic, so the brief's cut does not cover it. A new database starts on `v2` and `1150_logs_switch` moves the others; events of `v2` go with their day's part and leave no such row. It holds as long as no database runs the personal layer on the flag `legacy`.

No fault found in: the predicate (never null, the exceptions, other groups), its place in the shared `where`, page length and cursor, the cut of a restore's row, the preview's totals, the two decisions about the reader and the object kind. Nothing is a stub, nothing outside the step's paths changed, no old test changed.

## What was run

Ran: `cases packages/db/test/logs/quiet.test.ts` 11 passed (rule 9, plan 1 met); `cases packages/server/test/personal/audit-quiet.test.ts` 15 passed; `cases packages/server-admin/test/logs/quiet.test.ts` 6 passed, and 6 passed again after my change to packages/server-admin/test/logs/quiet.test.ts; the brief's `pnpm test` list 14 files, 149 passed; `ERP_CONTRACT=1 ... packages/server/test/isolation/audit-log.test.ts` 9 passed; `surface` passed; `verified TUP5S06` passed before my change (exit 0 in 2330 s, tree 35ea35ed28bfb2c2); after it `verify.mjs --only typecheck`, `--only lint`, `--only check` each ok. The full verify was not run again: only that one test file changed. With this report in place `reviewed TUP5S06` and `verified TUP5S06` pass (1 changed test file run there and green).

The machine stopped during the review. The `cases`, the list of 14 files and the isolation file ran before that, on the same source tree; the two first planted faults too; the other faults, the change and the three `--only` checks came after it.

Planted: `coalesce` removed: 8 red in the db file, 13 in the API file, 1 in the staff file; condition only in the branch of the id window: 1 red (`quiet rule: with dates both branches ...`), the API file green; condition only in the other branch: 1 red in the db file, 3 in the API file; `auditItems` with `'staff'`: 12 red; filter after the page was read: 3 red in the db file, 5 in the API file (`a page of 50 ...`, `the cursor walks ...`); `setAside` not lowered: 3 red; the preview without `forTenant`: 1 red (`quiet totals: the end of a dry run ...`); staff list as `'tenant'`: 2 red; default `'staff'`: 1 red (`whoever names no reader ...`); my own: topics cut by `personal` without the dot: 2 red; topics not taken out of the preview's `setAside`: 2 red; the restore cut only for readers without `customize`: 3 red; rows of the sweep and erasure let through: 1 and 4 red; the second rule only for the two known `ai.` actions: 1 and 1 red; the staff row of a run with the tenant's totals: 1 red; the event with full sums: green (6 of 6) with the builder's test file, 1 red with mine.

Each fault was taken back after its run; `git diff --stat` then showed only `autobuild/state.json` (not mine), and at the end that and the one test file.

## Who reads what

Callers: `auditListQuery` is called by `readAuditPage` and re-exported by the staff `procedures/audit.ts` for tests; `readAuditPage` by `auditItems` (`'tenant'`) and the staff `audit.list` (`'staff'`); `auditItems` by `audit.list` and `routes/audit-export.ts`; `auditDetails` by `auditItems` only; `hiddenFromTenant` by `auditListQuery` only and not exported from the package; `reportTotals` by `finishedRow` (staff log, full), `finishingPhase` (`forTenant`) and `tools/tenant-restore/cli.ts` (staff command, full); `auditPartRows` by `lifecycle/archive.ts` only, the staff archive, which must hold every row.

Whether a `personal.changed` row can show to an admin of a tenant by another way:

- `audit.list`, its export and both in a support session: no; the one reader, as `'tenant'`.
- `auditDetails`: works on rows already filtered; `requestId` is a column of these rows and no filter of the list. The staff names are asked for the ids of the filtered page only.
- Record history: no; it reads the history of one record, and a personal change writes none.
- `experiments/staff-read.ts`: looks for its own action and answers yes or no to the staff side.
- Change feed: `visibleChanges` skips a row written for another user; `feed.all` of a restore gives `all: true` and no payload, so the uncut detail in the event `tenant.restore.applied` stays inside.
- Outgoing webhooks: only the topics defined in `webhooks/events.ts`; neither `personal.changed` nor the restore's is one.
- Usage and quota: counters of requests in `platform.usage_daily`; a search of the usage and billing code found no reader of the audit tables.
- `job.retry` by staff names a job, not an event's topic; a personal job queued at a user's change would show there by name. None exists; the note in docs/DECISIONS.md about `job.personal.*` covers the same later step.
- Counts: `COUNTS_OF_ALL.totals` counts stored totals and records; `totals.marked` of a restore is the number of stored totals switched off. Neither holds a number of personal rows.
- The full export `tenants.export` holds the rows, as the design decided.

Time of an empty filtered page, measured over HTTP with a scratch test, since removed (50 readings each, filter by a person with only hidden rows against a person who never existed): no hidden rows p50 17.1 against 16.1 ms, 200 hidden 15.3 against 14.7 ms, 10,000 hidden 17.6 against 17.3 ms. The difference is within the scatter of the readings even inside one machine: nothing worth naming.

Quiet p95 taken again: the reader's first page behind 10,000 hidden rows p50 3.1 ms, p95 4.4 ms; over HTTP p95 26.2 ms; target 200 ms.

Read: whole: the brief, the builder's report, the diff, `packages/db/test/logs/quiet.test.ts`, `packages/server/test/personal/audit-quiet.test.ts`, `packages/server-admin/test/logs/quiet.test.ts`, `packages/server/src/routes/audit-export.ts`, `packages/server/src/jobs/lifecycle-sweep.ts`; in part: `packages/db/src/logs.ts`, `packages/server/src/procedures/audit.ts`, `packages/server-admin/src/procedures/audit.ts` and `jobs.ts`, `packages/server-admin/src/restore/engine.ts`, `swap.ts` and `count.ts`, `packages/server/src/feed/filter.ts`, `packages/records/src/store/history.ts`, `packages/server/src/experiments/staff-read.ts`, section 9 of `docs/design/part-47.md`.

No frozen contract file changed. No file was copied from elsewhere.
