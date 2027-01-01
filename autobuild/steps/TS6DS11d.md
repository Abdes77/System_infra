# TS6DS11d · Archive runs beside a move, and two alert rules

Group 2. **This step builds two briefs**: this one, and all of `autobuild/steps/TS6DS11c.md` (its "Outcome", "Owns" and "Done when"
hold in full; its reports are this step's). Both change `packages/server-admin/src/lifecycle`; one review and one full verify cover both
(order 1031). Build the alert rules first.

## Outcome

Archiving of old audit months goes on working while a tenant exists in two databases, and keeps every row
(Q30.57). Today it would not: the archive copies the rows of the tenants whose `database_id` is the database
(`packages/server-admin/src/lifecycle/archive.ts`), but the owner's drop counts the rows of **every** tenant in
the part (`dropArchivedPartOn` in `packages/db/src/dated-parts.ts`). For the seven days an old copy stays, or
for an `incoming` copy, the drop ends `failed` `unexpected_rows`, and it does so too when a cleaning removes
rows after the run was `copied`.

- An archive run of a database is not claimed for a part, and `finishArchiveRuns`
  (`packages/db/src/archive-drop.ts`) answers `waits`, `for: 'move'`, as it does for a deletion, while a move
  that is not `done`, `aborted` or `failed` has the database as its source or target and has started to copy. `finishRun`
  asks where it asks `deletionsOf`: before the mark `dropping`, and again after `unexpected_rows`. Its lease is checked at
  each write (`lost`): a wait gives the lease back as the wait for a deletion does (`release` after the mark), so a mark
  it found stays.
- The other way round, a cleaning or an abort (`packages/db/src/copy/clean.ts`) does not call `emptyTenant` while a
  run of that database is `running` or `copied` and its `expected` names the tenant; it asks again before each table
  (`beforeTable`), and the runner goes on with other work and comes back. The purge itself (`purge.ts`) is not
  changed.
- **No wait in a circle.** Taken word for word the two rules above can wait for each other for ever: a run of the source that was
  `copied`, with the tenant in its `expected`, before the move began to copy waits for the move, and the cleaning waits for the run.
  From `switched` until its cleaning begins to empty it, the old copy is whole and takes no write, so such a run may finish then,
  and the cleaning follows. And with a third: the run also waits for an open deletion of the tenant (`deletionsOf`), which waits for
  the move. A deletion that waits for a move before its line has removed nothing and cannot pass the line meanwhile: it does not
  hold this run back. Prove both; if one does not hold, find another order that ends and say why in the report.
- `pnpm db:parts` says it: `waits` with `for: 'move'` gets its text in `WAITS` of `tools/db/parts.mjs` (without one the
  line prints `undefined`). A run whose database the command has no URL of keeps its own line
  (`unreachedArchiveRuns`), whether a move is open or not.
- A run that already ended `failed` for this reason is not repaired here: the runbook of T11F says how it is run
  again.
- The preflight's `archived_month` stays.
- **From TS6DS08b and its review** (autobuild/reports/TS6DS08b.md, .review.md). The wait of a cleaning for an archive run answers `at` (as `later` does) with a code that is not in
  `NEEDS_PERSON` of `tools/db/move-watch.mjs`, or the watch leaves that move alone.

## Read

- `packages/server-admin/src/lifecycle/archive.ts` (header, `configuredOf`: which databases it
  reaches, `claimRun`, the walk over tenants), `packages/db/src/archive-drop.ts` (`deletionsOf`, which leaves out paused
  deletions, `finishRun`, `unreachedArchiveRuns`), `tools/db/parts.mjs` (`WAITS`, `formatArchiveRun`), `packages/db/src/dated-parts.ts`
  (`dropArchivedPartOn`)
- `packages/db/src/copy/{clean,move}.ts`, `packages/db/src/move-guard.ts`
- `packages/server-admin/test/lifecycle/archive.test.ts`, `packages/db/test/lifecycle/{archive-finish.test,support}.ts`

## Owns

- `packages/server-admin/src/lifecycle/archive.ts` and `packages/db/src/archive-drop.ts` (the wait only),
  `packages/db/src/copy/clean.ts`; `WAITS` in `tools/db/parts.mjs` with a case in
  `packages/db/test/dated/parts-cli.test.ts`; `packages/db/test/copy/archive-beside-move.test.ts` and, where a part must
  really be dropped, `packages/db/test/lifecycle/archive-drop.slow.test.ts` (one case); a case in
  `packages/server-admin/test/lifecycle/archive.test.ts`

## Done when

- `pnpm test packages/db/test/copy packages/server-admin/test/lifecycle/archive.test.ts
  packages/db/test/dated/parts-cli.test.ts` and `ERP_SLOW_TESTS=1
  pnpm test packages/db/test/lifecycle/archive-drop.slow.test.ts` pass: a part 14 months old with rows of the
  moved tenant, on the source and on the target: the run waits, the cleaning or the switch and cleaning end the
  wait, then the part is archived and dropped, and every audit row of the tenant is in exactly one of the live
  tables or a retained file; a `copied` run holds the cleaning back; and the two circles above end by themselves, the
  second with a closed tenant whose deletion then ends `done`
- the report has `Plan changes needed:` for the briefs TS6DS12 to TS6DS16, or "none" (this step closes the
  milestone; its kind is `integrate`)
- typecheck, lint and check pass, and the report has the line `Verify: exit 0` (added by the coordinator)

## Out of scope

- What archiving keeps and for how long; the hourly tick itself.

## Rules of every step of this plan

- Orders of 25 December 2026. (679) No `URL.canParse` in code you add or change: `new URL` in a try. (685) The repository is
  public: a fault of sign-in, permissions, isolation or money that is not yet repaired in `main` is written in reports,
  documents and commits only as number, area, severity and who repairs it, never with the steps to use it. (684) A new job
  names what it does in an account that does not pay: `account: 'waits' | 'drops' | 'records' | 'settles'` of `defineJob` (check `job-account`).
- Known red in `main`, not this track's (run that file once more alone, name both results, weaken nothing):
  `records/test/rollup/store-answer`, `records/test/owner/stored-totals`,
  `server/test/billing-stage/states`, `intake/test/plan-size`, `server/test/isolation/resolved-cache` (set-up),
  `export-delete.test.ts` and `isolation/cross-cutting.test.ts` (sign-in cases at 5,000 ms), KINB9,
  `ads-text/test/hardening`, `server/test/knowledge/profile`, `tools/db/prune-test-tenants` (120 s),
  `server/test/assistant-files/readers.test.ts` (2 s), `server-admin/test/restore/import-schedules.test.ts` (A10),
  `server/test/isolation/schedule.test.ts` (TSCH2 attack 13).
- Start the database first: `pg_ctlcluster 16 main start`. Nothing runs against a hosted database.
- Run tests only as `pnpm test <path>` from the repository root: vitest started inside a package folder leaves
  files behind that break lint.
- **Builder**: after your last change run typecheck, lint, check and the step's own tests, each exit 0, and report each with its
  exit code. The full verify is NOT run or awaited by you: the coordinator runs it once on your final tree (all parts of
  `tools/verify.mjs` with the eight test shards here, or every job green on GitHub on the track's draft pull request) and adds the
  line `Verify: exit 0` to your report. So write `STATUS: DONE` with your own results, and never the line `Verify: exit 0`. No
  test, check, limit or timeout is loosened, skipped or retried to get there.
- Run on their own, the independent checks go at the same time in one call (`pnpm typecheck`, `pnpm lint`, `pnpm
  check`; read each exit code). Two vitest processes never run at once: a full verify, `pnpm test` and `pnpm kpi:k1`
  each are one.
- **A reviewer** never runs or awaits a full verify. Who changed nothing outside `autobuild/` writes the line `No changes needed.`
  alone on its line, then what was checked. Who changed something runs typecheck, lint, check and the tests of what changed, and
  says that the coordinator runs the full verify and adds `Verify: exit 0`. The gate looks for one of the two lines.
- Before the report, `ps -ef | grep -c "[v]itest"` prints 0 and every process you started has ended.
- No new screen and no new browser test: this track's two screens were put off before 23 December 2026 and are built
  by part 59 (TUI20, TUI24), as configured pages made of blocks (`autobuild/RULES.md`, rule 17).
- Every `postgres(` call names `types: JSON_TYPES` (`packages/db/src/json-types.ts`; the check `json-types`; `connect`
  of `migrate.ts` has them). A JSON text given for `$n::jsonb` is stored as the document: encode once, and a test reads
  `jsonb_typeof`. Every `fc.assert` of an async property is awaited.
- A decision is one line at the end of `docs/DECISIONS.md`, `- <step id>: …`, under `## Final build, track
  TS6D`.
- Tests: own tenants and databases, no assertion on a shared total, no case over 5 s, nothing left behind.

## For the reviewer

Fable, high: two processes that delete a tenant's rows by database wait for each other here. Check that no order of a
move, a cleaning, an abort and an archive run drops a part or empties a copy whose rows are not kept elsewhere, that
neither waits for the other for ever, and that the wait is asked in the database the delete runs in. **If the
account's Fable usage is 70 % or more**, an Opus high review that saw none of the work covers exactly these points;
the orchestrator then adds the line to `autobuild/FABLE_OWED.md`.
