# T17O: independent review of the stack rule in the track's `verified` check

Verdict: changes needed before it is used. Three must (M1 a review that refuses the step passes, M2 a run made before the last repair passes when the report names the older commit, M3 a changed contract document passes), five should, six notes. All three are small and inside `stacked`.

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
