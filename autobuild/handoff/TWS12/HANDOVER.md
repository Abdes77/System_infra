# Hand-over of track TWS12: for whoever runs the build

The plan is `autobuild/plan.json`, the briefs are `autobuild/steps/TWS12S*.md`, what the plan's critics said and what was done is `autobuild/PLAN_REVIEW.md`. This file says what the plan cannot: how a gate gets its evidence, and how `main` comes in. Read it again after every compaction.

## A step, from start to end

1. `node autobuild/ab.mjs next`; start the agent it describes. The builder makes the step's own tests, typecheck, lint and check green and ends. It runs no package tests and no whole verify.
2. `node autobuild/ab.mjs gate --wait 540` (the build gate). `gate.mjs evidence` lets it pass without a package run: the run is made on the reviewed code. The step is committed and the review is issued.
3. The reviewer ends. Now, with nothing else on the machine (no agent, test, build, server or browser), as a background command:
   - `bash autobuild/handoff/TWS12/package-tests.sh <step>`, or
   - `bash autobuild/handoff/TWS12/package-tests.sh <step> verify` for the steps of the next list. It takes the place of the package run; never make both.
4. `node autobuild/ab.mjs gate --wait 540` (the review gate). It passes only for a run with exit 0 on **exactly the present code**.

A run is a file, `autobuild/handoff/TWS12/runs/<step>.<packages|verify>.json`: command, exit code, counts, time and the hash of packages, apps, tools, e2e, templates, contracts, patches, the lock file and the settings of the tests. It also writes the lines `Package tests: exit 0 …` and `Verify: exit 0 …` into the step's report. After any change of the code the hash is another one and a new run is due; a commit, a document or a report changes nothing. The script finds the packages itself (changed since the step was issued, those that use them, and those that read their files by path): never type a list. It takes one lock, so two runs never meet.

- **Red**: look at `.tmp/TWS12-<step>-<kind>.out`. A test of the list "Red now and then" in the briefs: run that file alone, note both results in the report, make the run again. Anything else is a finding: let the gate fail, so that a reviewer repairs it, and make a new run.
- `node autobuild/handoff/TWS12/gate.mjs selftest` proves the script; run it after any change to it.

**Whole verify due** at S03, S06a, S07b, S10, S13, S14b and S15 (every third step, the one after the merge, the acceptance) and at the closing. A run on equal code counts for every step that needs one, whoever made it: S15 needs no second run when nothing under the hashed folders changed since S14b's, and the closing none when S16 changed documents only.
- Until `main` is merged these runs are **local**: the branch conflicts with `main`, so GitHub starts no run for a pull request of it, and nothing is pushed to a second branch.
- After the merge GitHub's run may count: push, wait until every job is green, `git fetch`, then `node autobuild/handoff/TWS12/gate.mjs github <step> <run id>`. It asks GitHub for the run, its commit, the jobs `verify` and `e2e`, and compares the code of that commit with the one here.
- A local whole run lasts over 80 minutes; do not let it cross midnight UTC.

## The merge of `main` (between S14 and S14b)

Every step up to S14 goes on without TWS1 in `main`. S14b does not: it is the step after the merge.

1. **Before the review gate of S14**: `node autobuild/ab.mjs pause "wait until TWS1 is in main"`. The gate still works while the run is paused, and it then issues nothing. (Forgotten, and S14b was issued: start no agent, pause, go on with 2.)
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

Should `main` move again before the closing: merge again the same way, S14b's duties and a new whole run on the new code, and an independent eye on the resolution.

## Fable

Only S14's review (COORDINATION section 13). Above 70 % of the week's usage, or when it cannot be read: S14's review on Opus at high effort, and a row `| TWS12 | TWS12S14 (review) | …` in `autobuild/FABLE_OWED.md`, written before that review starts.

## Never

A raised limit, a skipped, shortened or loosened test, a line written into a report by hand in the place of a run, a push to another branch, a deployment. The repository is public: a weakness of `main` in sign-in, permissions, isolation or money goes to the chain session in a message, never into a file.
