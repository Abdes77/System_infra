# TAB4: what the track session follows, at every check-in and after every compaction

`ab` = `node autobuild/ab.mjs`, `t4` = `node autobuild/steps/tab4-checks.mjs`, `gate` = `ab gate --wait 540`, repeated while it answers `running`. `commit "<text>"` = `git add -A && git commit -q -m "<text>" -m "<the two trailer lines of plan.json, commit_trailer>"`.

**The rule behind every list.** A gate that ends the work of a step issues the next step in the same answer. Once an action is issued, neither may the plan or a brief change nor a branch be merged: the gate would count it as the agent's change. So `ab pause "<why>"` always comes **before** the gate, while the agent still works or has just ended. A paused run still runs its gate; it only issues nothing. `ab.mjs` knows nothing of the needs and models below: this page does.

## 1. When to pause

| While this works | Pause for | List |
| --- | --- | --- |
| builder of TAB4S03b, S05a, S06a, S09a, S09b (sonnet) | a failed attempt goes on with opus | 2 |
| **reviewer of TAB4S07a** | the merge of TAB2 | 3 |
| reviewer of TAB4M2, of TAB4M3 | `Plan changes needed:` | 4 |
| **reviewer of TAB4S03d** | the merge of TAB3 | 3 |
| builder of TAB4S07b, then its reviewer | the required review | 5 |
| **reviewer of TAB4S08b** | was reviewed code changed since? | 6 |

Every other gate as autobuild/ORCHESTRATOR.md says.

## 2. A sonnet step

1. `ab pause "gate of a sonnet step"`; `gate`.
2. Passed: `ab resume`; `ab next`.
3. Failed, and the answer names a next attempt: `t4 opus <step>`; `commit "<step>: next attempt on opus"`; `ab resume`; `ab next`.
4. Failed, and the answer says rescue: `ab resume`; `ab next`; then list 8.

## 3. A merge point (TAB2 before TAB4M2, TAB3 before TAB4M3)

**The merge of TAB2 is done** (c4d5f577a, head 44bf6a0d1, in `main`), and `main` 6e466b920 with TAB2's closing was merged after it (631c1fa58): autobuild/reports/TAB4-merge-TAB2.md and TAB4-merge-main-1.md. What this list says of TAB2 is past; the next use is TAB3, whose branch is claude/final-build-tab3-e-f-a.

1. While the reviewer of the step before works: `ab pause "merge of TAB2"` (or TAB3). `gate`. Failed: `ab resume`, `ab next`, start that reviewer, and begin again. Passed: go on; `current` in autobuild/state.json is null now.
2. `git fetch -q origin`; is this clone shallow (`git rev-parse --is-shallow-repository`), then `git fetch -q --unshallow origin` once. **Which head:** in `origin/main`? Then the head is `git rev-parse origin/main`. Else for TAB2 the head chain E names on the board (`node autobuild/coord.mjs orders`; order 542 names 15774e4fd27cc80d09b4c234fff5a31d1a4a87b2, a later order of chain E replaces it), never another; for TAB3 the head of its branch. `t4 condition TAB2 <head>` (or TAB3) must print it.
3. **The condition does not hold: list 7.** Never issue TAB4M2 or TAB4M3 to see whether it passes.
4. Only at the merge of TAB2: does `t4 condition TAB3` hold too, and is TAB2's head in TAB3's (`git merge-base --is-ancestor <TAB2 head> <TAB3 head>`)? Then merge TAB3's head alone, once: `t4 one-merge`, and both lines in point 7. TAB4M3 then proves both.
5. `commit "TAB4: before a merge"` (a pause writes state.json, and git refuses to merge over it). Then
   `git -c merge.renames=false -c merge.directoryRenames=false merge --no-commit --no-ff <head>`: with rename detection git may move this track's files into another track's archive.
6. Ours are only these four: `for f in plan.json state.json SPEC.md PLAN_REVIEW.md; do git checkout -q HEAD -- autobuild/$f; done`. **`autobuild/kpi.json` is theirs**, `git checkout -q <head> -- autobuild/kpi.json` (autobuild/CHAIN.md, rule 5): it holds readings of the merged track that no step of ours measures (TAB2: KTB10, KTB5, KTB6, KTB2-results, KTB4-tick), and ours are measured again by TAB4M2 and later. **Everything else of its run comes in**: its reports, steps, FINDINGS, FABLE_OWED. They are the evidence `frozen.mjs --reviewed` and the next merge need; leaving them out would delete them in whatever this branch is merged into.
7. One agent on opus at high, in this tree, before the commit: settle `git diff --name-only --diff-filter=U` by autobuild/CHAIN.md, "Rules that keep parallel tracks from colliding" (both sides of every shared list stay; a count is `main`'s plus what both sides added; `Proposer` in kinds.ts is ours, the rest of the file theirs; `git checkout --theirs -- pnpm-lock.yaml` only when git names it as a conflict); look at the list below, also where git reports no conflict; `pnpm install`; `pnpm contract:record`, whose merge lines go to the end of docs/DECISIONS.md; in our section of docs/DECISIONS.md one line, exactly so: `- TAB4 merge: TAB2 at <40 digits>: <in main, or: before it is in main, all building steps reviewed; order <n>>`; autobuild/reports/TAB4-merge-TAB2.md (or -TAB3) with each conflict, what was kept, and under `Merged by hand:` every file of isolation, permission or guard code among them.
   **Looked at beforehand** (TAB3's branch at ad1ea38f2, 29 December 2026, against this branch after 631c1fa58; both hold `main` 6e466b920, so what differs is TAB3's and ours alone):
   - **A number both sides raised to the same value merges without a conflict and is wrong.** packages/db/test/tenant-tables.test.ts: `main` has 72 `keep` in all and 67 without the feed and the payments; TAB3 (`experiment_applies`) and this branch (`experiment_proposals`) each say 73 and 68. Together **74 and 69**, in the assertions **and** in both titles; the list of tracks names TAB3 and TAB4. `restore`, `transient` and `guard` stay as they are.
   - Alert rules: packages/server-admin/test/fleet/alert-rules.test.ts has 14 in `main`, 21 with TAB3, 16 here: **23**. packages/server-admin/test/lifecycle/alert-rules.test.ts has 24, 31 and 26: **33**. `ads_wrong_account` stays last. Work each count out anew when `main` or TAB3 has moved on.
   - Conflicts git reports today, both sides stay: docs/{ARCHITECTURE,DECISIONS,KPI_LOG}.md (our section of DECISIONS whole and last); packages/api-contract-admin/src/{contract,index}.ts and test/contract.test.ts; packages/db/test/{experiments-functions,tenant-tables}.test.ts; packages/server-admin/src/{audit.ts,experiments/index.ts,fleet/alert-rules.ts,procedures/experiments.ts,procedures/index.ts}; packages/server-admin/test/{experiments/permissions,export-delete/export-delete,fleet/alert-rules,gate/gate,lifecycle/alert-rules,overrides/no-record-data,tenant-access/logged}.test.ts; packages/server/src/experiments/index.ts; packages/server/test/{experiments/kinds,isolation/experiments}.test.ts.
   - Look at these also when git merges them: packages/server-admin/src/procedures/experiments.ts (our `export` words stay on their functions; `lookInto` has a fourth argument there); packages/server/src/experiments/kinds.ts (`Proposer` is ours, the rest theirs); packages/server-admin/src/lifecycle/export-columns.ts and packages/db/src/tenant-tables.ts (the tables of both); the counts and titles in logged.test.ts, permissions.test.ts and isolation/experiments.test.ts.
8. `commit "TAB4: merge TAB3 (<head>)"`. Never `merge --abort` after the agent has worked: it loses the resolutions.
9. The same agent on the committed merge: `pg_ctlcluster 16 main start`; `pnpm db:migrate`, `--target test`, `--target split`; the three phases; `node tools/checks/frozen.mjs --reviewed`; `pnpm test packages/db packages/experiment-rules packages/server/test/experiments packages/server/test/isolation packages/server/test/export packages/server/test/ai packages/server/test/ai-eval packages/server-admin/test packages/api-contract-admin tools/checks` (the guards of `main` are in them). What the merge broke it repairs here and adds to its report. `commit "TAB4: repairs after the merge of TAB3"`.
10. `t4 needs TAB2` (or TAB3) passes; `git log -1 --format=%H -- autobuild/plan.json` is ours; `ls autobuild/steps/TAB4* autobuild/reports/TAB4*` still has all files. `ab replan`; `ab resume`; `ab next`: it issues TAB4M2 (or TAB4M3), an ordinary step on the merged tree.

The same way when `main` has to come in later, with `origin/main` as head and no line of point 7; list 6 follows it.

## 4. After TAB4M2 and TAB4M3

1. `ab pause "plan changes"` while the reviewer works; `gate`.
2. Read `Plan changes needed:` in the report and in the review. Something there: one agent on opus corrects those briefs (and plan.json, when a command changes); `ab replan` commits them. Nothing: go on.
3. `ab resume`; `ab next`.

## 5. The required review (TAB4S07b, the only one)

plan.json has no Fable among its models, so no attempt, retry or third review of any step reaches it by itself. When the **builder** has ended:

1. `ab pause "Review F"`; `gate`. Failed: `ab resume`, `ab next`, and begin again with the next builder.
2. Read the week's Fable usage (autobuild/COORDINATOR_RUNBOOK.md, "Reading the usage"): the tool `list_events` of claude-code-remote on this session, kinds `["rate_limit_event"]`, limit 100; in the newest, `rate_limit_info.usageScopes`, the scope that begins with 264d05e766ec, its `utilization` times 100.
3. Under 70: `t4 fable on <usage>`. 70 or more: `t4 fable skip <usage>`. No such event: `t4 fable skip unreadable`. Then `commit "TAB4S07b: model of the required review"`; `ab resume`; `ab next`. On opus the reviewer writes the line for TAB4S07b in autobuild/FABLE_OWED.md.
4. The call on Fable is refused for usage: `ab pause "Fable refused"`, `t4 fable skip <usage or unreadable>`, commit only autobuild/plan.json, `ab resume`, `ab next`. Not three tries.

When the **reviewer** has ended: `ab pause "after Review F"`; `gate`. Failed: `ab resume`, `ab next`; the next try stays on its model; begin this part again. Passed: `t4 fable off`; `commit "TAB4S07b: the required review is over"`; `ab resume`; `ab next`. The gate refuses a review without its model, its five answers, or without the owed line (`t4 review-f`).

## 6. Code changed after the required review

After TAB4S08b (paused, its gate passed), and after every later merge or repair: `t4 same-as-reviewed`. It passes: `ab resume`, `ab next`. It names files: that difference is due for the same review, before anything else is issued.

1. The model as in list 5, points 2 and 3, but the agent is started by hand (general-purpose, effort high) while the run stays paused; plan.json does not change.
2. Its task: "For the reviewer (Review F, required)" of autobuild/steps/TAB4S07b.md for `git diff <commit "TAB4S07b: review"> -- <the paths t4 named>`, nothing else. It repairs what it finds with a case, runs the three phases and the tests of those files, and writes autobuild/reports/TAB4S07b-since.review.md with `Model: …`, its findings and, last of all, `Read up to: <what t4 digest prints>`; on opus also a line for `TAB4S07b-since` in autobuild/FABLE_OWED.md.
3. `t4 same-as-reviewed` passes; `commit "TAB4: the difference after the required review was read"`; `ab resume`; `ab next`.

TAB4S09a reports `STATUS: BLOCKED` on this check: the list was missed. Do it now, then `ab retry`.

## 7. Only waiting steps are left

Every step before TAB4M2 needs only `main`; TAB4S06a, S06b, S03c and S03d need TAB2; everything from TAB4M3 on needs TAB3. No other order is possible, so when a condition does not hold:

1. Stay paused: `ab pause "waits for TAB2: <what t4 condition said>"`; `commit "TAB4: waits for TAB2"`; push as the chain says.
2. Tell the chain session in one message what is missing, word for word from `t4 condition`.
3. At every check-in: `git fetch -q origin`; `node autobuild/coord.mjs orders`; `t4 condition TAB2` (or TAB3). It holds: list 3, from point 2.
4. No stand-in for the missing track, no step taken out of its order, no attempt spent on a merge step.

## 8. Rescue

- `ab next` answers `rescue`. The builder gave up on something that can be done here: `ab retry` (it runs on opus at high), `ab next`.
- The report says a track is not merged: a merge point was missed. `ab pause "merge"`; list 3 from point 2 with this step in rescue (`current` is not null; the working tree must be clean: keep what the builder left with `git stash push -u -- packages apps tools e2e`); then `ab retry`, `ab resume`, `ab next`.
- Before any `ab block "<reason>"`: `ab pause "block"`, because `block` issues the next step at once. Never block TAB4M2, TAB4M3, TAB4S04a, S04b, S05c or S07b: everything after them would be left out.

## 9. Two steps side by side: not done

Two pairs own different files (TAB4S02a with S03a; S03b with S02b, S05a, S05b, S05d or S07a). They are still built one after the other, because it cannot be done safely here: `ab.mjs` holds one `current` step, its gate commits the whole working tree and counts every foreign change as the agent's; autobuild/ORCHESTRATOR.md forbids two build agents at once and any change of an agent's prompt, so work made in a second worktree has no way in through a gate; and every worktree of this machine shares one set of test databases (names fixed in tools/db/lib.mjs), which TAB4S02a migrates while the other would test, and four CPUs, on which two full verifies spoil each other. What saves time instead, without losing a proof: no full run for steps of tests or documents only, one test run a gate, one merge instead of two (list 3, point 4), and never a gate waiting for a pause that was forgotten.

## 10. Closing

- Move only this track's files into autobuild/archive/TAB4, by name (`TAB4*`, `tab4-*`, our plan.json, state.json, SPEC.md, PLAN_REVIEW.md, failed/): files of TAB2 and TAB3 in autobuild/steps and reports are guests and stay for their own closing. When one of those tracks was archived in a head that is merged, look afterwards that our plan.json, state.json, SPEC.md and PLAN_REVIEW.md are byte for byte ours.
- List 6 after the merge of `main`; `pnpm test:e2e` whole; `minPassed` of the browser suites raised as docs/HOWTO.md says; the lines of TAB4S09b under `For the chain session:`, those for docs/OPEN_QUESTIONS.md and the board among them.

## 11. The full verify of a building step

The builder ends with `Verify: runs, the session records its end here` (TAB4-common.md). Before the gate: start `bash autobuild/steps/tab4-verify.sh start <step>` and wait in **one** background command until the log has `VERIFY-END` (about 90 minutes; not across midnight UTC when it can be helped: `sealed-path.test.ts` 5b fails then). Exit 0: write `Verify: exit 0 in <n> s` in that line of the report, then `gate`. Red: give the failing part of the log to the same builder. Change nothing under autobuild/steps while a step is issued: its files are protected, and the gate counts it as a failed attempt (TAB4M2, attempt 1) and deletes the report. `autobuild/HANDOVER_TAB4.md` is the session's too, and is written only while paused between steps.

## 12. Steps built ahead (chain F's session, 31 December 2026)

`needs TAB2 TAB3` answers when TAB3 is in `main` (bundle 23). TAB3's run is archived, and the check is not changed (order 1197). Until then the run stays paused and nothing is issued by `ab.mjs`:

1. Each step from TAB4M3 on is built by an agent started by hand with the words of the brief, committed as `<step>: build (ahead)`, reviewed by another agent, committed as `<step>: review (ahead)`, and pushed. Every command of its gate but `needs` runs and is written in its report.
2. When bundle 23 is in `main`: `main` is merged once, and the steps are issued and closed in their order, each by its whole gate on the merged tree.
3. The order of whole verifies is order 1263: plan.json, `notes.gates_1263`.
