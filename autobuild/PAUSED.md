# TINB4 is paused (24 December 2026, 08:25 UTC, by chain session A, until 29 December)

Delete this file when the work goes on. Chain session A (`session_016VpDmofqeEMTHahKnhzyj4`) wakes this track; the check-in `trig_016xENv9938aW6vvDnrNavtM` is off and is switched on again then.

## Where it stands
- 14 of 18 steps are finished, reviewed and pushed (S01 to S08c). Main d156b873f is merged (f5f1912d7), independently reviewed and repaired (4e4af4a45, full verify exit 0).
- **S08d is built but not proven.** Its work is not in the code of this branch: it is `autobuild/wip/TINB4S08d.patch`, with its state in `autobuild/wip/TINB4S08d.md`. Made against 11d844898; it gives exactly the tree the builder left.
- Then S09 (16 attack cases and the blind review of the whole track), S10 (acceptance), S11 (documents), the closing.

## To go on
1. `git fetch`, `pg_ctlcluster 16 main start`; do **not** merge main (only at the head of the lane, or when chain A asks). In a new container: `pnpm install`, `pnpm db:setup`, `pnpm db:migrate`, `pnpm db:migrate --target test`.
2. Delete this file and commit that with a push. `node autobuild/ab.mjs resume`, then `node autobuild/ab.mjs start`: it issues the build of S08d.
3. `git apply --binary autobuild/wip/TINB4S08d.patch` (the whole step; the tree is clean before). Start the printed builder with the printed prompt and one more sentence: "The step is built already in the working tree; its state is
   `autobuild/wip/TINB4S08d.md`: check it against the brief, run what was not run, write the report, and delete `autobuild/wip/`."
4. Gate, then the independent review, as always. After the review add the `FABLE_OWED.TINB4.md` row of the brief.

## What the next session has to know
- Not run for S08d: KINB14, K1, the plan's third check as a whole, the typecheck of all packages, the full verify. One doubt of the builder for the review: a workflow of the tenant can send mail to an address field of a record, and that reader was not followed.
- KINB1's full form is red on main alone (F-TINB4-mergeMain-1, on the keeper's list). K4's lost request is TAB1-F4 (pull request 188). K1 takes 218 to 231 s of 240 s. Rebuild `erp_test` before a full verify.
- The reviewers of S01, S04, S07a, S08 and S08c had seen the builder's report: S09 reviews those parts blind (it stands in its brief).
- Agreed with chain A: the server part lands first, all keys off; the three screens (assessment panel with "Assess now", possible duplicates with the merge dialog, lead qualification settings) are a second run and pull request of this track once
  TUI01's shell and TUI17 are in main. Plan that run and have the plan reviewed while waiting. The first ready report names the three as open.
- The order of the closing is `autobuild/CHAIN.md` step 6 and `autobuild/COORDINATION.md` section 3; TEVL2 waits for this track.
