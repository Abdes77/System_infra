# Hand-over of track T12H (chain F)

Written 25 December 2026, 05:38 UTC. Pull request 221 (draft). Check-in trig_01ASCpkdMoH1kVLoAZGyJw7S.

- **Done and reviewed:** T12HS01 (02f3460ce, closed by GitHub run 51714164774) and T12HS01b (b8f872385; review: no
  changes needed). The plan has 28 steps: T12HS01c is new, the briefs of T12HS02a, T12HS02b and T12HS03 are corrected.
- **Merged:** `origin/main` 8bd90d915 at b9a8332b2 (local, not pushed). On that tree: frozen, typecheck, lint, check and
  the migrations of dev, `test`, `split` exit 0; 418 tests of T12HS01b's areas passed.
- **T12HS01b is NOT closed yet.** The reviewer's full verify was green, but on 3233eabf8 with an uncommitted
  `autobuild/state.json`, not on the step's commit in a clean tree. Open: one full `pnpm verify` on the head of this branch in
  a clean tree, exit code into a file, nothing else running; then the line of T12HS01b in `autobuild/GITHUB_VERIFY.md`
  (`| T12HS01b | <commit> | local | success | yes | 8bd90d91576d6b1c0914e3473337d44aed0d6497 |`).
- **The run is paused** (on purpose). Then: `node autobuild/ab.mjs resume` and `next`, which issues T12HS01c. Its gate asks
  for T12HS01b's line.
- **Pushing:** this session pushes only `claude/final-build-t12h`; the gate does it by itself. A GitHub run which that
  starts and which only waits is cancelled (order 675).
- **Closing a step (orders 675 and 684, 25 December 02:45):** a local full `pnpm verify` with exit 0 on the step's
  commit, or GitHub's green job `verify` on it; red or cancelled closes nothing. The plan's checks take both.
- Steps after S01 use S01's membership rule (`docs/contracts/tenancy.md` 1.1), stricter than
  round 4's text: an ADMIN-only membership passes only for a role with CREATEROLE that is none of the app's.
