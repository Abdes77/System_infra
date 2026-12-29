STATUS: DONE

# TIMPS1S03 · The attack cases first, for the part without packages

Verify: exit 0 in 1528 s
Added to verify: 0.7 s

(Both lines are of the run after the review; the build run took 1,666 s and 0.9 s. The seconds added are the gate's measure, the tests themselves. Building the isolation world for the new file comes on top: alone,
with the global setup, the file took 14 s. Why the whole run took 1,666 s against the brief's 1,150 to 1,370 s was not looked into.)

**Attempt 2.** The gate refused attempt 1 because main had been merged after it noted the protected files, and removed this
report. No code changed in attempt 2: no file under `packages`, `tools` or `templates` is newer than the copy of the full run
(`.tmp/timps1-verify-TIMPS1S03.json`, 08:32), so `pnpm verify` and `pnpm kpi:k1 --gate` were not run again and their numbers are
those of attempt 1. Everything else under "Done when" was run again.

## Done when

- **`pnpm test packages/server/test/isolation/intake.test.ts packages/server/test/isolation/tables.test.ts`** (attempt 2):
  `Test Files 2 passed (2)`, `Tests 424 passed (424)`.
- **`node autobuild/steps/timps1-gate.mjs red`** (attempt 2): `timps1-gate red: ok`, exit 0. With `INTAKE_CASES=all`: 28 cases,
  all `failed` (case 1: 15, case 8: 5, case 9: 1, case 10: 6, case 16: 1), none skipped, none passed; the 4 plain tests of the
  world's rows passed. `timps1-gate fences`: ok, exit 0.
- **`pnpm kpi:k1 --gate`** (attempt 1): exit 0, `K1: 0 leaks (2544 cases, 0 failed; tenant tables covered 105 of 105; tenant
  procedures covered 224 of 224; tenant jobs covered 49 of 49)`. It wrote its line of `autobuild/kpi.json`.
- **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`** (attempt 2): exit 0 each.
- **`pnpm verify`** (attempt 1): one whole run after the last change of code, exit 0 in 1,666 s.

## Every case, and why it fails now

Each failure is an assertion of the test's own control, read from `.tmp/timps1-red.json`.

| File | Case | Tests | Why now |
| --- | --- | --- | --- |
| `every-procedure.ts` | 1 | the contract names procedures with a project id, each with an entry | the contract has no `intake.*` path (0) |
| | 16 | the contract has procedures that change something | the same |
| `projects.ts` | 1 | `projects.get`, `projects.list`, `projects.update`, `projects.remove`, `runs.get`, `runs.cancel`, a closed project (7) | the owner's own valid call answers 404, not 200 |
| `uploads.ts` | 1 | `files.start`, `files.complete`, `files.remove` (3) | the owner's `intake.files.start` answers 404 |
| | 10 | `files.pending`; `files.uploadComplete`; the value of an attachment field; `files.info` and `files.download`; other bytes than announced; never completed (6) | the same |
| `collect.ts` | 1 | `collect.start`; events naming runs of B and C; a colleague's finished run; no run (4) | the owner's `intake.collect.start` answers 404 |
| `mark.ts` | 8 | own ids or none; `open` and `refused`; another record, type or workspace; the id used again with the command log; without it (5) | the import's own write starts the workflow: runs where none may be |
| | 9 | a person's later edit, ledger row settled and not settled (1) | the import's versions 1 and 4 start the workflow |

Once the contract has paths, `every-procedure.ts` adds two tests a path: case 1 (not for `projects.create` and
`projects.list`), and case 16: forbidden from three kinds of preview, or, for a procedure that says `read`, that it writes no row.

## Would a case still pass without the check it names?

Tried in attempt 1, in a copy of the repository in a scratch folder (deleted since; nothing of it is in the tree): a small
throwaway version of the procedures, the job, the mark and the registry entries. With all checks in place all 52 tests passed,
so the cases can be met. Then checks were taken out, and each time at least one case failed:

| Left out | Cases that failed |
| --- | --- |
| whose the project is | 20 of case 1 |
| that a run or source belongs to the project named | 8 of case 1 |
| the refusal of previews | all 8 of case 16 |
| `kind = 'attachment'` in `procedures/files.ts` and `store/attachments.ts` | the 4 of case 10 on attachments |
| the hash; size and hash; that a failed source stays failed | "other bytes than announced", each |
| the job bound to its own workspace | the event naming B's and C's runs |
| the job's look at the run's state; no read before it | the colleague's finished run, each |
| the mark's look at the record, the type, the state, the version, a missing command id | 1 or 2 of cases 8 and 9, each |

Two limits. The size alone is not separable: other sizes have other hashes, so only size and hash together were left out. And the
throwaway version is mine: S04 to S09a may still meet something in the cases that it did not show.

A person who knows an id that is handed over and not used yet, and writes with it exactly the record it was handed over for, is
quiet by the design (C5: "for its own record and version"). No test calls this an attack.

## For later steps

- Mount a file: `import { cases as projects } from './intake-cases/projects.ts'` and one entry in `BUILT` of `intake.test.ts`.
- `every-procedure.ts` needs of an entry that its `input` takes every intake id from the ids it is given, and that its
  `prepare` can run again. `seedIntake(ids, ids)` of `world.ts` puts the world's project back and serves as `prepare`.
- **TIMPS1S10c must remove the `INTAKE_CASES` line, with its two comment lines, from `.env.example`** when it takes the switch
  out of `intake.test.ts`. Its brief names only the switch.

## Rule 14

Nothing searched: platform-specific tests. Used: `callAs`, `entryOf`, `tenantProcedures`, `fingerprint`, `asTableOwner`,
`uploadAttachment`, the row factories, `useLocalStore`, `runJobsUntilIdle`, `recordTablesOf`.

Deviations:
- `.env.example` has a line for `INTAKE_CASES` (not under "Owns"): the check `env-example` asks it of every variable read.
- `seedWorkflowRows` of `world.ts` is now exported, so that `mark.ts` writes its ledger rows with it.
- `intake.test.ts` wraps the object store of its own process to note the files asked for; "nothing read" is measured with it.
- One test beyond the brief's list: the owner of the workspace asks for the project of a member without rights.
- Five `- TIMPS1S03:` lines in `docs/DECISIONS.md`.

Skipped: none.
