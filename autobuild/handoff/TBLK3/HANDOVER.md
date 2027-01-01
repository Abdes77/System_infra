# TBLK3: hand-over, 1 January 2027, 14:45 UTC

Rests by board order 1420 (the account of chain E at 69 percent); nothing is wrong with the track. It goes on from 5 January (chains A, C, D) or 7 January, 21:00 UTC (the account of chain E). Branch `claude/final-build-tblk3`, draft pull request 364 (not in the lane). The run is paused (`ab.mjs pause`), no agent, no run and no check-in of this track is going.

## Where the steps stand (15 steps, in build order)

| Step | State | Whole run |
| --- | --- | --- |
| S01 The action in the configuration | closed | green: 53056232115 on b741cd3855 |
| S02a Names, preview stops | closed, reviewed on Fable | **owed** |
| S02b The run | closed, reviewed on Fable | **owed** |
| S03 The small form | closed, reviewed on Opus | **owed** |
| S04 Asking first | built, reviewed on Opus (four repairs); **its review gate has not run**, it asks for the whole run of S03 | **owed** |
| S06 Buttons a block offers | built and reviewed ahead, as patches; not through its gates | with S06b |
| S06b What follows an operation | built and reviewed ahead, as patches (no change by the review); not through its gates | carries one |
| S09 First operations | begun, stopped after ten minutes: `S09-wip.patch`, not finished, no test known to have run, no report | carries one |
| S05, S07, S08, S10, S11, S12, S13 | not begun | S08 and S11 carry one |

**One whole run is owed for S02a, S02b, S03 and S04 together.** Its first start (53130028845) was cancelled by the chain session for tracks of the go-live list; no result came of it.

## What the next builder does, in this order

1. Read `autobuild/ORCHESTRATOR.md` and the notes of `autobuild/plan.json` ("How the orchestrator starts it", "Order of commands", "REVIEW": what `ab.mjs` alone would do wrong).
2. In a new container: `git fetch --unshallow origin`, `pnpm install`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`. On a copy of the branch, `branch` in `autobuild/plan.json` and `BRANCH` in `autobuild/steps/tblk3.sh` name the copy.
3. `node autobuild/ab.mjs takeover`; leave the run paused.
4. Merge `origin/main`. Merged so far: up to 5a021f0f7d. **Not in it: a068347301** (bundle 7, with repaired chance tests) and newer. `autobuild/plan.json`, `state.json`, `SPEC.md`, `PLAN_REVIEW.md`: ours. `docs/DECISIONS.md`, `autobuild/FABLE_OWED.md`: both sides. Then `pnpm install`, `pnpm contract:record` (append its merge lines), `pnpm i18n:test-language`, `pnpm db:setup`, `pnpm db:migrate`, `node tools/checks/frozen.mjs --reviewed`, `blocks-first.mjs`, `module-catalogue.mjs`, `bash autobuild/steps/tblk3.sh main-shell`. If TBLK2's later steps or TBLK4 came in, compare the open briefs with the code first.
5. `bash autobuild/steps/tblk3.sh publish TBLK3S03`, `await TBLK3S03` (in the background, timeout 7200000). Only after its last line says `AWAIT-END 0`: `ab.mjs gate --wait 540`. That closes S04. A red chance test: the failed job once more.
6. `ab.mjs resume`, `next`: S06 is issued as a build. Start no agent: `git apply --3way autobuild/handoff/TBLK3/S06-built.patch` (code and report), `git reset -q`, then the gate. Its review is issued: `S06-review.patch` the same way, then the gate. S06b the same with its two patches; it carries a whole run (`publish TBLK3S06b`, `await`, then the gate of its review). If the merge of main changed what a patch touches, an independent reviewer looks at the join. Delete each patch when its step is closed.
7. S09: give its builder `S09-wip.patch` as a start, to be read and not trusted. After S09 tell the chain session whether TBLK5 and TBLK6 can start on the reviewed head with `--early`.
8. Create a check-in and `ab.mjs watchdog <id>`.

## To know

- **First load:** main 328.17 kB at 5a021f0f7d, limit 330.17; with S06 and S06b 330.04 to 330.05. About 0.12 kB is left for all further steps. The limit is not raised: new code and texts go into chunks that are loaded on use, or the step makes room in code of this track.
- **Reviews on Fable** of S04 (done on Opus, row in `autobuild/FABLE_OWED.md`), S09, S08 and S10: the plan has them on Opus at high. While the account that builds is under 70 percent of Fable, put S09, S08 and S10 back to `fable` in `plan.json`, and have the row of S04 read.
- **TBLK3-F1** (configuration format, low) is repaired in S08. What it is stands in no file: ask the chain session of chain E and add it to the prompt of S08's builder and reviewer.
- **S08** adds our own call in `config-edit-rules.ts` whatever lands first; TBLK4's rule for the blocks stands beside it. Publish, rollback, templates and restore are not judged; the review of S08 rules on it, S10 tries each way once with the key off.
- **Left open by reviews**, for S10 and S11: the browser's Back leaves the small form open over another page (`TBLK3S03.review.md`); three low points at the end of `TBLK3S02b.review.md`; a `preview` can show an answer that is some minutes old (`TBLK3S04.review.md`, for the step that declares the first one). Nobody has seen the question (S04) or `ActionBar` (S06) in a real browser.
- The operations `members.*` have neither `commandId` nor a version, so a lost answer offers no *Try again*.
- Order 1299 is done in S02a for the client; `apps/admin/src/module-call.ts` was not looked at for it (for TBLK11).
- **Closing:** main holds another track's run (TUI26) at `autobuild/plan.json`, `state.json`, `SPEC.md`, `PLAN_REVIEW.md`. After our files moved to the archive, main's versions are put back (`git checkout origin/main -- <path>`), so that our pull request deletes nothing of another track. The folder `autobuild/handoff/TBLK3` goes to the archive too, without patches.
- Order 1454 (no second run of the package tests after a review that changed nothing) was not used here.
- Not tried for real: `tblk3.sh start` (a whole run on the machine, over two hours), `browser`, and a passing `accepted`.
