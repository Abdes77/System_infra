# Hand-over of track TWS12: for whoever runs the build

The plan is `autobuild/plan.json`, the briefs are `autobuild/steps/TWS12S*.md`, what the plan's critics said and what was done is `autobuild/PLAN_REVIEW.md`. This file says what the plan cannot: how a gate gets its evidence, which steps share a run, and how `main` comes in. Read it again after every compaction.

## A step, from start to end

1. Before the first step of a stack and before a step that stands alone: `node autobuild/handoff/TWS12/gate.mjs owed` has to say `nothing is owed`. Then `node autobuild/ab.mjs next`; start the agent it describes. (A gate that passes prints the next action by itself: ask `owed` before you start that agent too.) The builder makes the step's own tests, typecheck, lint and check green and ends. It runs no package tests and no whole verify.
2. `node autobuild/ab.mjs gate --wait 540` (the build gate). `gate.mjs evidence` lets it pass without a large run. The step is committed and the review is issued.
3. The reviewer ends. **Is the step the last of its stack, or does it stand alone?** Then, with nothing else on the machine (no agent, test, build, server or browser), as a background command:
   `bash autobuild/handoff/TWS12/package-tests.sh <step> verify`. It refuses a step that is not the last of its stack.
4. `node autobuild/ab.mjs gate --wait 540` (the review gate). The step's own checks run again, on the reviewed code. A step inside a stack passes as **owed**; the last one, and one that stands alone, only with a run with exit 0 on **exactly the present code**.

A run is a file, `autobuild/handoff/TWS12/runs/<step>.<packages|verify>.json`: command, exit code, counts, time and the hash of what tests and checks read: packages, apps, tools, e2e, templates, contracts, patches, **docs**, .github, autobuild/specs, the scripts in autobuild and every file of the root. After any change of these the hash is another one and a new run is due. A commit, a report, a reading (autobuild/kpi.json, docs/KPI_LOG.md, docs/acceptance) and docs/DECISIONS.md and docs/BUILD_REPORT.md change nothing. **Change no other document between a run and its gate**: tests read the runbook, ARCHITECTURE.md, HOWTO.md, HUMAN_TODO.md, .env.example and more. Where a package run is enough, the script finds the packages itself (changed since the step, or the first step of its stack, was issued; those that use them; those that read their files by path): never type a list. It takes one lock, so two runs never meet. `node autobuild/handoff/TWS12/gate.mjs selftest` proves the script; run it after any change to it, and have the change read by somebody who did not make it (order 1219).

The own tests of a step run through `side.sh`: one vitest run with typecheck, lint and check beside it, as `pnpm verify` does it. Tried on S01's list on 31 December 2026: the same 35 files and 3,655 tests as the three runs one after another, all four parts in 191 s. K1, KPIs and the browser run stay alone.

## A stack: steps that share one run (orders 1123, 1214, 1263)

| Stack | Steps | Whole verify with |
| --- | --- | --- |
| alone | S01 | (package run, made) |
| A | S02, S04 | S04 |
| B | S05, S06a, S07a | S07a |
| C | S07b, S09, S10 | S10 |
| D | S11, S13, S14 | S14, before the merge |
| alone | S14b (after the merge) | S14b |
| alone | S15 (acceptance) | S14b's run while the code is equal, else a new one |
| alone | S16, which is the closing | a new one after its review: it changes documents that tests read. GitHub's run counts when the reviewer changed nothing |

- Each step keeps its own independent review and its own checks, green on its own commit, before the next one begins. Shared is the large run only. Each stack ends with a **whole** verify, because order 1263 wants one after every third step; a package run would save next to nothing here: a stack that touches packages/db or packages/server needs nearly every test there is. `gate.mjs stacks` prints the stacks and refuses a plan that breaks a rule.
- **Owed is not done.** ab.mjs counts such a step as done, since it goes on to the next. Say and write "built and reviewed, run owed", never "done", on the board, to the chain session and to the owner, until the run is there; `gate.mjs owed` lists them. Their reports say `Package tests: owed, with <last step>`; the gate of the last step writes the result into all of them and the notes `runs/<step>.owed.json` get `paid`. Nobody writes these lines or notes by hand.
- **A red run belongs to the whole stack until its step is found.** Do **not** call the gate on a red run: each refusal spends one of the review's tries, the second one takes the reviewer's changes out, and the third runs on the strongest model.
  1. Read `.tmp/TWS12-<step>-verify.out`. Run each red file alone. Green alone and on the list "Red now and then" in the briefs: note both results in the last step's report and make the run again.
  2. Red alone: find the step. What does the test read? `git log --oneline <base>.. -- <those files>` names it nearly always (`base` stands in `runs/<first step>.owed.json`). If not: `git worktree add .tmp/find <commit>`, `pnpm install --offline` there, run only the red file on the commits "TWS12S…: review" of the stack, the oldest first; then `git worktree remove .tmp/find`. Not on any of them and on `<base>` red too: it is not ours; tell the keeper on the board.
  3. One Opus agent, high, repairs the cause in the tree, as part of the last step, with a case; never the test, unless the test itself is wrong. A second one that did not see the repair reads it. Both write into the report of the step whose fault it was (`Repaired after the shared run:` what, where, who read it) and into the last step's review report. If guard code of S02 to S07b is repaired after S14's review, it is in the second short Fable pass (point 8 below).
  4. The step's own tests through `side.sh`, then a new whole run: the code is another one. Only then the gate.
- **The last step will not come** (blocked, or kept after three failed reviews): pause; make its run all the same (`package-tests.sh <last step> verify`), then `gate.mjs settle <a step of the stack>`. A step that ab.mjs closed with the word `dropped` has no review: have one made, then `gate.mjs owe <step> <commit it was issued on>`; that holds for the last step of a stack too. No other stack begins before. Was the last thing to happen to S16 or S14b such a `dropped`, `gate.mjs evidence <step> verify` says whether a green whole run on the present code is there.
- **No merge inside a stack**: the gate refuses to begin or to count a shared run when a merge stands between the first step of the stack and now. Did it happen all the same, and nothing was pushed: `git branch joined`, `git reset --keep <merge>^1`, pay there, then merge again with `joined` as the model for the conflicts. Pushed already: stop and tell the chain session.
- After the merge GitHub's run may count: push, wait until every job is green, `git fetch`, then `node autobuild/handoff/TWS12/gate.mjs github <step> <run id>`. It asks GitHub for the run, its commit, the jobs `verify` and `e2e`, compares the code of that commit with the one here, and refuses a run that tested the branch joined with a newer `main` than it holds (GitHub tests a pull request joined with `main`): then merge `main` again or make the run here. Until then the runs are **local**: the branch conflicts with `main`, so GitHub starts none, and nothing is pushed to a second branch.
- A local whole run lasts about an hour and a half; do not let it cross midnight UTC.

## While a run goes on

- **The next step is not built.** In the same tree it would change files the running tests read, and the run would count for nothing. A second clone with databases of its own is not worth it here: the run uses all 4 CPUs and most of the 15 GB, so both would slow down, and tests that measure time turn red, which costs a whole new run. With six runs left in the track there is little to win.
- Good beside it, because it costs hardly any CPU: reading reports and the next briefs against the code, writing the merge's list, the board, pushes of reports and patches. Nothing under docs/ but DECISIONS.md is written. No test, build, typecheck, lint, server or browser.

## Pushes every hour, and the board

- **Unfinished work is pushed as a patch**, never as product files: ab.mjs judges a step by what changed since it was issued, and a commit of product files in the middle of a step spoils that. With an index of its own, so that new files are in it and the tree stays as it is:
  ```
  export GIT_INDEX_FILE=.tmp/wip-index; git read-tree HEAD
  git add -A -- . ':!autobuild'; git diff --cached --binary HEAD > .tmp/wip.patch; unset GIT_INDEX_FILE
  cp .tmp/wip.patch autobuild/handoff/TWS12/wip/<step>-<build|review>.patch
  git add autobuild/handoff/TWS12/wip && git commit -m "<step>: wip, unfinished work as a patch [skip ci]" -- autobuild/handoff/TWS12/wip && git push
  ```
  Reports written so far go beside it with the ending `.md.txt`. The reading end: on the commit before it, `git apply <patch>`. When the step is closed its files in `wip/` are deleted with the next commit. The repository is public: look through the patch for what must not stand there.
- **The board is read from a folder of its own**: `git clone --depth 1 --branch claude/coord "$(git remote get-url origin)" <a folder outside this repository>`, later `git -C <folder> pull`. **Never `git fetch --depth` in this repository**: it makes it shallow, and `frozen.mjs --reviewed`, `git merge-base` and the gate's ancestors turn red. Did it happen: `git fetch --unshallow origin`.

## The merge of `main` (between S14 and S14b)

Every step up to S14 goes on without TWS1 in `main`. S14b does not: it is the step after the merge.

1. **Before the review gate of S14**: `node autobuild/ab.mjs pause "wait until TWS1 is in main"`. The whole run of stack D comes first; no stack reaches over the merge, and `gate.mjs owed` has to be empty before it. The gate still works while the run is paused, and it then issues nothing. (Forgotten, and S14b was issued: start no agent, pause, go on with 2.)
2. Wait. `git fetch origin main`, then `git cat-file -e origin/main:autobuild/archive/TWS1/plan.json` says when TWS1 is in. Until then the run stays paused; no step is started to end `BLOCKED`.
3. Tree clean, then `git merge --no-ff --no-commit origin/main`.
4. **The trap.** Our `autobuild/plan.json`, `SPEC.md` and `state.json` have the history of TWS1's files of the same name, and TWS1 moved those into `autobuild/archive/TWS1/`. Git takes that for a renaming: **without a conflict and without a word** it puts OUR files into TWS1's archive and deletes ours; its option `no-renames` does not help (tried on 31 December 2026). So always, also when the merge "went well":
   ```
   git checkout origin/main -- autobuild/archive/TWS1
   git checkout HEAD -- autobuild/plan.json autobuild/SPEC.md autobuild/PLAN_REVIEW.md autobuild/state.json autobuild/handoff/TWS12 $(git ls-tree -r --name-only HEAD autobuild/steps autobuild/reports | grep TWS12)
   git diff --cached --exit-code origin/main -- autobuild/archive/TWS1
   git diff --cached --exit-code HEAD -- autobuild/plan.json autobuild/SPEC.md autobuild/PLAN_REVIEW.md autobuild/state.json autobuild/handoff/TWS12
   ```
   Both last commands must print nothing. TWS1's reports that are still under `autobuild/reports/` here go: `main` has them in the archive. `autobuild/handoff/TWS1` is as `main` has it.
5. The other conflicts: shared documents keep both sides; `packages/server/src/sites/**`, `apps/site/**` and TWS1's tests are `main`'s, with this track's lines put in again (`store.ts`, `pages.ts`, `preview-pages.ts`, `register.ts`, `index.ts`, `door/rules.ts`, `apps/site/server/index.ts`, `routes/index.ts`); `docs/acceptance/suites.json` and `autobuild/kpi.json` are `main`'s; `pnpm install`; `tools/contract-frozen.json` by `pnpm contract:record`. An agent (Opus, high) may resolve them; it does not commit.
6. Commit the merge as a merge (`git rev-list --parents -1 HEAD` shows two parents), push, write `autobuild/handoff/TWS12/MERGE.md` (each conflict and how it was resolved, the commit).
7. `node autobuild/ab.mjs resume`, then `next`: S14b. Its report names the merge commit; `gate.mjs merged` checks it.
8. **Second short pass on Fable** when the merge or S14b changed code of the kind S14 read (its report says so: `Guard code changed after S14:`): a review of only those files, written to `autobuild/reports/TWS12S14b.fable.review.md`; above the ceiling of 70 % of the week's Fable usage a row `| TWS12 | TWS12S14b (review) | … |` in `autobuild/FABLE_OWED.md` in its place. S15 asks for one of the two.

Should `main` move again before the closing: merge again the same way, S14b's duties and a new whole run on the new code (`package-tests.sh TWS12S14b verify` works for a closed step too), and an independent eye on the resolution.

## Fable

Only S14's review (COORDINATION section 13). Above 70 % of the week's usage, or when it cannot be read: S14's review on Opus at high effort, and a row `| TWS12 | TWS12S14 (review) | …` in `autobuild/FABLE_OWED.md`, written before that review starts.

## Never

A raised limit, a skipped, shortened or loosened test, a line written into a report by hand in the place of a run, a push to another branch, a deployment. The repository is public: a weakness of `main` in sign-in, permissions, isolation or money goes to the chain session in a message, never into a file.
