# Track TPO1: rules for the track session

What the briefs do not say, because it is yours to decide and not a builder's. It adds to `autobuild/ORCHESTRATOR.md` and `autobuild/CHAIN_C.md`.

## When a check runs out of time

The timeouts of `kpi:k1` and `kpi:k2` (1,800 s), of the full verify (14,400 s) and of the browser suite (6,000 s) in `autobuild/plan.json` only stop a hang. No limit is raised, no test left out.

**The full verify and the browser suite run in parts**, by `node autobuild/steps/tpo1-verify.mjs <step>` (since `main` a6d7bb39b, order 928: two test workers here, three before) and `node autobuild/steps/tpo1-e2e.mjs <step>`. Whole verify runs took 3,339 to 4,597 s here with three workers; with two, TPO1S05 took 6,673 s (111 minutes, 131,292 tests), and a background command lasts 7,200 s at most. **So a cut is to be expected**, more so with every merge of `main`. It is no failure: start the same command again, and the script goes on with the missing parts; when all were green already it only prints the line again.

**You run it, never an agent of a step**, builder or reviewer, and none waits for one (since 29 December 2026; the briefs say so): `mkdir -p .tmp; node autobuild/steps/tpo1-verify.mjs <step> >> .tmp/verify-<step>.log 2>&1; echo "exit $?" >> .tmp/verify-<step>.log`, as a background command with a timeout of 7,200,000 ms. A killed shell writes no `exit` line, so wait with `timeout 590 sh -c 'while pgrep -f "[t]po1-verify.mjs <step>" >/dev/null; do sleep 10; done'; tail -3 .tmp/verify-<step>.log`. Only at `exit 0` its last line, which begins with `Verify: exit 0, in parts`, goes into the report, alone on its line.

- The parts are GitHub's: typecheck, lint, check and the tests in eight shards; the browser suite in three. The numbers are read from `.github/workflows/ci.yml`. `tools/test/shards.test.ts` and `tools/test/e2e-shards.test.ts` hold that every file stands in exactly one.
- **A red part makes the whole run red.** The run goes on to its end to name every failure (after a red typecheck, lint or check it ends before the tests), and nothing of it counts again: repair, then all parts anew. On the same files the script does not start again by itself, so the second try `ab.mjs` gives every failed check cannot turn it green.
- **A red test the step cannot touch, of a known kind (order 591)**: named in the report, then the whole run once more with `--again "<test file>: <why>"`. Red twice on the same files: it does not start a third time.
- **Only a run that was cut off goes on** (time limit, restart, signal), by the same command, with the missing parts. A part cut off with a failure in its log is red.
- All parts have the same files (of `autobuild/` only `specs/` and `*.mjs` count), the same installed packages and the same Node, looked at before the run and after each part. A change ends the run. So nobody edits code or `docs/` or installs anything while it runs, you included.
- Every start of a part has its own log and exit code under `.tmp/tpo1-parts/<suite>/<step>/`: `run-<n>/<part>.log`, a part started again `<part>.2.log`, and `runs.json`. Nothing is overwritten; do not empty the folder before the track is closed.
- **TPO1S20** runs both with `--commit`: one commit, a clean tree (its report and `state.json` apart), the commit in the last line. It ends at once when another file differs, so commit or remove everything before its gate. For a known red test there, run the same command yourself with `--commit --again "..."`, then the gate: it takes the green run of that commit.
- It takes one run at a time and does not start beside another test run of this repository (exit 3, with the process).
- Reports say `Verify: exit 0, in parts (...)`. The suite `verify` stays over its limit of 1,000 s in `tools/accept/suites.json` and is reported so. **GitHub's full run on the final head of the pull request is the last word.**

1. **A check ended by its timeout, with no failed case in its log**: rebuild the local test database and run the gate once more, with nothing else on the machine (`autobuild/CHAIN_C.md`, difference 5). Never `block` for time alone.
2. **A second timeout**: run that command yourself to its end. It has to exit 0 and to have covered everything: for K1 every table, procedure and job, for K2 every cell. Then close the step with a line in `docs/DECISIONS.md`
   that gives the seconds.
3. **A failed case is never closed this way**, however late it came.
4. **A reading over a suite's own limit** (`tools/accept/suites.json`: K1 240 s, K2 100 s, `test:e2e` 2,400 s, `verify` 1,000 s) is reported as over it, in `docs/KPI_LOG.md` and to the chain session, also when the check passed. It is not "the suite passes".

## One full verify for a group

A full verify takes 111 minutes. By the coordinator's order 159, steps that own different files, each reviewed, share one on the commit that holds them all. `ab.mjs` holds one step and wants the line of the run before it goes on, so a group is built beside it on a branch of its own and then handed through the gate step by step. Every step keeps its brief, its builder, its commands and its independent review.

| Group | Steps, in this order | A file that divides it from the groups before |
| --- | --- | --- |
| 1 | S14, S10, S01b | handed through; what they shared stands in their reports |
| 2 | S07d, S17 |  |
| 3 | S07, S07e | posts/seams.ts, accounts.ts (S07d) |
| 4 | S12, S12b | posts/seams.ts (S07) |
| 5 | S07b | posts/seams.ts (S12), accounts.ts (S07) |
| 6 | S07c | accounts.ts (S07b) |
| 7 | S07f, S06 | accounts.ts, wires.ts (S07c); posts/seams.ts (S07b) |
| 8 | S06c, S06b | posts/limits.ts, channels/read.ts (S06 and before) |
| 9 | S08 | channels/set.ts (S06b) |
| 10 | S08c | posts/seams.ts, channels/down.ts (S08) |
| 11 | S08b | channels/answer.ts, connectors/down.ts (S08c) |
| 12 | S07g | test/posts/channels.test.ts (S08b) |
| 13 | S09 | channels/networks.ts (S07g) |
| 14 | S09d, S11, S13, S09b | channels/networks.ts, posts/seams.ts (S09) |
| 15 | S15 | the texts en.json and ar-XB.json, procedures/posts.ts (S13) |
| 16 | S18b | procedures/posts.ts (S15) |
| 17 | S18 |  |
| 18 | S20 | its gate's own run |

Drawn anew on 30 December 2026 from what each built step really changed (git, not the briefs): a group holds only steps that change no file together. `docs/DECISIONS.md` is left out, since no step owns it and every step adds its line; every other shared file counts. The table before this one was looser. Each group has one full verify.

S19b and S21 have none, as before. Groups 17 and 18 hold one step and run by `ab.mjs` alone: when the builder is done, run the verify on its working tree, put the line in the place of `Verify: shared, not run by the builder`, then the gate.

The group's branch is **local and never pushed**: this session pushes `claude/final-build-tpo1-c` only. What it holds is saved there as one file of patches, `autobuild/handoff/TPO1/group-<n>.patch`. Below, group 3 is the example, and `<W>` is `<scratchpad>/tpo1-track`, a second worktree. The shell keeps no variables between calls, so write the paths out.

1. **Start.** No step is in progress, the tree is clean. `node autobuild/ab.mjs pause "group 3 on claude/final-build-tpo1-c-g3, RUN.md"`, commit `autobuild/state.json` and push. Then:
   ```sh
   git switch -c claude/final-build-tpo1-c-g3
   git worktree add <W> claude/final-build-tpo1-c
   ```
   In this order: a branch can be checked out in one worktree only. On the group's branch nobody calls `ab.mjs`, and `state.json` does not change. In `<W>` nothing is done but the saving below.
2. **One step after another, never two at once** (they share the test database). The builder gets the prompt `ab.mjs` gives a builder, with the model and effort of the plan; its brief says that it runs no full verify. Then run the step's commands as its gate would:
   ```sh
   node -e 'const s=require("./autobuild/plan.json").steps.find((x)=>x.id===process.argv[1]);for(const c of s.checks){if(c.cmd.includes("^Verify: exit 0"))continue;const r=require("child_process").spawnSync(c.cmd,{shell:true,stdio:"inherit",timeout:c.timeout_s*1000});if(r.status!==0){console.error("RED: "+c.cmd);process.exit(1)}}console.log("all green but the Verify line")' TPO1S07
   ```
   See with `git diff --stat` that nothing in the step's `protect` changed. Commit (`TPO1S07: build`) and **save the group**, in the main checkout, with the step and phase in the message:
   ```sh
   G=claude/final-build-tpo1-c-g3; T=claude/final-build-tpo1-c; W=<W>; P=autobuild/handoff/TPO1/group-3.patch
   B=$(git merge-base $T $G)
   git format-patch --binary --base=$B --stdout $B..$G > $W/$P && git -C $W add $P &&
     git -C $W commit --allow-empty -m "TPO1 group 3: TPO1S07 build, tree $(git rev-parse "$G^{tree}")" && git -C $W push origin $T
   ```
   The file is written anew each time and always holds the whole group. Its line `base-commit:` names the commit the group starts at.
3. The independent reviewer, on the step's model for reviews, gets the reviewer's prompt with that commit. Afterwards the same commands again, a commit of its own (`TPO1S07: review`), also when only the report is new, and the group is saved again. Then the next step.
4. After the last review, first **the count baseline**, committed with that review (`git commit --amend`): the test files that are new or changed since it was last written are run with vitest's JSON report, and their entries written anew. Group 2 is in it with group 3; after group 17 write it once more, in a commit before TPO1S20 is issued. No test reads this file, and a brief leaves it to you (the two files of `isolation` get their cases from the list of tables, so a new table changes them without a change of the file; after a merge of `main` compare with that commit of `main`):
   ```sh
   F=$(git diff --name-only --diff-filter=AMR $(git log -1 --format=%h -- tools/test/count-baseline.json) -- '*.test.ts' '*.test.tsx'); F="$F packages/server/test/isolation/tables.test.ts packages/server/test/isolation/sign-in-tables.test.ts"; mkdir -p .tmp/count
   pnpm test $F --reporter=json --outputFile.json=.tmp/count/run.json && node tools/test/count.mjs --write .tmp/count/new.json .tmp/count/run.json
   node -e 'const fs=require("fs"),p="tools/test/count-baseline.json",r=(f)=>JSON.parse(fs.readFileSync(f,"utf8")),b=r(p),n=r(".tmp/count/new.json");Object.assign(b.files,n.files);b.files=Object.fromEntries(Object.entries(b.files).sort(([x],[y])=>(x<y?-1:1)));b.taken=n.taken;b.commit=n.commit;b.tests=0;b.skipped=0;for(const f of Object.values(b.files)){b.tests+=f.tests;b.skipped+=f.skipped}fs.writeFileSync(p,JSON.stringify(b,null,1)+"\n")'
   node tools/test/count.mjs --show tools/test/count-baseline.json
   ```
   Then `node autobuild/steps/tpo1-verify.mjs <last step of the group>`, on the clean branch, nothing else on the machine, by the rules above. **Red**: an agent on the model of the step that caused it repairs it with a test, that step's reviewer reads the repair, both are committed with the last review (`git commit --amend`) and named in its report, the group is saved; then the whole run again. **Green**: save once more, with `TPO1 group 3: verified. <the run's line>` as the message. The run's own record lies in `.tmp` and goes with the container; this message stays.
5. **Hand-through.** `git worktree remove <W>`, `git switch claude/final-build-tpo1-c`, `ab.mjs resume`. For each step in turn: `ab.mjs next` issues the build (after a gate it is issued already); **start no agent**; `git cherry-pick -n <its build commit>`; put the run's line into the report in place of `Verify: shared, not run by the builder`, and below it `Shared: TPO1S07, TPO1S07e, TPO1S12, run on what <id of the last "review" save> holds` (the group's own commit ids are in no pushed branch); gate. The gate issues the review: `git cherry-pick -n <its review commit>`, gate. The gate runs the step's commands anew, as for any other step.
   - The track branch has moved by the saving commits. That changes nothing here: they touch only `autobuild/handoff/`, which no commit of the group touches, so the picks apply as before. The commits of the group: `git log --reverse --oneline $(git merge-base claude/final-build-tpo1-c claude/final-build-tpo1-c-g3)..claude/final-build-tpo1-c-g3`.
   - A review that changed the build report beside its `Verify:` line gives a conflict in that report. Keep the reviewer's text and the run's two lines, take the markers out, `git add` the file. Look before the gate: it commits everything, markers too. A conflict in any other file means that something is wrong: stop and look.
   - **Before the last gate of the group**: `ab.mjs pause "group 3 handed through"`, so that this gate issues nothing. Then the gate, then point 6, then the file goes in a commit of its own: `git rm autobuild/handoff/TPO1/group-3.patch`, `git commit -m "TPO1 group 3: handed through, its patches go"`, push, `ab.mjs resume`, `ab.mjs next`. Never commit a saving or this removal while a step is issued.
6. **The proof that the run is of this code**: after the last step the same command as in 4 only prints its line again. It does so only for exactly the same files and packages, and `autobuild/handoff/` is not among the files it counts. When it starts to run instead, stop it: something was lost on the way, or the record went with a container. `git diff claude/final-build-tpo1-c-g3 HEAD -- . ':!autobuild'` shows which: it has to be empty, and until it is, the run holds for none of the steps. When the record is gone, this empty comparison and the line in the message of point 4 are the proof.

- **A session that takes over**: a file `autobuild/handoff/TPO1/group-<n>.patch` on the track branch means that a group is open, also when the run is no longer paused. A pause with the reason of point 1 is this group's own, not somebody's wish to stop. After `ab.mjs takeover`, before any `next`, build the branch anew:
   ```sh
   P=autobuild/handoff/TPO1/group-3.patch
   git switch -c claude/final-build-tpo1-c-g3 "$(sed -n 's/^base-commit: //p' $P | head -1)"
   git show claude/final-build-tpo1-c:$P | git am --keep-cr
   git rev-parse 'HEAD^{tree}'; git log -1 --format=%s --grep=', tree ' claude/final-build-tpo1-c -- $P
   ```
   The two trees must be the same. `--keep-cr` is needed, else files with CRLF lose it. The commits have new ids. Then: a step without a review commit: `git worktree add` as in 1, and on from there. All reviewed, no message "verified": point 4. "Verified", or some steps handed through already (`ab.mjs status`): `git switch claude/final-build-tpo1-c` and point 5 for the steps that are left. No file, but the pause of point 1: nothing was finished, begin the group again. What was not committed when the container went is lost: that agent starts anew.
- **Ending a group early** is always possible: put the group's branch back to the last review commit (`git reset --hard <it>`; what falls away stays in the save before) and save it, run the verify for the steps that are reviewed, hand them through, delete the file as in 5, and let `ab.mjs` issue the others alone. Do so when a step ends `STATUS: BLOCKED` or needs a third attempt, and before a merge of `main`: never merge into a group's branch, nor into the track branch while a group is open.
- **A step that finds it must change a file of another step of its group** names it in its report. The run is of the last commit, so it still holds for all; the reviewer of the step whose file it is reads that change.
- KPO11 and KPO15 (S09b) are measured with nothing else on the machine.

## Other points

- **After each merge of `main`** set `BEFORE` in `autobuild/steps/tpo1-e2e.mjs` to the number of browser tests `main` lists (`E2E_RESET_DONE=1 npx playwright test --list`), or tests could vanish unseen.
- **The browser suite** has 2,400 s in one piece (`tools/accept/suites.json`), and `tools/accept` knows no parts. 216 tests took 2,180 s (09:36) and 2,292 s (track TUI01's own reading) on 25 December; `main` a6d7bb39b has 221, `main` 4117a9995 has 235, and no run of them is written down. "Repairs 23" are in `main` 44bf6a0d12: 234 tests, fewer waits for the plan cache, a scan waits until the page is at rest. **It still runs in three parts**, as GitHub does, because nobody has written down a reading since, and the runs before were 108 to 220 s under the 2,400. The reading before TPO1S17 decides: at most 2,200 s for the three together, and TPO1S20 may read it in one piece; else it stays as it is. Neither limit is raised. The sum of the three is written beside the 2,400 and called over it when it is; each part prepares its own database, so the sum is longer than one piece. S15 keeps 80 s (50 and 30 before) and S17 its 40. Before TPO1S17 (group 8), when the machine is free, take a reading of the merged `main` (`node autobuild/steps/tpo1-e2e.mjs TPO1S14`: it ends red, because this track's own files are not there yet, and names the seconds of each part), so that TPO1S20 can say what is this track's.
- One builder at a time: `ab.mjs` holds one step, and each full verify needs the machine to itself.
- **TPO1S19b changes nothing.** When it ends `STATUS: BLOCKED`, the wrong change goes back to an agent on Opus at high that repairs it with a test, and a reviewer on Opus at high who saw neither reads that diff before TPO1S20 starts. No second reading on Fable (orders 871, 874, 877).
- Fable review: TPO1S18 alone, once, over the whole branch, before the merge (orders 871, 874, 877; TPO1S01 and TPO1S03 were read on Fable before that). S01b, S06b, S07, S10, S11 and S14 are reviewed on Opus at high; what they were to look at on Fable stands in the questions Q1 to Q10 of TPO1S18. Above 70 % of the week's use TPO1S18 is reviewed on Opus at high too, with a line in `autobuild/FABLE_OWED.md`.
- **TPO1-F3** is repaired in `main` 67c333883b (`notifyAll`). TPO1S08c has the cases marked (F3), and its gate looks for them.
- When a brief names a gap and stops (a missing seam, a wrong price, a finding of a measure), open the step that owns the file again; do not let the measuring step patch it.
- **The test database grows** with every full run (28 MB fresh, 498 MB after a day) and slows it. Between two steps, with no test running: `dropdb erp_test`, `pnpm db:setup`; the next test run fills it.
- **Changing the plan between two steps**: `ab.mjs pause` before the last gate of a step, the gate, the change, `validate`, `replan`, `resume`.
- A review that changed code and ran no full verify is covered by the full run of the next group; the next step's report has to name the review's change when that run is red there.
- `BEFORE` in `autobuild/steps/tpo1-e2e.mjs` is 262, for `main` 5656e4d24a, was 250 for `main` 287ac68c80, 235 for `main` 4117a9995 (*Shared screens* came with it), and 234 for `main` 44bf6a0d12: the 221 of a6d7bb39b, two of chain F's bundles 2 and 3, and eleven of its repairs 23 (long tests cut in two to four, and the tests of the scan itself), confirmed by Playwright. `e2e/second-factor/` does not count: a suite and a job of its own. After each later merge compare it with `E2E_RESET_DONE=1 npx playwright test --list`, less this track's own files.
- `pnpm test:pictures tpo1` makes the pictures for the owner's page (`e2e/pictures/tpo1.shots.ts`, the staff page, in `.tmp/pictures/TPO1/`; `e2e/pictures/tpo1-client.shots.ts`, the page of the channels, in `.tmp/pictures/TPO1-client/`). Each file empties its own folder first, so its last run, after TPO1S17, holds them all.
- **`main` 1d977f9e2** (pull request 251) makes the local PostgreSQL a throw-away server: every test run and `pnpm db:setup` switch off `fsync`, `synchronous_commit` and `full_page_writes` by themselves. After a crash of the machine the server may have to be made anew (docs/HOWTO.md, "When every database test stands still"). No browser test came with it: `BEFORE` stays 216.
- **For the tracks after this one** (TPO1S11 and TPO1S12 say it under `Plan changes needed:`): TPO2, TPO6 and TPO7 register their kinds in `registerExpiryKinds()`, never in `registerPosts()`, and each call of `empty` is one slice; TPO15 fills the table of rows for a read and the prices of a user (10,000) and a delete (10,000), which `x.json` does not hold; TPO2 must keep a post that went out from going out again after a restore.
- **A step that adds or replaces a `security definer` function** runs `packages/server/test/isolation/definer-temp-types.test.ts` and `packages/db/test/security` before it reports: tests are not type-checked, so a wrong type name in `packages/server/test/isolation-inputs/*.ts` shows nowhere else (TPO1S04b lost a full run to it). No later step of this plan adds one; it holds for a repair of 5800 to 5808 and for TPO2 on.
- **Blocks first** (order 935): S15 and S17 are built as planned (looked at on 29 December 2026: `main` 4117a9995 has neither the allow file nor `packages/module-registry`, and no block that reads or calls a module). When `tools/checks/blocks-first-allow.json` comes with a merge of `main` after S15 or S17, the merge adds the lines of `/settings/post-channels` and the staff page `/posts` (docs/design/part-60.md 4.10: `"track": "TBLK12"`, `"added": "TPO1"`) and raises `ceiling.route`. The `NOT FROM BLOCKS:` lines go to the chain session with TPO1S20.
- **`main` since e7da8fba17 carries another track's run files outside the archive** (order 1079: `autobuild/plan.json`, `state.json`, `SPEC.md`, `PLAN_REVIEW.md`, `FABLE_OWED.md`, `steps/`, `reports/`). At the next merge of `main` ours stay (`git checkout --ours`, then look: `plan.json` must say `erp-final-TPO1`), and none of that track's steps come into `autobuild/steps/`, unless `main` has taken them out again.
- **Read the last line of the verify's log before a word about it is written** ("Verify: exit 0, in parts"): on 30 December 2026 the exit code of a wrapper was taken for the run's.
