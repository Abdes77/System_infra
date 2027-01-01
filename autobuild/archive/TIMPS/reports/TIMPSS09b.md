STATUS: DONE

# TIMPSS09b: Load and report, from outside

`intake.load.start`, `intake.report.get` and `intake.report.skipped` exist. The second full run of S08b to S09b is started detached after this report; its lines are written by the gate. Until they are here, no green full verify of this code has been seen.

**The first full run was red**: exit 1 in 4288 s, one failed test of 172,743: `packages/server/test/support/staff-member.test.ts`, "every test file that makes one removes them at its end", naming `intake/load-procedures.test.ts`. That file called `removeSupportStaff` inside a larger `afterAll`; the guard wants the line `afterAll(removeSupportStaff);`, as the other files have it. The file now has that line; the guard is unchanged. I had not run `packages/server/test/support` before that run. No staff rows were deleted by hand: the helper removes only those its own process made, and I did not look in the test database for rows left over.

After the repair, `pnpm test packages/server/test/support tools/test tools/checks/test` with both test files of this step: `Test Files 43 passed (43)`, `Tests 1030 passed (1030)`, 146 s. `typecheck`, `lint`, `check`: exit 0 each; `owns TIMPSS09b`: ok. The results under "Done when" are from before the repair, which changed only where that one call stands.

**One fault of an earlier step was found and repaired.** A table called `__proto__` (the fixture `csv/header-names.bin` is such a file) was loaded, but its counts were missing from every answer. zod's record and the serializer of oRPC both leave out a member of that name without a word. Such a table now gets the key `__proto__ #<hash>` when it is staged; its name stays.

## Done when

**1. `pnpm test packages/server/test/intake/load-procedures.test.ts packages/server/test/intake/report.test.ts`**: `Test Files 2 passed (2)`, `Tests 11 passed (11)`, 105 s. After one comment was reworded they ran again together with `stage.test.ts` and `packages/api-contract`: `Test Files 17 passed (17)`, `Tests 456 passed (456)`.

| Asked for | Test |
| --- | --- |
| Each refusal as the API answers it, the names in both `confirm_…` answers | "answers each refusal with its own code and reason …"; `imports_off` and `project_closed` in "is refused while the workspace has no import …"; the real support session in its own test |
| The names go nowhere else | "gives the names to the person alone …": console, reporter, audit entries, events |
| KIMP1b | "ends as created, updated, unchanged or skipped with a reason, exactly" |
| More than 100 refused rows | "have a reason each, also past the first hundred …": 150 refused by the store only |
| Create but not read | "writes the new rows, and tells no sum …" |
| Skipped file corrected and sent again | "corrected and sent again become records once …" |
| A field hidden after the load | "names no field that was hidden after the load …", also with the right to some records gone |

KIMP1b: the test compares its list with the folder, so no fixture can be missed. Each file goes through the real upload, collect, preview and load twice, the second time with another column as the note. What must come out is told from the cells alone: for most files from the hand-written expectation of the case. For the group `kind`, a case with a lowered limit and files whose name the upload would refuse, the reader itself says what the file holds. All four ends occur; 330 records were made, each with one link. The skipped rows in the file are the very rows, cell by cell.

**2. `node autobuild/steps/timps-gate.mjs cases preview:7 … report:14`**: `timps-gate cases: ok`. **`… matrix preview load`**: `timps-gate matrix: ok`.

**3. `pnpm test packages/server/test/isolation/procedures packages/server/test/isolation/intake.test.ts packages/server/test/assistant packages/server/test/billing-stage packages/api-contract`**: `Test Files 57 passed (57)`, `Tests 3495 passed (3495)`. That is more than the brief's command: `procedures.test.ts` holds only half of the procedures, so all three files ran. **`node tools/checks/quota-sites.mjs`**: ok.

**4. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`**: exit 0 each. The first `check` was red: `no-eval` took the words "import (" in a comment of mine for code. I reworded the comment.

`node autobuild/steps/timps-gate.mjs owns TIMPSS09b`: `timps-gate owns: ok`.

**5. Because `stage.ts` changed: `pnpm test packages/server/test/intake packages/intake-files`**: `Test Files 162 passed (162)`, `Tests 8807 passed (8807)`.

**6. Faults**, one at a time against the two test files without KIMP1b, each removed:

| Fault | Red |
| --- | --- |
| The owner not asked in `report.skipped` (`ownRun` in `skippedPage`) | 1 |
| `changing` left out in `load.start` | 1 |
| A `confirm_…` refusal answered as `INTERNAL` | 2 |
| A column, a table missing in `confirm_columns` (two faults) | 2, 1 |
| `UnconfirmedError` not caught, so the names are lost | 2 |
| `report.get` answers the stored counts | 1 |

KIMP1b was red before the repair in `stage.ts`, with the table `__proto__` missing.

Outside Owns: packages/server/src/intake/stage.ts, a table called `__proto__` gets a key that an answer can carry; without it KIMP1b cannot hold. The gate's `owner` said yes.

Deviations:
- `report.get` answers any run of the caller's project, as `runs.get` does. Only `report.skipped` wants a load (`rows_gone` for any other run).
- The names travel as `missing` in the `CONFLICT` data that `load.start` alone declares: `{ updates, unusedColumns, unusedTables }`, in the form of `confirm`.
- `docs/DECISIONS.md` has no new line: the gate's `owner` said no (S09 changed it since the last full run). I had added three lines before I read that answer and took them out again; the file is as it was.

For S13a:
- `docs/DECISIONS.md`: the key of a table called `__proto__`, `missing`, and `report.get` for any run.
- `tools/test/count-baseline.json`: `load-procedures.test.ts` 5 tests, `report.test.ts` 6, and the cases and matrix tests that are now registered.

Not covered: other objects keyed by names of the source were not searched for the same loss. KIMP1b takes about 100 s, the longest part of these tests.

Skipped: none; no live check belongs to this step.

NOT FROM BLOCKS: none; this step has no screen (track TIMPSB).

Existing code (rule 14): nothing searched, the step is specific to this platform. Reused: `startLoad`, `runShown`, `ownRun`, `skippedPage`, the cases and reader of `@erp/intake-files`. No copied files.
Tenants: 10 -> 10
Verify: exit 0 in 4625 s, 172743 tests
