# Hand-over of track T12H (chain F)

Written 25 December 2026, 03:52 UTC. Pull request 221 (draft). Check-in trig_01ASCpkdMoH1kVLoAZGyJw7S.

- **Done and reviewed:** T12HS01 (commit 02f3460ce). The plan has 27 steps after four rounds.
- **T12HS01 is closed:** GitHub run 51714164774 on 02f3460ce, all jobs green (the line is in `autobuild/GITHUB_VERIFY.md`).
- **In work:** T12HS01b (builder started 03:08). When its report `autobuild/reports/T12HS01b.md` is there:
  `node autobuild/ab.mjs gate --wait 540`, then the review it prints.
- **Before the last gate of T12HS01b** (the one after its review): `node autobuild/ab.mjs pause "plan change"`, then the
  gate, so that no next step is issued. Then `python3 autobuild/handoff/T12H/next/apply.py autobuild`,
  delete the folder `next`, `node autobuild/ab.mjs validate`, `replan`, `resume`, `next`. It adds T12HS01c (four gaps a second
  reading of T12HS01 found) and corrects the briefs of T12HS02a, T12HS02b and T12HS03 (a reading before the build).
- **Pushing:** this session pushes only `claude/final-build-t12h`; the gate does it by itself. A GitHub run which that
  starts and which only waits is cancelled (order 675).
- **Closing a step (orders 675 and 684, 25 December 02:45):** a local full `pnpm verify` with exit 0 on the step's
  commit, or GitHub's green job `verify` on it; red or cancelled closes nothing. The plan's checks take both.
- Steps after S01 use S01's membership rule (`docs/contracts/tenancy.md` 1.1), stricter than
  round 4's text: an ADMIN-only membership passes only for a role with CREATEROLE that is none of the app's.
