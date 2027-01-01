STATUS: DONE

# TIMPSS04 The preview job

The job `intake.preview` judges every staged row, counts, and writes only staging, its run and the log.

## Done when

**1. `pnpm test packages/server/test/intake/preview.test.ts`**: exit 0, `Tests 26 passed (26)`, 21 s. By case:
- Exact outcome, reason and counts of a workbook with references, duplicates, bad values, updates, a changed record (both options) and a gone record; only the parent changed is `update`: "says of every row what an import does and why, and counts it"
- A parent that came in a later file; the same file after a load; an empty cell of a field with a default (stays, then cleared and in `clears`); a dropped value that is valid now, and one that is empty now; the plan or an option changed: the five cases of "the same source again". The loads in between are `handOver`, T06C's real job and `settleImport`
- A second preview after a load that left `result`: the rows are judged anew and the next batch is handed over
- `row_too_large`: its own case
- `noHome` of Q40.145, and `unusedOf` before and after a column, a table and a table with all its columns are settled: "what has no home"
- Create but not read: new rows `create`, the linked one `record_gone`. No update right, and a table that refers to itself: `x_parent:forbidden`, rows `create`
- Lines of a document of the same import, and the required `legalEntity` field of an invoice: "documents"
- An earlier run with an import at work: `again` after 10 s twice with nothing touched, then it goes on
- `outdated` for the plan, both kinds of option and staging, each changed in `clear` and again in `sum`; `plan_refused` at the start and in the last slice; cancel
- Pages of 7 with a stop after every page: five stops inside `clear`, every phase cut; counts and rows equal those of an uncut run

**2. All rows outside staging and the run are the same**: "writes nothing outside staging, its run and the log" counts every tenant table but `intake_rows`, `intake_keys`, `intake_runs`, `audit_log*` and `outbox*`, and compares the content (not only the number) of records, versions, links, ledger, imports and import chunks.

**3. `pnpm test packages/server/test/isolation/jobs.test.ts packages/server/test/jobs/accounts.test.ts packages/api-contract`**: exit 0, `Tests 490 passed (490)`.

**4. typecheck, lint, check** (`node tools/verify.mjs --only <name>`): each exit 0. The first `check` was red: `no-eval` read the words "import (" in a comment of preview.ts as a dynamic import. The comment was reworded.

**5. `node autobuild/steps/timps-gate.mjs owns TIMPSS04`**: `timps-gate owns: ok`.

Beside these, `pnpm test packages/server/test/intake/` with the two job files: `Test Files 119 passed`, `Tests 7243 passed` (566 s). After that run only preview.test.ts and one comment of preview.ts changed. No full verify ran; S05's covers this step.

**6. Faults planted**, one at a time, each taken out again. Red with each of the reviewer's:

| Fault | Failed tests |
|---|---|
| `result` not cleared | 1 |
| `settleEarlier` not asked | 1 |
| `checkPlan` left out at the end | 1 |
| pass 2 not judged | 1 |
| pass 2 judged as a create | 2 |
| a new row judged in mode `upsert` | 1 |
| the hash over the cells handed over | 6 |
| no stand-in for a planned document | 1 |
| an unmapped table missing in `unusedOf` | 1 |
| `preview_run_id` set when outdated | 4 |

Of my own: only one round for own references, duplicates not counted (red at once); `checkPlan` left out at the start, a late slice writing its page again, defaults not given before the check (these three were green at first; I strengthened the tests, and they are red now).

## Time

5,000 rows with 500 firms that refer to each other, references, money and e-mail: 0.4 to 0.6 s for a first or second preview, 0.7 s after a load (every row linked), in one slice. 50,000 rows: 3.5 s and 3.8 s, never loaded. `unusedOf` with six columns unread: about 10 ms at 5,000 rows, 110 ms at 50,000. Measured once or twice by a throwaway test in one process, on this machine (4 CPUs, PostgreSQL with `fsync=off`), so not KIMP5's figure. 250,000 rows were not run here (S10).

Deviations:
- `unchanged`, `record_gone` and `changed_here` are decided before T06C's dry check, not after it as 5.3 orders it. An unchanged row is not written, so a check could only refuse a write that never happens.
- `docs/DECISIONS.md` has no new line: the gate's `owner` says no (TIMPSS02, 03 and 06 changed it). The choices stand under "For S13a".

Skipped: none

## What the next steps call

- **Start (S05)**: `startIntakeRun(tx, { projectId, kind: 'preview' })` and the event of `PREVIEW_JOB` with `{ runId }`, in one commit. The job writes `plan_version`, `phase` and the counts itself. It takes the plan as it is when the job begins, which can be newer than the one the start checked.
- **Phases**: `clear`, `clear_keys`, `keys`, `duplicates`, `check`, `sum`. The cursor holds `done` and `total` (rows of the plan's tables), and `done` never steps back.
- **`preview_run_id` is null from the first page on**, since the rows of the earlier preview are being cleared. A cancelled or failed preview leaves none.
- **`counts.objects[table].clears`** is there for every table of a preview, empty when nothing is cleared.
- **`rowJudge(...)` and `judgeRows(judge, rows)`** of `intake/preview.ts` answer outcome, reason, issues, clears and record id of rows with the rights given, and write nothing: for the examples of `preview.get`.
- **`unusedOf(tx, { id })`** asks nobody's rights: call `ownProject` first.
- After an earlier run was settled by `settleEarlier`, its rows read `update`, not `unchanged`: those links have no hash.

## For S13a

DECISIONS, each as TIMPSS04:
- The order of the outcome (first deviation above).
- `noHome.columns` lists columns of tables the plan takes. A table it does not take is named with its rows, without its columns.
- `totals.source` sums every row but the duplicates, skipped rows too: what the source holds.
- `issues` counts the values of rows that are not skipped; a skip is counted by its reason.
- `clears` counts a field an update sends empty, also when the record holds nothing there.
- What T06C refuses in pass 2 is an issue, never a skip: the record is there by then.
- A table that refers to itself is judged in rounds, at most 10 after the first. What a longer chain of `skip_row` still leaves is refused by the load.
- New options are counted by hashes in `intake_keys` under negative column numbers, so no value stands in the cursor. The next preview clears them.

ARCHITECTURE: the job, its phases, `PREVIEW_JOB`, the optional `clears` of the contract. `tools/test/count-baseline.json`: the new file with 26 tests, and one more isolation case.

## Not tested

- A cancel that arrives between the last slice's start and its commit. `moveRun` decides it, and its own tests cover it.
- An aborted `ctx.signal`: it ends a slice at the same line as `sliceMs`.

## Existing code (rule 14)

Nothing searched: the step is platform specific. Reused: `prepareRow`, `writeKeys`, `markDuplicates`, `outcomeOf`, T06C's `readRow`, `writeRow`, `dryCheck` and `importEntities`, `checkPlan`, `loadOrder`, `settleEarlier`, `workOnRun`.
