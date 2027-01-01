# TS7ESVE · Batch E: one whole run for TS7ES06b, TS7ES07a, TS7ES07d

## Outcome
One whole run, GitHub's run of the draft pull request or a full `pnpm verify` here, green on files that hold them all, proves the 3 steps of batch E together. Until then none of them is finished.

## Read
- autobuild/steps/ORCHESTRATOR_NOTES.md "Proofs"; the head of autobuild/steps/ts7e-batch.mjs (below: `batch`)
- autobuild/reports/{TS7ES06b,TS7ES07a,TS7ES07d}.md, the lines `Deviations:` and `Flaky:`; a brief or a review only when a red test leads there

## Owns
- autobuild/reports/TS7ESVE.md; the line `Verify:` in the reports of the batch and autobuild/reports/ts7e-batch-E.json, written by `batch prove` alone
- a repair, by its cause, in the files the steps of this batch and TS7ES07b own; docs/DECISIONS.md (one line per repair)

## Do not change
- packages/*/test/contract/**, docs/contracts/**; packages/db/migrations/**, new files too: a red that needs a migration is `STATUS: BLOCKED` with the cause, and the orchestrator plans the new file 3126 to 3129 as a step of its own; autobuild/steps/**; no test is loosened, skipped or given a longer limit to get a pass

## Interfaces
1. `node autobuild/steps/ts7e-batch.mjs github E` judges the newest run of the branch at GitHub. TS7ES07b is already built and reviewed on top of this batch. It is not part of the proof, and GitHub's run does not hold it; a run made here does.
   - **Exit 0**: `node autobuild/steps/ts7e-batch.mjs prove E --github <run id>`, then the report. Nothing else runs.
   - Exit 3, still going on: ask again every few minutes; start nothing heavy. When it says that jobs wait for more than 20 minutes, cancel that run (`gh api -X POST repos/abdes77/system_infra/actions/runs/<id>/cancel`) and go to 2.
   - Exit 1, red: the log of a failed job is `gh api repos/abdes77/system_infra/actions/jobs/<job id>/logs`; go to 4 with its red tests. Exit 1 for another reason (no run, another commit, a job skipped or cancelled, a skipped test): say the reason in the report and go to 2.
2. The run here: `pg_ctlcluster 16 main start`; every server and test run of yours is stopped. `node autobuild/steps/ts7e-batch.mjs run E` starts it in the background and refuses while something heavy runs; its log, exit code and test report lie in `.tmp/ts7e-batch/E/`. `node autobuild/steps/ts7e-batch.mjs wait E` waits up to 9 minutes; repeat it until the run has ended (60 to 100 minutes on this machine). Meanwhile start nothing and change no file.
3. **Exit 0**: go to 5.
4. **Red, there or here.** It belongs to the whole stack until its step is found: name that step in the report. For each red test: run its file alone and read the code.
   - A break of the batch, or a test of this track that is too tight or meets another one: repair the cause, with a test, run what the repair touches (its own folders, isolation, contract), then the whole run here, from 2 (GitHub's run does not hold your repair).
   - Red only by time, on a file this batch does not touch: there is no pass for it. Look for what ran beside it, make a fresh test database (`cd / && runuser -u postgres -- dropdb --if-exists --force erp_test`; the next run makes it again), and run again from 2. Red a second time in the same way: `STATUS: BLOCKED` with both runs, their red tests and seconds; the orchestrator asks for another machine.
   - A break that cannot be repaired inside the files of this batch: `STATUS: BLOCKED` with the cause.
5. `node autobuild/steps/ts7e-batch.mjs prove E` writes `Verify: exit 0 (batch E, <sha>, <passed> passed)` into the report of each step; with `--github <run id>` the line names GitHub's run, and its number, commit and jobs go into autobuild/reports/ts7e-batch-E.json. It refuses any run that did not end with exit 0, that ran on other files, or that was not the whole suite. Never write that line by hand into those reports.

## Rules
- Track TS6B is not merged: use nothing of it. New lines at the end of docs/DECISIONS.md start `- TS7ESVE: `; never open that file whole (`tail -n 20`).
- No hosted service is touched but GitHub: you read runs, jobs and logs by `gh api`, and may cancel a waiting run of this branch; you push and commit nothing. Stop every server you start.
- The report has these lines, each alone: the same `Verify: …` line; `Runs: <n>`, all whole runs made for this batch, GitHub's among them, with the red tests of each below it (`.tmp/ts7e-batch/E/runs.jsonl`); `Repaired: none`, or `Repaired: ` with the files and causes (`batch repaired E` lists the files); `Plan changes needed:` with what a later brief must know, or `none`.

## Done when
- `node autobuild/steps/ts7e-batch.mjs check E` exits 0, but for the review of a repair, which comes after you
- each repair has a test that was red before it, and the last whole run was made after the last repair
- `node tools/verify.mjs --only check` exits 0 (after the run has been proven)

## Out of scope
New features, findings that break nothing (into the report), the measures and the acceptance.

## For the reviewer
- Only when code was repaired; the orchestrator starts you before the gate. Read the working tree's changes (`git diff HEAD`, and the untracked files) and the report. Is each repair the cause or only the red test? Was a test loosened? Does it touch isolation, sign-in or a permission rule? Change nothing.
- Write autobuild/reports/TS7ESVE.review.md: line 1 `REVIEW: PASS` or `REVIEW: CHANGES`, then the line `Tree: <hash>` as `node autobuild/steps/ts7e-batch.mjs repaired E` prints it, then the findings with file and line, and each changed frozen file by its full path.
