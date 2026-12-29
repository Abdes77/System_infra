# TIMPS1S10c · The whole path, and no value beside staging

> **Needs the packages.** This step (with `@erp/intake-files`) imports `@erp/intake` and `@erp/intake-files`, so it runs after
> TIMPS1S06b has wired them in. Never write a stand-in of either package.

## Outcome

From a file on a person's desk to a checked plan, a clean-up and a restore, the pieces work together, and a search
through everything the product keeps or prints finds no value of that file outside the staging tables.

## Read

- autobuild/SPEC.md Q40.112, Q40.113, Q40.111; docs/design/part-40-core.md section 6 ("Other rules", case 15), section 3 (`cursor`, `progress`,
  `counts`; the restore), 5.7; the reports of TIMPS1S04 to TIMPS1S10b
- packages/server/test/isolation/{intake.test.ts,intake-cases/}, packages/server/src/middleware/report.ts (`reportError`),
  packages/server/test/support or `leak.test.ts` of packages/server/test/workflows (how a leak test captures output)

## Owns

- packages/server/test/intake/{whole-path,no-values}.test.ts, packages/server/test/isolation/intake-cases/answers.ts (new),
  isolation/intake.test.ts (everything mounted, the switch `INTAKE_CASES` gone)
- .env.example: remove the `INTAKE_CASES` line that TIMPS1S03 added, with its comment; add the two lines of the limits. packages/server/test/intake/collect.test.ts (their tests)
- packages/server-admin/test/restore/intake.test.ts (added cases)
- packages/server/src/intake/**, packages/server/src/jobs/intake-*.ts, packages/server/src/procedures/intake/**: only to repair what these tests show

## Do not change

- `packages/intake/**`, `packages/intake-files/**` (other tracks'); make nothing under
  `packages/server/src/intake/sources/` and no file `sources.ts` in `packages/server/src/intake/` (track TIMPV1).
- `procedures/files.ts`, `procedures/csv.ts`, `procedures/csv-import.ts`, `jobs/file-jobs.ts`, `jobs/records-import.ts`,
  `files/detect.ts`, `adapters/object-store.ts`, `adapters/scan.ts` of `packages/server/src`; `packages/records/src/store/history.ts`.
- `docs/contracts/**`, `**/test/contract/**` (no frozen clause changes; if one seems needed, report BLOCKED);
  `apps/**` and every other screen (builder rule 16).
- The other files of `packages/server/test/isolation/intake-cases/`.

## Interfaces

- **The limits of one file** (condition of the chain session, 24 December 2026, for keeping them above those that docs/ARCHITECTURE.md 6k names for a server). The most cells (1,500,000) and the most rows
  (250,000) of one file stand in **one** named place of the server and nowhere else as a literal. Both can be lowered without a change of code, by two plain variables of the worker (not secret, two lines in
  `.env.example`, read as its other positive integers are): no value, or one that is no positive whole number, gives the default, and nothing stops the process from starting; a value above the default counts as the
  default. What holds is the least of the variable, the project's limit and the reader's. Tests, each with a lowered limit and a small file: exactly at the limit is accepted and one more is refused with its named
  code, for cells and for rows; no value and a senseless value give the default. The large measures stay in `collect.slow.test.ts`.

- **S08b**: what a person settled (`plan_settled`) a turn of the model never changes. The whole path has one such turn after a correction, and compares:
  the answer names the table and the column in `dropped` (`settled_by_person`), so that a screen can show it at that column. No screen is built here.
- `plan.propose` without `goOn` starts a run (S08a); the plan is there when the run is `done`. So the path below runs that job too, and its `cursor`, `progress`, `counts`,
  audit entries and events are searched for leaked values like those of a collect.

**The whole path**, through the API and the real jobs only: a role of a real workspace on the CRM template; create, upload three files
(a workbook with two sheets, a CSV, a broken one), complete, collect, look at the tables, propose, correct, save, get; a corrected file under
a new name takes the old table's place and the plan still fits; cancel and collect again; remove, sweep, and the database holds nothing of the project.

**No values** (Q40.113). Every cell, column example and file name of the fixture carries a mark nobody else writes. After the whole
path, with failures provoked at each stage (an error thrown inside a page's write, a corrupt file, a refused plan, a model that throws), search:
every column of every tenant table but `intake_objects`, `intake_rows`, `intake_keys`, `intake_source_info` and the
named exceptions; the audit log; the outbox; `jobs.failures` and the queue's rows; `usage_daily`; what `console` printed; what
`reportError` was given, with its cause. The exceptions, and nothing else: `intake_sources.name`, `intake_sources.notices` (names of tables and of entries
of a zip, never a cell: give the fixture's cells another mark than its names), `file_objects.name`, `intake_projects.plan`,
`plan_open`, `plan_to_ask`, `plan_checks` and `plan_settled` (names of tables and columns, and option names a person maps; they are the owner's and go with the project). Names of tables and columns may stand in
`counts`, `cursor` and `progress`; values may not. If another place needs an exception, it is a defect.

**Case 15**, `intake-cases/answers.ts`: two projects equal but for one e-mail address, a member's in one, a stranger's in the other. In this
track nothing resolves a person: `unknown_person` comes with `prepareRow` (TIMPS). So here every answer of `tables.get`, `plan.propose`,
`plan.get`, `plan.save` and `runs.get` is equal but for the address itself, and none holds a member's name, id or other address.
Titled `TIMPS1 case 15: …`; TIMPS adds the part with `unknown_person`. Record it as `- TIMPS1S10c:` in docs/DECISIONS.md.

**Cases 1 and 16 once more**: `every-procedure.ts` now runs over every `intake.*` procedure of the contract; list them in the report and
compare with 4.3's TIMPS1 rows: none missing, none more.

**After a restore**, through the real job: a project collected before the point and changed after it; its objects are `stale`,
`tables.get` gives none of them, `collect.start` reads the files again and the tables are as at first; a file whose bytes are gone
ends `file_gone` and the others go on; the sweep takes the stale rows.

**What the track costs `pnpm verify`.** `node autobuild/steps/timps1-gate.mjs added TIMPS1S10c all` totals every test file of the track and names each
test over 5 s. Repair those by cause (HOWTO "Keep pnpm verify under its limit": set-up once per file, `sliceMs`, fewer passes), never by fewer cases, a skip or a
raised limit. Report `Added to verify, whole track: <s> s`.

**Rule 14.** Tests and repairs only; no new helper beside those of `packages/server/test/intake/support.ts`.

## Done when

- `pnpm test packages/server/test/intake packages/server-admin/test/restore/intake.test.ts` passes
- `node autobuild/steps/timps1-gate.mjs cases 1 3 8 9 10 11 15 16` and `node autobuild/steps/timps1-gate.mjs mounted` exit 0
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- `node autobuild/steps/timps1-gate.mjs added TIMPS1S10c all` exits 0
- The report holds `Procedures:`, `Exceptions:`, `Repaired:` (each defect with its test), `Added to verify, whole track:` and the `Verify:` line

## Out of scope

- Preview, load, report, undo; the independent review (S11).

## Note for the reviewer

A review runs the step's own tests and tries to break them: take a condition out, see a test fail, put it back. Follow each new procedure and function to all its callers.
The review report lists what you ran, what you tried and what you only read, also when you change no code.

## Your full run and the gate

The gate does not run the whole `pnpm verify` (it takes 2,700 to 3,000 s here since the merges of 24 December 2026; `autobuild/CHAIN_C.md`
difference 8). It runs the checks named in "Done when" and typecheck, lint and check. You run the whole one
yourself, once, after your last change of code:

- `pg_ctlcluster 16 main start`, then `pnpm verify` in the background, to its end, with nothing else running beside it.
- At its end, before any `--only` run empties the folder:
  `cp .tmp/verify/vitest.json .tmp/timps1-verify-TIMPS1S10c.json`.
- One line of your report: `Verify: exit 0 in <s> s`, with the seconds measured. No other form is accepted and no failing
  file is excused. A test outside this track that fails only under load: run it alone, then the whole run once more, report both.
- `node autobuild/steps/timps1-gate.mjs added TIMPS1S10c` reads from that copy what your new test files cost. Write its line into the
  report: `Added to verify: <s> s`. Keep it small: set up once per file, few rows, long measures in `*.slow.test.ts`.
- `node autobuild/steps/timps1-gate.mjs verify TIMPS1S10c` tells whether the gate will accept it: the line, the copy with
  `success: true`, and no code changed after the run.
- **A reviewer who changes no code** does not run the whole `pnpm verify`: the tests of "Done when" and the three `--only` phases
  are enough. **A reviewer who changes code** runs it again to its end, refreshes the copy and the two lines above.
