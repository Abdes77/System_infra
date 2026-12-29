# Hand-over of track T12H (chain A since 29 December 2026)

Branch `claude/final-build-t12h-a`, a copy of chain F's `claude/final-build-t12h` (draft pull request 221, not pushed to any more).

- **Closed** (table in `autobuild/GITHUB_VERIFY.md`): T12HS01, T12HS01b, T12HS01c.
- **Closed too** (GitHub run 52561858578 on c2f59f45f): T12HS02a, T12HS02b, T12HS03, T12HS03b. **Built and reviewed:** T12HS04a, its line is owed.
- **Main 5067f0a71 is merged** (3f606898a): `autobuild/reports/T12HmergeMain2.md`, approved in `T12HmergeMain2.review.md`. The open briefs
  were corrected after it.
- **Main is merged up to 3e7bada16.** Full runs go to GitHub by draft pull request 281 (half an hour; no run starts while the branch conflicts with main).
  The next: after T12HS05, merge main (six conflicts at 217c2c8ae), independent reading of the merged contract, push without `[skip ci]`.
- **Now:** `node autobuild/ab.mjs next`.
- **Closing:** pull request 281; it says that it replaces 221.
