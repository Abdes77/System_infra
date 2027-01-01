# TUP1 · What the track session does by hand

Builders and reviewers do not need this page. `ab.mjs` prints what comes next; this page says what it does not print: when to push for a run, when to read it, and what to do when it is red. H below is `node autobuild/steps/tup1-checks.mjs`.

## The whole runs

One for each step; only neighbours that change different files share one (orders 159 and 1031).

| Group | Its commit | Read by | Asked for in the last gate of |
| --- | --- | --- | --- |
| `TUP1S01` (TUP1S01) | `TUP1S01: review` | `H remote TUP1S01` | TUP1S02 |
| `TUP1S02` (TUP1S02) | `TUP1S02: review` | `H remote TUP1S02` | TUP1S03 |
| `TUP1S03` (TUP1S03) | `TUP1S03: review` | `H remote TUP1S03` | TUP1S04 |
| `TUP1S05` (TUP1S04 and TUP1S05) | `TUP1S05: review` | `H remote TUP1S05` | TUP1S06 |
| `TUP1S08` (TUP1S06, TUP1S06a, TUP1S07 and TUP1S08; order 1214) | `TUP1S08: review` | `H remote TUP1S08` | TUP1S09 |
| `TUP1S10` (the merged head) | the build commit of TUP1S10 | `H remote TUP1S10` | TUP1S10 |

The first gate of a step (before its review) passes without the proof. The **last** one, after the review, fails at once without it, and a failed gate costs a review try. So before you call the last gate of a step in the last column, call `H whole <group> <step>` yourself, and call the gate only when that passes.

For each run:

0. **Since 31 December (chain F's copy):** the closed draft 343 is not opened again to start a run. After `TUP1S08: review` the track's one pull request is opened as a draft and stays open to the merge; from then on no push carries `[skip ci]`, and own older runs are cancelled at once. Points 1 and 2 below held before that.
1. **Start.** Right after the gate has pushed the group's commit, and before any other push: open the track's **draft** pull request, or reopen it. That starts one run on the head. The head's message must not hold `[skip ci]`. Not while the lane's pull request waits for machines (order 1031).
2. **Close the pull request** as soon as the run's jobs are listed (`gh run view <id>`). A later push then starts nothing, and nothing cancels the browser jobs of the run under way. The next step is built and pushed meanwhile; nobody waits.
3. **Own older runs** of this branch that still go: `gh run cancel <id>`. Only the track's own.
4. **Read**: `H remote <group>` when the run has ended. It writes autobuild/reports/<group>.verify.md from what GitHub answers: the commit, each job, how it ended, when. It writes nothing while a job runs, and never a green line it did not read. A job that was skipped or cancelled is not green.
5. A run that has waited more than 20 minutes for a machine: cancel it and use the local stand-in.

**The local stand-in**, on this machine, takes over an hour and a half: `setsid nohup node autobuild/steps/tup1-checks.mjs verify <group> >/dev/null 2>&1 &`. Only while no agent, gate or measure runs, and the tree stays as it is until autobuild/reports/<group>.verify.md says `Ended:`. Started again on the same tree it repeats only what is missing. For TUP1S10 it runs the browser suite too; when that one is stopped by its time with nothing failed, it is not run again: order 1186.

## When a run is red

1. Read the log of each red job. A failure that has nothing to do with the track (the machine was lost, a test that is known to fail when machines are busy): run that test alone here; green alone, then `gh run rerun <id> --failed` **once**, and `H remote` again. Write it into the step's report. Never close a step over a failing test.
2. The track's fault, small: call the last gate of the step that asks. `whole` fails with the red jobs in its text, the next review try gets that text and repairs it with a case and `Also changed:` lines. The repair is not committed yet, so its proof is the local stand-in on that tree; then the gate.
3. The track's fault, larger than a reviewer should repair: a repair step on the plan's stronger setting, named after the group (`TUP1S06b`, `TUP1S08a`), with a brief of its own, reviewed by a second agent. The plan can be changed when no step is in progress (`replan`), so after the gate that closed the step under way, or through `rescue`. Its commit then closes the group (`remote` finds it by its name), and needs a run of its own.
4. A measure that misses: TUP1S08 may make the code faster itself. At TUP1S10, `measured` names what missed and the next review try repairs it; a larger one is a repair step as under 3.

`BLOCKED` is for something only a person can give. A red run and a missed target are not that.

## Around the steps

- **Before TUP1S01**: `H shell` once, alone, so that the size the shell is compared with is there (it builds the commit the track starts from in .tmp and writes autobuild/reports/TUP1.shell.json).
- **Before TUP1S09, in the gap**: put `fable` into `models` of plan.json and into `model` of TUP1S09 (at `high`; its review stays on opus), then `replan`; take `fable` out of `models` and put the step back to `opus` in the gap after it. Not earlier: a build step that failed would be raised to fable, and fable is for this one review (chain F).
- **Before TUP1S09**: a message to the chain session: "TUP1S09, the independent review of TUP1, starts." What is owed for it stands in autobuild/FABLE_OWED.md afterwards.
- **Before TUP1S10**: merge the current `main` into the branch. When `main` holds track TUP3, own pages and this track's menu are joined first, in a step of its own. The shell is from then on compared with that `main`; the helper sees the merge itself.
- **At TUP1S10**: when its build is committed, start the run (above). When its reviewer has finished, and nothing else runs: `setsid nohup node autobuild/steps/tup1-checks.mjs measure >/dev/null 2>&1 &`. It runs KUP1, KUP3, KUP9, KUP4, KUP5, K1, K2, K3, K5, K6, the shell and the rehearsal of a restore, one after the other, about half an hour, and writes autobuild/reports/TUP1S10.measures.md; again on the same tree it repeats only what is missing. No second local `pnpm verify` and no local browser suite when GitHub's run of the merged head is green. If the reviewer changed anything but documents, that run no longer counts: the local stand-in takes its place.
- **After TUP1S10**: tell the chain session the line `Screens owed:` of the report ("Arrange", the admin's button, the own home page), so that it places them, and the open half of TUP5-F6.
- A push that changes only autobuild/ or documents carries `[skip ci]` (order 1113).
