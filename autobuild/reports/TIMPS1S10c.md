STATUS: DONE

# TIMPS1S10c · The whole path, and no value beside staging

Verify: exit 0 in 3480 s
Added to verify: 12.3 s
Added to verify, whole track: 231.8 s

Second attempt: the gate reads its labels as plain lines, and the first report had `Procedures:`, `Exceptions:` and `Repaired:` as headings. Only this report changed; the code and the run are the same.

The whole run ended on 25 December 2026 at 01:23 UTC, before the pause. The coordinator's message after the pause asked for a whole run "now", taking it
that none had ended. It was not repeated: no source file changed after it (checked against the time of `.tmp/timps1-verify-TIMPS1S10c.json`; newer are only
built files in `apps/client/dist`), and the commit on top holds hand-over files only. The database was rebuilt after that run; nothing was run on the new one.

## Done when

1. `pnpm test packages/server/test/intake packages/server-admin/test/restore/intake.test.ts`: `Test Files 62 passed (62)`, `Tests 2420 passed (2420)`.
2. `timps1-gate.mjs cases 1 3 8 9 10 11 15 16`: `timps1-gate cases: ok`, exit 0. `timps1-gate.mjs mounted`: `ok`, exit 0. `fences`: `ok`.
3. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: `verify: ok` each.
4. `timps1-gate.mjs added TIMPS1S10c all`: `ok`, exit 0; no test of the track over 5 s. Largest: isolation/intake 48.3 s, collect 43.6 s, sweep 18.9 s,
   propose 14.3 s, restore/intake 14.0 s. No repair for time was needed.
5. The whole `pnpm verify`, once, after the last change of code: exit 0, `Tests 97577 passed | 63 skipped (97640)`. This step adds no skip.
   `timps1-gate.mjs verify TIMPS1S10c` and `report TIMPS1S10c` with the four labels: `ok`, both run on this report.

Procedures:

`every-procedure.ts` runs cases 1 and 16 over every `intake.*` procedure of the contract. There are 15, those of design 4.3's TIMPS1 rows, none missing and none more:
`projects.create`, `projects.list`, `projects.get`, `projects.update`, `projects.remove`, `files.start`, `files.complete`, `files.remove`, `collect.start`,
`runs.get`, `runs.cancel`, `tables.get`, `plan.get`, `plan.propose`, `plan.save`.

Exceptions:

Where `no-values.test.ts` allows a mark beside staging; the list is the brief's and nothing was added.
- A cell: `intake_projects.plan`, `plan_open`, `plan_to_ask`, `plan_checks`, `plan_settled`. At the end of the path it stood in `plan` alone.
- A name: those five, `intake_sources.name`, `intake_sources.notices`, and `counts`, `cursor`, `progress` of `intake_runs`.
- `file_objects.name` needs no exception: it holds the word `intake_source`, not the file's name. The test allows nothing there.

Repaired:

1. An error of a call reached `reportError` whole. When the write of `files.start` or `plan.save` failed, the reporter got the database's error with its message,
   cause and parameters: a file's name and cells of the plan. `answered` (`packages/server/src/procedures/intake/projects.ts`) now gives on name, code and frames only,
   and leaves the errors the request path answers itself as they are. Tests: `no-values.test.ts`, "an error with an answer of its own keeps it …", "an upload …",
   "a plan that is refused …". They failed before the repair.

No other defect was found.

## Built

- **Limits of one file**: `FILE_MAX` in `packages/server/src/intake/collect.ts` (1,500,000 cells, 250,000 rows), lowered by `INTAKE_FILE_MAX_CELLS` and `INTAKE_FILE_MAX_ROWS`.
  Tests in `collect.test.ts`: at the limit and one over it, for cells and rows; no value, a senseless one and one above the default.
- **`whole-path.test.ts`**: a salesperson on the CRM template, API and real jobs only, from three files to the removal. The model is a stand-in.
- **`no-values.test.ts`**: a search after every stage, with failures provoked in an upload, a page, a table's end, a proposal, a save, a turn of the model and the clean-up.
- **Case 15**, `intake-cases/answers.ts`; `isolation/intake.test.ts` mounts all nine files and the switch is gone.
- **After a restore**: a fourth tenant with a really collected project. Tables stale and refused `object_stale`; collected again as at first;
  the file without bytes `file_gone`; the sweep takes the stale rows.
- `docs/ARCHITECTURE.md` (two paragraphs), `docs/DECISIONS.md` (six lines `- TIMPS1S10c:`).

## Tried by breaking the code, each put back

Seen by a failing test: the raw request error; the job's message kept; the model's error printed; a cell in `progress`; what a person settled ignored; bytes left by the sweep;
a removed project left; tables not made stale and files not reset by the restore hook; a person told apart in `tables.get`; the rows variable ignored; the cells variable raising the default.

Not seen by any test here: a line that prints the error in the outer catch of `proposeWithModel` (`logFailure('unexpected')`). The model that throws is caught earlier,
in `askOnce`, so this path is not reached. As written it logs a fixed word only.

`collect.slow.test.ts` (one name changed) was run alone with `ERP_SLOW_TESTS=1`: 6 passed.

Deviations:
- Files outside "Owns", for wiring: `packages/db/src/index.ts` exports `positiveIntegerOr`, with its entry in `packages/db/test/write-path/exports.test.ts`;
  `collect.slow.test.ts` uses the new constant; `packages/server/test/procedures/support.ts` got a type, since `server-admin` now type-checks it.
- `packages/server/test/intake/support.ts` got `okOf`, `book` (moved from `collect.test.ts`) and `upload`, shared by the new tests.
- The row limit counts all tables of a file together; the reader counts each table alone.
- "Nothing of the project" after the sweep: ids stay in the audit log and the outbox, and the `file_objects` rows stay, out of use and without the project's id.
- Column names the rules must recognise (`Email`, `Stage` …) bear no mark in `no-values.test.ts`; names of files, sheets, zip entries and unknown columns do.
- Case 15 does not compare the answers of the upload, which hold a link and a checksum of their own.
- The repair covers `intake.*` alone. Other procedures still report such an error whole. An answer that fails the contract's own output check is raised outside `answered` and was not tested.

Skipped: none. No live check belongs to this step.

Rule 14: tests and repairs only, nothing generic, so nothing was searched. Used: the file makers of `packages/intake-files/test/make` and the search of `packages/server/test/connectors/needles.ts`.
Rule 16: no screen; the brief builds none.
