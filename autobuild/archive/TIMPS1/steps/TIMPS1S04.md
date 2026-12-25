# TIMPS1S04 · Projects and runs

## Outcome

A member of a workspace with the module can make import projects, name them, set their options, close them, look at
their runs and stop one. Nobody else in the workspace, an administrator included, can tell that a project exists.
(Needs neither package.)

## Read

- autobuild/CORRECTIONS.md; autobuild/SPEC.md Q40.103; docs/design/part-40-core.md 4.2, 4.3, C7, C17, C18, C20, section 10
- docs/HOWTO.md: "Set `effect` on a new procedure", "Keep pnpm verify under its limit"
- packages/server/src/procedures/{knowledge,csv,preview-guard,records}.ts, packages/api-contract/src/contract/{knowledge,index}.ts
- packages/server/test/isolation/intake-cases/{every-procedure,projects}.ts

## Owns

- packages/server/src/intake/store.ts
- packages/api-contract/src/contract/intake/{index,projects}.ts, packages/api-contract/src/contract/index.ts (its line)
- packages/server/src/procedures/intake/{index,projects}.ts, packages/server/src/procedures/index.ts (its line)
- packages/server/test/intake/{support.ts,projects.test.ts}, packages/server/test/isolation-inputs/intake.ts (new),
  packages/server/test/isolation/intake.test.ts (mount `every-procedure` and `projects`),
  packages/server/test/billing-stage/matrix.test.ts (the read list), docs/ARCHITECTURE.md section 10 (the rows)

## Do not change

- `packages/intake/**`, `packages/intake-files/**` (other tracks'); make nothing under
  `packages/server/src/intake/sources/` and no file `sources.ts` in `packages/server/src/intake/` (track TIMPV1).
- `procedures/files.ts`, `procedures/csv.ts`, `procedures/csv-import.ts`, `jobs/file-jobs.ts`, `jobs/records-import.ts`,
  `files/detect.ts`, `adapters/object-store.ts`, `adapters/scan.ts` of `packages/server/src`; `packages/records/src/store/history.ts`.
- `docs/contracts/**`, `**/test/contract/**` (no frozen clause changes; if one seems needed, report BLOCKED);
  `apps/**` and every other screen (builder rule 16).
- `packages/server/test/isolation/intake-cases/**`: make the code satisfy the cases.

## Interfaces

**`intake/store.ts`** (the only file that reads or writes project and run rows for the procedures):

- `ownProject(db, userId, projectId)`: the project, or `NotFoundError` (of `@erp/records`, mapped by `mapped`) for an
  unknown id, a malformed one and somebody else's alike. Every procedure asks it before it reads anything else, and
  inside the write transaction again, with the row locked (`ownProjectForUpdate(tx, …)`). The one place that knows whose a
  project is (TIMPL changes only it). A run is read through its project: `ownRun(db, userId, projectId, runId)`.
- Types `IntakeProject`, `IntakeRun`, `ProjectOptions`, `RunCounts`, `RunView`, `RunKind` (the eight), `RunState`, and
  `SourceConfig = { source: string; params: JsonObject; objects: string[]; account: { id: string; label: string } | null }`.
  TIMPS1 only types it; TIMPVW writes `account` once, before the first page, and compares it.
- `activeRunOf(tx, projectId)`, `startRun(tx, { projectId, kind, … })` (`run_active` when one is queued, running or
  paused), `saveProgress(tx, …)`, `saveCursor(tx, …)`: refuse a value over 1,048,576 bytes, measured as the table's check does,
  `octet_length($1::jsonb::text)` (not the length of `JSON.stringify`, which differs). The rule for
  `cursor`, `progress` and `counts` as a comment there: ids, numbers, codes, a vendor's cursors and marks, names of tables
  and columns; never a value of a row or text of a document. No procedure answers `cursor` or `progress`.
- `RUN_JOBS: Partial<Record<RunKind, string>>`, from kind to job name, `{ collect: 'intake.collect' }` now; each later track
  adds its line. The cancel and the sweep use it to queue a run's own topic.
- `touch(tx, projectId)`: every change moves `touched_at`. Every write is one `commitChange` with its audit action
  `intake.<object>.<verb>` and the event `intake.project.changed { projectId }` or `intake.run.changed { projectId, runId,
  state }`: ids and codes only. The project's name goes into neither.

**Procedures** `intake.projects.create|list|get|update|remove` and `intake.runs.get|cancel` exactly as 4.3: feature
`intake.core`, scope `tenant`, no grant, `effect` as given; each with effect `change` answers `FORBIDDEN` first of all when
`readOnlyPreview(t)`. Chosen where the design is silent (a `- TIMPS1S04:` line in docs/DECISIONS.md for each):

- "Open projects" for `intake.projects` counts `state = 'open'`, under a lock of the workspace's projects, so two calls at
  once cannot pass it. `list` leaves out `removing`; `get` still answers one.
- Options are checked: two-letter country, a currency `@erp/money` knows, an IANA zone `Intl` accepts, `setsOff` without
  repeats, `onChangedHere`. `update` merges them; a change of any but `setsOff` clears `preview_run_id`.
- A paused run counts as active for `run_active` in `update` (options) and `remove`.
- `cancel`: queued, running: `cancel_requested` and the run's topic queued again in the same commit. Paused, or a kind
  without a line in `RUN_JOBS`: `cancelled` at once, with `finished_at`. Finished: answered as it is.
- `remove` sets `removing` and writes the event of `intake.sweep` (`jobEvent('intake.sweep', { projectId })`); the job
  comes with S10a.
- `RunView.done` and `total` are read from `counts` and `cursor`; no cursor is answered. The next page's cursor of
  `list` is opaque and refused when malformed.

Tests give the feature to their own workspaces (`grantTenantFeature` of `@erp/db/testing`): the shared test plan never holds
it, and a file that relies on another file's seed answers 404 on a new database. `support.ts` does it for every later test file.

Isolation: entries for each procedure in `isolation-inputs/intake.ts` with every id swapped. ARCHITECTURE section 10: rows
for the groups `intake.projects` and `intake.runs`, in the form of `knowledge.items`.

**Rule 14.** The pieces are listed in autobuild/reports/TIMPS1S01.md; name in your report what you used.

## Done when

- `pnpm test packages/server/test/intake/projects.test.ts` passes: each procedure's answers and refusals, the limit with
  two calls at once, one active run, cancel in each state, preview requests, the feature off, the audit and event rows
  searched for the project's name (absent), `progress` and `cursor` at 1,048,576 bytes (saved) and one over (refused, no database error)
- `node autobuild/steps/timps1-gate.mjs cases 1 16` exits 0
- `pnpm test packages/api-contract packages/server/test/billing-stage packages/server/test/isolation/procedures.test.ts` passes
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the report has the `Verify:` line

## Out of scope

- Uploads (S05), `collect.start` (S06a), `tables.get` (S06d), `plan.*` (S07, S08), the sweep (S10a).

## Note for the reviewer

Permissions (section 12). Look for any answer, error, timing of a refusal, audit entry or list that differs between
another member's project and an unknown id.

## Your full run and the gate

The gate does not run the whole `pnpm verify` (it takes 1,150 to 1,370 s here; `autobuild/CHAIN_C.md`
difference 8). It runs the checks named in "Done when" and typecheck, lint and check. You run the whole one
yourself, once, after your last change of code:

- `pg_ctlcluster 16 main start`, then `pnpm verify` in the background, to its end.
- At its end, before any `--only` run empties the folder:
  `cp .tmp/verify/vitest.json .tmp/timps1-verify-TIMPS1S04.json`.
- One line of your report: `Verify: exit 0 in <s> s`, with the seconds measured. No other form is accepted and no failing
  file is excused. A test outside this track that fails only under load: run it alone, then the whole run once more, report both.
- `node autobuild/steps/timps1-gate.mjs added TIMPS1S04` reads from that copy what your new test files cost. Write its line into the
  report: `Added to verify: <s> s`. Keep it small: set up once per file, few rows, long measures in `*.slow.test.ts`.
- `node autobuild/steps/timps1-gate.mjs verify TIMPS1S04` tells whether the gate will accept it: the line, the copy with
  `success: true`, and no code changed after the run.
- **A reviewer who changes no code** does not run the whole `pnpm verify`: the tests of "Done when" and the three `--only` phases
  are enough. **A reviewer who changes code** runs it again to its end, refreshes the copy and the two lines above.
