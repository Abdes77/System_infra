# Hand-over of track TWS12: for whoever runs the build

The plan is `autobuild/plan.json`, the briefs are `autobuild/steps/TWS12S*.md`, what the plan's critics said and what was done is `autobuild/PLAN_REVIEW.md`. This file says what the plan cannot: how a gate gets its evidence, which steps share a run, and how `main` comes in. Read it again after every compaction.

## A step, from start to end

1. Before the first step of a stack and before a step that stands alone: `node autobuild/handoff/TWS12/gate.mjs owed` has to say `nothing is owed`, or name only the stack whose GitHub run goes on (section "GitHub's run"). Then `node autobuild/ab.mjs next`; start the agent it describes (**not for S05, S09 and S06a**: next section). (A gate that passes prints the next action by itself: ask `owed` before you start that agent too.) The builder makes the step's own tests, typecheck, lint and check green and ends. It runs no package tests and no whole verify.
2. `node autobuild/ab.mjs gate --wait 540` (the build gate). `gate.mjs evidence` lets it pass without a large run. The step is committed and the review is issued.
3. The reviewer ends. **Is the step the last of its stack, or does it stand alone?** Then, with nothing else on the machine (no agent, test, build, server or browser), as a background command:
   `bash autobuild/handoff/TWS12/package-tests.sh <step> verify`, or at GitHub (section "GitHub's run"). The script refuses a step that is not the last of its stack.
4. `node autobuild/ab.mjs gate --wait 540` (the review gate). The step's own checks run again, on the reviewed code. A step inside a stack passes as **owed**; the last one, and one that stands alone, only with a run with exit 0 on **exactly the present code**.

A run is a file, `autobuild/handoff/TWS12/runs/<step>.<packages|verify>.json`: command, exit code, counts, time and the hash of what tests and checks read: packages, apps, tools, e2e, templates, contracts, patches, **docs**, .github, autobuild/specs, the scripts in autobuild and every file of the root. After any change of these the hash is another one and a new run is due. A commit, a report, a reading (autobuild/kpi.json, docs/KPI_LOG.md, docs/acceptance) and docs/DECISIONS.md and docs/BUILD_REPORT.md change nothing. **Change no other document between a run and its gate**: tests read the runbook, ARCHITECTURE.md, HOWTO.md, HUMAN_TODO.md, .env.example and more. Where a package run is enough, the script finds the packages itself (changed since the step, or the first step of its stack, was issued; those that use them; those that read their files by path): never type a list. It takes one lock, so two runs never meet. `node autobuild/handoff/TWS12/gate.mjs selftest` proves the script; run it after any change to it, and have the change read by somebody who did not make it (order 1219).

The own tests of a step run through `side.sh`: one vitest run with typecheck, lint and check beside it, as `pnpm verify` does it. Tried on S01's list on 31 December 2026: the same 35 files and 3,655 tests as the three runs one after another, all four parts in 191 s. K1, KPIs and the browser run stay alone.

## A step from the second machine

S05, S09 and then S06a are built and reviewed by another session, on the branch `claude/final-build-tws12-b` from fcaffabdb: for each step one or more commits of the build (code and `autobuild/reports/<step>.md`, first line `STATUS: DONE`) and then one or more of the review (repairs and `autobuild/reports/<step>.review.md`). Each commit holds the work of **one** step, and its subject names that step and no other (`TWS12S05: …`, `wip: TWS12S09 …`): the other machine builds S09 while S05 is reviewed there, so their commits stand between each other, and `take.mjs` tells them apart by the subject. That branch changes no `plan.json`, `state.json`, brief or gate script. They are taken in here as steps of this run; **the branch itself is never merged**, and it is kept on GitHub until the track is in `main`, because the records name its commits.

`take.mjs` does it. `T=autobuild/handoff/TWS12/take.mjs`; first `git fetch origin claude/final-build-tws12-b` (never with `--depth`).
1. `ab.mjs` issues S05 (or S09). **Start no agent.** The tree is clean but for state.json. `node $T build <step> <commit of the build>` puts the change into the tree, uncommitted. `node autobuild/ab.mjs gate --wait 540`: the step's own tests, typecheck, lint and check run on the joined code, and ab.mjs commits it.
2. ab.mjs issues the review. **Start no agent.** `node $T review <step> <last commit of the review>` puts everything of this step after the build, and the review report, into the tree; commits of another step between them are left out and named in the report. Is the step the last of its stack (S06a is): now the whole verify, `package-tests.sh <step> verify`. Then the review gate.

What it refuses: a commit that is not on that branch on GitHub, a build without `STATUS: DONE`, a review that does not come after the build that was taken, any file of autobuild but the step's own reports, a file the plan protects for that step, a tree that is not clean, a commit whose subject does not say whose it is where two steps stand between each other, a commit that does not stand without one of the other step, and a build that stands upon code of that branch which never came in here (the commits are named). Are they the step's own, because it was built in several commits (S05 has one already, 96c774855, "wip: TWS12S05", with code): `node $T build <step> <commit of the build> <the commit before the first of them, 40 characters>`, for S05 fcaffabdb3eaf74f1bf9cdc773bf94203dcb9ad2, for S09 the commit of S05's build; all of the step's own then come in and the report names each. Are they of a step or a review that was not taken: take that first. Only when neither is right, somebody reads what they change and names each whole commit in `joined/<step>.read.md`; they then stay out. Files that both sides changed and Git put together without a conflict are named in its answer, in the report and in the record: nobody has read them as they stand now, so look at them, and tell S14's review of them. Lines at the end of docs/DECISIONS.md are put behind ours. Both reports and `joined/<step>.json` say which commit and session built, and which reviewed; the commits here have ab.mjs's usual message and trailer, so the record is what tells who did the work.

- **What does not fit by itself** keeps marks (`<<<<<<<`); `check` in the gate refuses them. One Opus agent, high, puts the files together; another one that did not see that reads them and writes `autobuild/handoff/TWS12/joined/<step>.read.md`, which names each file and what was found. The review gate asks for it, and the same for **anything else changed here** in the step (after a red gate, for example). A review made here in the place of theirs has to name these files itself.
- **Look before the gate**: a red gate spends an attempt, and ab.mjs then deletes the report and wants an agent. So run `side.sh` with the step's test paths (they stand in `plan.json`) on the joined tree first when something was put together by hand.
- **It is not there yet** when its turn comes: look before the gate of the step before it (S07b for S05, S06a for S09). Not ready within half an hour: `ab.mjs pause` before that gate, and after the gate change the order in `plan.json` (S05 stays before S06a, S10 comes after S06a, S07b and S09, a stack has at most three steps and ends with `evidence <last> verify`; `gate.mjs stacks` judges it), `ab.mjs replan`, `resume`. It will not come at all: build it here; `check` passes a step without a record.
- The second machine may also take S06a, after S05 and once S04 is closed here (S06a writes into files S04 made): it then merges `origin/claude/final-build-tws12` into its branch before the build. The gate of S06a is ready for it. Tell it which step it has, and never let both build the same one.

## A stack: steps that share one run (orders 1123, 1214, 1263)

| Stack | Steps | Whole verify with |
| --- | --- | --- |
| alone | S01 | (package run, made) |
| A | S02, S04 | S04 |
| B | S05, S09, S06a (all three from the second machine) | S06a |
| C | S07a, S07b, S10 | S10 |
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
- **GitHub's run counts too**: section "GitHub's run", before the merge as after it.
- A local whole run lasts about an hour and a half; do not let it cross midnight UTC.

**One chain, never side by side** (learned on 1 January 2027, twice): the gate is started only when what it needs has SUCCEEDED before it: `take.mjs build … && ab.mjs gate`, and `gate.mjs pending … && ab.mjs gate`. `pending` refuses while the run still waits for machines; that is no failure, ask again until it has them. A gate that was started too early can be stopped before it decides: it then counts for nothing and is started again.

## GitHub's run

Only `gh api` works in these sessions; `gh pr`, `gh run` and `gh issue` are refused.

Allowed by the chain session: one **draft** pull request of `claude/final-build-tws12`, until `main` is merged with the base `claude/final-build-bundle-18-a` (a branch that landed, 5a5a9a9750, all of it in ours; it never moves, so nothing can conflict and GitHub tests exactly our tree), afterwards with the base `main`. One run for up to three steps. No other branch is pushed. `HUB=autobuild/handoff/TWS12/hub.mjs`, `GATE=autobuild/handoff/TWS12/gate.mjs`, `<board>` is the folder of its own with the board.

**Why ab.mjs's own pushes start nothing**: `commit_trailer` in `plan.json` begins with `[skip ci]`, so each commit of ab.mjs has it, and GitHub starts no run for a pull request whose newest commit has it (seen on the pull requests of TBLK2 and TBLK3). No new run also means that nothing replaces the browser jobs of the one that goes on. What you commit by hand says `[skip ci]` too. Only the commit that `offer` pushes does not. The pull request stays open; it is never closed and opened again to start checks.

1. The review of the stack's last step has ended; **do not call its gate yet**. `node $HUB offer <last step> <board>`. It refuses while a pull request of the lane waits for a machine, while a run goes on that a gate waits for, when the step is not reviewed or has no whole run due, and when the open pull request is not the one draft with the base that `gate.mjs base` names. It makes a commit of the tree as it stands (the reviewer's changes in it), pushes that, and takes it back in the next commit, which stays here: for ab.mjs the reviewer's changes are still uncommitted, so its review gate, guard, second and third try work as ever, and no push needs force. Older runs of this branch are cancelled.
2. The first time: open the pull request with the line `offer` prints (its opening starts the run). Later the push starts it.
3. `node $HUB see <commit>` a few minutes later, and once more after 20 minutes: a run that has no machine by then is cancelled, and the run is made **here** (`package-tests.sh <last step> verify`, then the gate). Do not ask every few minutes.
4. It goes on? `node $GATE pending <last step> <run id>`, then the review gate (`ab.mjs gate`). The step closes as **owed**, and the whole stack with it.
5. **One step ahead** may be built while the run goes on: its build gate passes. **Its review may be made, its review gate waits.** When the run has ended: `node $GATE github <last step> <run id>`. Green: it checks run, commit, base, jobs, the joined tree GitHub tested and its equality with ours, and writes the result into the reports of the stack. **Commit what it wrote at once** (`P="autobuild/handoff/TWS12/runs autobuild/reports/<each step of the stack>.md"`, `git add $P && git commit -m "<last step>: GitHub's run is green [skip ci]" -- $P`; without `git add` the new file of the run is left out): else a review of the step ahead that ab.mjs takes out takes the record with it. Then the review gate of the step ahead. Nothing else is built before.
   - Nothing to build ahead, or the last step before the merge (S14): wait, and call `github` in the place of `pending`, then the gate.
6. What ci.yml asks only when the base is `main` (`frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed`) is run here by `pending` and `github`, before and after the merge, and stands in the run's file.
7. **A second attempt** of a run (`gh api -X POST repos/Abdes77/System_infra/actions/runs/<id>/rerun-failed-jobs`, once, for a red of the list "Red now and then") counts; the record and the reports then name what was red in the first. A third is refused: a red that comes back is a finding.

**Red**: nobody builds further. Does the rest of the red run still go on, end it (`node $HUB stop <run id>`): `offer` refuses while a run goes on that a note names. Let the agent that works on the step ahead end, pass its build gate, have it reviewed, and do not call its review gate. Find the step of the stack at fault as in "A stack" (`gh api repos/Abdes77/System_infra/actions/jobs/<job id>/logs`; a red of the list "Red now and then" first alone here). Repair in the tree, with a case, read by somebody else, noted in the report of the step at fault. Then a new whole run on the tree as it stands (`offer <last step of the stack> <board>` and, when it has ended green, `github <last step> <new id>`; or `package-tests.sh <last step> verify` here), `gate.mjs settle <last step>`, and only then the review gate of the step ahead. If the run turns red before the last step's own gate: that gate refuses; do not call it, repair, offer again.

**After the merge**: `gh api -X PATCH repos/Abdes77/System_infra/pulls/<number> -f base=main` right after the merge commit, before the next `offer`; `gate.mjs` counts no run with the old base from then on, and it refuses one that tested a newer `main`. 
**At the closing.** S16's whole run comes before its review gate, as for every step. Then `ab.mjs finish`, the archive, and every other commit of the track. The newest commit has `[skip ci]` now, and GitHub shows **no** checks for it: a pull request without checks is not a green one. So:
1. At the head of the lane `main` has moved? It is merged there (COORDINATION section 3), and that merge commit is written **without** `[skip ci]`: its run is the one that counts. It has not moved: `node $HUB last <board>` makes one empty commit without `[skip ci]` and pushes it. Nothing is committed after either of them.
2. `node $HUB ready` has to pass before anybody is told that the track can land: GitHub's branch and the pull request stand at our head, its words and the title have no `[skip ci]`, the base is `main`, the run on exactly that commit is green with `verify` and `e2e`, and ci.yml ran the two `--reviewed` checks in it. A later commit makes it fail again.
3. Tell the chain session: land it with a **merge commit**. A squash takes the words of all commits into one (this repository is set so), and a rebase ends with one of ours: both would carry `[skip ci]` into `main` and keep its checks, migration and release from running. With a merge commit they run (seen on eight merges of `main` whose branches held such commits, 2efc83bb8 with 40 of them).

## While a run goes on

- **At GitHub**: the next step is built, one and no more (section before this one).
- **Here**: the next step is not built. In the same tree it would change files the running tests read, and the run would count for nothing. A second clone with databases of its own is not worth it: the run uses all 4 CPUs and most of the 15 GB, both would slow down, and tests that measure time turn red. What is built at the same time is built on the second machine.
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
