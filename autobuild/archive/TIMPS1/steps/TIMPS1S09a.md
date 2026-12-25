# TIMPS1S09a · The import mark

## Outcome

A record an import writes starts no workflow unless the project asks for it, and nobody can use the mark to hide
a write of their own. A workspace without a matching workflow pays nothing. (Needs neither package.)

## Read

- autobuild/SPEC.md Q40.110; docs/design/part-40-core.md C5, C6, C7, section 3 (`intake_writes`, `intake_links`), 10 (T09E, TINT)
- packages/server/src/jobs/workflows-trigger.ts whole; packages/server/src/workflows/{triggers,testing}.ts
- packages/records/src/store/history.ts, `commandIdOf`; packages/records/test/history/command-id.test.ts
- packages/server/test/isolation/intake-cases/mark.ts; packages/server/test/workflows/triggers.test.ts

## Owns

- packages/server/src/intake/mark.ts, packages/server/src/intake/store.ts (`linkOf`)
- packages/server/src/jobs/workflows-trigger.ts: **one import line and one `if`**
- packages/server/test/intake/{mark.test.ts,mark.slow.test.ts}, isolation/intake.test.ts (mount `mark`), docs/KPI_LOG.md (one row)

## Do not change

- `packages/intake/**`, `packages/intake-files/**` (other tracks'); make nothing under
  `packages/server/src/intake/sources/` and no file `sources.ts` in `packages/server/src/intake/` (track TIMPV1).
- `procedures/files.ts`, `procedures/csv.ts`, `procedures/csv-import.ts`, `jobs/file-jobs.ts`, `jobs/records-import.ts`,
  `files/detect.ts`, `adapters/object-store.ts`, `adapters/scan.ts` of `packages/server/src`; `packages/records/src/store/history.ts`.
- `docs/contracts/**`, `**/test/contract/**` (no frozen clause changes; if one seems needed, report BLOCKED);
  `apps/**` and every other screen (builder rule 16).
- `payloadOf` and everything else in workflows-trigger.ts (TINT exports it on its branch, so both must merge); `packages/records/**`, `packages/db/**`; `packages/server/test/isolation/intake-cases/**`.

## Interfaces

`intake/mark.ts` exactly as C5 declares it: `NoiseKind`, `ImportMark`, `importMarkOf(db, w)`, `isQuiet(db, w, kind)`; `w` is
`{ typeId, id, version }`. Two reads by index:

1. `commandIdOf(db, typeId, id, version)`; null: no mark.
2. The ledger row of this tenant whose `command_id` **or** `undo_command_id` is that id, joined to its run for `sets_off`
   and `project_id`. It counts only when its `type_id` and `record_id` are the event's. For `command_id` also: `state` is
   neither `open` nor `refused`, and `version` is null (not settled yet) or the event's. Two index scans, not an `or` that
   reads the table: check the plan with `explain` on a filled ledger.

`isQuiet`: true when there is a mark and its `setsOff` does not hold `kind`. All four passes of the ledger count alike.
`linkOf(db, typeId, recordId)` in `intake/store.ts`: `{ projectId, sourceObject, sourceKey, … }` or null, for TINT and TIMPD.

In `runTrigger`, directly after `if (matches.length === 0) return;`:
`if (await isQuiet(ctx.db, payload, 'workflows')) return;`. No commit: the runner closes the event as for no match.

**TINT and T09E.** Look whether `packages/server/src/integrations/jobs.ts` or a webhook fan-out is in the tree (neither
was on 21 December 2026). If one is: the same line with `integrations` or `webhooks`, first thing before it writes a row,
with a test. If not, write `For the chain session:` in the report with the line each must get.

`T09E` and `TINT` apart, nothing else makes noise today (C6): confirm with a search for `onEvent('record.` and say so.

**KIMP17**, the full measure, in `mark.slow.test.ts` (run with `ERP_SLOW_TESTS=1`, outside `pnpm verify`): a published workflow on the
type; 1,000 records written through the record store with command ids that stand in the ledger: 0 runs; the same with `sets_off`
`{workflows}`: 1,000 runs; 1,000 made without a ledger row, in between: 1,000. 3,000 writes and 2,000 runs do not fit a test's 5 s, and queue
`automation` takes one job per tenant at a time. So the work stands in one `beforeAll` with a time budget of its own (at most 600 s), spread
over several workspaces, with a `maxPasses` that fits (`runJobsUntilIdle` throws after 200 by default); the `it`s only assert counts and
print the three numbers. The numbers stay 1,000. `mark.test.ts` keeps the three cases small (about 10 records each) inside verify.
SPEC.md names `mark.test.ts` as the KPI's command: record the changed one as `- TIMPS1S09a:` in docs/DECISIONS.md, and one row in docs/KPI_LOG.md.

**Rule 14.** `commandIdOf` is the reuse; the mark adds no member to an event and no marker table.

## Done when

- `pnpm test packages/server/test/intake/mark.test.ts` passes: the three cases of KIMP17 small; every state and version of a ledger row; a mark
  through `undo_command_id`; passes 3 and 4 without an import; a workspace without a matching workflow makes no query
  of the ledger (counted)
- `ERP_SLOW_TESTS=1 pnpm test packages/server/test/intake/mark.slow.test.ts` passes with 0, 1,000 and 1,000 runs
- `node autobuild/steps/timps1-gate.mjs cases 8 9` exits 0
- `pnpm test packages/server/test/workflows` passes unchanged
- `git diff --stat HEAD -- packages/server/src/jobs/workflows-trigger.ts` shows two or three added lines, none removed
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the report has the `Verify:` line

## Out of scope

- Writing ledger rows in the product (TIMPS); settling them (S09b); the CSV import of today stays loud.

## Note for the reviewer

Can a member make a write of their own quiet, by any procedure that takes a command id? Can an imported write start
a run? Those two questions are the step.

## Your full run and the gate

The gate does not run the whole `pnpm verify` (it takes 1,150 to 1,370 s here; `autobuild/CHAIN_C.md`
difference 8). It runs the checks named in "Done when" and typecheck, lint and check. You run the whole one
yourself, once, after your last change of code:

- `pg_ctlcluster 16 main start`, then `pnpm verify` in the background, to its end.
- At its end, before any `--only` run empties the folder:
  `cp .tmp/verify/vitest.json .tmp/timps1-verify-TIMPS1S09a.json`.
- One line of your report: `Verify: exit 0 in <s> s`, with the seconds measured. No other form is accepted and no failing
  file is excused. A test outside this track that fails only under load: run it alone, then the whole run once more, report both.
- `node autobuild/steps/timps1-gate.mjs added TIMPS1S09a` reads from that copy what your new test files cost. Write its line into the
  report: `Added to verify: <s> s`. Keep it small: set up once per file, few rows, long measures in `*.slow.test.ts`.
- `node autobuild/steps/timps1-gate.mjs verify TIMPS1S09a` tells whether the gate will accept it: the line, the copy with
  `success: true`, and no code changed after the run.
- **A reviewer who changes no code** does not run the whole `pnpm verify`: the tests of "Done when" and the three `--only` phases
  are enough. **A reviewer who changes code** runs it again to its end, refreshes the copy and the two lines above.
