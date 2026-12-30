# TBLK1: hand-over

State of 30 December 2026. Draft pull request 296, not in the lane. `autobuild/state.json` says which step is open; `autobuild/plan.json`, notes, says how each step is run.

- TBLK1S01 to S05 are done, each with one green full verify. S06 is built and reviewed (no changes needed).
- Main 287ac68c80 is merged (8fa67c52a1) by a builder. Its proof so far: typecheck, lint, check and 2,863 tests of the packages concerned.
- The full verify of S06 runs on the build machine on the merged code, because the lane had GitHub's machines. It lives only in that container (`.tmp/tblk1/verify-TBLK1S06.log`). If the container is gone: `git fetch --unshallow origin`, `bash autobuild/steps/tblk1.sh may-push`, then the way it names.
- Then: `node autobuild/ab.mjs pause`, the gate of S06, the correction below, `replan`, `resume`, S07.
- **Correction due before S07:** the plan's shell figure 346.25 kB was main's 344.25 kB of 29 December plus 2 kB (KB4). Main itself is now 348.30 kB, the merged tree 348.69 kB. The figure has to follow main; the product's limit of 350 kB stays and leaves S07 about 1.3 kB.
- Not checked in a browser since the merge: `/settings/shared` (its import of `useReturnFocus` moved).

## 30 December 2026, 05:50 UTC

- The first full verify of S06 was red on one test out of time (TBLK1-F1 of `autobuild/FINDINGS.md`); the reviewer repaired its cause in `vitest.config.ts`. The second full verify runs on the build machine.
- Main conflicts again (six files, among them `autobuild/plan.json`, `state.json`, `SPEC.md` and `PLAN_REVIEW.md`, which another track left at these paths in main). GitHub starts no run on a conflicting pull request, so the steps verify locally; main is merged once more at the closing, after this track's run is archived.

## 30 December 2026, 08:15 UTC

- S06 is done (second full verify green). S07 is built and reviewed; its full verify runs on the build machine (`.tmp/tblk1/verify-TBLK1S07.log`), started after the review, on the reviewed code. Then: read the result, pause, gate, correct "not over 346.25" to 350 in `autobuild/steps/TBLK1S08.md` line 31, `replan`, `resume`, S08.

## 30 December 2026, 11:50 UTC

- S07: the first full verify was red (5 tests; `autobuild/reports/TBLK1S07.verify-1.md`), repaired by the reviewer. Main c504fa1d67 with TUI08 is merged (249c20d5b4). Shell 341.44 kB, main 340.75.
- Known slow on main too: `apps/admin/test/billing-policies.test.tsx`, "works without a pointer, second half", 4.0 to 5.0 s of its 5 (TBLK1-F3).
- The full verify of S07 is asked of GitHub on draft pull request 296: `bash autobuild/steps/tblk1.sh await TBLK1S07`, then pause, gate, `autobuild/steps/TBLK1S08.md` line 31 to 350 kB, `replan`, `resume`, S08.
- 30 December, 14:10 UTC: the local second run was red on four files of other tracks (TBLK1-F4); main 2f26226093 (bundle 15) is merged (147e97f102) and the full verify of S07 is asked of GitHub again. The rest as in the line above. S09 may share the run of S08 (orders 159 and 1123) when the code is the same.
- 14:30 UTC: main merged once more (136 commits, a new package of the posts part); typecheck, lint, check green.
- The run on GitHub for S07 begins with the commit that holds this line.

## 30 December 2026, 16:40 UTC

- **S07, read carefully:** `ab.mjs` lists it as done with `review: dropped`, "kept as built, not reviewed". What is true: three reviews were made and accepted it (the last found nothing to change); GitHub's run 52764464508 is green in every job on exactly its code, frozen contract included; the gate on this machine was red three times, the last two times on time alone, in tests of other tracks (`ai-business`, 50 prices; `billing-policies`). No code was taken out. The final report has to say so.
- Main is merged (49a13d0fa3) and the keeper's reviewed repair of `ai-business` is picked from bundle 17 (7072eb1b88, 8469910ce1). The gate command of S07 that was red is run again on it before S08 begins (`.tmp/tblk1/s07again.log`).
- Next: `node autobuild/ab.mjs resume`, S08. S09 may share the whole run of S08 (`tblk1.sh verified`).
