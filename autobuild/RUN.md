# Track TAS5: where the run stands (paused 23 December 2026, 15:00 UTC)

Paused by chain A for order 47 of the board. Resumes when the chain session writes.

- Done and reviewed, 4 of 17: TAS5S01, TAS5S02r, TAS5S03r, TAS5S04.
- Broken off in the build, not reviewed: TAS5S05 (`screens.sharedList`, `screens.sharedRevoke`). Its code is in
  `autobuild/failed/TAS5S05.patch`, not in the tree. The builder said its own tests and K1 (227 procedures, 0 leaks) were green and
  was in its full `pnpm verify`; there is no report, so nothing of it counts as proven. No attempt was counted.
- Next without TAS10: TAS5S05, S06, S06a, S07r, S08r, S09r. From TAS5S10r on TAS10 must be merged first (`autobuild/SPEC.md`).

To resume, in this order:

1. `git pull --no-rebase`; `pg_ctlcluster 16 main start`; in a new container also `pnpm install`, `pnpm db:setup`, `pnpm db:migrate`.
2. `git apply autobuild/failed/TAS5S05.patch` (the builder finds the work in the tree, checks it against its brief and finishes it).
3. `node autobuild/ab.mjs resume`, then `node autobuild/ab.mjs start` (a new session: `takeover`); switch on the check-in
   `trig_01WNx1yjAFd5Son71rAPSeqK`.
4. Start the TAS5S05 builder it prints. `main` moved to b97228fc (order 46); merge it when a step needs it or with TAS10.

Findings outside the track: F-TAS5-1 and F-TAS5-2 in `autobuild/FINDINGS.md`.
