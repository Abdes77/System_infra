# Spec of track TIMPD: fetching changes, and the cut-over

Part 40 (`docs/design/part-40.md`). The detailed design is `docs/design/part-40-changes.md` ("the
design" below): D11 to D20, sections 3 (`4041`), 4.3, 5.3 to 5.5 and 9. This track keeps an imported
workspace equal to the old system for some weeks, then ends it. Step ids are `TIMPDS01` to
`TIMPDS13`. Migration `4041`; `4043` is free for a repair. No online step. Branch
`claude/final-build-timpd`. Needs in `main`: TIMPD2 (with TIMPDW, TIMPD1), TIMPVW (with TIMPV1),
TIMPS2. **Not T09F.** The chain rules are `autobuild/CHAIN.md` with the differences of
`autobuild/CHAIN_D.md`.

## Where the track starts

- TIMPVW: the collector registered as `connector`, with `since` or the mark of the last complete run; the
  `deleted` ids of a run stand in `intake_source_info` (kind `deleted`) and nothing reads them yet; `cursor_expired` reads an object in full. Unchanged rows of a `full`
  object are not staged.
- TIMPS and TIMPD2: preview, load, holds; the run kind `changes` exists. TIMPS2: `isPointedAt`,
  `undo.start` for loads.
- `nextRunAt` of `@erp/workflow`; the pattern of a durable next firing in
  `packages/server/src/workflows/schedules.ts` and `jobs/workflows-fire.ts`; `recipientAccess`.
- `connectionUses` (TIMPDW), `revokeTokens`, `removeConnection`.
- If T09F is in `main`: add its schedules and data sources to the registry of connection uses, one
  line in its file. If not, T09F does it.

## Requirements

- **Q40.635 Table and columns.** `4041` as section 3; restore class `restore`; the hook pauses every
  watch, empties its marks (case: a restored workspace fetches nothing until a person resumes).
- **Q40.636 The watch.** `changes.start/get/update/pause/resume/run` as 4.3; only with a finished
  load, a connection, the grant and the word `unattended: true`; at most one per project; refused in a preview of a draft or of roles.
- **Q40.637 Firing.** `intake.changes.fire` as D11 and 4.3: one run per time, the next armed in the
  same commit, a lost job armed again by the sweep, an active run only arms, keys off arms and does
  nothing else.
- **Q40.638 One run, all phases.** D12, 5.3: `settleRun` for ended runs before `beginObject` empties
  staging; `afterPhase` chains the jobs as built; stopped at any
  point it goes on; `intake_runs.stage` says where the chain stands, and the sweep and `runs.cancel` take
  the topic from `topicOf(run)`; the modes `delta`, `full`, `last`, `decisions`.
- **Q40.639 The mark.** Moves only with a run whose rows were all written or held; per object; a
  weekly `full`; `source_changed_at` of a link stays when a value of its row was not taken.
- **Q40.640 What is applied unseen.** Exactly the list of D13; each line and each of its opposites a
  test; a first match by any field is held, never linked or filled unseen.
- **Q40.641 The gate.** `judgeRun` before anything is written, over this run and what runs of the watch
  applied unseen in the last 24 hours; `quota_exceeded` by `checkQuota`; a stopped run has a preview that
  `load.start` applies, and the end of that load sets marks and plan version and arms the watch (D13); the
  watch waits and says why; a value for an option that does not exist does
  not stop a run.
- **Q40.642 Deletions there.** D14: known only from the vendor (`intake_source_info`, this run) or a complete full read, judged when the
  object was read to its end, never for an object without ids; `remove` names its items, at most 200; a hold,
  never a removal by itself; removal by decision at the shown version, with the right to delete,
  and not when pointed at; a row that returns clears it; the removal has its
  ledger row (`remove`) first and is quiet; a record deleted here is never made again.
- **Q40.643 Retries.** Rows of reason `retry` join the next run, a fresher row of the source wins, at
  most 10 times.
- **Q40.644 Pauses.** Each reason of section 3 with its test: owner gone, right lost, signed out for
  7 days, connection off, 5 failures, expired, undone, restored, by a person. `ends_at` is never more than
  90 days from the present day.
- **Q40.645 Notices.** The three kinds of 4.3 with texts in every language of the catalog; ids and
  codes in the subject; quiet runs send nothing.
- **Q40.646 Undo of a run of changes.** D19.
- **Q40.647 Files.** A newer file in a project of files gives the same decisions with `load.start` by
  a person, and can be cut over; it has no watch.
- **Q40.648 The last read and the comparison.** D16, 5.4; every number as the person can see it.
- **Q40.649 The end.** `cutover.finish` as 5.5: the confirmed numbers, the connection's uses (asked again by the sweep, answered only
  with the grant, the own project taken off), revoke, remove, what the answer says; again after a crash;
  the sweep finishes it. Link hashes go at `finish`.
- **Q40.650 What stays.** D18, each line of the table a test with a moved clock.
- **Q40.651 Feature key.** `intake.changes`, off, needs `intake.matching`; switched off, runs stop at
  the next slice and nothing is lost.
- **Q40.652 Isolation and permissions.** K1 rows for the watch, the procedures and the two jobs;
  attack cases 9, 11 to 17, 27, 32 to 35 and 39 of section 9; the K2 file of section 9.
- **Q40.653 Speed and share.** KIMP55 for a delta; a run lets other bulk work through between its
  slices.
- **Q40.654 Documents.** The lines of the acceptance step.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KIMP51 nothing lost | 300 seeded histories over the real store and the fake vendor: 0 values typed here lost | `ERP_SLOW_TESTS=1 pnpm test packages/server/test/intake/changes.slow.test.ts` |
| KIMP52 once | stopped at 100 seeded points: 0 doubled, 0 lost | `ERP_SLOW_TESTS=1 pnpm test packages/server/test/intake/changes-once.slow.test.ts` |
| KIMP53 comparison | 200 projects: `unexplained` 0; a planted row makes it 1 | `pnpm test packages/server/test/intake/cutover.test.ts` |
| KIMP55 speed, delta | 1,000 changed rows written within 3 minutes of job time | `pnpm kpi:intake --gate` |
| K1, K2, K3, K6 | whole; not worse than at the start | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k3 --gate`, `pnpm kpi:k6 --gate` |

## What changes for people using the app

Nothing: the key is off and there is no screen.

## Independent review

Step TIMPDS12, by an agent that did not see the work (opus at high; its line in
`autobuild/FABLE_OWED.md`). It examines the TIMPD points of section 9. A job on a schedule changes
records with a person's rights, so the track does not merge without the review.

## Frozen clauses changed

None. If one seems needed, stop and report.

## Out of scope

- Writing to the old system. Webhooks of vendors. Scheduled imports without a project (T09F). A
  transfer of a project to another person (D20). New types, fields and options during a run of
  changes (a person makes them through the plan; TIMPC).
- Any screen (builder rule 16): the lines of section 8 marked [TIMPD] go to
  `autobuild/UI_DEFERRED.md`.

## Decisions taken by default

D11 to D20 of the design, with their reasons there.

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIMPDS01 | What exists, key, notices | build | A report comparing the merged code with the design's names, and whether T09F is there; the feature key; the three notice kinds with texts | sonnet, high | opus, high | Q40.645, Q40.651 |
| TIMPDS02 | Table | build | Migration 4041, `tenant-tables.ts`, `schema/tenant.ts`, `test/tenant-rows.ts`, counts, the restore hook | opus, high | opus, high | Q40.635 |
| TIMPDS03 | Attack cases first | test | The cases of Q40.652 in `test/isolation/intake-changes.test.ts`, inputs for procedures and jobs, `part-40-changes.test.ts` with its oracle; they fail | opus, high | opus, high | Q40.652 |
| TIMPDS04 | The watch and its firing | build | `intake/watch.ts`, `jobs/intake-changes.ts` (fire), `procedures/intake/changes.ts` and contract, the sweep | opus, high | opus, high | Q40.636, Q40.637 |
| TIMPDS05 | One run, all phases | build | `intake/next.ts`, the one-line calls, modes and marks in the collector of TIMPVW | opus, high | opus, high | Q40.638, Q40.639, Q40.643 |
| TIMPDS06 | Unseen, and the gate | build | `gate` in `jobs/intake-changes.ts`; the tests of D13 | opus, high | opus, high | Q40.640, Q40.641 |
| TIMPDS07 | Deletions there | build | `intake/gone.ts`, `markSeen`, the vendor's deleted ids, removal by decision | opus, high | opus, high | Q40.642 |
| TIMPDS08 | Pauses and undo | build | Every reason, `undo.start` for `changes` | opus, high | opus, high | Q40.644, Q40.646 |
| TIMPDS09 | Histories and crash points | test | KIMP51, KIMP52, KIMP55; repairs | opus, high | opus, high | Q40.638 to Q40.643, Q40.653 |
| TIMPDS10 | The last read and the comparison | build | `intake/cutover.ts`, `cutover.start`, `cutover.get`; files too; KIMP53 | opus, high | opus, high | Q40.647, Q40.648 |
| TIMPDS11 | The end | build | `cutover.finish`, the intake's entry in `connectionUses`, the sweep, what stays | opus, high | opus, high | Q40.649, Q40.650 |
| TIMPDS12 | Harden: independent review | harden | Findings repaired, each with a test; K1, K2 whole | opus, high | opus, high | Q40.635 to Q40.653 |
| TIMPDS13 | Acceptance and documents | accept | `pnpm accept:run --only verify,check:selftest --strict`; the KPIs; ARCHITECTURE (tables, jobs, intake), RUNBOOK (a watch that waits), HUMAN_TODO, DECISIONS, BUILD_REPORT, UI_DEFERRED; the "ready" message with its `Deploy:` line (one additive migration, no variable) and the deleted-files reading | sonnet, medium | opus, medium | all |

What proves each step, beside the gates below (`T` is `packages/server/test`):

| Step | Command |
| --- | --- |
| S01 | `node tools/verify.mjs --only typecheck`; `pnpm check` |
| S02 | `pnpm db:migrate`; `pnpm test packages/db/test/tenant-tables.test.ts`; the restore tests of `packages/server-admin`; case 39 |
| S03 | `node tools/verify.mjs --only typecheck`; the cases run and fail, listed in the report |
| S04 | `pnpm test T/intake/watch.test.ts`; cases 11, 12 and 33 |
| S05 | `pnpm test T/intake/changes-run.test.ts`; case 13 |
| S06 | `pnpm test T/intake/gate.test.ts`; cases 14, 27 and 32 |
| S07 | `pnpm test T/intake/gone.test.ts`; case 9 |
| S08 | `pnpm test T/intake/watch.test.ts T/intake/undo.test.ts` |
| S09 | the commands of KIMP51, KIMP52 and KIMP55 |
| S10 | the command of KIMP53 |
| S11 | `pnpm test T/intake/cutover-finish.test.ts`; cases 15, 16, 34 and 35 |
| S12 | `pnpm kpi:k1 --gate`; `pnpm kpi:k2 --gate` |
| S13 | the commands in its row |

Order: as numbered; S07 and S10 share no file and may run beside each other once S06 is accepted.
The gates of the build steps are the step's own
checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and the report
line `Verify: exit 0` (`autobuild/CHAIN_C.md`, difference 8).
