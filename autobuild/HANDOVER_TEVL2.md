# TEVL2, hand-over (chain F, session_016RdqYk63yCG3QakfXSwUQs)

Written 25 December 2026, 12:25 UTC.

- **Done and reviewed:** S01 to S07b (11 of 13 steps). Main is merged up to `25691b4a5` (`3fdb80a14`, for TINB4; reviewed, `autobuild/reports/TEVL2mergemain2.review.md`); TINB4 is merged up to its reviewed S08d
  (`ffabbcf00`), without its run files; the CRM import profiles are repaired (`6aaa9b1a4`, for TINB4 to cherry-pick).
  The briefs S07a to S09 hold both critics' findings (not taken: a higher gate limit in S08).
- **Now (12:25 UTC):** S08 (acceptance) starts on the merged head. The full verify has not run on the merge before S08.
  TINB4 has newer reviewed steps (head `215e3d9c65`, S08e, S08f, S08h): not in this branch; they come with TINB4 through `main`.
- **Known for S08:** the full verify took 2,071 to 2,869 s here on 25 December; the gate of S08 stops it at 2,400 s.
  Missed on time only, with every test passing: `CHAIN_C.md` difference 5, no limit is raised.
- **Open:** S08, S09; then TINB4 again from `main` and the checks of S06 to S07b once more; closing
  (`CHAIN.md` step 6, `CHAIN_F.md` 10). The track goes to `main` only after TINB4.
- The port source of S07a: `autobuild/steps/TEVL2-common.md` section 3 has the clone command.
- `TINB4*` files in `autobuild/reports/` belong to TINB4: do not archive them with this track.
