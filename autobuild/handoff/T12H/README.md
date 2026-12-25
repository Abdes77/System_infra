# Hand-over of track T12H (chain F)

Written 25 December 2026, 09:25 UTC. Pull request 221 (draft). Check-in trig_01ASCpkdMoH1kVLoAZGyJw7S.

- **Done and reviewed:** T12HS01 (02f3460ce, closed by GitHub run 51714164774) and T12HS01b (b8f872385; review: no
  changes needed). The plan has 28 steps: T12HS01c is new, the briefs of T12HS02a, T12HS02b and T12HS03 are corrected.
- **T12HS01b is closed:** GitHub run 51734291994 on 176bb5a0b (main 3709b473e merged), all jobs green.
- **T12HS01c is done and reviewed** (400ac5ac6). It closes with a green full verify: GitHub's run on the head that merges main
  after it, or a local one; then its line in `autobuild/GITHUB_VERIFY.md`.
- **In work:** T12HS02a (builder started 09:07 UTC). Its uncommitted files are the builder's: the gate commits them.
- **The plan is corrected** after five readings before the build (T12HS02a to T12HS16a). **Next plan change,** in a pause before the last
  gate of a step: `python3 autobuild/handoff/T12H/next/apply6.py autobuild`, delete the folder `next`, `validate`, `replan`. It holds the
  second reading of T12HS01c (no must) and the reading of T12HS16b to T12HS19 (five must); it touches no step before T12HS03.
- **Pushing:** this session pushes only `claude/final-build-t12h`; the gate does it by itself. A GitHub run which that
  starts and which only waits is cancelled (order 675).
- **Closing a step (orders 675 and 684, 25 December 02:45):** a local full `pnpm verify` with exit 0 on the step's
  commit, or GitHub's green job `verify` on it; red or cancelled closes nothing. The plan's checks take both.
- Steps after S01 use S01's membership rule (`docs/contracts/tenancy.md` 1.1), stricter than
  round 4's text: an ADMIN-only membership passes only for a role with CREATEROLE that is none of the app's.
