# TS7ESVD · Batch D: one full verify for TS7ES06a, TS7ES06b, TS7ES07a, TS7ES07b

## Outcome
One full `pnpm verify` that ended with exit 0 proves the 4 steps of batch D together. Until then none of them is finished.

## Read
- autobuild/steps/ORCHESTRATOR_NOTES.md "Batches"; the head of autobuild/steps/ts7e-batch.mjs (below: `batch`)
- autobuild/reports/{TS7ES06a,TS7ES06b,TS7ES07a,TS7ES07b}.md, the lines `Deviations:` and `Flaky:`; a brief or a review only when a red test leads there

## Owns
- autobuild/reports/TS7ESVD.md; the line `Verify:` in the reports of the batch, written by `batch prove` alone
- a repair, by its cause, in the files the steps of this batch own; docs/DECISIONS.md (one line per repair)

## Do not change
- packages/*/test/contract/**, docs/contracts/**; packages/db/migrations/**, new files too: a red that needs a migration is `STATUS: BLOCKED` with the cause, and the orchestrator plans the new file 3126 to 3129 as a step of its own; autobuild/steps/**; no test is loosened, skipped or given a longer limit to get a pass

## Interfaces
1. `pg_ctlcluster 16 main start`; every server and test run of yours is stopped. `node autobuild/steps/ts7e-batch.mjs run D` starts the run in the background and refuses while something heavy runs. Its log, exit code and test report lie in `.tmp/ts7e-batch/D/`.
2. `node autobuild/steps/ts7e-batch.mjs wait D` waits up to 9 minutes; repeat it until the run has ended (70 to 100 minutes on this machine). Meanwhile start nothing and change no file.
3. **Exit 0**: go to 5.
4. **Red.** For each red test: run its file alone and read the code.
   - A break of the batch, or a test of this track that is too tight or meets another one: repair the cause, with a test, run what the repair touches (its own folders, isolation, contract), then the full run again from 1.
   - Red only by time, on a file this batch does not touch: there is no pass for it. Look for what ran beside it, make a fresh test database (`cd / && runuser -u postgres -- dropdb --if-exists --force erp_test`; the next run makes it again), and run again from 1. Red a second time in the same way: `STATUS: BLOCKED` with both runs, their red tests and seconds; the orchestrator asks for another machine.
   - A break that cannot be repaired inside the files of this batch: `STATUS: BLOCKED` with the cause.
5. `node autobuild/steps/ts7e-batch.mjs prove D` writes `Verify: exit 0 (batch D, <sha>, <passed> passed)` into the report of each step. It refuses any run that did not end with exit 0, that ran on other files, or that was not the whole suite. Never write that line by hand into those reports.

## Rules
- Track TS6B is not merged: use nothing of it. New lines at the end of docs/DECISIONS.md start `- TS7ESVD: `; never open that file whole (`tail -n 20`).
- No hosted service is touched. Stop every server you start.
- The report has these lines, each alone: the same `Verify: …` line; `Runs: <n>`, all full runs made for this batch, with the red tests of each below it (`.tmp/ts7e-batch/D/runs.jsonl`); `Repaired: none`, or `Repaired: ` with the files and causes (`batch repaired D` lists the files); `Plan changes needed:` with what a later brief must know, or `none`.

## Done when
- `node autobuild/steps/ts7e-batch.mjs check D` exits 0, but for the review of a repair, which comes after you
- each repair has a test that was red before it, and the last full run was made after the last repair
- `node tools/verify.mjs --only check` exits 0 (after the full run has been proven)

## Out of scope
New features, findings that break nothing (into the report), the measures and the acceptance.

## For the reviewer
- Only when code was repaired; the orchestrator starts you before the gate. Read the working tree's changes (`git diff HEAD`, and the untracked files) and the report. Is each repair the cause or only the red test? Was a test loosened? Does it touch isolation, sign-in or a permission rule? Change nothing.
- Write autobuild/reports/TS7ESVD.review.md: line 1 `REVIEW: PASS` or `REVIEW: CHANGES`, then the line `Tree: <hash>` as `node autobuild/steps/ts7e-batch.mjs repaired D` prints it, then the findings with file and line, and each changed frozen file by its full path.
