# Hand-over of track T12H (chain F)

Written 25 December 2026, 04:22 UTC. Pull request 221 (draft). Check-in trig_01ASCpkdMoH1kVLoAZGyJw7S.

- **Done and reviewed:** T12HS01 (commit 02f3460ce). The plan has 27 steps after four rounds.
- **T12HS01 is closed:** GitHub run 51714164774 on 02f3460ce, all jobs green (the line is in `autobuild/GITHUB_VERIFY.md`).
- **In work:** T12HS01b is built (9cb8469bc, pushed); its review (fable, high) started 04:20. When
  `autobuild/reports/T12HS01b.review.md` is there: next point. Without a report: `node autobuild/ab.mjs next` says what to do.
- **Before the last gate of T12HS01b** (the one after its review): `node autobuild/ab.mjs pause "plan change"`, then the
  gate, so that no next step is issued. Then `python3 autobuild/handoff/T12H/next/apply.py autobuild`,
  delete the folder `next`, `node autobuild/ab.mjs validate`, `replan`, `resume`, `next`. It adds T12HS01c (four gaps a second
  reading of T12HS01 found) and corrects the briefs of T12HS02a, T12HS02b and T12HS03 (a reading before the build).
- **In the same pause, first: merge `origin/main`** (f4948a84c or later). Since it moved, pull request 221 conflicts in
  `autobuild/FINDINGS.md`, `docs/DECISIONS.md` (keep both sides' lines) and `tools/contract-frozen.json` (both sides' hashes;
  `tenancy.md` is merged by git, so its hash is computed anew, with a CONTRACT line); GitHub runs nothing until then. Then
  `pnpm install`, `pnpm db:migrate` on dev, `test`, `split` (main brings tenant files 1500 to 1502), the step's tests,
  and one full verify on that commit closes T12HS01b.
- **Pushing:** this session pushes only `claude/final-build-t12h`; the gate does it by itself. A GitHub run which that
  starts and which only waits is cancelled (order 675).
- **Closing a step (orders 675 and 684, 25 December 02:45):** a local full `pnpm verify` with exit 0 on the step's
  commit, or GitHub's green job `verify` on it; red or cancelled closes nothing. The plan's checks take both.
- Steps after S01 use S01's membership rule (`docs/contracts/tenancy.md` 1.1), stricter than
  round 4's text: an ADMIN-only membership passes only for a role with CREATEROLE that is none of the app's.
