# TBLK3: hand-over, 1 January 2027

**Going on since 1 January, 08:35 UTC (board order 1420); what this block says replaces the lines below where they differ.**

- Closed and reviewed: S01, S02a, S02b, S03. S04 is built and reviewed (four repairs), its review gate waits for the whole run. Next: S06, S06b, S09, S05, S07, S08, S10 to S13 (15 steps; whole runs at S01, S03, S06b, S09, S08, S11 and the closing).
- **Owed: the whole run of S03, which now holds S02a, S02b, S03 and S04.** The first (53130028845) was cancelled by the chain session for go-live tracks. Start: `bash autobuild/steps/tblk3.sh publish TBLK3S03`, then `await TBLK3S03`; only after `AWAIT-END 0` `node autobuild/ab.mjs gate --wait 540` closes S04.
- Main is merged up to 5a021f0f7d. First load: main 328.17 kB, limit 330.17, this branch 329.86.
- The reviews of S04, S09, S08 and S10 run on Opus while the account is at its Fable limit, each with a row in `autobuild/FABLE_OWED.md`.
- Left open by reviews for S10 and S11: the browser's Back leaves the small form open over another page (`TBLK3S03.review.md`); three low points of `TBLK3S02b.review.md`.
- Points 3 and 4 of "What the next builder does first" are done.

Parked by board order 1343; nothing is wrong with the track. Work goes on from 5 January (chains A, C, D) or 7 January, 21:00 UTC (the account of chain E). Branch `claude/final-build-tblk3`, draft pull request 364 (not in the lane). The run is paused (`ab.mjs pause`), no agent and no run of this track is going, the check-in is switched off.

## Where the steps stand

| Step | State | Whole run |
| --- | --- | --- |
| S01 The action in the configuration | done, reviewed (Opus), nothing to change | green on GitHub: run 53056232115 on b741cd3855, second attempt. The first was red only in `archive.test.ts`, the test of main that order 1297 names |
| S02a Names, preview stops | done, reviewed (Fable), nothing to change | **due** |
| S02b The run | done, reviewed (Fable): no fault in the code, four weak tests repaired | **due** |
| S03, S04, S06, S09, S05, S07, S08, S10, S11, S12, S13 (in this order) | not begun | |

Nothing is half done. The whole run that is due for S02a and S02b is the one S03 carries (`autobuild/plan.json`, notes, "How the orchestrator starts it").

## What the next builder does first

1. Read `autobuild/ORCHESTRATOR.md` and the notes of `autobuild/plan.json`: "How the orchestrator starts it", "Order of commands" and "REVIEW" say what `ab.mjs` alone would do wrong (a retry on Fable, a step closed as `dropped`).
2. In a new container: `git fetch --unshallow origin`, `pnpm install`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`. On a copy of the branch, `branch` in `autobuild/plan.json` and the branch in `autobuild/steps/tblk3.sh` name the copy.
3. `node autobuild/ab.mjs takeover`. Before `resume`, while it is paused: merge `origin/main` (merged so far up to 76bcacd23a), `pnpm install`, then `bash autobuild/steps/tblk3.sh main-shell`, `node tools/checks/blocks-first.mjs`, `node tools/checks/module-catalogue.mjs`. Look whether TBLK2 or TBLK4 came into main: the briefs were written for a main without them.
4. Also before `resume`, one line into the briefs of S03, S04, S05, S06 and S07: see "First load".
5. Create a check-in, `ab.mjs watchdog <id>`, `ab.mjs resume`, `ab.mjs next`: S03 (Sonnet, medium; pause before the gate of its first attempt).

## First load

The track may add 2 kB to the first load of main and has used all but 0.25: 344.00 of 344.25 kB after the review of S02b, main itself 342.25. Every later step keeps its code and texts in chunks that are loaded when they are used. The limit is not raised. If a step cannot do that, it makes room in what S02a and S02b added.

## To know

- S02b gave `run` two open places, `parts` of `OperationsProvider` (`form` for S03, `question` for S04). Until S04 is in, an operation that has to be asked first does not run. Any `result` but `none` ends as not available until S05.
- Three low points the review of S02b left open, each in a file of the first load (`autobuild/reports/TBLK3S02b.review.md`, last section): no word to the person when the chunk of the run cannot be loaded; `then` still runs when the person has left the page; the description a block gets of an operation is frozen only at the top. S10 decides on them.
- `OperationOutcome` has a new member `unknown` (`docs/DECISIONS.md`).
- The operations `members.*` of S09 have neither `commandId` nor a version, so a lost answer offers no *Try again*.
- S08 adds our own call in `config-edit-rules.ts` whatever lands first (ruling of the chain session; TBLK4's rule for the blocks stands beside it). Publish, rollback, templates and restore are not judged; the Fable review of S08 rules on it, and S10 tries each way once with the key off.
- TBLK3-F1 (configuration format, low) is repaired in S08. What it is stands in no file: ask the chain session of chain E, and add it to the prompt of S08's builder and reviewer.
- After S09 the chain session wants to know whether TBLK5 and TBLK6 can start on the reviewed head with `--early`.
- Order 1299 is done in S02a for the client; the staff app's `apps/admin/src/module-call.ts` was not looked at for it (for TBLK11).
- Read what `tblk3.sh await` said before `ab.mjs gate`: only after `AWAIT-END 0`. The command's own exit code in the background says nothing.
- Not tried for real: `tblk3.sh start` (a whole run on the machine, over two hours), `browser` and a passing `accepted`.
