# TUP2 · What the track session does by hand

Builders and reviewers do not need this page. `ab.mjs` prints what comes next; this page says what it does not print. H below is `node autobuild/steps/tup2-checks.mjs`.

## The whole runs: five for ten steps

| Group | Holds | Started on | Asked for in the last gate of |
| --- | --- | --- | --- |
| `TUP2S02` | TUP2S01, TUP2S02 | the commit `TUP2S02: review` | TUP2S03 |
| `TUP2S04` | TUP2S03, TUP2S04 | `TUP2S04: review` | TUP2S05 |
| `TUP2S06` | TUP2S05, TUP2S06 | `TUP2S06: review` | TUP2S07 |
| `TUP2S08` | TUP2S07, TUP2S08 | `TUP2S08: review` | TUP2S09 |
| `TUP2S10` | TUP2S09, TUP2S10 on the merged `main` | the build commit of TUP2S10 | TUP2S10 |

**No step is reported to the chain session as verified before `H whole <group> <step>` has passed for its group.** Until then it is "built and reviewed, whole run open".

The first gate of a step (before its review) passes without the proof. The **last** one, after the review, fails at once without it, and a failed gate costs a review try. So call `H whole <group> <step>` yourself first, and the gate only when that passes. The next step may be built while the run goes on, when the run is GitHub's.

- **GitHub's run** (order 1031, one of this track at a time): push the group's commit without `[skip ci]`, open or reopen the track's **draft** pull request, which starts one run on the head; close it again as soon as the jobs are listed, so that a later push cancels nothing. When it has ended: `H remote <group>`. It writes autobuild/reports/<group>.verify.md from what GitHub answers and never a green line it did not read; `H whole` asks GitHub again and compares, so a file written by hand does not pass. A run that has waited more than 20 minutes for a machine: cancel it (only the track's own) and take the local one.
- **From group TUP2S06 on** (1 January 2027): pull request 363 was closed, and it is not reopened to start a run. The whole runs of TUP2S06 and TUP2S08 are local; each is started when the review of the step that asks for it (TUP2S07, TUP2S09) has ended, on the tree that review left, so that one run holds three steps (order 1263); GitHub's run comes with the delivery.
- **The local run** takes 80 to 150 minutes and has the machine to itself: `setsid nohup node autobuild/steps/tup2-checks.mjs verify <group> >/dev/null 2>&1 &`, no agent, gate or measure beside it but agents that only read, the tree unchanged until the file says `Ended:`. Repeated on the same tree it runs only what is missing. It keeps each log with its result in `~/.cache/tup2-verify/`, outside the tree, and writes the hash into the file; `H whole` compares both. If the machine is replaced before the gate has asked, that proof is gone and the run is repeated: GitHub's run is the better one.
- **`TUP2S10`:** its proof stays good while only autobuild/ and the documents of TUP2S10 (`STEP10_DOCS` in the helper) change behind it. Every other document counts as source, because tests of the whole run read some (docs/contracts, FORMULAS, WORKFLOWS, SETTINGS, RUNBOOK, design, research, samples).
- **Nobody but these two commands writes autobuild/reports/<group>.verify.md**, and TUP2S09.where.md is yours alone; a builder or reviewer who changed one: put it back, and name it in the step's report.
- A push that changes only autobuild/ or documents carries `[skip ci]` (order 1113).

**Red.** Read the log. A failure that has nothing to do with the track: that test alone, here; green alone, then the failed jobs once more, both written into the step's report. The track's fault, small: the last gate of the asking step fails with the red jobs in its text, the next review try repairs it with a case, and the proof is then the local run on that tree. Larger: a repair step `TUP2S0<n>a`, named after the group's closing step, with a brief and a review of its own; its commit then closes the group and needs a run of its own. Never close a step over a failing test.

## The strongest tier, once

`models` in plan.json holds two tiers on purpose: the ladder of `ab.mjs` sends the fourth try of any step to the strongest tier it finds there. Only the **review of TUP2S09** runs on `fable`, `high` (docs/REQUIREMENTS.md section 12, autobuild/COORDINATION.md section 13, point 1):

1. `node autobuild/ab.mjs pause "review of TUP2S09"` **before** the build gate of TUP2S09, then that gate.
2. In plan.json: add `fable` to `models`, set the review of TUP2S09 to `{ "model": "fable", "effort": "high" }`; `replan`, `resume`; its review is the next action.
3. `pause` before the review's gate, then the gate; take `fable` out of `models` and set the review back to opus; `replan`, `resume`. If the review goes back for changes, its next try is on the same setting; do not go on with another step in between.
4. Write autobuild/reports/TUP2S09.where.md with the line `Independent review: done on the strongest tier, <YYYY-MM-DD>`.

Is the account at 70 % or more of its weekly Fable use: leave plan.json as it is (opus, high) and add to autobuild/FABLE_OWED.md `| TUP2 | TUP2S09 (review) | independent review (section 12) of the whole track; done on Opus at high effort | <first and last commit> |`. TUP2S10's gate (`H owed`) wants one of the two.

## Around the steps

- **Before TUP2S02, TUP2S04, TUP2S06:** look whether TUP1 or TUP3 came into `main`. If so, merge `main` between two groups and tell the builder in the message that starts the step which shared files exist already.
- **`main` is merged once, when TUP3 and TUP1 are both in it**, not before (the chain session, 31 December), and between two steps.
- **Before TUP2S09:** merge the current `main`; read its conflicts against "Joins:" in the reports. When TUP1, TUP3 or TAS6 is in it, the joining is a step of its own (`TUP2S08a`): each part's `export` (person.test or personal-data.test is red until then), the canary's list, the case "changed by the assistant".
- **For the chain session, now:** TUP1's branch writes personal rows of the change feed (subject `personal`, with the user) and has no cut of them in the company's archive. It needs both `change_log` lines of packages/server-admin/src/lifecycle/export.ts (`ABOUT_PERSONAL.feed`, `ROWS_KEPT_OUT`), as TUP2S02 and TUP3 have them. Is it in `main` **without** them before TUP2S02 or TUP2S09, `EXPORT_RULE` becomes 2 there.
- **T12I** in `main` before the closing: TUP2S10 stops; the join is a build step with a case each (Q47.211).
- **After TUP2S10:** the lines `For the chain session:` and `Deploy:` go to the chain session.
