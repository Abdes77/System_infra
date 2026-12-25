# TIMPS1S03 · The attack cases first, for the part without packages

## Outcome

Before any code of the intake exists, tests say what must be refused: a colleague at someone's project, a file of an
import used as an attachment, a forged command id, a call made from a preview. They are the specification the next
steps are built to. The isolation world has an intake project in every workspace.

## Read

- autobuild/SPEC.md, Q40.112; docs/design/part-40-core.md section 6 and 4.3, decisions C5, C15, C17
- packages/server/test/isolation/{api.ts,registry.ts,world.ts,knowledge.test.ts} (how a suite is set up; the import
  rows seeded in `world.ts`), packages/server/test/isolation-inputs/types.ts
- packages/server/test/workflows/preview-guard.test.ts (preview headers), packages/server/test/files/support.ts
  (`useLocalStore`), packages/server/test/workflows/triggers.test.ts (a workflow on `record.created` and its runs)

## Owns

- packages/server/test/isolation/intake.test.ts and packages/server/test/isolation/intake-cases/
  (`support.ts`, `every-procedure.ts`, `projects.ts`, `uploads.ts`, `collect.ts`, `mark.ts`)
- packages/server/test/isolation/world.ts (rows, ids, `ownIds`), packages/server/test/isolation-inputs/types.ts (new ids)

## Do not change

- `packages/intake/**`, `packages/intake-files/**` (other tracks'); make nothing under
  `packages/server/src/intake/sources/` and no file `sources.ts` in `packages/server/src/intake/` (track TIMPV1).
- `procedures/files.ts`, `procedures/csv.ts`, `procedures/csv-import.ts`, `jobs/file-jobs.ts`, `jobs/records-import.ts`,
  `files/detect.ts`, `adapters/object-store.ts`, `adapters/scan.ts` of `packages/server/src`; `packages/records/src/store/history.ts`.
- `docs/contracts/**`, `**/test/contract/**` (no frozen clause changes; if one seems needed, report BLOCKED);
  `apps/**` and every other screen (builder rule 16).
- Every other isolation test. No product code: `packages/*/src/**`.

## Interfaces

**Why the suite stays green.** The spec lets these cases fail until S04 to S10. A red suite would make every later
`Verify: exit 0` impossible, so each file exports a function that declares its tests, and `intake.test.ts` **mounts**
only the built ones: an explicit list, empty now, and all files when `INTAKE_CASES=all` is set. Later steps add one import and one entry each; the six
files of this step are protected from S04 to S10c, so a helper a later group needs stands in its own file. At least one plain test,
without the prefix `TIMPS1 case`, proves in both modes that the world's intake rows are there.
TIMPS1S10c mounts what is left and takes the switch out.

**Every test**: titled `TIMPS1 case <n>: …` with the number of section 6. It calls procedures by path with
`callAs(app, place, 'intake.projects.get', input)`, so it compiles before they exist, and imports nothing of
`packages/server/src/intake/`. An unknown procedure answers 404, as a refusal does, so **every test first makes the
owner's own valid call (or shows the import's own write quiet) and asserts its answer**; without that control it would
pass before anything is built. With the switch on, every one of them must **fail** now by its own assertion: set-up that needs what is
not built yet stands inside the test, never in a `beforeAll`, which would only skip them; the gate refuses skipped ones.

| File | Cases | Mounted by |
| --- | --- | --- |
| `every-procedure.ts` | 1 and 16 over every `intake.*` path of `tenantProcedures` (registry.ts), with the inputs of `entryOf`: another member and another administrator of the workspace, with the owner's ids, get exactly the answer an unknown id gives (status and body, but for the request id); every one with `effect: 'change'` is `FORBIDDEN` with the headers of a read-only preview of a draft and of a preview as other roles, and no run, project or file row appears. Paths without an id (`projects.create`, `projects.list`) are only in 16, and list shows nobody else's. One test fails while the contract has no such path | S04 |
| `projects.ts` | 1: a colleague at get, update, remove, `runs.get`, `runs.cancel`, also with the right project and another project's run; a closed project; nothing changed after | S04 |
| `uploads.ts` | 1 at `files.*`; 10: the file's id in `files.pending`, `files.info`, `files.download`, `files.uploadComplete` and as the value of an attachment field: not found, `unknown_file`; the wrong hash and size, an upload never completed and a second `complete` leave no source `uploaded` | S05 |
| `collect.ts` | 1 at `collect.start`; an event `job.intake.collect` of A naming B's run, C's run, a colleague's finished run, no run: nothing read, nothing written | S06a |
| `mark.ts` | 8 and 9, seen from outside: a published workflow on the record's creation and change, ledger rows written as plain SQL (what TIMPS will write), records through `records.create` and `records.update` with command ids. Quiet only: the write that carries a handed-over id, for its own record and version. Loud: no ledger row; an `open` or `refused` one; a ledger row of another record or type; the id used again after its `command_log` row is gone; a person's later edit | S09a |

**The world** (`world.ts`, in `createWorld`'s tenant part, as plain rows like the import's): per workspace one project
of the owner with the sentinel as its name, a finished `collect` run, one uploaded source with its `file_objects` row of
kind `intake_source` **and real bytes in the store** (`objectStore()?.write`, a small CSV with the sentinel; size and hash true), one object and one staged row holding the sentinel, a key, a source-info page, a link and a ledger
row. Ids on `TenantIds`, each documented, and in `ownIds`: `intakeProjectId`, `intakeRunId`, `intakeSourceId`,
`intakeFileId`, and `intakeObjectKey` (a name with the workspace's subdomain in it). Later steps write the entries of
`isolation-inputs/intake.ts` and `isolation-jobs/intake.ts` with their procedures and jobs: an entry before its
procedure fails the suite, so none is written here (the spec lists the two files under this step).

**Left to the steps after the packages**, as they need them: case 11 (S06d), 3 (S07), 15 (S10c); case 8's sentence "the
import's row is not taken for written" (S09b).

**Rule 14.** Everything here uses the suite's own helpers; add none that exists.

## Done when

- `pnpm test packages/server/test/isolation/intake.test.ts packages/server/test/isolation/tables.test.ts` passes
- `node autobuild/steps/timps1-gate.mjs red` exits 0: with `INTAKE_CASES=all` each of the cases 1, 8, 9, 10 and 16 has
  tests, every one is `failed` (none skipped, none passed), and a plain test passes
- `pnpm kpi:k1 --gate` exits 0 with the world's new rows
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- The report lists every case with why it fails now, and holds the `Verify:` line

## Out of scope

- Making any case pass. Cases 2, 4 to 7, 12 to 14, 17, 18 (TIMPS, TIMPS2).

## Note for the reviewer

Permissions (section 12). For each case ask: would it still pass if the check it names were left out? If yes, repair it.

## Your full run and the gate

The gate does not run the whole `pnpm verify` (it takes 1,150 to 1,370 s here; `autobuild/CHAIN_C.md`
difference 8). It runs the checks named in "Done when" and typecheck, lint and check. You run the whole one
yourself, once, after your last change of code:

- `pg_ctlcluster 16 main start`, then `pnpm verify` in the background, to its end.
- At its end, before any `--only` run empties the folder:
  `cp .tmp/verify/vitest.json .tmp/timps1-verify-TIMPS1S03.json`.
- One line of your report: `Verify: exit 0 in <s> s`, with the seconds measured. No other form is accepted and no failing
  file is excused. A test outside this track that fails only under load: run it alone, then the whole run once more, report both.
- `node autobuild/steps/timps1-gate.mjs added TIMPS1S03` reads from that copy what your new test files cost. Write its line into the
  report: `Added to verify: <s> s`. Keep it small: set up once per file, few rows, long measures in `*.slow.test.ts`.
- `node autobuild/steps/timps1-gate.mjs verify TIMPS1S03` tells whether the gate will accept it: the line, the copy with
  `success: true`, and no code changed after the run.
- **A reviewer who changes no code** does not run the whole `pnpm verify`: the tests of "Done when" and the three `--only` phases
  are enough. **A reviewer who changes code** runs it again to its end, refreshes the copy and the two lines above.
