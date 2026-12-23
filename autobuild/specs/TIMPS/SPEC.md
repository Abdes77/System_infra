# Spec of track TIMPS: intake preview, load and report

Part 40 (`docs/design/part-40.md`), the last of three tracks of the intake core. The detailed
design is `docs/design/part-40-core.md` ("the design" below; section numbers are its). This track
shows what an import would do, writes the records through T06C's import job, and reports every
row. Step ids are `TIMPSS01` to `TIMPSS13`. Migration `4005` only if one is needed. No online
step. Branch `claude/final-build-timps`. Needs: TIMPS1 in `main` (T06C is there); TIMPS2 in `main` before
step S11 (it builds at the same time). The chain rules are `autobuild/CHAIN.md` with the
differences of `autobuild/CHAIN_D.md`.

## Where the track starts

- TIMPS1 made the tables, projects, staging, the plan and the mark. `intake_runs`,
  `intake_links` and `intake_writes` are still empty of loads.
- T06C: `packages/server/src/jobs/records-import.ts` (the job, its events
  `records.import.done|fail|cancel`), `procedures/csv-import.ts` (`readHeader`, `readRow`,
  `dryCheck`, `mayImport`, `neutralise`, `restore`, `columnsOf`), `limits/bulk.ts`,
  `limits/quota.ts`. **No line of T06C's files changes, nor of `procedures/csv.ts`** (C3). The
  design read T06C as it was merged (`25c73fd5`); step S01 compares the table of C3 with `main` at
  its own start.
- There is no table `tenant.import_done`; `tenant.command_log` is what makes a row happen once. What
  a row became is read from the record's history (`writtenBy`, C3), not from that log.
- TIMPS1 made `settleRun` (5.4); this track adds the errors of an import to it.
- `pnpm verify` takes 1,150 to 1,370 s on a track's machine.

## Requirements

- **Q40.130 One row step.** `prepareRow` as 5.4 is the only code that turns a staged row into
  cells; preview and load both call it (C8). Empty cells follow C10.
- **Q40.131 Row identity.** Source ids, content keys and duplicates as C12.
- **Q40.132 References, people, options.** Resolved as 5.4; each failure has its own code; a
  target in another project or workspace, or one the person cannot read, is never written.
- **Q40.133 Preview.** `intake.preview.*` and the job as 5.3; it writes nothing but staging and its
  run; it says what it could not judge; a change of plan, options or staging makes it outdated.
- **Q40.145 What has no home.** `noHome` as 5.3 in the preview and the report: a test with a lead
  whose company, status and source have no field, and a table of products no type fits, finds each
  of them named with its counts, and `load.start` refuses until the person confirms `leaveOut` where
  something new would be needed.
- **Q40.134 Hand-over.** Batches of at most 1,000 rows as C2, C3 and 5.4, written in one
  transaction with their ledger rows. T06C's real job reads them in the tests, never a copy of it.
- **Q40.135 Load.** `intake.load.start` with the refusals of 5.4 in that order; the job as 5.4:
  settle, stop, prepare, hand over; self references in a second pass. Settling is a commit of its
  own before the next batch is prepared (between batches the load yields, 4.5: an export queued
  during a load ends before the load): a test loads two levels in which the last batch of the
  first level holds a target of the second, and stops the turn between the two commits.
- **Q40.136 Every row ends once.** Each row ends as created, updated, unchanged or skipped with a
  reason, also past T06C's first 100 errors (C9), also after a stop at any point. A run that ends
  `internal`, `stalled` or `restored` in the middle of a batch leaves no written row without its
  link: the next preview creates none of them again and undo finds them all. How an import ended is
  read from its row, never from the event's topic.
- **Q40.137 Never over a person's work.** C11, with both values of `onChangedHere`; an edit made
  between hand-over and write is counted as `changed_during`.
- **Q40.138 Rights of the moment.** Plan, targets and access are checked again at every hand-over;
  losing a right or the membership ends the run and no later row is written.
- **Q40.139 Quotas and billing stage.** `records.count` at the start of a load, no
  write while the stage is `restricted` or `shut`.
- **Q40.140 Report.** `intake.report.*` as 5.5; the sums agree; money sums of the source stand
  beside those read back; the skipped rows, corrected and sent again, become records once.
- **Q40.141 Notices.** `intake.finished` and `intake.failed` as 4.4, once a run.
- **Q40.142 Isolation and permissions.** K1 rows for the new procedures and jobs; attack cases 2,
  4, 5, 6, 7, 13, 14, 16, 17 and 18 (the load half) of section 6; the K2 matrix for preview and load.
- **Q40.143 The whole path.** One test from a file of TIMPR's fixtures through proposal, preview,
  load, report and undo: the workspace is as before, no workflow ran.
- **Q40.144 Documents.** The lines of the acceptance step.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KIMP1b every row ends | 100 % of the rows of the fixture files; sums agree | `pnpm test packages/server/test/intake/report.test.ts` |
| KIMP3 rights | attack cases refused; K1 and K2 whole | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |
| KIMP4 exactly once | 100 seeded stops in a load of 5,000 rows: 0 duplicates, 0 lost | `ERP_SLOW_TESTS=1 pnpm test packages/server/test/intake/load-once.slow.test.ts` |
| KIMP5 speed | 100,000 records with references within 60 minutes, their preview within 10 | `pnpm kpi:intake --gate` (new) |
| KIMP6, KIMP17 | undo and silence over a real load, as in the design section 9 | `pnpm test packages/server/test/intake/whole-path.test.ts` |
| KIMP7 effort | at most 3 decisions from file to finished preview | the same test |
| K3, K6 | not worse than at the start | `pnpm kpi:k3 --gate`, `pnpm kpi:k6 --gate` |

If KIMP5 misses its target, the step reports the measured figure and what takes the time; the
target may then be set again by the chain session, as the KPI table of `part-40.md` says, never by
the builder.

## What changes for people using the app

Nothing while the key `intake.core` is off. With it on, a person can import files of many record
types with references, see the result before anything is written, and get the skipped rows back.

## Independent review

Step TIMPSS12, by an agent that did not see the work (opus at high; its line in
`autobuild/FABLE_OWED.md`): the TIMPS points of section 6 of the design. The load writes with a
person's rights from a job, so the track does not merge without it.

## Frozen clauses changed

None. If one seems needed, stop and report.

## Out of scope

- New types, fields, options and people (TIMPC); matching by a field, `intake.changes`, cut-over
  (TIMPD, T09F): `match.by = 'field'` stays refused; attachments (TIMPF); platforms (TIMPV1).
- Setting the owner of a record (C13).
- Any screen (builder rule 16): the lines of section 7 marked [TIMPS] go to
  `autobuild/UI_DEFERRED.md`.

## Decisions taken by default

C2 to C4, C8 to C14 of the design, with their reasons there.

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIMPSS01 | What exists | build | A report: C3's table compared with T06C as merged, what is reused, no new npm package (rule 14); the `records.count` line in `QUOTA_SITES` | opus, medium | opus, medium | Q40.139 |
| TIMPSS02 | Attack cases and matrix first | test | Cases 2, 4 to 7, 13, 14, 16 to 18; `matrix/part-40.test.ts` and its oracle; failing until S03 to S10 | opus, high | opus, high | Q40.142 |
| TIMPSS03 | The row step | build | `intake/rows.ts`: `prepareRow`, `source_key`, `intake_keys`, cells | opus, high | opus, high | Q40.130, Q40.131, Q40.132 |
| TIMPSS04 | Preview job | build | `jobs/intake-preview.ts`, `intake/preview.ts` | opus, high | opus, high | Q40.133, Q40.137 |
| TIMPSS05 | Preview procedures | build | `contract/intake/load.ts`, `procedures/intake/load.ts`: `preview.*` | opus, medium | opus, high | Q40.133, Q40.145 |
| TIMPSS06 | Hand-over | build | `intake/hand-over.ts`, tested against T06C's job | opus, high | opus, high | Q40.134 |
| TIMPSS07 | Settling | build | `intake/settle.ts`: written, refused, open; links; `changed_during` | opus, high | opus, high | Q40.136 |
| TIMPSS08 | Load | build | `load.start`, `jobs/intake-load.ts` with levels, second pass, cancel, failures, stuck runs in the sweep | opus, high | opus, high | Q40.135, Q40.138, Q40.139 |
| TIMPSS09 | Report and notices | build | `intake/report.ts`, the phase `verify`, the skipped rows, the two notice kinds; KIMP1b | opus, high | opus, high | Q40.140, Q40.141 |
| TIMPSS10 | Exactly once, and speed | test | KIMP4; `tools/kpi/intake.mjs` with its `package.json` line; KIMP5; repairs they call for | opus, high | opus, high | Q40.136 |
| TIMPSS11 | The whole path | test | `whole-path.test.ts` with undo, silence and the count of decisions | opus, high | opus, medium | Q40.143 |
| TIMPSS12 | Harden: independent review | harden | Findings repaired, each with a test; K1, K2 whole | opus, high | opus, high | Q40.130 to Q40.143, Q40.145 |
| TIMPSS13 | Acceptance and documents | accept | `pnpm accept:run --only verify,check:selftest --strict`; the KPIs; ARCHITECTURE, BUILD_REPORT, HOWTO ("Load many records from the server"), HUMAN_TODO (section 8 of the design), DECISIONS, UI_DEFERRED; the "ready" message with its `Deploy:` line (nothing, unless 4005 was used) and the deleted-files reading | sonnet, medium | opus, medium | all |

What proves each step, beside the gates below (`T` is `packages/server/test`):

| Step | Command |
| --- | --- |
| S01 | `pnpm test T/limits`; `node tools/checks/quota-sites.mjs` |
| S02 | `node tools/verify.mjs --only typecheck`; the new cases run and fail for the missing procedures, listed in the report |
| S03 | `pnpm test T/intake/rows.test.ts` |
| S04 | `pnpm test T/intake/preview.test.ts` |
| S05 | `pnpm test T/intake/preview-procedures.test.ts`; cases 7 and 13 |
| S06 | `pnpm test T/intake/hand-over.test.ts` (T06C's real job) |
| S07 | `pnpm test T/intake/settle.test.ts` |
| S08 | `pnpm test T/intake/load.test.ts`; cases 2, 4, 5, 6, 16, 17 and 18 |
| S09 | `pnpm test T/intake/report.test.ts`; case 14 |
| S10 | KIMP4 and KIMP5 |
| S11 | `pnpm test T/intake/whole-path.test.ts` |
| S12 | `pnpm kpi:k1 --gate`; `pnpm kpi:k2 --gate` |
| S13 | the commands in its row |

Order: as numbered. S11 waits for TIMPS2 in `main`; S12's reading may begin before that. The gates
of the build steps are the step's own checks plus `node tools/verify.mjs --only typecheck`,
`--only lint`, `--only check` and the report line `Verify: exit 0` (`autobuild/CHAIN_C.md`,
difference 8).
