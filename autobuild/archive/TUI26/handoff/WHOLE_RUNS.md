# TUI26: the whole runs

Written for the track session. The briefs point here; no builder and no reviewer starts, waits for or writes down a whole run. Only GitHub's
run on the pushed head of the draft pull request counts (every job of `.github/workflows/ci.yml` green). No whole `pnpm verify` runs here:
it takes over 5,000 s on this machine.

**The base of the draft** is `main` (232 landed on 30 December, e7da8fba17; main b7b7de539b is merged here).
At most one run at a time; none while a pull request at the head of the lane waits for a machine (board 1031); own older runs are cancelled.

## The groups

| Group | Steps | Why it ends there | The line names |
| --- | --- | --- | --- |
| 1 | S01a, S01b | the state every reader takes has changed, and what is stored and told of it | TUI26S01b |
| 2 | S02a, S02c, S02b, S02d, S02e, S03, S02f, S03a | the server is whole; the steps are in one package | TUI26S03 |
| 3 | S03b, S04a, S05, S06, S04c, S04b | everything a customer or staff can touch is built, the deletion's line too | TUI26S04b |
| 4 | S07, S08 | the head that lands, with main in it | TUI26S08 |

## At the end of a group

1. The last step of the group is done: its review is committed (`<step>: review`) and no step is in progress. `replan` refuses while one
   is (`autobuild/ab.mjs:785`), so the pause comes here and not in the middle of the next step.
2. `node autobuild/ab.mjs pause "whole run of <step>"`.
3. Push the branch. Note the head: `git rev-parse HEAD`. Push nothing more until the run is over; a new push would start another one.
4. Wait for GitHub without holding a command open (a check-in every few minutes):
   `gh api repos/<owner>/<repo>/commits/<head>/check-runs --paginate --jq '.check_runs[] | [.name,.status,.conclusion] | @tsv'`.
   Skipped jobs that run on `main` only (`migrate`, `deploy`) are not red.
5. **Green:** add one line to `autobuild/reports/TUI26-whole-runs.md` and commit it:
   `<step>: GitHub run <run id>, every job green at <head>`. The gate of each later step that depends on it checks the form, that the head is
   an ancestor of `HEAD`, and that it contains the review commit of the step (and of its repair).
6. `node autobuild/ab.mjs resume`, then `next`.

## Red

- One red test that the group does not touch: run that job once more. A second red counts.
- Red by our work: no line. Still paused, add a repair step to the plan right after the last step of the group, with the letter `r`:
  `TUI26S01br`, `TUI26S03r`, `TUI26S04br`. It has a brief of its own (what is red, with the log's lines; the files it may change), opus at high,
  a review by opus at high that did not see the work, the test files that were red and the three `--only` checks. The steps of the next group
  depend on it. Then `node autobuild/ab.mjs validate`, `replan`, `resume`. After its review: steps 1 to 6 again, and the line names the last
  step of the group as in the table.
- A repair of a migration that was pushed is a new migration, the next free number up to 5999; 5990 to 5992 are not edited once applied. A
  changed frozen file needs its record line, which names the repair step's own review; so it belongs in such a step and in no other.

## The last group

1. After the review of S07: pause, merge `origin/main` once, by the notes in `HANDOVER.md` (the archive of TUI08; look at 599x and at the
   functions this track replaces once more), run the test files that the conflicts touch and the three `--only` checks, commit, resume. S08
   then measures the merged code.
2. After the review of S08: steps 2 to 5. **No gate asks for this last line: the track session looks at it itself before
   `node autobuild/ab.mjs finish`.**
3. The independent money and access review of the whole change is arranged by the chain session, with its line in
   `autobuild/FABLE_OWED.md`. It comes before the merge into `main`.

## The check of the frozen files

`node tools/checks/frozen.mjs --reviewed` looks for old merges in git and is red in a shallow clone. This checkout holds the whole history
(30 December 2026: exit 0). In a new container first: `git fetch --unshallow --no-tags origin claude/final-build-tui26 main:refs/remotes/origin/main` (2 minutes).

## GitHub's queue (orders 1113 and the chain session, 30 December)

A push that changes only `autobuild/` or documents has `[skip ci]` in its last commit's message. The green run on the last commit that changed code counts.
No run is started by us before TADY (pull request 314) is done with the machines. The gates push after every step: cancel a run nobody needs.

## Learned at the first run (30 December 2026)

- `gate` issues the next step at once, and `replan` and a change of any brief are refused then. So **pause BEFORE the last gate of the group** (the
  gate still closes the step, `next` answers `paused`); then merge, change briefs, `replan`, run, line, `resume`.
- TUI26S02a was issued before main was merged: its review reads the diff from the head at which its builder began, not from the `base` in the state.
