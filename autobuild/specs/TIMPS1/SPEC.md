# Spec of track TIMPS1: intake projects, staging, the plan and the import mark

Part 40 (`docs/design/part-40.md`), the first of three tracks of the intake core. The detailed
design is `docs/design/part-40-core.md` ("the design" below; section numbers are its). This track
builds everything up to a checked plan: the tables, projects, uploads, reading files into staging,
the proposal by rules, the AI setting, the clean-up, and the mark that keeps imported records from
starting workflows. Step ids are `TIMPS1S01` to `TIMPS1S12`. Migrations `4000` to `4003`; `4004` is
free for a repair. No online step. Branch `claude/final-build-timps1`. Needs: TIMPK and TIMPR in
`main` (T06C is there). The chain rules are `autobuild/CHAIN.md` with the differences of
`autobuild/CHAIN_D.md`.

## Where the track starts

- `packages/intake` (TIMPK) and `packages/intake-files` (TIMPR) exist with the contracts of
  `part-40.md` section 14. Nothing uses them.
- Uploads: `packages/server/src/procedures/files.ts` (`uploadStart`, `uploadComplete`) is the
  pattern; `adapters/object-store.ts` and `adapters/scan.ts` are used as they are. None of the
  three is edited, nor `jobs/file-jobs.ts` nor `files/detect.ts` (C15).
- `packages/server/src/jobs/workflows-trigger.ts`: `depthOfWrite` already finds the command id of
  a write. This track adds an import line and one `if` there (C6). TINT exports `payloadOf` in the
  same file: leave that function alone. TINT's `packages/server/src/integrations/jobs.ts` also takes
  `record.*`; see Q40.110.
- Setting modules: `packages/server/src/settings-module/`. Restore hooks:
  `packages/server-admin/src/restore/replay.ts`.
- T06C is in `main`: `limits/bulk.ts` (the slice numbers), `limits/quota.ts` and `QUOTA_SITES` are
  used; its import job is not touched and not called here.
- TIMPV1 (`autobuild/archive/TIMPV1/SPEC.md`) may add the folder `packages/server/src/intake/sources/`
  at the same time. This track creates no file in it and none named `sources.ts`.
- `pnpm verify` takes 1,150 to 1,370 s on a track's machine.

## Requirements

- **Q40.100 Tables.** The nine tables of section 3 with exactly those columns, keys, checks and
  indexes, each protected with `tenant_fn.protect`; restore classes as given there. `intake_runs.kind`
  allows all eight kinds from the start. The five
  `restore` and four `transient` tables also change the lists and counts that
  `packages/db/test/tenant-tables.test.ts` pins (`TRANSIENT_TABLES`, 50 `restore` tables on
  `25c73fd5`) and the sentence on `transient` in `docs/HOWTO.md`, "Add a tenant table".
- **Q40.101 Table types in one place.** `@erp/intake-files` imports `Cell`, `SourceTable` and
  `SourceBundle` from `@erp/intake` and its copy is gone (`part-40.md` 14.1); the dependency rules
  allow that and let `packages/server` import both packages; no app may import `intake-files`.
- **Q40.102 Feature key and limits.** `intake.core`, off; `packages/config/src/intake-limits.ts`
  with the four limits and defaults of 4.4, `intake.staged_bytes` among them.
- **Q40.103 Projects.** The `intake.projects.*`, `intake.runs.*` procedures as 4.3. Everything of
  a project is `NOT_FOUND` for anyone but its owner, with an answer equal to an unknown id (C17).
  Procedures that change something refuse a preview request (4.3).
- **Q40.104 Uploads.** `intake.files.*` as 4.3 and C15: a kind of its own, size and hash compared
  with the store, 10 minutes to upload, `storage.bytes` checked with its line in `QUOTA_SITES`, never usable as an attachment and never downloadable.
- **Q40.105 Collect.** The job as 5.1: nothing read before the scanner said clean; bounded slices;
  a stop at any point and a second run leave the same rows; one bad file does not stop the others;
  `intake.rows` and `intake.staged_bytes` stop with their codes. The job yields (4.5): an export
  queued during a collect of many slices ends before the collect does.
- **Q40.115 Room for connected sources.** The registry of collectors, `stagePage`, `beginObject`
  and `endObject` as 5.1 and section 10, with `progress`, `paused`, `source_config`, `read_id`,
  `source_changed_at` and `intake_source_info` (its five kinds, `deleted` among them), and
  `source_config.account`. `collect.start` lets a paused run go on under its own id. The collector for files writes through the same
  functions. Proven with a made-up collector in the tests that reads pages, repeats one, pauses and
  goes on: every row once; with `places` and with rows shorter than the columns. A `connector` project answers `source_not_available`.
- **Q40.106 The same table again.** A replaced table keeps its object key by name, or by signature
  when the name is new (section 3).
- **Q40.107 Targets and the check of a plan.** `targetsFor` and `checkPlan` as 5.2; a hidden field
  answers like an unknown one.
- **Q40.108 The proposal.** `intake.plan.*` as 4.3 and 5.2. The rules alone always work; a profile
  and the AI are used when TIMPP and TIMPA are in `main` at step S08, else each is left as one
  marked line for that track. No database transaction is open while a model is asked. One model turn
  a call, at most 20 s; `goOn` and `plan_to_ask` as 5.2: a file that needs three calls has each open
  column asked once, and a `goOn` with nothing left changes nothing.
- **Q40.109 What the AI may see.** Setting `intake` / `ai.sends` with the four choices of 4.4,
  default `examples`; `off` sends nothing; the caller can only lower it. `mayLeave` answers for
  documents too: `off` and `names` forbid them, whatever `documents.sends` says.
- **Q40.110 The import mark.** `importMarkOf` and `isQuiet` as C5; the line in
  `workflows-trigger.ts` as C6; a tenant without a matching workflow makes no extra query. A ledger
  row for another record, an unused or refused one, or one of another version makes nothing quiet.
  If TINT's or T09E's job is in `main`, it gets the same line and a test. No frozen clause, no event
  payload, no store code changes.
- **Q40.111 Clean-up and restore.** `intake.sweep` as 5.7, ledger rows never sooner than 30 days
  after their run; the restore hook of section 3 with its line in `REPLAY_REQUIRED`, proven by a
  restore through the real job, not by calling the hook.
- **Q40.116 One end for every run.** `writtenBy` in `@erp/records` (a new file and one export line;
  T12D changes `store/history.ts`) and `settleRun` as 5.4: ledger rows written through the store and
  never settled get their link, version and action, also after the command log was emptied; the
  others become `refused`; a second call changes nothing. Rows without an import (kinds `people` and
  `files`) are settled too.
- **Q40.112 Isolation and permissions.** K1 rows for the nine tables, every procedure and job;
  attack cases 1, 3, 8, 9, 10, 11, 15 and 16 of section 6; a K2 case for `targets`.
- **Q40.113 No personal data beside staging.** No cell value in a run, an audit entry, an event,
  a log line or an error report; proven by a test that searches them for the fixture's values.
- **Q40.114 Documents.** The lines of the acceptance step.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K1, K2 | whole; attack cases of Q40.112 refused | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |
| KIMP17 silence | 1,000 records written through the store with ledger rows and a matching workflow: 0 runs; with `setsOff: ['workflows']` 1,000; 1,000 made by hand 1,000 | `pnpm test packages/server/test/intake/mark.test.ts` |
| Staging | 250,000 rows of 10 columns staged within 10 minutes of job time; stopped at 20 seeded points: the same rows; the size of the table on disk is reported | `ERP_SLOW_TESTS=1 pnpm test packages/server/test/intake/collect.slow.test.ts` |
| K3, K6 | not worse than at the start | `pnpm kpi:k3 --gate`, `pnpm kpi:k6 --gate` |

## What changes for people using the app

Nothing: the key is off and there is no screen. With the key on, the procedures answer.

## Independent review

Step TIMPS1S11, by an agent that did not see the work (opus at high; its line in
`autobuild/FABLE_OWED.md`). It examines the TIMPS1 points of section 6. The new tables are tenant
isolation, so the track does not merge without it.

## Frozen clauses changed

None. If one seems needed, stop and report.

## Out of scope

- Preview, load, report (TIMPS); undo (TIMPS2). The tables they need are made here.
- Everything section 1 of the design leaves out. Any screen (builder rule 16): the lines of
  section 7 marked [TIMPS1] go to `autobuild/UI_DEFERRED.md`.

## Decisions taken by default

C1, C5, C6, C7, C15, C16, C17, C18 and C20 of the design, with their reasons there.

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIMPS1S01 | What exists, packages wired | build | A report that names what is reused (files, scanner, settings, replay) and that no further npm package is needed (rule 14); types moved to `@erp/intake`; dependency lines; feature key with its four lists; `intake-limits.ts` | sonnet, medium | opus, medium | Q40.101, Q40.102 |
| TIMPS1S02 | Tables | build | Migrations 4000 to 4003, `tenant-tables.ts`, `schema/tenant.ts`, `test/tenant-rows.ts`, `client-role.extras.json`, the counts | opus, high | opus, high | Q40.100 |
| TIMPS1S03 | Attack cases first | test | `test/isolation/intake.test.ts`, `isolation-inputs/intake.ts`, `isolation-jobs/intake.ts`, the world's project per tenant; they fail until S04 to S10 | opus, high | opus, high | Q40.112 |
| TIMPS1S04 | Projects and runs | build | `intake/store.ts`, `contract/intake/index.ts` and `projects.ts`, `procedures/intake/projects.ts` | opus, high | opus, high | Q40.103 |
| TIMPS1S05 | Uploads | build | `intake/uploads.ts`, `contract/intake/files.ts`, `procedures/intake/files.ts` | opus, high | opus, high | Q40.104 |
| TIMPS1S06 | Collect | build | `intake/collect.ts`, `intake/stage.ts`, `jobs/intake-collect.ts`, `intake/jobs.ts`, `collect.start`, `tables.get`; the staging KPI | opus, high | opus, high | Q40.105, Q40.106, Q40.115 |
| TIMPS1S07 | Targets and plan check | build | `intake/targets.ts`, `checkPlan` in `intake/plan.ts`, `plan.get`, `plan.save` | opus, high | opus, high | Q40.107 |
| TIMPS1S08 | The proposal and its setting | build | `plan.propose`; `intake/settings.ts` with texts and `pnpm settings:docs`; a fake model in the tests | opus, high | opus, high | Q40.108, Q40.109 |
| TIMPS1S09 | The import mark | build | `intake/mark.ts`, `linkOf`, the lines in `workflows-trigger.ts`; `records/src/store/written.ts`, `intake/settle.ts` with `settleRun`; KIMP17 | opus, high | opus, high | Q40.110, Q40.116 |
| TIMPS1S10 | Clean-up and restore | build | `jobs/intake-sweep.ts`, `projects.remove`, `markStagingStale`, `server-admin/src/restore/intake.ts`; the test of Q40.113 | opus, high | opus, high | Q40.111, Q40.113 |
| TIMPS1S11 | Harden: independent review | harden | Findings repaired, each with a test; K1, K2 whole | opus, high | opus, high | Q40.100 to Q40.113, Q40.115, Q40.116 |
| TIMPS1S12 | Acceptance and documents | accept | `pnpm accept:run --only verify,check:selftest --strict`; the KPIs; ARCHITECTURE (tables, section 10, intake), BUILD_REPORT, HOWTO ("Ask whether an import made a record"), HUMAN_TODO, DECISIONS, UI_DEFERRED; the "ready" message with its `Deploy:` line (four additive migrations, no variable) and the deleted-files reading | sonnet, medium | opus, medium | all |

What proves each step, beside the gates below (`T` is `packages/server/test`):

| Step | Command |
| --- | --- |
| S01 | `pnpm test packages/intake packages/intake-files packages/config`; `pnpm check` |
| S02 | `pnpm db:migrate`; `pnpm test packages/db/test/tenant-tables.test.ts` |
| S03 | `node tools/verify.mjs --only typecheck`; the cases run and fail for the missing procedures, listed in the report |
| S04 | `pnpm test T/intake/projects.test.ts`; attack cases 1 and 16 for projects |
| S05 | `pnpm test T/intake/uploads.test.ts`; case 10 |
| S06 | `pnpm test T/intake/collect.test.ts T/intake/stage.test.ts`; case 11; the staging KPI |
| S07 | `pnpm test T/intake/plan.test.ts`; case 3; `pnpm kpi:k2 --gate` |
| S08 | `pnpm test T/intake/propose.test.ts`; `pnpm check` |
| S09 | `pnpm test T/intake/mark.test.ts T/intake/settle.test.ts packages/records/test/written.test.ts`; cases 8 and 9 |
| S10 | `pnpm test T/intake/sweep.test.ts T/intake/no-values.test.ts packages/server-admin/test/restore/intake.test.ts` |
| S11 | `pnpm kpi:k1 --gate`; `pnpm kpi:k2 --gate` |
| S12 | the commands in its row |

The attack cases are in `T/isolation/intake.test.ts`.

Order: S01, S02, S03, then S04 to S12 as numbered. The gates of the build steps are the step's own
checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and the report
line `Verify: exit 0` (`autobuild/CHAIN_C.md`, difference 8).
