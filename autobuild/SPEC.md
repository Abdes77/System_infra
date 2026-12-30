# Spec of track TIMPS: intake preview, load and report

Part 40 (`docs/design/part-40.md`), the last of three tracks of the intake core. The detailed
design is `docs/design/part-40-core.md` ("the design" below; section numbers are its). This track
shows what an import would do, writes the records through T06C's import job, and reports every
row. Step ids are `TIMPSS01` to `TIMPSS13`. No migration (if one is needed: 4008; TIMPS2 has 4007), no online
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
- `pnpm verify` takes 3,000 to 3,480 s on this machine.
- T06C has grown since the design (`match_field_id`, `schedule_id`, `started_by_staff`, legal entities, document tables, a
  version on a line, `imports/start.ts`); S01 compared it: `autobuild/reports/TIMPSS01.md`.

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
  something new would be needed, and names each unused column and each unmapped table.
- **Q40.134 Hand-over.** Batches of at most 1,000 rows as C2, C3 and 5.4, one action a batch (new
  rows `create`, updates `upsert`; "Decisions"), written in one transaction with their ledger rows. T06C's real job reads them in the tests, never a copy of it.
- **Q40.135 Load.** `intake.load.start` with the refusals of 5.4 in that order; the job as 5.4:
  settle, stop, prepare, hand over; self references in a second pass. Settling is a commit of its
  own before the next batch is prepared (between batches the load yields, 4.5: an export queued
  during a load ends before the load): a test loads two levels in which the last batch of the
  first level holds a target of the second, and stops the turn between the two commits.
- **Q40.136 Every row ends once.** Each row ends as created, updated, unchanged or skipped with a
  reason, also past T06C's first 100 errors (C9), also after a stop at any point. A run that ends
  `internal`, `stalled` or `restored` in the middle of a batch leaves no written row without its
  link: the next preview creates none of them again and undo finds them all; the one exception is an
  import that a restore took away together with its ledger rows ("Decisions"). How an import ended is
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
| KIMP6, KIMP17 | undo and silence over a real load, as in the design section 9 | `pnpm test packages/server/test/intake/load-undo-path.test.ts packages/server/test/intake/load-path.test.ts` |
| KIMP7 effort | at most 3 decisions from file to finished preview | `load-path.test.ts` |
| K3 | not worse than at the start | `pnpm kpi:k3 --gate` (K6 belongs to TIMPSB: this half touches no client code) |

If KIMP5 misses its target, the step reports the measured figure and what takes the time; the
target may then be set again by the chain session, as the KPI table of `part-40.md` says, never by
the builder.

## What changes for people using the app

Nothing while the key `intake.core` is off. With it on, a person can import files of many record
types with references, see the result before anything is written, and get the skipped rows back.

## Independent review

Step TIMPSS12a, by an agent that did not see the work (opus at high; one line for the track in
`autobuild/FABLE_OWED.md`): the TIMPS points of section 6 of the design. What load and undo do to each
other is attacked in TIMPSS11. The load writes with a
person's rights from a job, so the track does not merge without it.

## Frozen clauses changed

None. If one seems needed, stop and report.

## Out of scope

- New types, fields, options and people (TIMPC); matching by a field, `intake.changes`, cut-over
  (TIMPD, T09F): `match.by = 'field'` stays refused; attachments (TIMPF); platforms (TIMPV1).
- Setting the owner of a record (C13).
- Any screen: part B, `autobuild/specs/TIMPSB/`. `UI_DEFERRED.md` gets no new row.

## Decisions taken by default

C2 to C4, C8 to C14 of the design, with their reasons there; C4 as changed under "Decisions".

## Two pull requests

- **A, this plan: the server.** It lands alone as soon as it is closed, with its own acceptance, K1, K2 and documents, and its message says what B still brings. No step of A depends on B.
- **B, the import page** `/settings/data-imports`, after A as a run of its own: `autobuild/specs/TIMPSB/`, blocks first, with K6 and the review's point on screens. Until B is there an import runs only through the API, and the key `intake.core` stays off.
- The run **pauses before S11** until TIMPS2 is in `main`. If all else of A is done and TIMPS2 is not, the coordinator tells the chain session and it decides.
- When S09b closes, the contract of preview, load and report is stable: the coordinator tells the chain session, so that waiting tracks may start with `claim --early`.

## Steps, files and full runs

Steps run one after another in this tree, in this order; no worktrees. A step is built, checked, reviewed and committed before the next. Reviews are Opus at high.
Ruling (board order 159): only steps that own **different** files, each reviewed, share one full `pnpm verify`, on the commit that holds them all. So there are three full runs. `timps-gate.mjs` holds the exact lists (`OWNS`, `GROUPS`): `groups` proves that no two steps of a run share a file; `owns <id>`, in every gate from S02 on, proves that a step kept to its list.

| Step | Code files owned (`S` = packages/server/src, `T` = packages/server/test) | Build | Full run |
| --- | --- | --- | --- |
| S01 What exists | none | sonnet, medium | none, no code |
| S02 Attack cases and matrix | T/isolation/intake.test.ts, intake-cases/{preview,load,report,ready}.ts; matrix/part-40-load{.test,-oracle}.ts | opus, high | 1 |
| S03 The row step | S/intake/rows.ts, its test | opus, high | 1 |
| S07a Silence | S/intake/mark.ts, S/jobs/webhooks-fanout.ts, mark.test.ts, fanout.test.ts | opus, high | 1 |
| S06 The hand-over | S/intake/hand-over.ts, its test | opus, high | 1 |
| S07 Settling | S/intake/{settle,known}.ts, settle-load.test.ts | opus, high | 1 |
| S04 Preview job | S/intake/{preview,unused,jobs,store}.ts, S/jobs/intake-preview.ts, contract projects.ts, preview.test.ts, isolation-jobs, accounts.test.ts | opus, high | 1 |
| S05 Preview procedures | S/intake/preview-read.ts, contract and procedures preview.ts and index.ts, assistant rule, isolation-inputs, billing matrix, its test, `ready/preview.json` twice | opus, medium | **1, held here** |
| S08b How a load ends | S/intake/{load-end,store}.ts, S/jobs/intake-{run,sweep}.ts, load-end, sweep and closed-account tests | opus, high | 2 |
| S08a May it start | S/intake/load-start.ts, its test | opus, medium | 2 |
| S09 Sums, skipped rows, notices | S/intake/report.ts, S/notifications/{kinds.ts,locales/en.json}, report-parts.test.ts, T/notifications | opus, high | 2 |
| S08 The load | S/jobs/intake-load.ts, S/intake/{load,jobs}.ts, load.test.ts, isolation-jobs, accounts.test.ts | opus, high | 2 |
| S09b Load and report, from outside | contract and procedures {load,report,index}.ts, assistant rule, isolation-inputs, billing matrix, load-procedures.test.ts, report.test.ts, `ready/{load,report}.json` | opus, high | **2, held here** |
| S10b File to report in one test | load-path.test.ts, path-support.ts | opus, medium | 3 |
| S10 Exactly once, speed | load-once.slow.test.ts, tools/kpi/intake-load.mjs, package.json | opus, high | 3 |
| S12a Independent review | intake.test.ts, intake-cases/, part-40-load*, review-load.test.ts | opus, high | 3 |
| S13a Figures, documents | tools/test/count-baseline.json | sonnet, medium | 3 |
| S11 With undo, attacked | load-undo-path.test.ts | opus, high | 3 |
| S13 Acceptance | none | sonnet, medium | **3, held here, on merged `main`; also the closing run** |

- **Repairs outside a list** (S10b, S10, S12a, S11, and any step) are allowed only in a file that no other step changed since the last full run and none of the same run owns. Otherwise the earlier steps get **a full run of their own first**: the builder stops (`Needs a run first`), the session puts the step's open work aside, runs `run-verify <the last committed step>` on the clean tree, brings the work back and gives the step on. So three is the least; each such case adds one.
- The last step of a group is reviewed after its run, as every single step is. If its reviewer changes code, the gate asks the review for the exact files and what was run again; the next full run covers them. At S13 nothing may change after the run.

## How the session waits

1. The builder writes the report, starts `run-verify <id> --detach` (S10, S11, S13a, S13: `run <id> …`) and ends.
2. The session waits with **one background command**: `node autobuild/steps/timps-gate.mjs wait <id>`. It ends when the run ended, green or red (exit 0), or when it died (exit 1: start it again). Then `node autobuild/ab.mjs gate`. Nothing else runs meanwhile.
3. Red: the gate fails with the failing tests, and the next attempt gets them.
4. Before S12a and again before S13 the session runs `git fetch --unshallow origin` if the clone is shallow; before S13 it merges `main`.

## Decisions

- **C4 changed after S01: new rows as `create`, updates as `upsert`.** Both with the `id` column; a batch holds one action. `upsert` reads each record first, which refuses every row to a role that may create but not read, while `records.create` takes it. The design is protected, so the change stands here and, by S13a, in docs/DECISIONS.md.
- **Exactly once under `create`.** The command id does it, as before: T06C skips one that is in the command log, and settling asks the history, which forgets nothing. A `create` whose id exists is `id_taken`: written if the history knows the command, else refused for good; never tried as `upsert`. Proved in S06 (the same batch twice), S07 (`id_taken`), S08 (stops between write and settling) and KIMP4.
- **Lost rights.** The right to create lost between two batches ends the run `plan_refused`, also when the role may still update. `records.csv` switched off during a load ends it `imports_off`.
- **A row too large.** A row whose cells pass 5 MB (`IMPORT_MAX_BYTES`) is skipped as `row_too_large`, in the preview and the load.
- **A known limit.** A restore to a moment before a hand-over takes the import and its ledger rows away. What the slice at work writes after it (at most the rest of one batch) has no link and is not quiet, and the next import creates it again.
- **Unused columns and tables.** `load.start` refuses (`confirm_columns`) while a filled column that no plan field reads, or a table with rows that no plan object takes, is neither settled (`plan_settled`; `column: null` settles a table) nor named in the confirmation. `leaveOut` covers only what would need something new.
- **A preview is used once.** `load.start` clears `preview_run_id`.
- **Order of refusals.** A `previewRunId` that is no run of the caller's project is `NOT_FOUND`; one that is, but is not the project's `preview_run_id`, is `preview_outdated`.
- **Quota.** `checkQuota` with the rows to create, in `load.start` alone. No `meta.quota`, no line in `QUOTA_SITES`: the gate would refuse a full workspace before every other answer, also for a load that only updates. `records.importStart` differs on purpose.
- **Support sessions** may not start a load. The run has no place for the staff member, and records would name only the person.
- **The hash** (C11) is taken over the row as prepared for a create, whatever the action, not over the handed cells: so the same file again is `unchanged` and a default stays. When another cell of the row changes, the update sends the empty cell too, which clears the default (C10) and is counted in `clears`. The names of the columns dropped for an issue belong to it, for a dropped value and an empty cell look alike in a create but not in an update. It covers both passes, is worked out with the run's own plan and options, and is null whenever that is not certain. A null hash makes the next import write; it never says `unchanged` wrongly.
- **No hash, no lost default** (decided after S08's review). A row written with the default of an empty cell and then settled without a hash (the person left, `stalled`, settled by a later run) came back as an update that empties the field. So: while the link has no hash, an update leaves out an empty cell of a field that has a default. It is not in `clears`; the load that follows gives the link its hash, and from then on C10 holds again. Built in S10b, in the row step, so that preview and load say the same.
- **C9 without a counter.** A batch that ended `done` and settled nothing closes its open rows as `refused`, reason `not_written`, in the same commit.
- **`rows_gone`**: staging belongs to a load while no later preview, load or collect of the project has begun and its tables are `ready`.
- **`linked_other_type`.** A row whose link names a record of another type than the plan now does is skipped. **`clears`**: the counts and examples say which fields an update would empty.
- **Older runs.** Preview and load settle them first with one function, and wait while an import is at work. A load that settled some ends `outdated`.
- **Webhooks.** An import sets off no delivery unless `setsOff` says so (S07a).
- **Findings of TIMPS1.** F2 in S05, F3 in S07a, F5 in S07, F7 in S08b. F4 (projects of a member who left count to the limit) stays a known limit.
- **Fable.** None in this track. One required review, S12a on Opus at high, and one line in FABLE_OWED.md for the whole track.
- **KPIs** are measured once for the code they speak of: the gate compares a mark of the load's code. KIMP4 runs once more in S11 with undo in the tree.
