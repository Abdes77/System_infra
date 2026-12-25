# TEVL2, hand-over (chain F, session_016RdqYk63yCG3QakfXSwUQs)

Written 25 December 2026, 05:35 UTC.

- **Done and reviewed:** S01 to S06, S07a but for the review's full verify. Main `b069e2035` is merged; TINB4 is merged up to its reviewed S08d
  (`ffabbcf00`), without its run files; the CRM import profiles are repaired (`6aaa9b1a4`, for TINB4 to cherry-pick).
  The briefs S07a to S09 hold both critics' findings (not taken: a higher gate limit in S08).
- **Now (05:35 UTC):** S07a is built, its full verify was green (2869 s) and its gate passed. Its review is written (no MUST,
  one test made stricter) but the reviewer's full `pnpm verify` is not run yet. The uncommitted review is also in
  `autobuild/wip/TEVL2S07a-review.patch` (delete it once S07a is closed); if the container is gone, apply it. Then:
  full verify, its `Verify:` line in `autobuild/reports/TEVL2S07a.review.md`,
  `git merge --ff-only origin/claude/final-build-tevl2-f`, `node autobuild/ab.mjs gate --wait 540`, and `next` (S07b).
- **Known for S08:** the full verify took 2,071 to 2,869 s here on 25 December; the gate of S08 stops it at 2,400 s.
  Missed on time only, with every test passing: `CHAIN_C.md` difference 5, no limit is raised.
- **Open:** S07b, S08, S09; then TINB4 again from `main` and the checks of S06 to S07b once more; closing
  (`CHAIN.md` step 6, `CHAIN_F.md` 10). The track goes to `main` only after TINB4.
- The port source of S07a: `autobuild/steps/TEVL2-common.md` section 3 has the clone command.
- `TINB4*` files in `autobuild/reports/` belong to TINB4: do not archive them with this track.
