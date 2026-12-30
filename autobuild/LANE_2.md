# TADS, lane 2: a second session for five steps (six before 30 December 2026)

Written by the planner on 25 December 2026. For two readers: the session of lane 2, which reads this file first, and the session of lane 1, which joins the two. Lane 1 is
`claude/final-build-tads-e`, lane 2 is `claude/final-build-tads-e2`. **Begin:** the commit lane 1 names to the chain session: the `autobuild: replan` right after TADSS07b was closed, so that the plan edits made with it are in; not before, because every step below needs `binding.ts`.

## Read this first (as of 25 December 2026, after 07b)

- **The cap rule of contract section 12 is NOT proven** and will change (`autobuild/reports/cap-models/README.md`). 08c builds what the **platform** does (a limit, a counter that can begin anew, figures that lag), never our rule; 09a and 09c take `facts.cap` as the type gives it. The names in `binding.ts` marked "may change until TADSS13b" are used nowhere else. A step that
  cannot be built without the rule ends BLOCKED and says so.
- **Models:** no agent runs on Fable while the account's week is at 70 % or more (coordinator's orders 871 and 872): the three reviews marked fable then run on opus/high, with the reason after `Review model:` and the line in `autobuild/FABLE_OWED.md`. Nothing is ever **built** on Fable, whatever the tool names.
- **The tool's guard:** commit nothing (plan, brief, check, merge) while a step is issued; the gate would count it as the builder's. Before the gate that closes a step: `node autobuild/ab.mjs pause "plan edits"`; then edit, `replan`, `resume`, `next`. A stop hook that asks for a commit in the middle of a step is answered, not followed.
- **The machine:** a full verify takes 41 to 61 minutes and must be alone. Everything else that computes runs as `flock .tmp/machine.lock ...`. A single case just over its 5 s limit in a file that is not yours: contract section 1 (known reds), a finding, and the run again.
- **Reports go to** the chain session `session_01LiNex3EWvEKm6pVDSwp3dq`; what concerns lane 1 to the session its hand-over names.

## The steps, in this order

| Step | What | Builder | Review |
| --- | --- | --- | --- |
| TADSS07c | the platforms' own fees: table, rounding, spending by country | opus/high | **fable/high** (money) |
| TADSS08a | the simulated platform: frame and Google | opus/high | opus/high |
| TADSS08c | Meta, with its cap; Microsoft, TikTok, LinkedIn (joined with TADSS08b on 30 December 2026) | opus/high | opus/high |
| TADSS09a | the next request of a change | opus/high | **fable/high** (a pause must never count as done) |
| TADSS09c | the raising request last; LinkedIn's one exception | opus/high | **fable/high** (money) |

Meanwhile lane 1 builds 07d, 10d, 04b, 05d, 15b, 02b, 13, 12b, in this order. Step ids are the same in both lanes and no step is in both. Models are those of plan.json; contract section 2 holds, `Review model:` and FABLE_OWED.md too.

**Why these.** The longest chain of dependencies after 07b is 34 steps and begins with exactly 07c, 08a, 08c, 08b (then 10b, 10c, 11b …). One session walks all 55 steps after 07b one after another. With this lane 14 of them take the time of 8: **55 becomes 49**. Were a second lane found again and again, 37 would be the least (worked out from every
dependency and every "Owns"); 34 no number of sessions can go below. The next second lane, once these are joined, was to be 09b, 10b, 10c, 11b, 11c in one and 13b, 13c in the other; since 29 December 2026 13b waits for the cap rule (autobuild/PLAN_REVIEW.md, "Replan of 29 December 2026").

**Overlap**, worked out from the lists "Owns" of the fourteen briefs, path by path with every brace opened: none. Shared are only the lists below.

## What lane 2 writes, and what not

- **Its own:** `packages/server/src/advertising/platform-fees/`; `packages/server/src/advertising/core/{steps,order-of-steps}.ts`; `packages/server/test/advertising/{platform-fees,sim}/`, `{steps,order-of-steps}.test.ts`, `fixtures/{steps,open-group}.json`; its reports in `autobuild/reports/`.
- **Added lines in shared lists:** `docs/DECISIONS.md` (the section of this track), `autobuild/{FINDINGS,FABLE_OWED}.md`, `packages/server/test/advertising/attacks/{door,lying-platform}.json` (its own cases and the `step` of those that move from 09a to 09c); lane 1 does not write these two attack files before the join.
- **Never:** `binding.ts`, `core/{refuse,objects,owned,context,needs,alarm}.ts`, `changes/`, `limits/`, `accounts/`, `sync/`, `packages/db`, `packages/ads*`, `transport/`, any contract package, `package.json`, `pnpm-lock.yaml`, a migration (no number of 4110 to 4119 is lane 2's), any brief, TADS-contract.md, `tads-checks.mjs`, SPEC.md, PLAN_REVIEW.md. A need there: the
  report says it under `Plan changes needed:` and lane 1 hears it (below).
- **It reads** of TADS-contract.md: 1 to 6 (all steps), 7 and 15 (what a binding is), 11 and 12 (07c and the simulated caps), 13 (what lowers: 09a, 09c); of the rest of the track its own briefs.

## How two runs keep their state (no change of `ab.mjs`)

`ab.mjs` knows one plan, one state and one runner **per branch**: it refuses another branch than `plan.branch` and another session than the `runner` in state.json, and always takes the first step of plan.json that is not done. So each branch has its own two files, with the same 77 steps:
- **Lane 1** changes nothing: plan.json has the five steps right behind its own eight, so it does not come to them before the join.
- **Lane 2** begins in a clone of its own, in its own container (own databases; a full verify needs the machine):
  ```
  git fetch origin claude/final-build-tads-e && git checkout -b claude/final-build-tads-e2 <closing commit of TADSS07b>
  node autobuild/steps/lane.mjs open claude/final-build-tads-e2 TADSS07c TADSS08a TADSS08c TADSS09a TADSS09c
  node autobuild/ab.mjs takeover --lean && node autobuild/ab.mjs replan && node autobuild/ab.mjs resume && node autobuild/ab.mjs start
  ```
  Tried on a copy on 25 December 2026: the first action is `build TADSS07c`. (`resume`: the run is paused in the commit lane 2 starts from.) `open` puts the branch into plan.json and the five steps in front. `takeover` makes this session the runner **of this branch**; lane 1's state.json is on another branch and does not change.
- **Lane 2 ends itself:** while the review of TADSS09c runs, `node autobuild/ab.mjs pause "lane 2 is done"`; the last gate then issues nothing more. It pushes and tells lane 1 the commit. No pull request, no `finish`.

## The join

Lane 1 does it, and it alone, when lane 2 has ended, or when lane 1 has closed 12b (then it waits). While the review of its present step runs: `node autobuild/ab.mjs pause "join of lane 2"`; after that gate nothing is under way. Then:
1. `git fetch origin claude/final-build-tads-e2 && git merge --no-commit --no-ff FETCH_HEAD`. In conflict are `autobuild/plan.json` and `autobuild/state.json`: `git checkout --ours` for both. Every other conflict is one of the shared lists: both sides stay, lane 1's lines first. A conflict in any other file means a lane left its own ground: stop the merge and look.
2. `node autobuild/steps/lane.mjs join FETCH_HEAD TADSS07c TADSS08a TADSS08c TADSS09a TADSS09c`: it copies the state of the five word for word, and refuses when one is not done.
3. On the joined tree, before the commit: the two lists the lanes share by rule (`pnpm test packages/server/test/advertising/locks.test.ts packages/server/test/advertising/linear.test.ts`), `node autobuild/steps/tads-checks.mjs attacks --complete`, then **the full `pnpm verify` once**, alone on the machine, databases made anew (contract section 1). It must end with exit 0. A red that only the
   two lanes together make is mended here, at its cause, and an agent that saw neither lane reviews it on fable/high when it touches money, isolation or permissions.
4. `git commit`, `node autobuild/ab.mjs replan`, `resume`, push. The report of the join is `autobuild/reports/TADS-join-lane-2.md` (what was in conflict, the verify line).
Nothing that was proven in a lane is proven less often: each step had its own gate, review and full verify there; the join adds one.

## When one lane changes what the other stands on

- After the start neither changes an exported name, a type or a rule the other lane's briefs name: `binding.ts`, `core/refuse.ts`, `ObjectId`, contract sections 7, 11, 12, 13 and 15. A step that must, says so **before** it builds, with file, old and new form, by a message to the other session; the planner corrects the briefs.
- The other lane finishes the step it is in on the old form, then merges the commit of the change (`git merge <commit>`; plan.json and state.json `--ours`), runs the tests of its closed steps that name it, and goes on.
- A fault found in a file of the other lane: a line in FINDINGS.md of one's own branch and a message; the owner of the file mends it. The repository is public: the steps of an attack go into the message, not into a file (contract section 1).
- Lane 2 merges neither `main` nor lane 1 without such a reason.
- Lane 2 is BLOCKED or falls behind: lane 1 waits at 13b no longer than its own eight steps take; then it joins what is done (`join` with those ids alone) and builds the rest itself.
