# Hand-over of track T12H (chain F)

Written 25 December 2026, 05:45 UTC. Pull request 221 (draft). Check-in trig_01ASCpkdMoH1kVLoAZGyJw7S.

- **Done and reviewed:** T12HS01 (02f3460ce, closed by GitHub run 51714164774) and T12HS01b (b8f872385; review: no
  changes needed). The plan has 28 steps: T12HS01c is new, the briefs of T12HS02a, T12HS02b and T12HS03 are corrected.
- **Merged and pushed:** `origin/main` 3709b473e (it holds the keeper's KINB9 repair; its files replaced the held copies).
  Frozen, typecheck, lint, check and the migrations exit 0 on that tree; the tests of the files merged by hand pass.
- **T12HS01b is NOT closed yet.** The reviewer's full verify was green, but on 3233eabf8 with an uncommitted
  `autobuild/state.json`, not on the step's commit in a clean tree. Open: one full `pnpm verify` on the head of this branch in
  a clean tree, exit code into a file, nothing else running; then the line of T12HS01b in `autobuild/GITHUB_VERIFY.md`
  (`| T12HS01b | <commit> | local | success | yes | 3709b473e919b6a3034ac9cde4d580947a1a17f7 |`).
  Look first at GitHub's run on the newest commit of this branch: a green job `verify` there closes T12HS01b as well
  (its run id instead of `local`), and no local run is needed. ddccc359e is broken (`tools/dev/stack.mjs`); never count it.
- **The run is paused** (on purpose). Then: `node autobuild/ab.mjs resume` and `next`, which issues T12HS01c. Its gate asks
  for T12HS01b's line.
- **Pushing:** this session pushes only `claude/final-build-t12h`; the gate does it by itself. A GitHub run which that
  starts and which only waits is cancelled (order 675).
- **Closing a step (orders 675 and 684, 25 December 02:45):** a local full `pnpm verify` with exit 0 on the step's
  commit, or GitHub's green job `verify` on it; red or cancelled closes nothing. The plan's checks take both.
- Steps after S01 use S01's membership rule (`docs/contracts/tenancy.md` 1.1), stricter than
  round 4's text: an ADMIN-only membership passes only for a role with CREATEROLE that is none of the app's.
