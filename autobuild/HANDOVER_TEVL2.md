# TEVL2, hand-over (chain F, session_016RdqYk63yCG3QakfXSwUQs)

Written 25 December 2026, 16:20 UTC.

- **Done and reviewed:** S01 to S08 (12 of 13 steps). Main is merged up to `25691b4a5` (`3fdb80a14`, for TINB4; reviewed, `autobuild/reports/TEVL2mergemain2.review.md`); TINB4 is merged up to its reviewed S08d
  (`ffabbcf00`), without its run files; the CRM import profiles are repaired (`6aaa9b1a4`, for TINB4 to cherry-pick).
  The briefs S07a to S09 hold both critics' findings (not taken: a higher gate limit in S08).
- **Now (16:20 UTC):** S08 is closed (verify 3,541 s and 3,133 s, every test green). S09 (documents) is being built, the last step.
- **After S09:** TINB4 is not in `main` yet (its S08i is built, S08j and its closing are open). When it is: merge `main`, repair,
  the checks of S06, S07a, S07b once more, then the closing (`CHAIN.md` step 6, `CHAIN_F.md` 10).
- The port source of S07a: `autobuild/steps/TEVL2-common.md` section 3 has the clone command.
- `TINB4*` files in `autobuild/reports/` belong to TINB4: do not archive them with this track.
