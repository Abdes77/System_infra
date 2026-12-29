# TSI1S06 review: Picking a version, and the record of what it did

No fault found in the code, which is unchanged. Seven tests added for rules that could be broken with all 95 tests still passing. Two faults are still not caught, see below.

## Problem fixed

1. **Low to medium (tests that could not fail).** I put 22 faults into the four files, one at a time. 11 were not noticed. Nine of these now fail a test (each run again with the new tests):

| Fault that passed | New test |
| --- | --- |
| Totals sent for today, not for the UTC day the unit began (rule 7), in both places | `with-version.test.ts`, "a unit that began on an earlier day" |
| No limit on how long a run waits for its record (the 4 s of the report) | "is waited for four seconds and no longer, and is written all the same" |
| A `VersionFailure` after a quiet note is not counted; the audit row has the code of an earlier refusal | "a version that failed after a quiet note and a touch" |
| `noteRun` refuses its own tenant when the id is written in capitals | "takes the transaction of its tenant however the id is written" |
| The age of a remembered state counted from the answer, not from the question | `unreadable.test.ts`, "is as old as its question, not as its answer" |
| A content that came late is not used with the remembered state (rule 1) | "gets the content that came too late for the run that asked" |
| A content of another format than the state says is taken | one more case, "has another format" |

## Faults still not caught

- **`last_run` cannot be read** (`#isLast().catch(() => false)` in `with-version.ts`). The code is right: in doubt it writes the touch again. No test fails if that is turned round, because there is no seam that makes only this read fail. If it were turned round, a rolled-back touch could be lost.
- **`orLogged` swallows an error of a transaction that is over.** This changes only a log line: the driver rejects the transaction anyway, and the test "says so when the transaction itself is over" holds in both cases.

## Left as it is

- **A held unit row can cost an automation its change in an API process (low).** `noteRun` waits up to 2 s for the row, inside the automation's transaction. A tenant transaction has 5 s in an API process and 30 s in a worker. An automation that has used more than 3 s when it notes, while another run holds the same unit's row, could pass the 5 s and be rolled back. I read this from the code and did not run it. It matters once an automation runs in an API process.
- **`noteQuiet` locks the unit's row until its transaction ends.** Callers should call it last, as `noted` does with `noteRun`; otherwise two transactions could wait for each other.
- **The deviations of the report** are sound. The `exception` block is needed: the driver does reject a transaction after any failed statement. Asking for `last_run` also after a normal return follows the reason of rule 8; its price is a touch that may be counted twice.
- **`registry.test.ts`** starts its walk at `hash.ts` instead of `index.ts`. It expects the same two findings and still proves that the walk finds an import directly and through another file.

## Checked

- Rules 1 to 12, contract sections B, C and D, and design 5.2, 5.6 and 5.8 against the four files, together with `choose`, `mayAct`, `tenant-db.ts`, `run.ts` and migrations 4401 and 4402.
- The attacks of the brief, by reading and through the tests: a malformed state, a clock that jumps, two runs of one unit at once, an error between two steps, a rollback after `noteRun`, a statement cancelled by the transaction's deadline, a late answer after a newer one.
- `seq`: every write that changes a total raises it, and the reading is one statement, so an older reading cannot win.
- Borders between tenants: every statement names the tenant, `noteRun` refuses another tenant's transaction, the memory is kept per automation and tenant, contents are frozen copies. Log lines, audit rows and events carry ids, codes and counts.
- No copied file, so no row in `THIRD_PARTY.md`. `fast-check` was in the catalog already. Nothing under "Do not change" was touched.

## Commands

- `tsi1-checks.mjs tests` with the four files: `102 tests passed in 4 files`, `tsi1 tests ok`.
- `tsi1-checks.mjs split` with the four files: `102 tests passed in 4 files`, `tsi1 split ok`.
- All of `packages/server/test/automations`: 115 passed in 6 files.
- `tsi1-checks.mjs static`: typecheck, lint and check exit 0, `tsi1 static ok`.
- Not run, as the common rules say for reviewers: the full `pnpm verify`. The stamp in `TSI1S06.runs.json` is of the code before this review added tests.

Frozen files changed: none.
