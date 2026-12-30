# T17O: independent review of the stack rule in the track's `verified` check

Final verdict: approved, in "Round 3" at the end (commit 5faf6968a7). Round 2 (e24595d132) approved too. What follows first is round 1, on commit 5052119206.

Verdict of round 1: changes needed before it is used. Three must (M1 a review that refuses the step passes, M2 a run made before the last repair passes when the report names the older commit, M3 a changed contract document passes), five should, six notes. All three are small and inside `stacked`.

Code changed: no

Judged: commit 5052119206 (`autobuild/steps/t17o-checks.mjs`, `autobuild/stack-check-t17o/`, the line in `docs/DECISIONS.md`), against order 1214. The reviewer did not see the work. The first version (dde1011eee) was read and tried on one sample only; see "The first version".
Tried in a throw-away repository, since deleted. Nothing of the repository was run except `samples.sh`: no test, no database, no `pnpm check`, no `pnpm verify`.

## The conditions it has to refuse

| Condition | Answer |
|---|---|
| a run not green to its end | refused (red, and stopped half-way) |
| a stack commit without the step's commit as an ancestor | refused: another branch, a rebased step, a step reached only by a second parent, a merge between, a merge as the top |
| code at the gate that differs from the reviewed commit | refused for a changed file, an untracked file, a mode, a submodule at another commit. **Not refused** for `docs/contracts` and `autobuild/steps` (M3) |
| no review of its own | a missing file, a review of another commit, "preliminary" and "changes needed" are refused. **Not refused**: a file whose later round refuses the step (M1) |
| own checks green on its own commit | not asked by `verified`; the gate does it: all six steps have `beside` on the code `verified` compared. A red whole run on that very code is not noticed (S1) |
| a run made before the last repair | refused only when the report names the repaired commit. **Not refused** when it names the older one (M2) |

## Must

- **M1. A step its own review refuses can pass.** `autobuild/steps/t17o-checks.mjs:203-204`: any `Verdict: approved` line and any `Reviewed:` line count, wherever they stand and whatever follows. Tried, each exit 0:
  - round 1 `Verdict: approved` / `Reviewed: <other commit>`, round 2 `Verdict: changes needed` / `Reviewed: <step commit>`;
  - `Verdict: approved`, later `Verdict: withdrawn, a must`;
  - `Verdict: approved after the two musts are repaired`.

  The files in `autobuild/reviews-pending/` do hold several rounds (T17OS11 has its verdict on the repairs at the end) and conditional verdicts (T17OS04.repair: "approved with one should to do now").
  Repair: put both facts on one line, `Reviewed: <commit> approved`, and let only the last line that starts with `Reviewed:` count. Samples: the three above.
- **M2. The run before the last repair passes when the report names the older top.** `:192-198` compares the run with the commit the report names, never with the stack as it is. Tried, exit 0: stack A, B, C green, a repair on top of C, report `Stack: C`. The same with C amended away and no longer on any branch. Order 1214 asks for the last commit that holds them all. The sample "a run made before the last repair" (`samples.sh:48`) names the repaired commit, so it proves only that run and name must agree; it removes the same line as the sample after it.
  Repair: one place says what the last commit is, for instance the branch `t17o-stack`, fetched into the clone where the gates run. Refuse when that ref is missing, or when `treeOf(ref)` is not `treeOf(stack)`. Comparing the code lets later commits of reports through. Samples: a repair above the named commit; an amended top; no ref.
- **M3. A contract document changed after the review passes.** `treeOf` and `codeTree` leave out all of `docs` and `autobuild`. Tried, exit 0: a changed file in `docs/contracts/`, and a changed script in `autobuild/steps/`. See "The tree rule" for the judgement.
  Repair, in `stacked` only: `git diff --name-only <step> -- docs/contracts autobuild/steps` plus untracked files there must be empty, except `autobuild/steps/t17o-checks.mjs` when it was changed after the stack was built. Sample: a changed contract document.

## Should

- **S1. A red run on the step's own code is not noticed.** Tried, exit 0: `.tmp/T17OS08-review-verify.log`, or another step's log, holds `exit 1` for exactly the tree at the gate, and the stack's run is green. The same for a fault of B that made the stack red and was repaired in a commit on top: B passes unrepaired. The order says a red belongs to the stack until its step is found; once found, that step's own commit has to change. Repair: refuse when any `.tmp/T17OS*-verify.log` begins with `tree <now>` and ended with another exit than 0, unless the same content was run green since; and say in the function's head that a repair goes into the commit of its step and the stack above is built again.
- **S2. A step the stack took back passes.** Tried, exit 0: A, B, revert of B, D, with step commit B and the run of D; also with the revert itself as the top. The run then covers nothing of B, so D is not a commit "that holds them all". Repair: refuse when every path B changed outside `autobuild` and `docs` is in the stack's commit as it was before B. A partial undoing stays for the review of the later step.
- **S3. Any step may use it.** `docs/DECISIONS.md:18107` says "for T17OS07a, 08, 10, 11, 14 and 17 only"; the code has no such list. Tried, exit 0: T17OS22. The order still wants the whole run at closing. Repair: a constant with the six ids, asked first in `stacked`.
- **S4. What DECISIONS says of the samples is not true as written.** "Shows each refusal, and that the sample passes once its condition is taken out", and the same in `samples.sh:3`. That holds for 9 of the 16 bad samples. No Stack line, a red run, a run stopped half-way, no review, two Stack lines, a short id and an unknown commit are only shown refused. Repair: say so, or add the condition's removal where one line can be removed.
- **S5. The message of a pass does not say what passed.** `:272` prints neither commit. The gate's record should name the step's commit and the stack's. Repair: put both ids in the message.

## Notes

- **N1.** A commit under the stack that was never a step's end passes if a review names it. Acceptable: the review is what makes it a step's commit. In the first version it passed without one.
- **N2.** A step whose own commit is a merge passes. Acceptable: the merge lies in the step, not between it and the top, and its code is the reviewed one.
- **N3.** Shallow clone: a step below the cut is refused; a step at the cut passes with the right code. No hole. The first version could have taken a merge at the cut for a plain commit.
- **N4.** Uncommitted files inside a submodule are not seen. It was so before, and the repository has no submodule.
- **N5.** Two `Stack:` or two `Step commit:` lines are refused. A `Stack:` line with a list mark or bold is not seen as one, and the message is then "stale". It fails safely.
- **N6.** The log, the report and the review are files anyone in the folder can write; the check proves they agree, not who wrote them. Rebuilding the stack changes the commit ids, so a `Reviewed:` line must come from the reviewer who read the new commit, never be corrected by hand.

## The tree rule: `autobuild` and `docs` left out

Right for the shared lists: order 1214 (a) says DECISIONS, ARCHITECTURE, the text catalogs, FINDINGS and KPI_LOG do not count, and reports, state, plan and hand-over change between review and gate by design. The text catalogs lie outside `docs`, so the check still counts them; that is stricter than the order, not looser.

A hole for `docs/contracts`: those files are frozen contracts, neither report nor state, and the condition allows only these to differ. What limits it today: `beside` runs `pnpm check` in each of the six gates, and `tools/checks/frozen.mjs` asks for a record line in DECISIONS, so an unrecorded change should be red there (read, not run). A recorded change that the step's review never saw is not caught. The plan protects `docs/contracts` in T17OS11 and T17OS14 but not in T17OS07a, 08, 10 and 17. The hand-over (`autobuild/HANDOVER_T17O.md:65`) asks for the diff of `docs` by hand and stops the step on a difference in `docs/contracts`; that is the right rule, and M3 puts it in the check.

Without a stack the same exclusion existed before and is unchanged; this review does not ask to change it.

## Without a Stack line

Nothing answers differently. Old and new gave the same exit code and message for the step's own green run, its own red run, a stale run, and a run after a review. A `Stack:` line in `<id>.review.md` alone is ignored, so code a review changed needs its own whole run, as before.

## The texts

- Head of the file (`:22-24`) and head of `stacked` (`:163-172`): true, apart from "approved" (M1) and "the last commit" (M2). "This track's T17OS07a to T17OS17" is not enforced (S3).
- DECISIONS line: true on first parents, merges, the exit code and "outside `autobuild` and `docs`"; not true on "only" (S3) and on the samples (S4).
- `t17o-checks.patch` has the same changed lines as the difference from the version before the stack rule.

## The samples

Run once: all as wanted, exit 0. The nine with a removed condition are real: each passes without its line. Missing: the cases of M1, M2, M3, S1, S2 and S3.

## The first version (dde1011eee)

Replaced, so only for the record: it asked for no review and no step commit, and any commit under the named one passed. Tried, exit 0: a broken work-in-progress commit undone later. The new version refuses that sample.

## Not checked

- `pnpm check`, `pnpm verify`, any test, any database command: out of bounds.
- The real stack and its reviews; the gates of the six steps with real logs; the clone the gates run in (only its last commit was read).
- That GitHub's run and the whole run at closing are still asked for: read in the order, not followed in the plan.

Open: M1, M2, M3 before the first gate that uses a stack; S1 to S5 with them, as they touch the same function and line. After the repair a short look at `stacked` and the new samples is enough.

# Round 2

Verdict: approved. No must. M1, M2 and M3 are closed, S1 to S5 too but for the rests named here; four should (R1 to R4), three notes. None of them holds up the first gate.

Judged: commit e24595d132 (`stacked`, `verified`, `samples.sh`, the line in `docs/DECISIONS.md`). Code changed: no. Same bounds: a throw-away repository, since deleted; no test, no database, no `pnpm check`, no `pnpm verify`.

## The findings of round 1, tried again

| Finding | Now |
|---|---|
| M1 a later round refuses; approved on a condition | refused, both. A rest: R3 |
| M2 the older top named with a repair above it; no ref | refused, both. The age of the ref: see "The two limits" |
| M3 a contract document changed, staged, new, with another mode, or committed after the step; a brief removed | refused, all six. A shared list that differs passes, as wanted |
| S1 a red run on the step's own code (exit 1, exit 124, in its own or another step's log) | refused. A rest: R2 |
| S1, S2 a repair or a revert on top; a commit with no step's name on top | refused. A rest: R1 |
| S3 T17OS22 | refused |
| S4 the texts on the samples | true now; R4 is about another sentence |
| S5 the message | names both commits |

Refused as before: a red stack run, no review, a merge between, a merge as the top, a rebased step, a changed mode, an untracked file. New: a commit under the stack that was never a step's end is refused by its name.
Without a Stack line: five cases compared with the version before the stack rule, same exit code and same words in each.

## The two limits

- **The ref is only as fresh as the last fetch: acceptable.** Tried: with an old ref the old top passes (exit 0). It does not stay hidden: the code at the gate must be the whole tree of the step's commit, so when the stack was made anew the next step passes only on code that holds the repair. What is left is the last step, T17OS17, and the whole run at closing covers that. Two things to do by hand: the clone's `origin` is GitHub, which has no branch `t17o-stack`, so the fetch has to name the folder; and a failed fetch leaves the old ref in place, so write it before the check with `&&`: `git fetch /home/user/System_infra +t17o-stack:refs/stack/t17o && node autobuild/steps/t17o-checks.mjs verified <id>`.
- **A repair named `T17O closing line:` passes by its name: acceptable for now, but the gate should show it (R1).** The whole run is of code that holds the repair, so nothing red reaches the end of the line. What is lost: the step is passed on code without the repair, and the repair has no review of its own.

## Should

- **R1. Commits named `T17O closing line: ` above the step are let through unseen.** `autobuild/steps/t17o-checks.mjs`, `stepNames` in `stacked`. Tried, exit 0: a repair of the step's own file, and a full undoing of the step, both under that name. Repair: refuse when such a commit changes a path the step's commit changed (outside `autobuild` and `docs`), and name the others in the message of the pass. Samples: the two above. Until then: no such commit above T17OS07a without an independent look, said in the step's report.
- **R2. A red log that was put aside is not seen.** `const red` reads names that end in `-verify.log`. This track keeps its red logs as `T17OS02-verify-red1.log` and `-red2.log` in `.tmp`. Tried, exit 0: a red run of the step's own code under such a name. Red runs in another folder (the worktree of the stack) are not seen either. Repair: read every `.tmp/*.log` that begins with `tree <now>`; say in the report when a run of the step's own code was red elsewhere.
- **R3. A refusal without a `Reviewed:` line passes.** `const last`. Tried, exit 0: approved, then `Verdict: withdrawn, a must`; approved, then `Reviewed again: <commit> changes needed`; approved, with the refusal in `<id>.repair.review.md`, a file name this track uses. The head of `stacked` states the rule, so a reviewer who follows it is safe. Repair: refuse when a line that begins with `Verdict` stands after the last `Reviewed:` line, and tell each reviewer the exact last line.
- **R4. The DECISIONS line leaves out the exception.** "From it up there is one commit for each step, so a repair goes into its step's commit and never on top" is not true for `T17O closing line: ` commits; the head of `stacked` says it rightly. "No whole run of the step's own code was red" holds for the logs in that folder only. Repair: add both in a few words.

## Notes

- **N7.** A later step that undoes an earlier one inside its own commit passes (tried). The check cannot tell that from ordinary work on the same files; it is for the review of the later step.
- **N8.** A brief refreshed in the clone after the stack was built makes `verified` refuse until the stack is made anew. It fails safely.
- **N9.** A `Reviewed:` line in underscores is not seen as one (tried). R3's repair does not cover it; the exact last line does.

## The samples of round 2

Run once: 33, all as wanted, exit 0. 20 bad samples pass once their condition is taken out, so they are real; nine more are shown only as refused, and the file says so; four are good ones. The patch file has the same changed lines as the code. Missing: the cases of R1, R2 and R3.

## Not checked in round 2

The real stack (only T17OS07a stood on it when this was written), its reviews and its run; the gates with real logs; whether the coordinator objects to order 1219: no answer to it was on the board when this was read.

Open: R1 to R4, none before the first gate. R1 before any `T17O closing line: ` commit is put above a step of the stack.

# Round 3

Verdict: approved. No must, no should; four notes. R1 to R4 are taken in and do what they say.

Judged: only the difference from e24595d132 to 5faf6968a7 (`stacked`, `samples.sh`, the patch file, the line in `docs/DECISIONS.md`). Code changed: no. Same bounds: a throw-away repository, since deleted; no test, no database, no `pnpm check`, no `pnpm verify`.

## Does it do what it says

- **R1, yes.** Refused: a `T17O closing line: ` commit above the step that changes a file of the step, renames it, changes only its mode, or undoes the step; also with a file name outside plain ASCII. A closing line on other files passes, as wanted.
- **R2, yes.** Refused: a red run of the step's own code in `T17OS02-verify-red1.log`. An empty log and a red log of other code do not disturb.
- **R3, yes.** Refused after the approval: `Verdict: withdrawn`, `## Verdict: no`, `Verdict after the repairs: ...`, `Final verdict: ...`, `Reviewed again: ...`, the line as a list item or in bold; also `<id>.repair.review.md`, an empty review and one without a `Reviewed:` line.
- **R4, yes.** The DECISIONS line names the exception and says "no log in `.tmp`". One word is missing: N11.

## Does it open anything

No. Each change only adds a refusal; nothing refused in round 2 passes now.

## Without a Stack line

The same. The difference lies inside `stacked`, which is called only with such a line. Six cases compared with the version before the stack rule (own green run, own red run, stale run, a log without a tree, no log, a run after a review): same exit code, same words.

## Notes

- **N10. A step commit that is itself a merge has no files for the new rule.** `git diff-tree` lists nothing for a merge, so a closing line above it may change its files (tried, exit 0). The six are one plain commit each, so it does not arise. Repair when wanted: `git diff --name-only <commit>^ <commit>`.
- **N11. The new rule leaves out `docs` and `autobuild`, and DECISIONS does not say so.** A closing line above the step that changes `docs/contracts` passes (tried). The document at the gate must still be the one of the step's commit, so the step passes on what was reviewed; the change itself belongs to the review of that closing line.
- **N12. Closing lines on other files pass without a word in the message.** That includes a new file beside the step's (tried). Until the message names them, the step's report should: which ones stand above it, and who looked at them.
- **N13. Some forms of a later refusal are still not seen** (tried): `The verdict: ...`, a numbered line, a line in underscores, and a second file under another name (`<id>.review2.md`, `<id>.round2.review.md`). The reviewer's exact last line settles it.

For the gate of T17OS07a: `autobuild/reviews-pending/T17OS07a.repair.review.md` exists in this branch. When it comes into the clone beside the main review, `verified` refuses until its text stands in `T17OS07a.review.md`.

## The samples of round 3

Run once: 39, all as wanted, exit 0. 25 bad samples pass once their condition is taken out; ten more are shown only as refused; four are good ones. The new ones cover R1, R2 and R3. The patch file has the same changed lines as the code.

## Not checked in round 3

The real stack, its reviews and its run; the gates with real logs; an answer to order 1219.

Open: nothing before the first gate.
