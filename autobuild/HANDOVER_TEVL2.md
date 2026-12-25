# TEVL2, hand-over (chain F, session_016RdqYk63yCG3QakfXSwUQs)

Written 25 December 2026, 04:25 UTC.

- **Done and reviewed:** S01 to S06. Main `b069e2035` is merged; TINB4 is merged up to its reviewed S08d
  (`ffabbcf00`), without its run files; the CRM import profiles are repaired (`6aaa9b1a4`, for TINB4 to cherry-pick).
  The briefs S07a to S09 hold both critics' findings (not taken: a higher gate limit in S08).
- **Now:** S07a is built (04:25 UTC), its own tests, typecheck, lint and check are green; only the full `pnpm verify` is
  missing. The uncommitted work is also in `autobuild/wip/TEVL2S07a.patch` (delete it once S07a is closed); if the
  container is gone, apply it. Then: full verify, `STATUS: DONE` and the `Verify:` line in the report,
  `git merge --ff-only origin/claude/final-build-tevl2-f`, `node autobuild/ab.mjs gate --wait 540`, the review.
- **Open:** S07a, S07b, S08, S09; then TINB4 again from `main` and the checks of S06 to S07b once more; closing
  (`CHAIN.md` step 6, `CHAIN_F.md` 10). The track goes to `main` only after TINB4.
- The port source of S07a: `autobuild/steps/TEVL2-common.md` section 3 has the clone command.
- `TINB4*` files in `autobuild/reports/` belong to TINB4: do not archive them with this track.
