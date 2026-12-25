# TEVL2, hand-over (chain F, session_016RdqYk63yCG3QakfXSwUQs)

Written 25 December 2026, 02:15 UTC.

- **Done and reviewed:** S01 to S05b. Main `b069e2035` is merged; TINB4's reviewed head `7c77e4878` is merged without
  its run files (`898e111fc`); the CRM import profiles are repaired (`6aaa9b1a4`, for TINB4 to cherry-pick).
- **S06 (lead assessment): built, its own tests green, the full verify runs.** The uncommitted work is also in
  `autobuild/wip/TEVL2S06.patch`. If the container is gone: `git apply autobuild/wip/TEVL2S06.patch`, run the full
  `pnpm verify`, put `STATUS: DONE` and the `Verify:` line in the report, then `node autobuild/ab.mjs gate --wait 540`.
  After the gate: the review, as `next` prints.
- **After S06 is closed, before S07a:** `node autobuild/ab.mjs pause`, apply
  `autobuild/wip/TEVL2-briefs-round2.patch` (second critic; its wish to raise S08's gate limit is not taken), commit,
  `replan`, `resume`, `next`. Then delete the two patches.
- **Open:** S07a, S07b, S08, S09; then TINB4 again from `main` and the checks of S06 and S07 once more; closing
  (`CHAIN.md` step 6, `CHAIN_F.md` 10). The track goes to `main` only after TINB4.
- The port source of S07a: `autobuild/steps/TEVL2-common.md` section 3 has the clone command.
