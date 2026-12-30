# Independent review of 5a709580d6 (autobuild/ab.mjs guard)

Verdict: repair first. Nothing was changed in the code. Each case ran on the old (origin/main) and the new script in throwaway repositories.

1. **High, regression (false red), `fromMain`, the filter `GUARDED(f) && gone.has(f)`.** `GUARDED` matches every path under `autobuild/`, not only the files of the run, and plans protect `autobuild/steps`, `autobuild/designs`, `autobuild/tracks` and others. When main moves or deletes such a file, the step is blamed and the file is put back; the old script passed.
   Reproduce: `protect: ['autobuild/steps']`, a file `autobuild/steps/verify.sh`; main moves it to `autobuild/archive/OLD/steps/`; merge; gate: "The agent changed files it must not touch: autobuild/steps/verify.sh". The same with `autobuild/designs/x` deleted by main.
   Repair: apply the filter only to the files the guard lists (`Object.keys(g.files)`), not to protected paths; `reviewedProtected` then needs none.
2. **High, loosened (an edit gets through), `fromMain`, `here` computed from `from`.** The conflict is judged on the simulated merge only. If the agent edits the settled file between two merges so that the real second merge is clean while the simulated one conflicts, the whole content of the second merge commit is taken as settled, the edit included. The old script failed this case.
   Reproduce: line 1 of `frozen/a.txt` conflicts, settled as "ours and theirs1"; the agent commits line 1 = "theirs1" and last line = "AGENT"; main changes line 1 to "theirs2"; the second merge is clean; gate passes with "theirs2 ... AGENT", this branch's side lost. It is named in `merge_settled_protected`, but nobody settled anything there.
   Repair: take `m` only when the merge of the real `ours` conflicts in that file as well; otherwise leave it as settled before, so that the edit is caught. Add the test.
3. **Low, loss, `checkGuard`, `away`.** `read(f) === null` is also true for a directory. After main moved a brief away, a directory at its path is deleted by the restore before `keepReplaced`, without a ref and without a word (gate passes). The old script failed and saved it.
   Reproduce: main moves `steps/S2.md`; write `steps/S2.md/x.txt`; gate passes, `refs/autobuild` is empty. Repair: test that nothing exists at the path (`lstat`).
4. **Low, message.** When main moved the state away, the gate prints "The default branch brought its own autobuild/state.json ... What they held is saved in commit ...". It brought none, and that commit holds no state.
5. **Medium, not caused by this commit but no longer stopped.** When this run's plan differs from the archived one, git's rename merge writes this run's plan into `autobuild/archive/OLD/plan.json`. The gate now passes and commits that, so main's archive is overwritten when the branch lands. Reproduce: change `project` in the plan on the branch, main moves the old plan, merge, gate, `git show HEAD:autobuild/archive/OLD/plan.json`. At least say so in the gate's output.

Held as before or better: edits before, inside and after one to three merges apart from 2; edit or deletion of plan, state and briefs after a move (caught or put back); side branch; `-s ours`; fast-forward; octopus as second merge (still red); protected file outside `autobuild/` moved, or deleted and re-created, by main.
Not run: an octopus merge that contains the move (git refuses to make it). Still a false red, as before: a file settled in one merge that main deletes in the next.
`tools/autobuild/ab-replan.test.ts`: 67 passed. `pnpm verify` was not run.

## After the review (the keeper)

All five findings are repaired, each with a test that was asked for: only the files of the run itself are kept from being taken away; a conflict that an edit hid leaves no answer, so the file is put back and named; a file of this run written over the archive of another run is named in the result, the status and the state; what stands in the place of a moved file is saved; the message about the state is true.

## Second look, e0d7632a40

Verdict: repair first, one small thing. The five reproductions above are repaired (22 cases, old and new script; `ab-replan.test.ts`: 72 passed).

1. **High, loosened: a hidden conflict taken as main's version passes without a word** (line 378 `takenOver`, used at 729 and in `notAsGiven`). A hidden file stays in `clash`, and `takenOver` excuses a file in `clash` that equals main's. This branch's side is lost and the file is not in `merge_settled_protected` either.
   Reproduce: line 1 conflicts, settled as "both"; the agent commits exactly main's "theirs1"; main sets "theirs2"; the second merge is clean; gate passes with "theirs2", nothing named (origin/main: fail). The same when a real third conflict follows and is settled as main's version: passes unnamed (origin/main: passes, but named).
   Repair: return `hidden` from `fromMain` and let `takenOver` refuse those files. Add the test.
2. **Low, `overwritten` can name a file wrongly** (line 680), only after a move and without stopping the gate:
   - with two merge bases (main took the branch, the branch took main), a file of the archive that main itself changed between the two is named, since it differs from one of `came`. Repair: name it only when it differs from every commit of `came` that has it;
   - when git cannot read something in `autobuild/archive` (a nested repository without a commit), every file there is named, since `lost` is dropped.
   The note then asks to put back files that are right.

Asked and held: a hidden conflict followed by a real one settled with other text is red and put back as before the first merge (strict, the settlement is saved in `refs/autobuild/replaced`). A track that archives its own run in new files is not named. No case made `overwritten` throw (no archive, archive ignored, dangling link, nested repository).
`pnpm verify` was not run.

Finding 1 of the second reading is repaired as proposed (`hidden` is returned, `takenOver` refuses such a file) with its test; 2a too. 2b stays open, low.
